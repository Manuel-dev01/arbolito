import { describe, expect, it } from "vitest";
import type { Route } from "@arbolito/router";
import { PAYMENT_TEXTILE_BPS, preferTextile } from "../src/lib/miniapp/server/quote";

const route = (venue: "uniswap_v3" | "textile_rfq", expectedOut: bigint) => ({ legs: [{ quote: { venue } }], expectedOut }) as unknown as Route;

describe("payments prefer Textile within 0.10%", () => {
  const best = route("uniswap_v3", 1_000_000n);
  it("takes Textile at the edge of the band", () => {
    const t = route("textile_rfq", 1_000_000n - (1_000_000n * PAYMENT_TEXTILE_BPS) / 10_000n);
    expect(preferTextile(best, [best, t], () => true)).toBe(t);
  });
  it("keeps the better route past the band", () => {
    const t = route("textile_rfq", 1_000_000n - (1_000_000n * PAYMENT_TEXTILE_BPS) / 10_000n - 1n);
    expect(preferTextile(best, [best, t], () => true)).toBe(best);
  });
  it("skips a Textile route that can't be used (under the minimum)", () => {
    const t = route("textile_rfq", 999_999n);
    expect(preferTextile(best, [best, t], () => false)).toBe(best);
  });
  it("leaves a Textile best route alone", () => {
    const t = route("textile_rfq", 1_000_000n);
    expect(preferTextile(t, [t, route("uniswap_v3", 999_000n)], () => true)).toBe(t);
  });
});
