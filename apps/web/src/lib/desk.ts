/**
 * Arbolito Desk data for /desk (server only): fills and inventory snapshots from Postgres
 * (written by apps/desk's ledger) plus the live feed's /state. Records are plain JSON (no bigint)
 * so they can sit in Next's data cache.
 */
import { asc, count, desc, gte } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { loadEnv } from "@arbolito/config";
import { deskFills, deskRfqs, deskSnapshots } from "@arbolito/db";
import { webDb } from "./data";

/**
 * What the founder funded the desk with, micro-USD: three deposits of 40 USDT from 0x7769…a734
 * (blocks 80170952, 80313359 and 80404036; checked onchain 2026-10-20), plus 40 USDT from ops on
 * 2026-10-26 and 50 USDT from 0x7769…a734 on 2026-12-16 (block 85534514). Gas CELO from ops
 * excluded. Update with every deposit.
 */
export const DESK_CAPITAL_MICROS = 210_000_000n;

/**
 * What the founder has taken back out, micro-USD at the desk's fair prices when it left: on
 * 2026-12-15, 101.150253 USDT, 14.984047 USA₮, 18,456.795 wARS, 118.124 wBRL and 28,336.2 wCOP
 * (blocks 85466959 to 85466967). Without it a withdrawal would read as a trading loss. Update with
 * every withdrawal.
 */
export const DESK_WITHDRAWN_MICROS = 155_220_000n;

/**
 * When the desk's quoting was switched off on purpose. The feed keeps publishing prices then, and
 * its snapshots still say "quoting", so those hours are counted as not quoting here. Set `to` when
 * quoting is switched back on.
 */
export const DESK_OFF: readonly { from: string; to?: string }[] = [{ from: "2026-12-15T20:27:37Z", to: "2026-12-16T15:41:34Z" }];

const switchedOff = (at: number) => DESK_OFF.some((w) => at >= Date.parse(w.from) && (!w.to || at < Date.parse(w.to)));

/** Pure: what trading made or lost: what the desk holds plus what was taken out, less what was put in. */
export const deskResult = (navMicros: bigint): bigint => navMicros + DESK_WITHDRAWN_MICROS - DESK_CAPITAL_MICROS;

const DAY = 86_400_000;

/** Share of snapshots (every ~15 min since 2026-11-22, ~5 min before) in which each corridor was quoting, over the last day and week. */
export type Uptime = Record<string, { day: number | null; week: number | null }>;

/** Pure: uptime per pair from snapshots' `quoting` maps (rows without one are skipped). */
export function uptimeFrom(rows: { at: Date; quoting: unknown }[], now: number): Uptime {
  const acc: Record<string, { d: [number, number]; w: [number, number] }> = {};
  for (const r of rows) {
    const q = r.quoting as Record<string, boolean> | null;
    if (!q) continue;
    const age = now - r.at.getTime();
    if (age > 7 * DAY) continue;
    for (const [pair, live] of Object.entries(q)) {
      const a = (acc[pair] ??= { d: [0, 0], w: [0, 0] });
      a.w[1]++;
      const on = live && !switchedOff(r.at.getTime());
      if (on) a.w[0]++;
      if (age <= DAY) {
        a.d[1]++;
        if (on) a.d[0]++;
      }
    }
  }
  const out: Uptime = {};
  for (const [pair, a] of Object.entries(acc)) out[pair] = { day: a.d[1] ? a.d[0] / a.d[1] : null, week: a.w[1] ? a.w[0] / a.w[1] : null };
  return out;
}

export interface DeskFillRecord {
  txHash: string;
  at: string;
  pair: string;
  side: "buy" | "sell";
  softAmount: string;
  usdtAmount: string;
  price: number;
  fairPrice: number | null;
  edgeBps: number | null;
}

export interface DeskSnapshotRecord {
  at: string;
  usdt: string;
  wars: string;
  wbrl: string;
  usdc: string | null;
  usat: string | null;
  /** Fair USDT per soft unit by pair (newer rows); older rows only have fairWars/fairWbrl. */
  fairs: Record<string, number>;
  /** Every token balance by symbol (newer rows). */
  balances: Record<string, string>;
  fairWars: number | null;
  fairWbrl: number | null;
  navMicros: string | null;
}

export interface FeedCorridor {
  pair: string;
  params: { live?: boolean; buyOffsetBps: number; sellOffsetBps: number };
  /** What adapts to the market (apps/desk/src/dynamic.ts); absent on an older feed. */
  dynamic?: { carryActedOn: number | null; targetShare: number; capScale: number; buyCapUsd: number };
  served: { price: number; timestamp: number } | null;
  decisions: { action: "publish" | "hold"; reason?: string; fiatPerUsd?: number; skewBps?: number; used: string[]; at: string }[];
}

export interface FeedState {
  lastTickAt: string | null;
  corridors: FeedCorridor[];
  /** Stitch, which signs the desk's quotes. Absent while quoting is switched off; the feed still prices. */
  stitch?: { running?: boolean };
}

/** Is the desk answering quote requests, or only publishing prices? */
export const deskQuoting = (feed: FeedState | null): boolean => !!feed?.stitch && feed.stitch.running !== false;

