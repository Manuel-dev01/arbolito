/**
 * Runs users' standing rules from the bot process (long-lived, already holds the database and
 * Telegram). Enabled with RULES_RUNNER=live plus the operator key, the guard address and the
 * attribution code. Linked users get a Telegram message after every run.
 */
import { eq } from "drizzle-orm";
import type { Api } from "grammy";
import type { Address, Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Env } from "@arbolito/config";
import { PAY_GUARD_BUY, log, makePublicClient, makeWalletClient, readPayGuard, readPayGuardIsRecipient, type PayGuardBuy } from "@arbolito/chain";
import { DbLedger, activeGuardianRules, activeSplitRules, claimRun, dueSendRules, finishRun, isPaused, setCursor, setNextRun, stopRule, users, type Db } from "@arbolito/db";
import type { GuardianSignal, GuardianSym, SendParams } from "@arbolito/rules";
import { RulesRunner, type RunnerStore, type TextileSend } from "@arbolito/rules/runner";
import { permissionRules } from "@arbolito/db";
import { payOne, type AgentPayDeps } from "./agent-payouts";
import type { MiniAppClient } from "./api";
import type { Lang } from "./i18n";
import { withOperator } from "./operator-lock";
import { agentPayDeps } from "./payroll";
import { getServices } from "./services";

/**
 * Every 15 minutes. Nothing here needs faster: sends are monthly, a payday split reacts to an
 * incoming payment, the guardian acts at most once a day each way. A tick reads the database,
 * and ticking every minute kept it awake around the clock (Neon's free quota ran out on 2026-11-22).
 */
const TICK_MS = 15 * 60_000;

function dbStore(db: Db): RunnerStore {
  return {
    permissionRules: () => permissionRules(db),
    dueSendRules: (now) => dueSendRules(db, now),
    activeSplitRules: () => activeSplitRules(db),
    activeGuardianRules: () => activeGuardianRules(db),
    claimRun: (ruleId, trigger, amountIn) => claimRun(db, ruleId, trigger, amountIn),
    finishRun: (id, r) => finishRun(db, id, r),
    setNextRun: (id, at) => setNextRun(db, id, at),
    setCursor: (id, block) => setCursor(db, id, block),
    stopRule: (id, reason) => stopRule(db, id, reason),
    isPaused: (account) => isPaused(db, account),
  };
}

const DESK_PAIR: Record<GuardianSym, string> = { wARS: "wars-usdt", wBRL: "wbrl-usdt" };

interface FeedCorridor {
  pair: string;
  dynamic?: { carry?: { bpsPerDay: number; source: "measured" | "prior" } };
  decisions: { action: string; fiatPerUsd?: number; at: string }[];
}

/**
 * The guardian's signal from Arbolito Desk's public feed: fair price, measured carry (a robust
 * one-week trend) and whether the breaker is holding the currency. Null when the feed is down or
 * stale (over 10 minutes), so the guardian holds rather than acting on old prices.
 */
export function deskSignal(feedUrl: string): (sym: GuardianSym) => Promise<GuardianSignal | null> {
  return async (sym) => {
    try {
      const res = await fetch(`${feedUrl.replace(/\/$/, "")}/state`, { signal: AbortSignal.timeout(8_000) });
      if (!res.ok) return null;
      const state = (await res.json()) as { corridors?: FeedCorridor[] };
      const c = state.corridors?.find((x) => x.pair === DESK_PAIR[sym]);
      const last = c?.decisions.at(-1);
      if (!c || !last || Date.now() - Date.parse(last.at) > 10 * 60_000) return null;
      const fair = c.decisions.findLast((d) => d.action === "publish" && d.fiatPerUsd)?.fiatPerUsd;
      const carry = c.dynamic?.carry;
      if (!fair || !carry) return null;
      return { fiatPerUsd: fair, carryBpsPerDay: carry.bpsPerDay, carrySource: carry.source, holding: last.action !== "publish" };
    } catch {
      return null;
    }
  };
}

const eqAddr = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * A monthly send through Textile FX: only when the payer set up "pay for me" (ArbolitoPayGuard) with
 * this contact as a payee, a minimum rate for the currency, and Arbolito's operator still allowed.
 * Anything else, or a payment that didn't happen, falls back to the Uniswap path, which pays once:
 * a Textile payment either filled (paid), or its staged dollars went back to the payer.
 */
