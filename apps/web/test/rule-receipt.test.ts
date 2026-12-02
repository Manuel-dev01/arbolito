import { encodeEventTopics, encodeAbiParameters, type Address, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { TOKENS } from "@arbolito/config";
import { arbolitoGuardAbi, encodeGuardV2SendFor, encodeGuardV2SwapFor, withAttribution } from "@arbolito/chain";
import type { ProofBundle } from "@arbolito/proof";
import { ApiFailure } from "../src/lib/miniapp/server/errors";
import { agentRuleReceipt } from "../src/lib/miniapp/server/rule-receipt";
import { ACCOUNT, CODE, OTHER, makeRig, transferLog, txHash } from "./miniapp-helpers";

const GUARD = "0x00000000000000000000000000000000000a6e03" as Address;
const OP = "0x00000000000000000000000000000000000a6e02" as Address;
const USDT = TOKENS.USDT.address as Address;
const WARS = TOKENS.wARS.address as Address;
const BOUGHT = 5_217_703_000_000_000_000_000n; // 5,217.703 wARS for 3 USDT

function swappedLog(o: { account?: Address; tokenOut?: Address; amountOut?: bigint } = {}) {
  const topics = encodeEventTopics({ abi: arbolitoGuardAbi, eventName: "Swapped", args: { account: o.account ?? ACCOUNT, tokenIn: USDT, tokenOut: o.tokenOut ?? WARS } }) as Hex[];
  const data = encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }], [OP, 3_000_000n, o.amountOut ?? BOUGHT, 5_000n * 10n ** 18n, 4_900n * 10n ** 18n]);
  return { address: GUARD, topics, data };
}

function sentLog(o: { token?: Address; amount?: bigint } = {}) {
  const topics = encodeEventTopics({ abi: arbolitoGuardAbi, eventName: "Sent", args: { account: ACCOUNT, token: o.token ?? WARS, to: OTHER } }) as Hex[];
  const data = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [OP, o.amount ?? BOUGHT]);
  return { address: GUARD, topics, data };
}

/** A monthly send as the runner sends it: swapFor, then sendFor to the contact. */
function setup(o: { swapFrom?: Address; swapTo?: Address; tag?: boolean; sentToken?: Address; sentAmount?: bigint; swapLogs?: ReturnType<typeof swappedLog>[] } = {}) {
  const rig = makeRig({ guard: { address: GUARD, operator: OP } });
  const swap = txHash(501);
  const send = txHash(502);
  const swapData = encodeGuardV2SwapFor(ACCOUNT, "0x", 3_000_000n, 5_000n * 10n ** 18n);
  rig.chain.setTx(swap, { from: o.swapFrom ?? OP, to: o.swapTo ?? GUARD, input: o.tag === false ? swapData : withAttribution(swapData, CODE), logs: o.swapLogs ?? [transferLog(WARS, "0x00000000000000000000000000000000000000b0", ACCOUNT, BOUGHT), swappedLog()] });
  const sendData = encodeGuardV2SendFor(ACCOUNT, WARS, OTHER, BOUGHT);
  rig.chain.setTx(send, { from: OP, to: GUARD, input: withAttribution(sendData, CODE), logs: [transferLog(o.sentToken ?? WARS, ACCOUNT, OTHER, o.sentAmount ?? BOUGHT), sentLog({ token: o.sentToken, amount: o.sentAmount })] });
  return { rig, swap, send };
}

async function failure(p: Promise<unknown>): Promise<ApiFailure> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiFailure) return e;
    throw e;
  }
  throw new Error("expected a failure");
}

describe("receipts for rules the agent runs through ArbolitoGuard", () => {
  it("a monthly send gets a receipt naming the contact, with what reached them", async () => {
    const { rig, swap, send } = setup();
    const res = await agentRuleReceipt(rig.deps, { account: ACCOUNT, swapTx: swap, deliveryTx: send });
    expect(res.url).toBe(`https://arbolito.test/r/${res.receiptId}`);
    const row = rig.store.receipts.find((r) => r.id === res.receiptId)!;
    const bundle = row.bundle as unknown as ProofBundle;
    expect(bundle.request).toMatchObject({ taker: ACCOUNT, recipient: OTHER, tokenIn: USDT.toLowerCase(), tokenOut: WARS.toLowerCase(), amountIn: "3000000" });
    expect(bundle.execution).toMatchObject({ txHash: swap, deliveryTxHash: send, amountOut: BOUGHT.toString(), attribution: [CODE] });
    expect(bundle.chosen.legs[0]!.quote).toMatchObject({ venue: "uniswap_v3", firm: false, raw: { kind: "arbolito-guard-v2" } });
    expect(bundle.savings?.pair).toBe("USD/ARS");
    expect(row).toMatchObject({ taker: ACCOUNT, executionTx: swap });
    // Asked again: the same receipt, never a second one.
    expect((await agentRuleReceipt(rig.deps, { account: ACCOUNT, swapTx: swap, deliveryTx: send })).receiptId).toBe(res.receiptId);
    expect(rig.store.receipts).toHaveLength(1);
  });

  it("a split or guardian swap is a conversion: the account receives", async () => {
    const { rig, swap } = setup();
    const res = await agentRuleReceipt(rig.deps, { account: ACCOUNT, swapTx: swap });
    const bundle = rig.store.receipts.find((r) => r.id === res.receiptId)!.bundle as unknown as ProofBundle;
    expect(bundle.request.recipient).toBeUndefined();
    expect(bundle.execution.amountOut).toBe(BOUGHT.toString());
  });

  it("registers only the operator's tagged transactions to the guard", async () => {
    let s = setup({ swapFrom: OTHER });
    expect((await failure(agentRuleReceipt(s.rig.deps, { account: ACCOUNT, swapTx: s.swap }))).message).toContain("operator");
    s = setup({ swapTo: OTHER });
    expect((await failure(agentRuleReceipt(s.rig.deps, { account: ACCOUNT, swapTx: s.swap }))).message).toContain("ArbolitoGuard");
    s = setup({ tag: false });
    expect((await failure(agentRuleReceipt(s.rig.deps, { account: ACCOUNT, swapTx: s.swap }))).message).toContain("attribution");
    expect(s.rig.store.receipts).toHaveLength(0);
  });

  it("refuses a swap for another account, and a send that doesn't match the swap", async () => {
    let s = setup();
    expect((await failure(agentRuleReceipt(s.rig.deps, { account: OTHER, swapTx: s.swap }))).message).toContain("Swapped");
    s = setup({ sentToken: USDT, sentAmount: 1n });
    expect((await failure(agentRuleReceipt(s.rig.deps, { account: ACCOUNT, swapTx: s.swap, deliveryTx: s.send }))).message).toContain("different currency");
    s = setup({ sentAmount: BOUGHT + 1n });
    expect((await failure(agentRuleReceipt(s.rig.deps, { account: ACCOUNT, swapTx: s.swap, deliveryTx: s.send }))).message).toContain("more than");
    expect(s.rig.store.receipts).toHaveLength(0);
  });

  it("is off without the guard", async () => {
    const { swap } = setup();
    const rig = makeRig();
    expect((await failure(agentRuleReceipt(rig.deps, { account: ACCOUNT, swapTx: swap }))).code).toBe("not_ready");
  });
});
