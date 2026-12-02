import { encodeFunctionData, type Address, type Hex } from "viem";
import { describe, expect, it, vi } from "vitest";
import { TOKENS } from "@arbolito/config";
import { payGuardAbi } from "@arbolito/chain";
import type { PayrollParams } from "@arbolito/rules";
import { MiniAppApiError } from "../src/api";
import { payOne, type AgentPayDeps, type Sent } from "../src/agent-payouts";
import { paidText, runPayday, type PayrollDeps } from "../src/payroll";

const ACCOUNT = "0x00000000000000000000000000000000000000a1" as Address;
const A = "0x1111111111111111111111111111111111111111" as Address;
const B = "0x2222222222222222222222222222222222222222" as Address;
const GUARD = "0x00000000000000000000000000000000000a6e01" as Address;
const Q = "5d7c4f1e-0000-4000-8000-000000000001";
const hash = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;

const fillData = (o: { account?: Address; recipient?: Address; amountIn?: bigint } = {}) =>
  encodeFunctionData({
    abi: payGuardAbi,
    functionName: "fill",
    args: [{ account: o.account ?? ACCOUNT, sellToken: TOKENS.USDT.address as Address, amountIn: o.amountIn ?? 10_000_000n, buyToken: TOKENS.cNGN.address as Address, minOut: 14_500_000_000n, recipient: o.recipient ?? A, swapData: "0x0d7a16c3" }],
  });

/** A guard that stages and fills; `sends` records each operator transaction by purpose. */
function rig(o: { venues?: ("textile" | "uniswap")[]; out?: bigint; prepare?: () => Promise<unknown>; fill?: Sent; data?: Hex; max?: bigint } = {}) {
  let staged = 0n;
  const sends: string[] = [];
  const d: AgentPayDeps = {
    guard: GUARD,
    quote: vi.fn(async () => ({ quoteId: Q, amountIn: "10000000", expectedOut: String(o.out ?? 14_500_000_000n), venues: o.venues ?? ["textile"] })) as never,
    prepare: vi.fn(o.prepare ?? (async () => ({ quoteId: Q, call: { to: GUARD, data: o.data ?? fillData() }, buyAmount: "14500000000", takerPays: "10000000", expiresAt: "" }))) as never,
    submit: vi.fn(async () => ({ receiptId: "r", status: "verified", url: "https://arbolito.example/r/1" })) as never,
    proof: async () => ({ nonce: hash(1), issuedAt: 1, signature: hash(2) }),
    async send(_data, purpose, usd) {
      sends.push(purpose);
      if (purpose === "payguard stage") staged += usd;
      if (purpose === "payguard unstage") staged = 0n;
      if (purpose === "payguard fill") {
        const r = o.fill ?? { ok: true, hash: hash(9) };
        if (r.ok) staged = 0n;
        return r;
      }
      return { ok: true, hash: hash(sends.length) };
    },
    staged: async () => staged,
    stageData: () => "0x01",
    unstageData: () => "0x02",
    maxUsdMicros: o.max ?? 25_000_000n,
    sleep: async () => {},
    log: () => {},
  };
  return { d, sends };
}

const payee = { address: A, to: "cNGN" as const, usd: "10" };
const priced = { to: "cNGN" as const, amountIn: 10_000_000n, amountOut: 14_500_000_000n };

