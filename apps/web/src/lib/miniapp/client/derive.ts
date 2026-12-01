/**
 * Display derivations from /balances (+ /rates as a fallback): what one unit of each currency is
 * worth in micro-USD, totals in the display currency, and per-token autonomy limits from USD presets.
 */
import type { Sym } from "../contract";
import { CELO_FEE_RESERVE, DOLLAR_FEE_RESERVE } from "../contract";
import type { Balances, Rates } from "./api";
import { CUR_OF, DECIMALS, type Cur } from "./format";

/** micro-USD per 1 whole unit of each currency, when known. */
export type Prices = Partial<Record<Cur, bigint>>;

const MICRO = 1_000_000n;

/**
 * Market prices first: the rate Arbolito trades at, not Argentina's official rate. Taking the first
 * USD/ARS reference picked "official", which dolarapi had not updated since 2026-11-05, so "today's
 * dollar" sat at ARS 1,570 and R$ 5.58 for days while the market was ~1,651 and ~5.32.
 */
const MARKET_FIRST = ["uniswap_mid", "textile_mid", "crypto", "mep", "interbank"];

function refRate(rates: Rates | null | undefined, pair: string): number | null {
  const rank = (name: string) => (MARKET_FIRST.includes(name) ? MARKET_FIRST.indexOf(name) : MARKET_FIRST.length);
  const r = (rates?.references ?? [])
    .filter((x) => x.pair.toUpperCase() === pair && Number.isFinite(Number(x.rate)) && Number(x.rate) > 0)
    .sort((a, b) => rank(a.name) - rank(b.name))[0];
  return r ? Number(r.rate) : null;
}

/**
 * A holding must be worth at least this (micro-USD, = US$ 0.01) to price its currency. The server
 * rounds each value to whole micro-dollars, so dust can't: 0.0001 wBRL "worth" 1 micro priced the
 * real at R$ 112 per dollar on the founder's home screen (2026-10-28). Below it, the references price it.
 */
export const MIN_PRICING_MICROS = 10_000n;

export function pricesFrom(balances: Balances | null | undefined, rates?: Rates | null): Prices {
  const p: Prices = { USD: MICRO };
  for (const b of balances?.balances ?? []) {
    const cur = CUR_OF[b.sym];
    if (cur === "USD" || p[cur]) continue;
    const amt = BigInt(b.amount);
    const usd = BigInt(balances?.usdMicros[b.sym] ?? "0");
    if (amt > 0n && usd >= MIN_PRICING_MICROS) p[cur] = (usd * 10n ** BigInt(b.decimals)) / amt;
  }
  const usdArs = refRate(rates, "USD/ARS");
  if (!p.ARS && usdArs) p.ARS = BigInt(Math.round(1e6 / usdArs));
  const usdBrl = refRate(rates, "USD/BRL");
  if (!p.BRL && usdBrl) p.BRL = BigInt(Math.round(1e6 / usdBrl));
  const brlArs = refRate(rates, "BRL/ARS");
  // Both legs official: the official real against the market peso was 10% off (2026-11-23).
  const officialArs = Number(rates?.references.find((r) => r.name === "official" && r.pair.toUpperCase() === "USD/ARS")?.rate);
  if (!p.BRL && brlArs && (officialArs > 0 || p.ARS)) p.BRL = BigInt(Math.round((officialArs > 0 ? 1e6 / officialArs : Number(p.ARS)) * brlArs));
  for (const cur of ["COP", "MXN", "NGN"] as const) {
    const usdX = refRate(rates, `USD/${cur}`);
    if (!p[cur] && usdX) p[cur] = BigInt(Math.round(1e6 / usdX));
  }
  return p;
}

/** Converts micro-USD to an 18-decimal amount of `cur`; null when the price is unknown. */
export function usdToCur(usdMicros: bigint, cur: Cur, prices: Prices): bigint | null {
  const per = prices[cur];
  if (!per || per <= 0n) return null;
  return (usdMicros * 10n ** 18n) / per;
}