export interface DeskStats {
  fills: number;
  /** USDT volume, micro-USD. */
  volumeMicros: string;
  /** Σ edge × notional over fills with a recorded fair price, micro-USD (signed). */
  spreadMicros: string;
}

export interface DeskView {
  db: boolean;
  uptime: Uptime;
  /** RFQs our quote won, as Stitch logged them (since 2026-10-20). */
  rfqsWon: number;
  fills: DeskFillRecord[];
  latest: DeskSnapshotRecord | null;
  stats: DeskStats;
  feed: FeedState | null;
}

const snap = (r: typeof deskSnapshots.$inferSelect): DeskSnapshotRecord => ({
  at: r.at.toISOString(),
  usdt: r.usdt,
  wars: r.wars,
  wbrl: r.wbrl,
  usdc: r.usdc,
  usat: r.usat,
  fairs: (r.fairs as Record<string, number> | null) ?? {},
  balances: (r.balances as Record<string, string> | null) ?? {},
  fairWars: r.fairWars === null ? null : Number(r.fairWars),
  fairWbrl: r.fairWbrl === null ? null : Number(r.fairWbrl),
  navMicros: r.navMicros,
});

/** Pure: stats from the full fill list. */
export function deskStats(fills: DeskFillRecord[]): DeskStats {
  let volume = 0n;
  let spread = 0;
  for (const f of fills) {
    volume += BigInt(f.usdtAmount);
    if (f.edgeBps !== null) spread += (Number(f.usdtAmount) * f.edgeBps) / 10_000;
  }
  return { fills: fills.length, volumeMicros: volume.toString(), spreadMicros: Math.round(spread).toString() };
}

const EMPTY: Omit<DeskView, "feed"> = { db: false, fills: [], latest: null, stats: deskStats([]), uptime: {}, rfqsWon: 0 };

const loadDb = unstable_cache(
  async (): Promise<Omit<DeskView, "feed">> => {
    const db = webDb();
    if (!db) return EMPTY;
    const now = Date.now();
    const [rows, [latest], recent, [won]] = await Promise.all([
      db.select().from(deskFills).orderBy(asc(deskFills.at)),
      db.select().from(deskSnapshots).orderBy(desc(deskSnapshots.at)).limit(1),
      db.select({ at: deskSnapshots.at, quoting: deskSnapshots.quoting }).from(deskSnapshots).where(gte(deskSnapshots.at, new Date(now - 7 * DAY))),
      db.select({ n: count() }).from(deskRfqs),
    ]);
    const fills: DeskFillRecord[] = rows.map((r) => ({
      txHash: r.txHash,
      at: r.at.toISOString(),
      pair: r.pair,
      side: r.side === "buy" ? "buy" : "sell",
      softAmount: r.softAmount,
      usdtAmount: r.usdtAmount,
      price: Number(r.price),
      fairPrice: r.fairPrice === null ? null : Number(r.fairPrice),
      edgeBps: r.edgeBps === null ? null : Number(r.edgeBps),
    }));
    return { db: true, fills: fills.reverse(), latest: latest ? snap(latest) : null, stats: deskStats(fills), uptime: uptimeFrom(recent, now), rfqsWon: won?.n ?? 0 };
  },
  ["desk-db-v3"],
  { revalidate: 30 },
);

/** The desk feed's /state. `fresh` skips Next's data cache, which may serve a stale copy first. */
async function loadFeed(fresh = false): Promise<FeedState | null> {
  try {
    const url = `${loadEnv().DESK_FEED_PUBLIC_URL.replace(/\/$/, "")}/state`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4_000), ...(fresh ? { cache: "no-store" as const } : { next: { revalidate: 15 } }) });
    if (!res.ok) return null;
    return (await res.json()) as FeedState;
  } catch {
    return null;
  }
}

const FIAT_PAIRS = { "wars-usdt": "wARS", "wbrl-usdt": "wBRL", "wcop-usdt": "wCOP", "wmxn-usdt": "wMXN" } as const;

/** Local currency per US$ from the desk's newest published price per corridor (null if the feed is down). */
export async function loadFiatRates(): Promise<Partial<Record<(typeof FIAT_PAIRS)[keyof typeof FIAT_PAIRS], number>> | null> {
  const feed = await loadFeed(true);
  if (!feed) return null;
  const out: Partial<Record<(typeof FIAT_PAIRS)[keyof typeof FIAT_PAIRS], number>> = {};
  for (const c of feed.corridors) {
    const sym = FIAT_PAIRS[c.pair as keyof typeof FIAT_PAIRS];
    const rate = sym ? c.decisions.findLast((d) => d.action === "publish" && d.fiatPerUsd)?.fiatPerUsd : undefined;
    if (sym && rate) out[sym] = rate;
  }
  return out;
}

/** Fills and snapshots only (no feed call), for pages that must not wait on the feed. */
export async function loadDeskData(): Promise<Omit<DeskView, "feed">> {
  return loadDb().catch(() => EMPTY);
}

export async function loadDesk(): Promise<DeskView> {
  const [data, feed] = await Promise.all([loadDb().catch(() => EMPTY), loadFeed()]);
  return { ...data, feed };
}
