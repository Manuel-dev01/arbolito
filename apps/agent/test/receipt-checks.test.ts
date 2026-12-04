import { describe, expect, it } from "vitest";
import { checkDelivery, rpcBatch } from "../src/receipt-checks";

const CNGN = "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f";
const TAKER = "0x1111111111111111111111111111111111111111";
const FRIEND = "0x2222222222222222222222222222222222222222";
const GUARD = "0x3333333333333333333333333333333333333333";
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const pad = (a: string) => `0x${"0".repeat(24)}${a.slice(2).toLowerCase()}`;
const transfer = (token: string, from: string, to: string, value: bigint) => ({ address: token, topics: [TRANSFER, pad(from), pad(to)], data: `0x${value.toString(16).padStart(64, "0")}` });

const send = {
  request: { tokenOut: CNGN, taker: TAKER, recipient: FRIEND },
  execution: { txHash: `0x${"a".repeat(64)}`, blockNumber: "84500000", amountOut: "1443000000" },
};

describe("receipt checks (outside node)", () => {
  it("asks for the execution receipt, and the delivery's when it was a separate transaction", () => {
    expect(rpcBatch(send).map((c) => c.params[0])).toEqual([send.execution.txHash]);
    const twoTx = { ...send, execution: { ...send.execution, deliveryTxHash: `0x${"b".repeat(64)}` } };
    expect(rpcBatch(twoTx).map((c) => [c.id, c.method])).toEqual([
      [1, "eth_getTransactionReceipt"],
      [2, "eth_getTransactionReceipt"],
    ]);
  });

  it("confirms a send that delivered the receipt's amount to the contact at the stated block", () => {
    const answer = [{ id: 1, result: { status: "0x1", blockNumber: "0x" + (84500000).toString(16), logs: [transfer(CNGN, GUARD, FRIEND, 1_443_000_000n)] } }];
    expect(checkDelivery(send, answer).ok).toBe(true);
  });

  it("counts the delivery in a second transaction", () => {
    const twoTx = { ...send, execution: { ...send.execution, deliveryTxHash: `0x${"b".repeat(64)}` } };
    const answer = [
      { id: 1, result: { status: "0x1", blockNumber: "0x" + (84500000).toString(16), logs: [transfer(CNGN, GUARD, TAKER, 1_443_000_000n)] } },
      { id: 2, result: { status: "0x1", blockNumber: "0x" + (84500001).toString(16), logs: [transfer(CNGN, TAKER, FRIEND, 1_443_000_000n)] } },
    ];
    expect(checkDelivery(twoTx, answer).ok).toBe(true);
  });

  it("refuses a revert, another block, a short delivery or a missing answer", () => {
    const ok = { status: "0x1", blockNumber: "0x" + (84500000).toString(16), logs: [transfer(CNGN, GUARD, FRIEND, 1_443_000_000n)] };
    expect(checkDelivery(send, [{ id: 1, result: { ...ok, status: "0x0" } }]).ok).toBe(false);
    expect(checkDelivery(send, [{ id: 1, result: { ...ok, blockNumber: "0x1" } }]).ok).toBe(false);
    expect(checkDelivery(send, [{ id: 1, result: { ...ok, logs: [transfer(CNGN, GUARD, FRIEND, 1_000n)] } }]).detail).toMatch(/delivered 1000 of/);
    expect(checkDelivery(send, [{ id: 1, result: { ...ok, logs: [transfer(CNGN, GUARD, TAKER, 1_443_000_000n)] } }]).ok).toBe(false);
    expect(checkDelivery(send, null).ok).toBe(false);
  });

  it("on a conversion, the receiver is the wallet itself", () => {
    const conversion = { ...send, request: { tokenOut: CNGN, taker: TAKER } };
    const answer = [{ id: 1, result: { status: "0x1", blockNumber: "0x" + (84500000).toString(16), logs: [transfer(CNGN, GUARD, TAKER, 1_443_000_000n)] } }];
    expect(checkDelivery(conversion, answer).ok).toBe(true);
  });
});
