/**
 * Agent payouts through ArbolitoPayGuard (v3): on a payday the payer turned "pay for me" on for, the
 * bot (holding the operator key) pays each person itself, converting on Textile FX with the guard as
 * the taker. The server does what it does for the payer's own payouts: the firm Textile quote, the
 * checks, and a receipt built only from what the chain shows.
 *
 *   bot: POST /quote (payee-bound)  →  stage(account, amount)  →  POST /agent/prepare  →  fill  →  POST /agent/submit
 *
 * Nothing here holds a key or moves money. The guard enforces the payer's limits onchain: caps,
 * saved payees, a minimum rate per currency. A forged call to these endpoints can't pay anyone:
 * prepare needs the operator's proof for taker = the guard, and submit only registers what the
 * chain shows the guard paid.
 */
import { encodeFunctionData, hashTypedData, type Address, type Hex } from "viem";
import type { z } from "zod";
import { CONTRACTS, TOKENS, isOwnMaker, tokenByAddress } from "@arbolito/config";
import { PAY_GUARD_BUY, encodePayGuardFill, encodePayGuardSetup, hasAttribution, paidInReceipt, payGuardAbi, readPayGuard, readPayGuardIsRecipient, type PayGuardBuy } from "@arbolito/chain";
import { TextileApiError, erc20Abi, parseExpiry, takerControlTypedData, type TextileFirm } from "@arbolito/router";
import type { AgentPrepareRequest, AgentPrepareResponse, AgentSubmitRequest, PayGuardPlanRequest, PayGuardPlanResponse, PayGuardStatus, SubmitResponse } from "../contract";
import type { MiniappDeps } from "./deps";
import { ApiFailure, badRequest, noRoute, notReady, priceChanged, quoteExpired, upstream } from "./errors";
import { logError, logTextileError } from "./http";
import { EXACT_COST_BPS, FIRM_MARGIN_MS, loadLiveQuote, tagged, type PreparedTextile } from "./prepare";
import { routeKind } from "./quote";
import { decodePayload } from "./serde";
import { registerReceipt, type CheckedTx } from "./submit";

