import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, type Address, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { TOKENS } from "@arbolito/config";
import { payGuardAbi, withAttribution } from "@arbolito/chain";
import type { ProofBundle } from "@arbolito/proof";
import { agentPrepare, agentSubmit, payGuardPlan } from "../src/lib/miniapp/server/agent-pay";
import { ApiFailure } from "../src/lib/miniapp/server/errors";
import { createQuote } from "../src/lib/miniapp/server/quote";
import { ACCOUNT, CODE, OTHER, SWAP_DATA, firmQuote, makeRig, transferLog, txHash } from "./miniapp-helpers";

const PG = "0x00000000000000000000000000000000000a6e01" as Address;
const OP = "0x00000000000000000000000000000000000a6e02" as Address;
const USDT = TOKENS.USDT.address as Address;
const WARS = TOKENS.wARS.address as Address;
const PROOF = { nonce: `0x${"ab".repeat(32)}` as Hex, issuedAt: 1, signature: `0x${"cd".repeat(85)}` };

/** wARS on Textile only, at 1,600 per USDT; the payer allowed OTHER, staged 2 USDT, minimum 1,500 wARS per USDT. */
function setup(o: { staged?: bigint; active?: boolean; recipient?: boolean; magic?: Hex; floor?: bigint } = {}) {
  const rig = makeRig({ payGuard: { address: PG, operator: OP } });
  rig.textileVenue.pairs["USDT>wARS"] = (a) => a * 1600n * 10n ** 12n;
  const floor = o.floor ?? 1500n * 10n ** 18n;
  rig.chain.reads = {
    settings: () => [true, false],
    operatorOf: () => [OP, 9_999_999_999n, o.active ?? true],
    limits: () => [5_000_000n, 10_000_000n],
    spentToday: () => 2_000_000n,
    staged: () => o.staged ?? 2_000_000n,
    floorOf: (a) => ((a[2] as string).toLowerCase() === WARS.toLowerCase() ? [1_000_000n, floor] : [0n, 0n]),
    isRecipient: () => o.recipient ?? true,
    isValidSignature: () => o.magic ?? "0x1626ba7e",
    floorOut: (a) => ((a[3] as bigint) * floor + 999_999n) / 1_000_000n,
  };
  return rig;
}

async function quote(rig: ReturnType<typeof setup>) {
  return createQuote(rig.deps, { from: "USDT", to: "wARS", amount: "2", account: ACCOUNT, lang: "en" }, { recipient: OTHER });
}

async function failure(p: Promise<unknown>): Promise<ApiFailure> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiFailure) return e;
    throw e;
  }
  throw new Error("expected an ApiFailure");
}

