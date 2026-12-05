/**
 * "Pay for me": the agent pays a ready payday itself, one person at a time, through ArbolitoPayGuard
 * (the guard is the Textile FX taker). Per payment:
 *   fresh payee-bound quote → price check against the payday's → stage the dollars in the guard →
 *   firm Textile quote for taker = the guard (POST /agent/prepare) → fill → receipt (POST /agent/submit)
 * and, whatever happened, whatever is still staged goes back to the payer (`unstage`).
 *
 * Why this can't pay twice: a fill spends staged dollars and nothing else, and the guard holds only
 * what this payment staged. An unstage before a late fill makes that fill revert (NotStaged); an
 * unstage after it finds nothing. A payment whose fill we couldn't confirm is reported as unknown,
 * never retried. A payday runs once (rule_runs), whatever restarts.
 *
 * The guard enforces the payer's own limits onchain (per payment, per day, saved payees, a minimum
 * rate per currency). AGENT_PAYOUT_MAX_USD caps each payment on our side too while this is new.
 */
import { decodeFunctionData, formatUnits, type Address, type Hex } from "viem";
import { TOKENS } from "@arbolito/config";
import { payGuardAbi } from "@arbolito/chain";
import type { PayrollFill, PayrollPayee } from "@arbolito/rules";
import { MiniAppApiError, type MiniAppClient } from "./api";
import type { Lang } from "./i18n";

/** A payment may move this much against the payday's own price before it is held (0.5%). */
export const PAY_MOVE_BPS = 50n;
/** An exact payment stages this much over its quoted cost, returned if unspent (0.5%). */
export const EXACT_HEADROOM_BPS = 50n;

export type Sent = { ok: true; hash: Hex } | { ok: false; outcome: "not-sent" | "reverted" | "unconfirmed"; hash?: Hex; error: string };

export interface AgentPayDeps {
  guard: Address;
  quote: MiniAppClient["quote"];
  prepare: MiniAppClient["agentPrepare"];
  submit: MiniAppClient["agentSubmit"];
  /** The operator signs Textile's TakerControl for taker = the guard (EIP-1271: account ‖ sig). */
  proof(account: Address): Promise<{ nonce: Hex; issuedAt: number; signature: Hex }>;
  /** Tagged, simulated, sent by the operator to the guard. */
  send(data: Hex, purpose: string, usdMicros: bigint): Promise<Sent>;
  staged(account: Address): Promise<bigint>;
  stageData(account: Address, amount: bigint): Hex;
  unstageData(account: Address): Hex;
  /** Our own per-payment cap, USD₮ micros. */
  maxUsdMicros: bigint;
  sleep(ms: number): Promise<void>;
  log(line: string): void;
}

export type PayOutcome =
  | { status: "paid"; receiptUrl: string | null; amountIn: bigint; amountOut: bigint; hash: Hex }
  | { status: "held" | "skipped" | "failed"; why: string }
  | { status: "unknown"; hash: Hex };

const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Pays one person, or says why not. Never throws. `priced` is the payday's own price, which the payment
 * may not move past; null for a monthly send, where the payer's minimum rate in the guard is the limit.
 */
