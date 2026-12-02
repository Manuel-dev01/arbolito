import { randomUUID } from "node:crypto";
import type { Address, Hex, LocalAccount, PublicClient, WalletClient } from "viem";
import { describe, expect, it, vi } from "vitest";
import { RulesRunner, type RunnerStore, type StoredRule, type TextileSend } from "../src/runner";

const ACCOUNT = "0x00000000000000000000000000000000000000a1" as Address;
const CONTACT = "0x00000000000000000000000000000000000000c1" as Address;
const HASH = `0x${"9".repeat(64)}` as Hex;

class MemStore implements RunnerStore {
  rules = new Map<string, StoredRule & { status: string; stoppedReason?: string }>();
  runs: { id: string; ruleId: string; status: string; amountOut?: bigint | null; txHashes: string[]; error?: string | null }[] = [];
  paused = false;
  add(params: Record<string, unknown>) {
    const id = randomUUID();
    this.rules.set(id, { id, account: ACCOUNT.toLowerCase(), kind: "send", params, lang: "en", nextRunAt: new Date("2026-12-01T13:00:00Z"), cursorBlock: null, status: "active" });
    return id;
  }
  async dueSendRules() {
    return [...this.rules.values()].filter((r) => r.status === "active");
  }
  async activeSplitRules() {
    return [];
  }
  async claimRun(ruleId: string) {
    const run = { id: randomUUID(), ruleId, status: "running", txHashes: [] as string[] };
    this.runs.push(run);
    return run;
  }
  async finishRun(id: string, r: { status: string; amountOut?: bigint | null; txHashes: string[]; error?: string | null }) {
    Object.assign(this.runs.find((x) => x.id === id)!, r);
  }
  async setNextRun(id: string, at: Date) {
    this.rules.get(id)!.nextRunAt = at;
  }
  async setCursor() {}
  async stopRule(id: string, reason: string) {
    Object.assign(this.rules.get(id)!, { status: "stopped", stoppedReason: reason });
  }
  async isPaused() {
    return this.paused;
  }
}

/** No chain: any read fails, so the Uniswap path can only get as far as its first check. */
function rig(textile: TextileSend | (() => Promise<TextileSend>)) {
  const store = new MemStore();
  const notes: string[] = [];
  const logs: string[] = [];
  const reads = vi.fn(async () => {
    throw new Error("no chain in this test");
  });
  const textileSend = vi.fn(typeof textile === "function" ? textile : async () => textile);
  const runner = new RulesRunner({
    store,
    publicClient: { readContract: reads, getBlockNumber: reads } as unknown as PublicClient,
    operator: { address: "0x00000000000000000000000000000000000a6e02" } as unknown as LocalAccount,
    walletClient: {} as WalletClient,
    guard: "0x00000000000000000000000000000000000a6e03",
    mode: "fork",
    notify: async (_a, t) => void notes.push(t),
    log: (l) => void logs.push(l),
    now: () => new Date("2026-12-01T13:00:05Z"),
    textileSend,
  });
  return { store, notes, logs, reads, textileSend, runner };
}

const send = (receive = "wARS") => ({ contact: CONTACT, contactName: "Joseph", amountUsdt: "3000000", receive, dayOfMonth: 1 });

describe("a monthly send tries Textile FX first", () => {
  it("paid on Textile: done, with the receipt, and no Uniswap swap", async () => {
    const r = rig({ status: "paid", amountIn: 3_000_000n, amountOut: 5_200n * 10n ** 18n, hash: HASH, receiptUrl: "https://arbolito.example/r/1" });
    const id = r.store.add(send());
    await r.runner.tick();
    expect(r.store.runs[0]).toMatchObject({ ruleId: id, status: "done", amountOut: 5_200n * 10n ** 18n, txHashes: [HASH] });
    expect(r.reads).not.toHaveBeenCalled();
    expect(r.textileSend).toHaveBeenCalledWith(ACCOUNT.toLowerCase(), expect.objectContaining({ contact: CONTACT, receive: "wARS" }), "en");
    expect(r.notes[0]).toContain("Paid through Textile FX");
    expect(r.notes[0]).toContain("https://arbolito.example/r/1");
  });

  it("falls back to Uniswap through the guard when Textile isn't used", async () => {
    const r = rig({ status: "fallback", why: "the contact isn't a “pay for me” payee" });
    r.store.add(send());
    await r.runner.tick();
    expect(r.logs.some((l) => l.includes("Textile FX not used (the contact isn't a “pay for me” payee)"))).toBe(true);
    expect(r.reads).toHaveBeenCalled(); // the guard's checks ran
    expect(r.store.runs[0]).toMatchObject({ status: "skipped", txHashes: [] });
  });

  it("an error in the Textile path falls back too (nothing was paid)", async () => {
    const r = rig(async () => {
      throw new Error("RPC down");
    });
    r.store.add(send());
    await r.runner.tick();
    expect(r.reads).toHaveBeenCalled();
  });

  it("an unconfirmed Textile payment stops the rule, with no Uniswap swap", async () => {
    const r = rig({ status: "unknown", hash: HASH });
    const id = r.store.add(send());
    await r.runner.tick();
    expect(r.store.runs[0]).toMatchObject({ status: "failed", txHashes: [HASH] });
    expect(r.store.rules.get(id)!.status).toBe("stopped");
    expect(r.reads).not.toHaveBeenCalled();
  });

  it("a paused account isn't paid on Textile either", async () => {
    const r = rig({ status: "paid", amountIn: 1n, amountOut: 1n, hash: HASH, receiptUrl: null });
    r.store.paused = true;
    r.store.add(send());
    await r.runner.tick();
    expect(r.textileSend).not.toHaveBeenCalled();
    expect(r.store.runs[0]).toMatchObject({ status: "skipped", error: "the account paused Arbolito" });
  });

  it("dollars to a contact never go through Textile", async () => {
    const r = rig({ status: "paid", amountIn: 1n, amountOut: 1n, hash: HASH, receiptUrl: null });
    r.store.add(send("USDT"));
    await r.runner.tick();
    expect(r.textileSend).not.toHaveBeenCalled();
  });
});
