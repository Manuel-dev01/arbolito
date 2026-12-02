import type { Address, Hex } from "viem";
import { describe, expect, it, vi } from "vitest";
import { TOKENS } from "@arbolito/config";
import type { AgentPayDeps } from "../src/agent-payouts";
import { withOperator } from "../src/operator-lock";
import { receiptRecorder, textileSender } from "../src/rules";

const ACCOUNT = "0x00000000000000000000000000000000000000a1" as Address;
const CONTACT = "0x00000000000000000000000000000000000000c1" as Address;
const GUARD = "0x00000000000000000000000000000000000a6e01" as Address;
const OP = "0x00000000000000000000000000000000000a6e02" as Address;
const Q = "5d7c4f1e-0000-4000-8000-000000000001";
const hash = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;
const WARS = TOKENS.wARS.address.toLowerCase();

/** ArbolitoPayGuard's reads for the payer: set up, operator OP, a wARS floor, CONTACT allowed. */
function chain(o: { configured?: boolean; paused?: boolean; operator?: Address; active?: boolean; floor?: boolean; recipient?: boolean } = {}) {
  const reads: Record<string, (args: readonly unknown[]) => unknown> = {
    settings: () => [o.configured ?? true, o.paused ?? false],
    operatorOf: () => [o.operator ?? OP, 9_999_999_999n, o.active ?? true],
    limits: () => [5_000_000n, 10_000_000n],
    spentToday: () => 0n,
    staged: () => 0n,
    allowance: () => 50_000_000n,
    floorOf: (a) => ((a[2] as string).toLowerCase() === WARS && (o.floor ?? true) ? [1_000_000n, 1500n * 10n ** 18n] : [0n, 0n]),
    isRecipient: (a) => (o.recipient ?? true) && (a[1] as string).toLowerCase() === CONTACT,
  };
  return { readContract: vi.fn(async (p: { functionName: string; args: readonly unknown[] }) => reads[p.functionName]!(p.args)) };
}

/** payOne's dependencies: Textile quotes and fills; `sends` records each operator transaction. */
function deps(o: { venues?: string[]; fill?: { ok: boolean } } = {}) {
  const sends: string[] = [];
  let staged = 0n;
  const d = {
    guard: GUARD,
    quote: vi.fn(async () => ({ quoteId: Q, amountIn: "3000000", expectedOut: String(5_200n * 10n ** 18n), venues: o.venues ?? ["textile"] })),
    prepare: vi.fn(async () => {
      const { encodeFunctionData } = await import("viem");
      const { payGuardAbi } = await import("@arbolito/chain");
      const data = encodeFunctionData({ abi: payGuardAbi, functionName: "fill", args: [{ account: ACCOUNT, sellToken: TOKENS.USDT.address as Address, amountIn: 3_000_000n, buyToken: TOKENS.wARS.address as Address, minOut: 5_200n * 10n ** 18n, recipient: CONTACT, swapData: "0x0d7a16c3" }] });
      return { quoteId: Q, call: { to: GUARD, data }, buyAmount: String(5_200n * 10n ** 18n), takerPays: "3000000", expiresAt: "" };
    }),
    submit: vi.fn(async () => ({ receiptId: "r", status: "verified", url: "https://arbolito.example/r/1" })),
    proof: async () => ({ nonce: hash(1), issuedAt: 1, signature: hash(2) }),
    async send(_data: Hex, purpose: string, usd: bigint) {
      sends.push(purpose);
      if (purpose === "payguard stage") staged += usd;
      if (purpose === "payguard fill") {
        if (o.fill && !o.fill.ok) return { ok: false, outcome: "reverted", hash: hash(8), error: "reverted" };
        staged = 0n;
        return { ok: true, hash: hash(9) };
      }
      if (purpose === "payguard unstage") staged = 0n;
      return { ok: true, hash: hash(sends.length) };
    },
    staged: async () => staged,
    stageData: () => "0x01" as Hex,
    unstageData: () => "0x02" as Hex,
    maxUsdMicros: 5_000_000n,
    sleep: async () => {},
    log: () => {},
  } as unknown as AgentPayDeps;
  return { d, sends };
}

const send = { contact: CONTACT, contactName: "Joseph", amountUsdt: "3000000", receive: "wARS" as const, dayOfMonth: 1 };