export async function payOne(d: AgentPayDeps, account: Address, payee: PayrollPayee, priced: PayrollFill | null, lang: Lang): Promise<PayOutcome> {
  const size = payee.exact !== undefined ? { amountOut: payee.exact } : { amount: payee.usd! };
  let q;
  try {
    q = await d.quote({ from: "USDT", to: payee.to, ...size, account, recipient: payee.address, lang });
  } catch (e) {
    return { status: "failed", why: e instanceof MiniAppApiError && e.code === "no_route" ? "no market right now" : "no price right now" };
  }
  if (!q.venues.every((v) => v === "textile")) return { status: "skipped", why: "Textile FX isn't the route for this one right now" };
  const amountIn = BigInt(q.amountIn);
  const out = BigInt(q.expectedOut);
  // The payday was ready at its own prices; a payment that moved since is held, not paid.
  if (priced && (payee.exact !== undefined ? amountIn * 10_000n > priced.amountIn * (10_000n + PAY_MOVE_BPS) : out * 10_000n < priced.amountOut * (10_000n - PAY_MOVE_BPS))) {
    return { status: "held", why: "the price moved since the payday was checked" };
  }
  const stage = payee.exact !== undefined ? (amountIn * (10_000n + EXACT_HEADROOM_BPS) + 9_999n) / 10_000n : amountIn;
  if (stage > d.maxUsdMicros) return { status: "skipped", why: `over US$ ${formatUnits(d.maxUsdMicros, 6)}, the most Arbolito pays on its own for now` };

  const staged = await d.send(d.stageData(account, stage), "payguard stage", stage);
  if (!staged.ok) return { status: "failed", why: staged.outcome === "not-sent" ? staged.error : "the guard couldn't take the dollars" };
  let outcome: PayOutcome = { status: "failed", why: "the payment didn't complete" };
  try {
    const prep = await d.prepare({ quoteId: q.quoteId, account, takerProof: await d.proof(account) });
    // The server built the fill: check it pays this person, from this account, before the operator sends it.
    const { functionName, args } = decodeFunctionData({ abi: payGuardAbi, data: prep.call.data as Hex });
    const p = (args as readonly [{ account: Address; recipient: Address; buyToken: Address; amountIn: bigint; minOut: bigint }])[0];
    if (!eq(prep.call.to, d.guard) || functionName !== "fill" || !eq(p.account, account) || !eq(p.recipient, payee.address) || !eq(p.buyToken, TOKENS[payee.to].address) || p.amountIn > stage) {
      throw new Error("the prepared fill doesn't match the payment");
    }
    const fill = await d.send(prep.call.data as Hex, "payguard fill", 0n);
    if (!fill.ok) {
      outcome = fill.outcome === "unconfirmed" && fill.hash ? { status: "unknown", hash: fill.hash } : { status: "failed", why: fill.error };
      return outcome;
    }
    let receiptUrl: string | null = null;
    for (let i = 1; i <= 3 && !receiptUrl; i++) {
      try {
        receiptUrl = (await d.submit({ quoteId: q.quoteId, account, txHash: fill.hash })).url;
      } catch (e) {
        d.log(`[agent-pay] receipt for ${fill.hash} (try ${i}): ${(e as Error).message}`);
        if (i < 3) await d.sleep(i * 5_000);
      }
    }
    outcome = { status: "paid", receiptUrl, amountIn: BigInt(prep.takerPays), amountOut: BigInt(prep.buyAmount), hash: fill.hash };
    return outcome;
  } catch (e) {
    const why = e instanceof MiniAppApiError ? e.message : (e as Error).message;
    outcome = { status: "failed", why };
    return outcome;
  } finally {
    // Whatever is still staged goes back to the payer, in every case (a no-op after a fill spent it).
    const left = await d.staged(account).catch(() => 1n);
    if (left > 0n) {
      const back = await d.send(d.unstageData(account), "payguard unstage", 0n);
      if (!back.ok) d.log(`[agent-pay] unstage for ${account} failed (${back.error}); the payer can take it back in the app`);
    }
    d.log(`[agent-pay] ${account.slice(0, 8)} → ${payee.to}: ${outcome.status}`);
  }
}

/** Pays everyone on a ready payday, in order. */
export async function payPayday(d: AgentPayDeps, account: Address, payees: readonly PayrollPayee[], fills: readonly PayrollFill[], lang: Lang): Promise<PayOutcome[]> {
  const out: PayOutcome[] = [];
  for (const [i, payee] of payees.entries()) {
    const f = fills[i];
    const o: PayOutcome = f && f.to === payee.to ? await payOne(d, account, payee, f, lang) : { status: "skipped", why: "no price for this one" };
    // payOne logs only once something was staged; the reason a payee was left unpaid goes in the log too.
    if ("why" in o) d.log(`[agent-pay] ${account.slice(0, 8)} → ${payee.to}: not paid (${o.why})`);
    out.push(o);
  }
  return out;
}