/** Total balance in the display currency (18 decimals), or null if it can't be priced. */
export function totalIn(balances: Balances, cur: Cur, prices: Prices): bigint | null {
  let micros = 0n;
  for (const b of balances.balances) micros += BigInt(balances.usdMicros[b.sym] ?? "0");
  return usdToCur(micros, cur, prices);
}

/** Per-currency balances (summing the dollar stables), atomic in each token's decimals normalised to 18. */
export function byCurrency(balances: Balances | null | undefined): Record<Cur, { amount18: bigint; usdMicros: bigint }> {
  const out: Record<Cur, { amount18: bigint; usdMicros: bigint }> = {
    ARS: { amount18: 0n, usdMicros: 0n },
    BRL: { amount18: 0n, usdMicros: 0n },
    COP: { amount18: 0n, usdMicros: 0n },
    MXN: { amount18: 0n, usdMicros: 0n },
    NGN: { amount18: 0n, usdMicros: 0n },
    USD: { amount18: 0n, usdMicros: 0n },
  };
  for (const b of balances?.balances ?? []) {
    const c = CUR_OF[b.sym];
    out[c].amount18 += BigInt(b.amount) * 10n ** BigInt(18 - b.decimals);
    out[c].usdMicros += BigInt(balances?.usdMicros[b.sym] ?? "0");
  }
  return out;
}

/** Atomic balance of a token (0 if absent). */
export function balanceOf(balances: Balances | null | undefined, sym: Sym): bigint {
  const b = balances?.balances.find((x) => x.sym === sym);
  return b ? BigInt(b.amount) : 0n;
}

/** Dollar gas is debited before the swap; spending the displayed balance can make it revert. */
export function spendableBalance(balances: Balances | null | undefined, sym: Sym, gas: "dollar" | "celo" = "dollar"): bigint {
  const have = balanceOf(balances, sym);
  // A wallet outside MiniPay pays fees in CELO: its dollars can all be spent.
  if (CUR_OF[sym] !== "USD" || gas === "celo") return have;
  return have > DOLLAR_FEE_RESERVE ? have - DOLLAR_FEE_RESERVE : 0n;
}

/** Null while balances are unknown; old cached balances can still price the three dollar tokens. */
export function hasNetworkFees(balances: Balances | null | undefined, gas: "dollar" | "celo" = "dollar"): boolean | null {
  if (!balances) return null;
  if (gas === "celo") return balances.celoWei === undefined ? null : BigInt(balances.celoWei) >= CELO_FEE_RESERVE;
  if (balances.networkFeeMicros !== undefined) return BigInt(balances.networkFeeMicros) >= DOLLAR_FEE_RESERVE;
  return (["USDT", "USDC", "USAT"] as const).some((s) => balanceOf(balances, s) >= DOLLAR_FEE_RESERVE);
}

/**
 * Autonomy limits for ArbolitoGuard v2 from a USD preset: the three dollars at face value, and
 * wARS/wBRL converted at the current price (omitted when no price is known).
 */
export function limitsFromUsd(perTxUsd: number, perDayUsd: number, prices: Prices): { sym: Sym; perTx: string; perDay: string }[] {
  const out: { sym: Sym; perTx: string; perDay: string }[] = [];
  const usd = (n: number) => BigInt(Math.round(n * 1e6));
  for (const sym of ["USDT", "USDC", "USAT"] as const) out.push({ sym, perTx: usd(perTxUsd).toString(), perDay: usd(perDayUsd).toString() });
  for (const sym of ["wARS", "wBRL"] as const) {
    const per = prices[CUR_OF[sym]];
    if (!per) continue;
    const toAtomic = (n: number) => ((usd(n) * 10n ** BigInt(DECIMALS[sym])) / per).toString();
    out.push({ sym, perTx: toAtomic(perTxUsd), perDay: toAtomic(perDayUsd) });
  }
  return out;
}