const eq = (a: string | null | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();
const MAGIC_1271 = "0x1626ba7e";

function payGuardOf(deps: MiniappDeps) {
  if (!deps.payGuard) throw notReady("Agent payouts are not configured.");
  return deps.payGuard;
}

const symOfToken = (addr: string): PayGuardBuy | undefined => PAY_GUARD_BUY.find((s) => eq(TOKENS[s].address, addr));

/** POST /agent/prepare. The bot staged the payment first: Textile checks the taker holds the dollars. */
export async function agentPrepare(deps: MiniappDeps, req: z.infer<typeof AgentPrepareRequest>): Promise<z.infer<typeof AgentPrepareResponse>> {
  const pg = payGuardOf(deps);
  const account = req.account.toLowerCase() as Address;
  const store = deps.store();
  const row = await loadLiveQuote(deps, store, req.quoteId, account);
  if (row.status !== "quoted") throw badRequest("This quote was already used.", 409);
  if (row.expiresAt.getTime() <= deps.now()) throw quoteExpired();
  const payload = decodePayload(row.payload);
  const route = payload.route;
  const recipient = payload.sendRecipient as Address | undefined;
  const exact = payload.exactOut === true;
  const buy = symOfToken(route.tokenOut);
  if (!recipient) throw badRequest("An agent payout pays someone: quote it with their wallet.");
  if (routeKind(route) !== "textile" || !eq(route.tokenIn, TOKENS.USDT.address) || !buy) throw badRequest("Agent payouts convert USD₮ on Textile FX only.");

  const state = await readPayGuard(deps.chain, pg.address, account);
  if (!state.configured || state.paused || !state.operatorActive || !eq(state.operator, pg.operator)) throw badRequest("“Pay for me” is off for this wallet.", 409);
  if (!eq(recipient, account) && !(await readPayGuardIsRecipient(deps.chain, pg.address, account, recipient))) throw badRequest("This person isn't one of the payees the wallet allowed.", 409);
  if (!state.floors[buy]) throw badRequest(`The wallet set no minimum rate for ${buy}.`, 409);
  const ceiling = exact ? (route.amountIn * (10_000n + EXACT_COST_BPS) + 9_999n) / 10_000n : route.amountIn;
  if (state.staged < (exact ? route.amountIn : ceiling)) throw badRequest("Stage the payment in the guard first.", 409);

  // The operator's proof for taker = the guard; checked here through the guard's own EIP-1271.
  const typed = takerControlTypedData(pg.address, deps.chainId, req.takerProof.nonce as Hex, req.takerProof.issuedAt);
  const magic = await deps.chain.readContract({ address: pg.address, abi: payGuardAbi, functionName: "isValidSignature", args: [hashTypedData(typed), req.takerProof.signature as Hex] });
  if (magic !== MAGIC_1271) throw badRequest("The taker proof isn't the wallet's operator.", 403);

  let firm: TextileFirm;
  try {
    // Never retried: a lost response may still have reserved inventory (it expires on its own).
    firm = await deps.textile.request({
      chainId: deps.chainId,
      sellToken: route.tokenIn,
      buyToken: route.tokenOut,
      sellAmount: route.amountIn,
      ...(exact ? { buyAmount: route.expectedOut } : {}),
      taker: pg.address,
      takerProof: { nonce: req.takerProof.nonce as Hex, issuedAt: req.takerProof.issuedAt, signature: req.takerProof.signature as Hex },
    });
  } catch (err) {
    if (err instanceof TextileApiError && err.status >= 400 && err.status < 500) {
      logTextileError("agent prepare textile request", err);
      throw new ApiFailure("upstream", `Textile declined the firm quote (${err.status}).`, 422);
    }
    logError("agent prepare textile request", err);
    throw upstream("Textile did not answer. Nothing moved.");
  }
  if (firm.status !== "quoted" || !firm.quote || !firm.transactions) throw noRoute("No maker can fill this size right now.");
  const q = firm.quote;
  const swapTx = firm.transactions.swap;
  const reactor = CONTRACTS.textile.limitOrderReactor;
  const buyAmount = BigInt(q.buyAmount);
  const takerPays = BigInt(q.takerPays);
  const cancel = async (failure: ApiFailure): Promise<never> => {
    await deps.textile.cancel(firm.rfqId, firm.claimToken).catch((e: unknown) => logTextileError("agent prepare cancel", e));
    throw failure;
  };
  if (!eq(q.taker, pg.address)) await cancel(upstream("Textile bound the quote to another taker."));
  if (exact) {
    if (buyAmount !== route.expectedOut) await cancel(upstream("Textile quoted a different size."));
    if (takerPays > ceiling) await cancel(priceChanged());
  } else {
    if (BigInt(q.sellAmount) !== route.amountIn || takerPays > route.amountIn) await cancel(upstream("Textile quoted a different size."));
  }
  if (takerPays > state.staged) await cancel(badRequest("The staged dollars don't cover this quote.", 409));
  if (!eq(q.spender, reactor) || !eq(swapTx.to, reactor) || swapTx.chainId !== deps.chainId || BigInt(swapTx.value) !== 0n) await cancel(upstream("Textile returned an unexpected transaction."));
  if (buyAmount < route.minOut) await cancel(priceChanged());
  const floor = await deps.chain.readContract({ address: pg.address, abi: payGuardAbi, functionName: "floorOut", args: [account, TOKENS.USDT.address as Address, route.tokenOut, takerPays] });
  if (buyAmount < floor) await cancel(priceChanged("The price is under the wallet's minimum rate. Nothing moved."));
  // Self-trade guard, as for the payer's own payouts.
  if (q.orders.some((o) => isOwnMaker(o.maker)) && deps.teamWallets.has(account)) await cancel(noRoute("Only Arbolito's own desk can fill this right now, and team wallets never trade with it."));
  const expiresMs = parseExpiry(q.expiresAt);
  if (expiresMs - deps.now() < FIRM_MARGIN_MS) await cancel(quoteExpired("The firm quote is about to expire."));

  const call = tagged(deps, {
    to: pg.address,
    data: encodePayGuardFill({ account, amountIn: takerPays, buy: route.tokenOut, minOut: buyAmount, recipient, swapData: swapTx.data as Hex }),
    value: 0n,
    label: "ArbolitoPayGuard fill",
  });
  const { claimToken: _claim, ...firmPublic } = firm;
  const prepared: PreparedTextile = {
    kind: "textile",
    calls: [call],
    recipient,
    swapIndex: 0,
    rfqId: firm.rfqId,
    claimToken: firm.claimToken,
    expiresAt: new Date(expiresMs).toISOString(),
    orderDeadline: q.orderDeadline,
    buyAmount: buyAmount.toString(),
    takerPays: takerPays.toString(),
    ...(exact ? { exactOut: true as const } : {}),
    firm: firmPublic as Record<string, unknown>,
    agent: { guard: pg.address, operator: pg.operator },
  };
  if (!(await store.updateQuote(row.id, { status: "prepared", prepared }, ["quoted"]))) await cancel(badRequest("This quote was already used.", 409));
  return { quoteId: row.id, call: { to: call.to, data: call.data }, buyAmount: buyAmount.toString(), takerPays: takerPays.toString(), expiresAt: prepared.expiresAt };
}

/** POST /agent/submit: the operator's fill, checked onchain, becomes the payee's receipt. */
export async function agentSubmit(deps: MiniappDeps, req: z.infer<typeof AgentSubmitRequest>): Promise<z.infer<typeof SubmitResponse>> {
  const account = req.account.toLowerCase() as Address;
  const store = deps.store();
  const row = await loadLiveQuote(deps, store, req.quoteId, account);
  const prepared = row.prepared as PreparedTextile | null;
  if (!prepared?.agent || prepared.kind !== "textile" || !prepared.recipient) throw badRequest("This quote isn't an agent payout.", 409);
  if (row.status === "submitted" && row.receiptId) {
    const existing = await store.getReceipt(row.receiptId);
    if (existing) return { receiptId: existing.id, status: existing.anchorTx ? "verified" : "registering", url: `${deps.baseUrl}/r/${existing.id}` };
  }
  if (!deps.attributionCode) throw notReady("ATTRIBUTION_CODE is not configured.");
  const hash = req.txHash.toLowerCase() as Hex;
  if (!/^0x[0-9a-f]{64}$/.test(hash)) throw badRequest("txHash must be a 32-byte hash.");
  const [tx, receipt] = await Promise.all([deps.chain.getTransaction({ hash }).catch(() => null), deps.chain.getTransactionReceipt({ hash }).catch(() => null)]);
  if (!tx || !receipt) throw upstream("The fill is not confirmed yet. Try again in a few seconds.");
  const call = prepared.calls[0]!;
  if (!eq(tx.from, prepared.agent.operator)) throw badRequest("The fill was not sent by the wallet's operator.");
  if (receipt.status !== "success") throw badRequest("The fill failed onchain.");
  if (!eq(tx.to, prepared.agent.guard) || !tx.input.toLowerCase().startsWith(call.core.toLowerCase())) throw badRequest("The transaction is not the prepared fill.");
  if (!hasAttribution(tx.input, deps.attributionCode)) throw badRequest("The fill is missing the Arbolito attribution tag.");
  const paid = paidInReceipt(receipt, prepared.agent.guard);
  if (!paid || !eq(paid.account, account) || !eq(paid.recipient, prepared.recipient) || paid.received < BigInt(prepared.buyAmount)) throw badRequest("The guard's Paid event doesn't match the payout.");
  const dup = await store.receiptByExecutionTx(hash);
  if (dup) return { receiptId: dup.id, status: dup.anchorTx ? "verified" : "registering", url: `${deps.baseUrl}/r/${dup.id}` };
  const checked: CheckedTx = { hash, tx, receipt };
  return registerReceipt(deps, store, row, prepared, account, checked, checked);
}

const usd = (s: string) => {
  const [w, f = ""] = s.split(".");
  return BigInt(w!) * 1_000_000n + BigInt((f + "000000").slice(0, 6));
};
const units = (s: string, decimals: number) => {
  const [w, f = ""] = s.split(".");
  return BigInt(w!) * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals));
};