describe("a monthly send through ArbolitoPayGuard (Textile FX)", () => {
  it("pays when the payer set up “pay for me” for this contact", async () => {
    const { d, sends } = deps();
    const r = await textileSender(d, chain(), OP)(ACCOUNT, send, "en");
    expect(r).toEqual({ status: "paid", amountIn: 3_000_000n, amountOut: 5_200n * 10n ** 18n, hash: hash(9), receiptUrl: "https://arbolito.example/r/1" });
    expect(sends).toEqual(["payguard stage", "payguard fill"]);
    expect(d.quote).toHaveBeenCalledWith(expect.objectContaining({ from: "USDT", to: "wARS", amount: "3.00", recipient: CONTACT, account: ACCOUNT }));
  });

  it.each([
    ["not set up", { configured: false }, "isn't set up"],
    ["paused", { paused: true }, "paused"],
    ["permission expired", { active: false }, "expired"],
    ["another operator", { operator: "0x00000000000000000000000000000000000000ff" as Address }, "expired"],
    ["no minimum rate", { floor: false }, "no minimum rate"],
    ["not a payee", { recipient: false }, "payee"],
  ] as const)("falls back, sending nothing, when %s", async (_n, c, why) => {
    const { d, sends } = deps();
    const r = await textileSender(d, chain(c), OP)(ACCOUNT, send, "en");
    expect(r.status).toBe("fallback");
    expect((r as { why: string }).why).toContain(why);
    expect(sends).toEqual([]);
  });

  it("falls back when Uniswap is the route, or the amount isn't whole cents from US$ 1", async () => {
    let x = deps({ venues: ["uniswap"] });
    expect(await textileSender(x.d, chain(), OP)(ACCOUNT, send, "en")).toMatchObject({ status: "fallback" });
    expect(x.sends).toEqual([]);
    x = deps();
    expect(await textileSender(x.d, chain(), OP)(ACCOUNT, { ...send, amountUsdt: "500000" }, "en")).toMatchObject({ status: "fallback" });
    expect(await textileSender(x.d, chain(), OP)(ACCOUNT, { ...send, amountUsdt: "3000001" }, "en")).toMatchObject({ status: "fallback" });
    expect(await textileSender(x.d, chain(), OP)(ACCOUNT, { ...send, receive: "USDC" }, "en")).toMatchObject({ status: "fallback" });
    expect(x.d.quote).not.toHaveBeenCalled();
  });

  it("a fill that reverted falls back, with the staged dollars returned first", async () => {
    const { d, sends } = deps({ fill: { ok: false } });
    expect(await textileSender(d, chain(), OP)(ACCOUNT, send, "en")).toMatchObject({ status: "fallback" });
    expect(sends).toEqual(["payguard stage", "payguard fill", "payguard unstage"]);
  });
});

describe("receipts for guard swaps", () => {
  it("asks again while the node catches up, then gives up quietly", async () => {
    const agentRuleReceipt = vi.fn().mockRejectedValueOnce(new Error("not confirmed yet")).mockResolvedValueOnce({ receiptId: "r", status: "registering", url: "https://arbolito.example/r/2" });
    const rec = receiptRecorder({ agentRuleReceipt }, async () => {});
    expect(await rec({ account: ACCOUNT, swapTx: hash(1), deliveryTx: hash(2) })).toBe("https://arbolito.example/r/2");
    expect(agentRuleReceipt).toHaveBeenCalledWith({ account: ACCOUNT, swapTx: hash(1), deliveryTx: hash(2) });
    const down = receiptRecorder({ agentRuleReceipt: vi.fn().mockRejectedValue(new Error("down")) }, async () => {});
    expect(await down({ account: ACCOUNT, swapTx: hash(1) })).toBeNull();
  });
});

describe("one operator transaction at a time", () => {
  it("runs sends in order, and a failure doesn't block the next", async () => {
    const order: string[] = [];
    let release!: () => void;
    const first = withOperator(() => new Promise<void>((r) => (release = () => (order.push("a"), r()))));
    const second = withOperator(async () => void order.push("b"));
    const third = withOperator(async () => {
      throw new Error("x");
    });
    const fourth = withOperator(async () => void order.push("d"));
    await Promise.resolve();
    expect(order).toEqual([]);
    release();
    await first;
    await second;
    await expect(third).rejects.toThrow("x");
    await fourth;
    expect(order).toEqual(["a", "b", "d"]);
  });
});