describe("the agent pays a payday through ArbolitoPayGuard", () => {
  it("stages, fills through Textile and returns the receipt; nothing left staged", async () => {
    const r = rig();
    const out = await payOne(r.d, ACCOUNT, payee, priced, "en");
    expect(out).toEqual({ status: "paid", receiptUrl: "https://arbolito.example/r/1", amountIn: 10_000_000n, amountOut: 14_500_000_000n, hash: hash(9) });
    expect(r.sends).toEqual(["payguard stage", "payguard fill"]);
    expect(r.d.quote).toHaveBeenCalledWith(expect.objectContaining({ recipient: A, account: ACCOUNT, amount: "10" }));
  });

  it("holds a payment whose price moved since the payday was checked, before staging", async () => {
    const r = rig({ out: 14_000_000_000n });
    expect((await payOne(r.d, ACCOUNT, payee, priced, "en")).status).toBe("held");
    expect(r.sends).toEqual([]);
  });

  it("leaves a payment that isn't on Textile to the payer", async () => {
    const r = rig({ venues: ["uniswap"] });
    expect((await payOne(r.d, ACCOUNT, payee, priced, "en")).status).toBe("skipped");
    expect(r.sends).toEqual([]);
  });

  it("keeps to its own per-payment cap", async () => {
    const r = rig({ max: 5_000_000n });
    expect(await payOne(r.d, ACCOUNT, payee, priced, "en")).toMatchObject({ status: "skipped", why: expect.stringContaining("US$ 5") });
    expect(r.sends).toEqual([]);
  });

  it("gives the dollars back when Textile has no quote", async () => {
    const r = rig({ prepare: async () => { throw new MiniAppApiError("no_route", 422, "No maker can fill this size right now."); } });
    expect(await payOne(r.d, ACCOUNT, payee, priced, "en")).toMatchObject({ status: "failed" });
    expect(r.sends).toEqual(["payguard stage", "payguard unstage"]);
  });

  it.each([
    ["another payee", { recipient: B }],
    ["another account", { account: B }],
    ["more than staged", { amountIn: 11_000_000n }],
  ] as const)("never sends a prepared fill that pays %s", async (_l, over) => {
    const r = rig({ data: fillData(over) });
    expect((await payOne(r.d, ACCOUNT, payee, priced, "en")).status).toBe("failed");
    expect(r.sends).toEqual(["payguard stage", "payguard unstage"]);
  });

  it("reports an unconfirmed fill as unknown and still returns what's staged", async () => {
    const r = rig({ fill: { ok: false, outcome: "unconfirmed", hash: hash(7), error: "timeout" } });
    expect(await payOne(r.d, ACCOUNT, payee, priced, "en")).toEqual({ status: "unknown", hash: hash(7) });
    expect(r.sends).toEqual(["payguard stage", "payguard fill", "payguard unstage"]);
  });
});

describe("a “pay for me” payday", () => {
  const params: PayrollParams = { payees: [payee, { address: B, to: "cNGN", usd: "5" }], every: { unit: "week", weekday: 5 }, hourUtc: 8, tolerancePct: 3, rates: { cNGN: "1450.000000" }, autopay: true };
  const rule = { id: "r1", account: ACCOUNT, params: params as unknown, lang: "en", nextRunAt: new Date("2026-11-27T08:00:00Z"), confirmedAt: new Date("2026-11-20T10:00:00Z") };

  function deps(pay: PayrollDeps["pay"]) {
    const log: string[] = [];
    const said: string[] = [];
    const d: PayrollDeps = {
      claim: async () => ({ id: "run1" }),
      setNext: async () => {},
      finish: async (_id, r) => void log.push(`finish ${r.status}`),
      stop: async () => {},
      pastPayments: async () => [],
      quote: (async (q: { amount?: string }) => ({ amountIn: String(Number(q.amount) * 1e6), expectedOut: String(Number(q.amount) * 1450 * 1e6) })) as never,
      usdtBalance: async () => 100_000_000n,
      tell: async (_a, text) => (said.push(text), true),
      now: () => Date.parse("2026-11-27T08:07:00Z"),
      sleep: async () => {},
      pay,
    };
    return { d, log, said };
  }

  it("is paid by the agent and closed when everyone was paid", async () => {
    const r = deps(async () => [
      { status: "paid", receiptUrl: "https://a/r/1", amountIn: 1n, amountOut: 1n, hash: hash(7) },
      { status: "paid", receiptUrl: "https://a/r/2", amountIn: 1n, amountOut: 1n, hash: hash(7) },
    ]);
    expect(await runPayday(r.d, rule)).toBe("paid");
    expect(r.log).toEqual(["finish ready", "finish done"]);
    expect(r.said[0]).toContain("Arbolito paid 2 of 2 through Textile FX");
    expect(r.said[0]).toContain("https://a/r/2");
  });

  it("stays open on the app's home for whoever wasn't paid", async () => {
    const r = deps(async () => [{ status: "paid", receiptUrl: "https://a/r/1", amountIn: 1n, amountOut: 1n, hash: hash(7) }, { status: "held", why: "the price moved since the payday was checked" }]);
    expect(await runPayday(r.d, rule)).toBe("ready");
    expect(r.log).toEqual(["finish ready"]);
    expect(r.said[0]).toContain("Not paid: 1 (the price moved");
  });

  it("without “pay for me”, only announces", async () => {
    const pay = vi.fn();
    const r = deps(pay);
    expect(await runPayday(r.d, { ...rule, params: { ...params, autopay: undefined } })).toBe("ready");
    expect(pay).not.toHaveBeenCalled();
  });

  it("writes the result in each language", () => {
    for (const lang of ["es", "pt", "en"] as const) expect(paidText(lang, params, [{ status: "unknown", hash: hash(1) }, { status: "paid", receiptUrl: null, amountIn: 1n, amountOut: 1n, hash: hash(7) }])).toMatch(/1/);
  });
});