export function textileSender(d: AgentPayDeps, chain: Pick<ReturnType<typeof makePublicClient>, "readContract">, operator: Address) {
  return async (account: Address, p: SendParams, lang: Lang): Promise<TextileSend> => {
    const sym = PAY_GUARD_BUY.find((x) => x === p.receive) as PayGuardBuy | undefined;
    if (!sym) return { status: "fallback", why: `Textile isn't set up for ${p.receive} payouts` };
    const micros = BigInt(p.amountUsdt);
    // The payee format takes whole cents from US$ 1, Textile's smallest order.
    if (micros < 1_000_000n || micros % 10_000n !== 0n) return { status: "fallback", why: "the amount isn't whole cents from US$ 1" };
    const st = await readPayGuard(chain as never, d.guard, account);
    if (!st.configured) return { status: "fallback", why: "“pay for me” isn't set up" };
    if (st.paused) return { status: "fallback", why: "“pay for me” is paused" };
    if (!st.operatorActive || !eqAddr(st.operator, operator)) return { status: "fallback", why: "the “pay for me” permission expired" };
    if (!st.floors[sym]) return { status: "fallback", why: `no minimum rate for ${sym}` };
    if (!(await readPayGuardIsRecipient(chain as never, d.guard, account, p.contact as Address))) return { status: "fallback", why: "the contact isn't a “pay for me” payee" };
    const usd = `${micros / 1_000_000n}.${(micros % 1_000_000n).toString().padStart(6, "0").slice(0, 2)}`;
    const r = await payOne(d, account, { address: p.contact, to: sym, usd }, null, lang);
    if (r.status === "paid") return { status: "paid", amountIn: r.amountIn, amountOut: r.amountOut, hash: r.hash, receiptUrl: r.receiptUrl };
    if (r.status === "unknown") return { status: "unknown", hash: r.hash };
    return { status: "fallback", why: r.why };
  };
}

/** The receipt of a guard swap, from the web backend; a few tries while the node catches up. */
export function receiptRecorder(miniapp: Pick<MiniAppClient, "agentRuleReceipt">, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
  return async (r: { account: Address; swapTx: Hex; deliveryTx?: Hex }): Promise<string | null> => {
    for (let i = 1; i <= 3; i++) {
      try {
        return (await miniapp.agentRuleReceipt(r)).url;
      } catch (e) {
        log(`[rules] receipt for ${r.swapTx} (try ${i}): ${(e as Error).message}`);
        if (i < 3) await sleep(i * 5_000);
      }
    }
    return null;
  };
}

/** Starts the runner when configured; returns a stop function (or null when it's off). */
export function startRulesRunner(db: Db, api: Api, env: Env): (() => void) | null {
  if (env.RULES_RUNNER !== "live") return null;
  if (!env.ARBOLITO_OPERATOR_PRIVATE_KEY || !env.GUARD_ADDRESS || !env.ATTRIBUTION_CODE) {
    log("[rules] RULES_RUNNER=live but the operator key, GUARD_ADDRESS or ATTRIBUTION_CODE is missing: not running");
    return null;
  }
  const operator = privateKeyToAccount(env.ARBOLITO_OPERATOR_PRIVATE_KEY as Hex);
  const s = getServices();
  const pay = agentPayDeps(s);
  const runner = new RulesRunner({
    store: dbStore(db),
    publicClient: makePublicClient(),
    operator,
    walletClient: makeWalletClient(operator),
    guard: env.GUARD_ADDRESS as Address,
    mode: "live",
    ledger: new DbLedger(db, operator.address),
    log,
    guardianSignal: deskSignal(env.DESK_FEED_PUBLIC_URL),
    gasFallback: { minCelo: 100_000_000_000_000_000n, feeCurrency: "USDT" },
    exclusive: withOperator,
    recordReceipt: receiptRecorder(s.miniapp),
    ...(pay ? { textileSend: textileSender(pay, s.chain, operator.address) } : {}),
    async notify(account, text) {
      const [u] = await db.select({ telegramId: users.telegramId }).from(users).where(eq(users.walletAddress, account.toLowerCase())).limit(1);
      if (u?.telegramId) await api.sendMessage(Number(u.telegramId), text, { link_preview_options: { is_disabled: true } });
    },
  });
  log(`[rules] runner on: operator ${operator.address}, guard ${env.GUARD_ADDRESS}, every ${TICK_MS / 1000}s; monthly sends ${pay ? "try Textile FX first" : "use Uniswap"}`);
  void runner.tick();
  const timer = setInterval(() => void runner.tick(), TICK_MS);
  return () => clearInterval(timer);
}
