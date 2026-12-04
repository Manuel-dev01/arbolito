/**
 * An outside confirmation for every receipt. After a conversion or send is recorded, the agent buys
 * one Celo JSON-RPC batch from Chainstack through buy (x402, US$ 0.01 in USD₮, from the buy payer)
 * and checks, on a node the team doesn't run, that the transaction succeeded at the receipt's block
 * and delivered the receipt's amount to the receipt's receiver. The receipt page shows the result
 * and the payment that bought it.
 *
 * Enabled with AGENT_BUYS=live (it shares that budget, AGENT_BUYS_MAX_USD, with the other agent
 * purchases) and BUY_PAYER_PRIVATE_KEY.
 *
 * Money rules: the free 402 is checked against MAX_CALL; spend counts against the build caps
 * (database ledger, per payer); at most MAX_PER_DAY checks a day; a receipt is claimed (row written)
 * before paying, so it is never paid for twice; a payment whose outcome is unclear stops the runner,
 * and nothing is retried.
 */
import type { Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { TOKENS, type Env } from "@arbolito/config";
import { capsFromEnv, log } from "@arbolito/chain";
import { DbLedger, agentPurchases, insertAgentPurchase, receiptChecksSince, receiptsWithoutCheck, recentAgentPurchases, type Db } from "@arbolito/db";
import { PaymentUncertainError, payRequest, quoteRequest } from "@arbolito/x402";
import { eq } from "drizzle-orm";

export const PROVIDER = "Chainstack Celo RPC (via buy)";
/** US$ 0.01 a batch; refuse anything above two cents. */
const MAX_CALL = 20_000n;
const MAX_PER_DAY = 60;
const PER_TICK = 5;
const CHECK_MS = 5 * 60_000;
/** Only receipts this recent are checked (the first run doesn't pay for the whole history). */
const LOOKBACK_MS = 48 * 3_600_000;
/** A deploy overlaps the old bot for a moment; wait before the first paid call (see competitors.ts). */
const STARTUP_DELAY_MS = 3 * 60_000;
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

/** The parts of a stored ProofBundle the check reads. */
interface BundleLike {
  request: { tokenOut: string; taker: string; recipient?: string | null };
  execution: { txHash: string; blockNumber: string; amountOut: string; deliveryTxHash?: string | null };
}

interface RpcLog {
  address: string;
  topics: string[];
  data: string;
}
interface RpcReceipt {
  status: string;
  blockNumber: string;
  logs: RpcLog[];
}

export interface CheckResult {
  ok: boolean;
  detail: string;
}

const lower = (s: string) => s.toLowerCase();
const topicAddress = (t: string | undefined) => (t ? `0x${t.slice(-40)}`.toLowerCase() : "");

/** The JSON-RPC batch for one receipt: the execution's receipt, and the delivery's when it was a separate transaction. */
export function rpcBatch(b: BundleLike): { jsonrpc: "2.0"; id: number; method: string; params: string[] }[] {
  const hashes = [b.execution.txHash, ...(b.execution.deliveryTxHash && lower(b.execution.deliveryTxHash) !== lower(b.execution.txHash) ? [b.execution.deliveryTxHash] : [])];
  return hashes.map((h, i) => ({ jsonrpc: "2.0", id: i + 1, method: "eth_getTransactionReceipt", params: [h] }));
}

/**
 * What the node's answer says about the receipt: the execution succeeded at the stated block, and
 * the transactions moved at least the receipt's amount of the output token to its receiver (the
 * contact on a send, the wallet itself on a conversion).
 */
export function checkDelivery(b: BundleLike, answer: unknown): CheckResult {
  const rows = Array.isArray(answer) ? (answer as { id?: number; result?: RpcReceipt | null; error?: { message?: string } }[]) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const exec = byId.get(1)?.result;
  if (!exec) return { ok: false, detail: `no receipt for ${b.execution.txHash}${byId.get(1)?.error?.message ? ` (${byId.get(1)!.error!.message})` : ""}` };
  if (exec.status !== "0x1") return { ok: false, detail: "the conversion reverted" };
  if (BigInt(exec.blockNumber) !== BigInt(b.execution.blockNumber)) return { ok: false, detail: `mined at block ${BigInt(exec.blockNumber)}, not ${b.execution.blockNumber}` };
  const receipts = [exec, ...(byId.get(2) ? [byId.get(2)!.result] : [])];
  if (receipts.some((r) => !r || r.status !== "0x1")) return { ok: false, detail: "the delivery transaction is missing or reverted" };
  const token = lower(b.request.tokenOut);
  const to = lower(b.request.recipient ?? b.request.taker);
  const delivered = receipts
    .flatMap((r) => r!.logs)
    .filter((l) => lower(l.address) === token && lower(l.topics[0] ?? "") === TRANSFER && topicAddress(l.topics[2]) === to)
    .reduce((s, l) => s + BigInt(l.data), 0n);
  const want = BigInt(b.execution.amountOut);
  if (delivered < want) return { ok: false, detail: `delivered ${delivered} of ${want}` };
  return { ok: true, detail: `confirmed at block ${b.execution.blockNumber}: ${delivered} delivered` };
}

/** Micro-USD already spent on agent purchases (sent or unclear), against AGENT_BUYS_MAX_USD. */
async function spentMicros(db: Db): Promise<bigint> {
  const rows = await recentAgentPurchases(db, 5000);
  return rows.filter((r) => r.status !== "failed").reduce((s, r) => s + BigInt(r.usdMicros), 0n);
}

/** One paid check. Throws PaymentUncertainError when the payment's outcome is unclear (the row stays "uncertain"). */
export async function checkReceipt(db: Db, env: Env, receipt: { id: string; bundle: unknown }): Promise<CheckResult & { paymentTx: string | null }> {
  if (!env.BUY_PAYER_PRIVATE_KEY) throw new Error("BUY_PAYER_PRIVATE_KEY is not set");
  const b = receipt.bundle as BundleLike;
  const request = { url: `${env.BUY_GATEWAY_URL.replace(/\/$/, "")}/chainstack/celo`, method: "POST" as const, body: rpcBatch(b) };
  const quote = await quoteRequest(request, TOKENS[env.BUY_PAY_TOKEN].address);
  const budget = BigInt(Math.round(env.AGENT_BUYS_MAX_USD * 1e6));
  const spent = await spentMicros(db);
  if (spent + quote.amount > budget) throw new Error(`agent purchases budget reached (${Number(spent) / 1e6} of US$ ${env.AGENT_BUYS_MAX_USD})`);

  // Claim the receipt before paying: a second bot instance, or a crash, never pays for it again.
  const id = await insertAgentPurchase(db, {
    provider: PROVIDER,
    url: request.url,
    asset: env.BUY_PAY_TOKEN,
    amount: quote.amount.toString(),
    usdMicros: quote.amount.toString(),
    status: "uncertain",
    usedFor: `outside check of receipt ${receipt.id}`,
    receiptId: receipt.id,
  });
  const payer = privateKeyToAccount(env.BUY_PAYER_PRIVATE_KEY as Hex);
  let paid;
  try {
    paid = await payRequest(request, { account: payer, quote, maxAmount: MAX_CALL, ledger: new DbLedger(db, payer.address), caps: capsFromEnv(), purpose: `buy chainstack.celo (receipt ${receipt.id})` });
  } catch (e) {
    // Only an unclear payment keeps the claim "uncertain"; anything else moved nothing.
    if (!(e instanceof PaymentUncertainError)) await db.update(agentPurchases).set({ status: "failed" }).where(eq(agentPurchases.id, id));
    throw e;
  }
  const paymentTx = paid.settlement?.transaction ?? null;
  const result = checkDelivery(b, paid.body);
  await db.update(agentPurchases).set({ status: "sent", paymentTx, used: result.ok, usedFor: `outside check of receipt ${receipt.id}: ${result.detail}` }).where(eq(agentPurchases.id, id));
  log(`[receipt-checks] ${receipt.id}: ${result.ok ? "confirmed" : `NOT confirmed (${result.detail})`}, paid ${Number(paid.amount) / 1e6} ${env.BUY_PAY_TOKEN}${paymentTx ? ` (tx ${paymentTx})` : ""}`);
  return { ...result, paymentTx };
}

export function startReceiptChecks(db: Db, env: Env): (() => void) | null {
  if (env.AGENT_BUYS !== "live") return null;
  if (!env.BUY_PAYER_PRIVATE_KEY) {
    log("[receipt-checks] AGENT_BUYS=live but BUY_PAYER_PRIVATE_KEY is missing: not running");
    return null;
  }
  let stopped: string | null = null;
  let busy = false;

  async function tick() {
    if (busy || stopped) return;
    busy = true;
    try {
      const now = Date.now();
      const left = MAX_PER_DAY - (await receiptChecksSince(db, new Date(now - 24 * 3_600_000)));
      if (left <= 0) return;
      for (const r of await receiptsWithoutCheck(db, new Date(now - LOOKBACK_MS), Math.min(PER_TICK, left))) {
        try {
          await checkReceipt(db, env, r);
        } catch (e) {
          if (e instanceof PaymentUncertainError) throw e;
          log(`[receipt-checks] ${r.id}: ${(e as Error).message}`);
          if (/budget reached/.test((e as Error).message)) return;
        }
      }
    } catch (e) {
      stopped = (e as Error).message;
      log(`[receipt-checks] STOPPED (${stopped}); check the buy payer's transfers, then restart`);
    } finally {
      busy = false;
    }
  }

  log(`[receipt-checks] runner on: ${PROVIDER}, up to ${MAX_PER_DAY} a day, budget US$ ${env.AGENT_BUYS_MAX_USD} shared with agent purchases`);
  const first = setTimeout(() => void tick(), STARTUP_DELAY_MS);
  const timer = setInterval(() => void tick(), CHECK_MS);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
