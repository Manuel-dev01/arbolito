/**
 * Receipts for the rules the agent runs through ArbolitoGuard (v2): a monthly send (swap, then the
 * guard's send to the contact), a payday split or a guardian move (a swap that pays the account).
 * Before this, those runs were logged only in rule_runs, so no receipt, /metrics or /agent saw them.
 *
 * Nothing here moves money. Like /agent/submit, it registers only what the chain shows: transactions
 * the operator sent to the guard, tagged, successful, and the guard's own Swapped/Sent events.
 */
import { decodeEventLog, type Address, type Hex, type TransactionReceipt } from "viem";
import type { z } from "zod";
import { tokenByAddress } from "@arbolito/config";
import { arbolitoGuardAbi, attributionCodes, hasAttribution } from "@arbolito/chain";
import { buildBundle, bundleHash } from "@arbolito/proof";
import { receivedInTx, usdMicros, type Quote, type Reference, type Route } from "@arbolito/router";
import type { AgentRuleReceiptRequest, SubmitResponse } from "../contract";
import type { MiniappDeps } from "./deps";
import { badRequest, notReady, upstream } from "./errors";
import { logError } from "./http";
import { maybeAnchor, receiptUrl, type CheckedTx } from "./submit";

const eq = (a: string | null | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();
const HASH = /^0x[0-9a-f]{64}$/;

/** A tx the operator sent to the guard: confirmed, successful, tagged. */
async function operatorTx(deps: MiniappDeps, guard: { address: Address; operator: Address }, hash: Hex, what: string): Promise<CheckedTx> {
  const [tx, receipt] = await Promise.all([deps.chain.getTransaction({ hash }).catch(() => null), deps.chain.getTransactionReceipt({ hash }).catch(() => null)]);
  if (!tx || !receipt) throw upstream(`The ${what} is not confirmed yet. Try again in a few seconds.`);
  if (!eq(tx.from, guard.operator)) throw badRequest(`The ${what} was not sent by Arbolito's operator.`);
  if (!eq(tx.to, guard.address)) throw badRequest(`The ${what} did not go to ArbolitoGuard.`);
  if (receipt.status !== "success") throw badRequest(`The ${what} failed onchain.`);
  if (!hasAttribution(tx.input, deps.attributionCode!)) throw badRequest(`The ${what} is missing the Arbolito attribution tag.`);
  return { hash, tx, receipt };
}

/** The guard's events in a receipt (other contracts' logs are skipped). */
function guardEvents(receipt: TransactionReceipt, guard: Address) {
  return receipt.logs.flatMap((l) => {
    if (!eq(l.address, guard)) return [];
    try {
      return [decodeEventLog({ abi: arbolitoGuardAbi, data: l.data, topics: l.topics })];
    } catch {
      return [];
    }
  });
}

/** POST /agent/rule-receipt. */
export async function agentRuleReceipt(deps: MiniappDeps, req: z.infer<typeof AgentRuleReceiptRequest>): Promise<z.infer<typeof SubmitResponse>> {
  const guard = deps.guard;
  if (!guard) throw notReady("ArbolitoGuard is not configured.");
  if (!deps.attributionCode) throw notReady("ATTRIBUTION_CODE is not configured.");
  const account = req.account.toLowerCase() as Address;
  const swapHash = req.swapTx.toLowerCase() as Hex;
  const deliveryHash = req.deliveryTx?.toLowerCase() as Hex | undefined;
  if (!HASH.test(swapHash) || (deliveryHash && !HASH.test(deliveryHash))) throw badRequest("Transaction hashes must be 32 bytes.");
  if (deliveryHash === swapHash) throw badRequest("The swap and the send are different transactions.");

  const store = deps.store();
  const dup = await store.receiptByExecutionTx(swapHash);
  if (dup) return { receiptId: dup.id, status: dup.anchorTx ? "verified" : "registering", url: receiptUrl(deps, dup.id) };

  const swap = await operatorTx(deps, guard, swapHash, "swap");
  const swapped = guardEvents(swap.receipt, guard.address).filter((e) => e.eventName === "Swapped" && eq(e.args.account, account));
  if (swapped.length !== 1 || swapped[0]!.eventName !== "Swapped") throw badRequest("The swap has no single Swapped event for this account.");
  const s = swapped[0]!.args;

  let recipient: Address | undefined;
  let delivery: CheckedTx = swap;
  if (deliveryHash) {
    delivery = await operatorTx(deps, guard, deliveryHash, "send");
    if (delivery.receipt.blockNumber < swap.receipt.blockNumber) throw badRequest("The send came before the swap.");
    const sent = guardEvents(delivery.receipt, guard.address).filter((e) => e.eventName === "Sent" && eq(e.args.account, account));
    if (sent.length !== 1 || sent[0]!.eventName !== "Sent") throw badRequest("The send has no single Sent event for this account.");
    const p = sent[0]!.args;
    if (!eq(p.token, s.tokenOut)) throw badRequest("The send paid a different currency than the swap bought.");
    if (p.amount > s.amountOut) throw badRequest("The send paid more than the swap bought.");
    recipient = p.to.toLowerCase() as Address;
  }

  const tokenIn = s.tokenIn.toLowerCase() as Address;
  const tokenOut = s.tokenOut.toLowerCase() as Address;
  let symIn: string, symOut: string;
  try {
    symIn = tokenByAddress(tokenIn).symbol;
    symOut = tokenByAddress(tokenOut).symbol;
  } catch {
    throw badRequest("The swap is in a token Arbolito doesn't list.");
  }
  const block = swap.receipt.blockNumber;
  const quote: Quote = {
    venue: "uniswap_v3",
    tokenIn,
    tokenOut,
    amountIn: s.amountIn,
    amountOut: s.amountOut,
    blockNumber: block,
    firm: false,
    // What the guard did, from its own event: the floor is the account's onchain price limit.
    raw: { kind: "arbolito-guard-v2", guard: guard.address, minOut: s.minOut.toString(), floor: s.floor.toString() },
  };
  const route: Route = {
    id: crypto.randomUUID(),
    label: `${symIn} →(uniswap, through ArbolitoGuard) ${symOut}`,
    legs: [{ quote, minOut: s.minOut }],
    tokenIn,
    tokenOut,
    amountIn: s.amountIn,
    expectedOut: s.amountOut,
    minOut: s.minOut,
    taker: account,
  };
  const references: Reference[] = await deps
    .references(block)
    .then((r) => r.references)
    .catch(() => []);
  // What reached the receiver, from the Transfer logs: the contact on a send, the account otherwise.
  const amountOut = receivedInTx(delivery.receipt, tokenOut, recipient ?? account);
  if (amountOut === 0n) throw badRequest("Nothing reached the receiver in these transactions.");

  const bundle = buildBundle({
    route,
    alternatives: [],
    quotesConsidered: [quote],
    references,
    execution: {
      txHash: swapHash,
      blockNumber: block,
      amountOut,
      attribution: attributionCodes(swap.tx.input),
      ...(deliveryHash ? { deliveryTxHash: deliveryHash } : {}),
    },
    ...(recipient ? { recipient } : {}),
    createdAt: new Date(deps.now()),
  });
  let usd = 0n;
  try {
    usd = await usdMicros(deps.chain, tokenIn, s.amountIn, block);
  } catch (err) {
    logError("rule receipt usd value", err);
  }
  const user = await store.walletUser(account);
  const inserted = await store.insertReceipt({
    id: bundle.routeId,
    userId: user.id,
    bundleHash: bundleHash(bundle),
    bundle,
    tokenIn,
    tokenOut,
    amountIn: s.amountIn.toString(),
    amountOut: amountOut.toString(),
    usdMicros: usd.toString(),
    taker: account,
    executionTx: swapHash,
    executionBlock: block,
    savingsBps: bundle.savings ? Math.trunc(bundle.savings.bps) : null,
  });
  if (!inserted) {
    const again = await store.receiptByExecutionTx(swapHash);
    if (again) return { receiptId: again.id, status: again.anchorTx ? "verified" : "registering", url: receiptUrl(deps, again.id) };
    throw upstream("Could not register the receipt. The rule's transactions are onchain; try again.");
  }
  const anchored = await maybeAnchor(deps, store, bundle);
  return { receiptId: bundle.routeId, status: anchored ? "verified" : "registering", url: receiptUrl(deps, bundle.routeId) };
}
