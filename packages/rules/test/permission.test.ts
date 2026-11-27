import { describe, expect, it, vi } from "vitest";
import { permissionDue, permissionNotice, permissionRenewal, permissionStopped } from "../src/permission";
import { RulesRunner, type RunnerOptions, type RunnerStore, type StoredRule } from "../src/runner";

const mocks = vi.hoisted(() => ({ operator: vi.fn(), send: vi.fn() }));
vi.mock("@arbolito/chain", async (original) => ({
  ...await original<typeof import("@arbolito/chain")>(),
  readGuardV2Operator: mocks.operator,
  readGuardV2Settings: async () => ({ configured: true }),
  readGuardV2Budget: async () => ({ maxPerTx: 1n, maxPerDay: 1n, spentToday: 0n }),
  sendGuarded: mocks.send,
}));

const NOW = Date.parse("2026-11-27T12:00:00Z");
const DAY = 86_400_000;
const ACCOUNT = "0x1111111111111111111111111111111111111111";
const OPERATOR = "0x2222222222222222222222222222222222222222";
const at = (days: number) => new Date(NOW + days * DAY).toISOString();

function rig(lang: string, due = false) {
  const r: StoredRule = { id: "r", account: ACCOUNT, kind: "send", lang,
    params: { contact: ACCOUNT, contactName: "Contact", amountUsdt: "1000000", receive: "USDT", dayOfMonth: 1 }, nextRunAt: new Date(NOW), cursorBlock: null };
  const claims = new Set<string>();
  const store: RunnerStore = {
    permissionRules: async () => [r], dueSendRules: async () => due ? [r] : [], activeSplitRules: async () => [],
    claimRun: vi.fn(async (_id, trigger) => {
      if (claims.has(trigger)) return null;
      claims.add(trigger);
      return { id: trigger };
    }),
    finishRun: vi.fn(), stopRule: vi.fn(), setCursor: vi.fn(), setNextRun: vi.fn(),
  };
  const notify = vi.fn(async (_account: string, _text: string) => {});
  const options = { store, notify, now: () => new Date(NOW), operator: { address: OPERATOR }, guard: ACCOUNT, publicClient: { readContract: async () => 0n }, walletClient: {}, mode: "fork" } as unknown as RunnerOptions;
  return { store, notify, options, runner: new RulesRunner(options) };
}

describe("permission notices", () => {
  it("shows the five-day boundary and expired permissions, ignores absent or invalid dates", () => {
    expect(permissionDue(at(5), NOW)).toBe(true);
    expect(permissionDue(at(5.001), NOW)).toBe(false);
    expect(permissionDue(at(-1), NOW)).toBe(true);
    expect(permissionDue(null, NOW)).toBe(false);
    expect(permissionDue("invalid", NOW)).toBe(false);
  });

  for (const lang of ["en", "es", "pt"] as const) {
    it(`localizes the expiry and pause guidance in ${lang}`, async () => {
      const text = permissionNotice(at(2), lang, NOW);
      expect(text).toContain("2026");
      expect(text).toContain("UTC");
      expect(permissionStopped(lang)).toContain(permissionRenewal(lang));
      const renew = { en: "Renew permission", es: "Renovar permiso", pt: "Renovar permissão" }[lang];
      mocks.operator.mockResolvedValue({ active: false, operator: OPERATOR, expiry: BigInt(NOW / 1000 - 1) });
      const x = rig(lang, true);
      await x.runner.tick();
      expect(x.store.stopRule).toHaveBeenCalledOnce();
      expect(x.store.stopRule).toHaveBeenCalledWith("r", permissionStopped(lang));
      expect(x.notify.mock.calls[0]?.[1]).toContain(renew);
      expect(mocks.send).not.toHaveBeenCalled();
    });
  }

  it("warns once three days before expiry even if the send isn't due; survives a runner restart", async () => {
    mocks.operator.mockResolvedValue({ active: true, operator: OPERATOR, expiry: BigInt((NOW + 3 * DAY) / 1000) });
    const x = rig("pt");
    await x.runner.tick();
    await new RulesRunner(x.options).tick();
    expect(x.notify).toHaveBeenCalledOnce();
    expect(x.store.stopRule).not.toHaveBeenCalled();
    expect(x.store.setNextRun).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    mocks.operator.mockResolvedValue({ active: true, operator: OPERATOR, expiry: BigInt((NOW + 2 * DAY) / 1000) });
    await x.runner.tick();
    expect(x.notify).toHaveBeenCalledTimes(2);
  });

  it("does not announce early, expired, revoked or replaced operators", async () => {
    const x = rig("en");
    for (const op of [
      { active: true, operator: OPERATOR, expiry: BigInt((NOW + 4 * DAY) / 1000) },
      { active: true, operator: OPERATOR, expiry: BigInt(NOW / 1000) },
      { active: false, operator: OPERATOR, expiry: BigInt((NOW + DAY) / 1000) },
      { active: true, operator: ACCOUNT, expiry: BigInt((NOW + DAY) / 1000) },
    ]) {
      mocks.operator.mockResolvedValue(op);
      await x.runner.tick();
    }
    expect(x.notify).not.toHaveBeenCalled();
    expect(x.store.claimRun).not.toHaveBeenCalled();
  });
});