/** GET /payguard?account=. */
export async function payGuardStatus(deps: MiniappDeps, account: Address): Promise<z.infer<typeof PayGuardStatus>> {
  const off = { available: false, guard: null, configured: false, paused: false, operatorActive: false, expiry: null, maxPerPayment: "0", maxPerDay: "0", spentToday: "0", allowance: "0", floors: {} };
  if (!deps.payGuard) return off;
  const s = await readPayGuard(deps.chain, deps.payGuard.address, account.toLowerCase() as Address);
  const floors: Partial<Record<PayGuardBuy, string>> = {};
  for (const sym of PAY_GUARD_BUY) {
    const f = s.floors[sym];
    if (!f) continue;
    const d = TOKENS[sym].decimals;
    // Local units per 1 USD₮, six decimals.
    const micro = (f.amountOut * 10n ** 6n * 1_000_000n) / (f.amountIn * 10n ** BigInt(d));
    floors[sym] = `${micro / 1_000_000n}.${(micro % 1_000_000n).toString().padStart(6, "0")}`;
  }
  return {
    available: true,
    guard: deps.payGuard.address,
    configured: s.configured,
    paused: s.paused,
    operatorActive: s.operatorActive && eq(s.operator, deps.payGuard.operator),
    expiry: s.expiry > 0n ? new Date(Number(s.expiry) * 1000).toISOString() : null,
    maxPerPayment: s.maxPerPayment.toString(),
    maxPerDay: s.maxPerDay.toString(),
    spentToday: s.spentToday.toString(),
    allowance: s.allowance.toString(),
    floors,
  };
}

