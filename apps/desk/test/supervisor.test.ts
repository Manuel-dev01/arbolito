import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StitchSupervisor } from "../src/supervisor";

vi.mock("node:child_process", () => ({
  spawn: vi.fn(() => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), exitCode: null, pid: 123, kill: vi.fn() });
    // Deterministic startup failure; no dependency on OS process scheduling.
    setTimeout(() => child.emit("exit", 1, null), 1);
    return child;
  }),
}));

afterEach(() => vi.useRealTimers());

describe("StitchSupervisor", () => {
  it("backs off after a crash even while the feed keeps applying config", async () => {
    vi.useFakeTimers();
    const lines: string[] = [];
    const sup = new StitchSupervisor({ bin: process.execPath, dir: mkdtempSync(join(tmpdir(), "stitch-")), privateKey: "0x00", rfqApiKey: "k", log: (l) => lines.push(l) });
    try {
      sup.apply("a = 1");
      await vi.advanceTimersByTimeAsync(1_500);
      expect(sup.status().restarts).toBe(1);
      // The feed ticks every ~10 s with a fresh config; none of these may restart inside the 5 s backoff.
      for (const v of [2, 3, 4]) {
        sup.apply(`a = ${v}`);
        await vi.advanceTimersByTimeAsync(300);
      }
      expect(sup.status().restarts).toBe(1);
      expect(sup.status().pendingChange).toBe(true);
      expect(lines.some((l) => l.includes("restarting in 5s"))).toBe(true);
    } finally {
      await sup.stop();
    }
  }, 15_000);
});