describe("agent payouts through ArbolitoPayGuard", () => {
  it("takes a firm quote with the guard as taker and prepares the fill", async () => {
    const rig = setup();
    const q = await quote(rig);
    const res = await agentPrepare(rig.deps, { quoteId: q.quoteId, account: ACCOUNT, takerProof: PROOF });
    expect(rig.textile.requests[0]).toMatchObject({ taker: PG, sellAmount: 2_000_000n, takerProof: { nonce: PROOF.nonce, signature: PROOF.signature } });
    expect(res.call.to).toBe(PG);
    const core = res.call.data;
    const { functionName, args } = decodeFunctionData({ abi: payGuardAbi, data: core as Hex });
    expect(functionName).toBe("fill");
    const p = args![0] as Record<string, unknown>;
    const low = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, typeof v === "string" ? v.toLowerCase() : v]));
    expect(low).toMatchObject({ account: ACCOUNT, sellToken: USDT.toLowerCase(), amountIn: 2_000_000n, buyToken: WARS.toLowerCase(), minOut: 3_200n * 10n ** 18n, recipient: OTHER, swapData: SWAP_DATA.toLowerCase() });
    const row = rig.store.quotes.find((x) => x.id === q.quoteId)!;
    expect(row.status).toBe("prepared");
    expect((row.prepared as { agent?: unknown }).agent).toEqual({ guard: PG, operator: OP });
    // The claim token never leaves the server.
    expect(JSON.stringify(res)).not.toContain("SECRET");
  });

  it.each([
    ["“pay for me” is off", { active: false }, "off"],
    ["the payee isn't allowed", { recipient: false }, "payees"],
    ["nothing staged", { staged: 1_000_000n }, "Stage"],
    ["a proof that isn't the operator's", { magic: "0xffffffff" as Hex }, "operator"],
  ] as const)("refuses when %s, before asking Textile", async (_l, o, msg) => {
    const rig = setup(o);
    const q = await quote(rig);
    const e = await failure(agentPrepare(rig.deps, { quoteId: q.quoteId, account: ACCOUNT, takerProof: PROOF }));
    expect(e.message).toContain(msg);
    expect(rig.textile.requests).toHaveLength(0);
  });

  it("cancels a quote under the payer's minimum rate", async () => {
    const rig = setup({ floor: 1_700n * 10n ** 18n });
    const q = await quote(rig);
    const e = await failure(agentPrepare(rig.deps, { quoteId: q.quoteId, account: ACCOUNT, takerProof: PROOF }));
    expect(e.code).toBe("price_changed");
    expect(rig.textile.cancels).toEqual(["rfq-1"]);
  });

  it("cancels a quote bound to another taker", async () => {
    const rig = setup();
    rig.textile.firm = (p) => firmQuote(ACCOUNT, p.sellAmount, p.sellAmount * 1600n * 10n ** 12n);
    const q = await quote(rig);
    await failure(agentPrepare(rig.deps, { quoteId: q.quoteId, account: ACCOUNT, takerProof: PROOF }));
    expect(rig.textile.cancels).toEqual(["rfq-1"]);
  });

  it("registers the payee's receipt from the operator's fill", async () => {
    const rig = setup();
    const q = await quote(rig);
    const prep = await agentPrepare(rig.deps, { quoteId: q.quoteId, account: ACCOUNT, takerProof: PROOF });
    const received = 3_200n * 10n ** 18n;
    const paid = {
      address: PG,
      topics: encodeEventTopics({ abi: payGuardAbi, eventName: "Paid", args: { account: ACCOUNT, recipient: OTHER, buyToken: WARS } }) as Hex[],
      data: encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }], [USDT, OP, 2_000_000n, received, received, 3_000n * 10n ** 18n]),
    };
    const hash = txHash(77);
    rig.chain.setTx(hash, { from: OP, to: PG, input: withAttribution(prep.call.data as Hex, CODE), logs: [transferLog(WARS, PG, OTHER, received), paid] });
    const res = await agentSubmit(rig.deps, { quoteId: q.quoteId, account: ACCOUNT, txHash: hash });
    expect(res.receiptId).toBeTruthy();
    const r = rig.store.receipts.find((x) => x.id === res.receiptId)! as unknown as { bundle: ProofBundle };
    expect(r.bundle.request).toMatchObject({ taker: ACCOUNT, recipient: OTHER });
    expect(r.bundle.execution).toMatchObject({ txHash: hash, amountOut: received.toString() });
    expect(r.bundle.chosen.legs[0]!.quote).toMatchObject({ venue: "textile_rfq", firm: true });
    expect(rig.textile.submits).toEqual([{ rfqId: "rfq-1", claim: expect.any(String), hash }]);
    // Again: the same receipt, never a second one.
    expect((await agentSubmit(rig.deps, { quoteId: q.quoteId, account: ACCOUNT, txHash: hash })).receiptId).toBe(res.receiptId);
    expect(rig.store.receipts).toHaveLength(1);
  });

  it("refuses a fill someone else sent", async () => {
    const rig = setup();
    const q = await quote(rig);
    const prep = await agentPrepare(rig.deps, { quoteId: q.quoteId, account: ACCOUNT, takerProof: PROOF });
    const hash = txHash(78);
    rig.chain.setTx(hash, { from: OTHER, to: PG, input: withAttribution(prep.call.data as Hex, CODE), logs: [] });
    expect((await failure(agentSubmit(rig.deps, { quoteId: q.quoteId, account: ACCOUNT, txHash: hash }))).message).toContain("operator");
    expect(rig.store.receipts).toHaveLength(0);
  });

  it("plans a bounded approval and the setup, sent by the payer", async () => {
    const rig = setup();
    const plan = await payGuardPlan(rig.deps, { account: ACCOUNT, payees: [OTHER], maxPerPaymentUsd: "5", maxPerDayUsd: "10", floors: [{ to: "wARS", rate: "1500" }], days: 30 });
    expect(plan.calls.map((c) => c.label)).toEqual(["approve USDT to ArbolitoPayGuard", "ArbolitoPayGuard setup"]);
    const approve = decodeFunctionData({ abi: [{ type: "function", name: "approve", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }], stateMutability: "nonpayable" }], data: plan.calls[0]!.data.slice(0, 138) as Hex });
    expect([(approve.args![0] as string).toLowerCase(), approve.args![1]]).toEqual([PG, 300_000_000n]);
    const s = decodeFunctionData({ abi: payGuardAbi, data: plan.calls[1]!.data as Hex });
    expect(s.functionName).toBe("setup");
    const [config, operator] = s.args as unknown as [{ limits: { maxPerTx: bigint; maxPerDay: bigint }[]; recipients: { recipient: string }[]; floors: { amountOut: bigint }[] }, string];
    expect(operator.toLowerCase()).toBe(OP);
    expect(config.limits[0]).toMatchObject({ maxPerTx: 5_000_000n, maxPerDay: 10_000_000n });
    expect(config.recipients.map((r) => r.recipient.toLowerCase())).toEqual([OTHER]);
    expect(config.floors[0]!.amountOut).toBe(1500n * 10n ** 18n);
    await expect(payGuardPlan(rig.deps, { account: ACCOUNT, payees: [ACCOUNT], maxPerPaymentUsd: "5", maxPerDayUsd: "10", floors: [{ to: "wARS", rate: "1500" }], days: 30 })).rejects.toThrow("payee");
  });
});