/** POST /payguard/plan: approve (bounded: the daily cap × days) and setup, both sent by the payer. */
export async function payGuardPlan(deps: MiniappDeps, req: z.infer<typeof PayGuardPlanRequest>): Promise<z.infer<typeof PayGuardPlanResponse>> {
  const pg = payGuardOf(deps);
  const account = req.account.toLowerCase() as Address;
  const payees = req.payees.map((p) => p.toLowerCase() as Address);
  if (new Set(payees).size !== payees.length) throw badRequest("A payee appears twice.");
  if (payees.some((p) => p === account)) throw badRequest("The wallet that pays can't be a payee.");
  const perPayment = usd(req.maxPerPaymentUsd);
  const perDay = usd(req.maxPerDayUsd);
  if (perPayment < 1_000_000n || perDay < perPayment) throw badRequest("The daily limit must cover at least one payment of US$ 1 or more.");
  if (perDay > 500_000_000n) throw badRequest("Keep the daily limit at US$ 500 or less.");
  const floors = req.floors.map((f) => {
    const sym = PAY_GUARD_BUY.find((s) => s === f.to);
    if (!sym) throw badRequest(`${f.to} can't be paid through the guard.`);
    const amountOut = units(f.rate, TOKENS[sym].decimals);
    if (amountOut <= 0n) throw badRequest("A minimum rate must be above zero.");
    return { buy: sym, amountIn: 1_000_000n, amountOut };
  });
  const expiry = BigInt(Math.floor(deps.now() / 1000) + req.days * 86_400);
  const usdt = TOKENS.USDT.address as Address;
  const calls = [];
  const have = await deps.chain.readContract({ address: usdt, abi: erc20Abi, functionName: "allowance", args: [account, pg.address] });
  const ceiling = perDay * BigInt(req.days);
  if (have < ceiling) calls.push(tagged(deps, { to: usdt, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [pg.address, ceiling] }), value: 0n, label: `approve ${tokenByAddress(usdt).symbol} to ArbolitoPayGuard` }));
  calls.push(tagged(deps, { to: pg.address, data: encodePayGuardSetup({ account, maxPerPayment: perPayment, maxPerDay: perDay, payees, floors, operator: pg.operator, expiry }), value: 0n, label: "ArbolitoPayGuard setup" }));
  return { calls: calls.map(({ to, data, value, label }) => ({ to, data, value, label })), guard: pg.address, operator: pg.operator, expiry: new Date(Number(expiry) * 1000).toISOString() };
}
