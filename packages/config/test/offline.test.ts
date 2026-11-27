import { connect } from "node:net";
import { describe, expect, it } from "vitest";
import { envSchema, loadEnv } from "@arbolito/config";

describe("unit test isolation", () => {
  it("uses defaults without reading a local .env", () => {
    expect(loadEnv()).toEqual(envSchema.parse({}));
  });
  it("rejects real HTTP and socket connections", async () => {
    await expect(fetch("https://example.invalid")).rejects.toThrow("Network disabled");
    expect(() => connect(443, "example.invalid")).toThrow("Network disabled");
  });
});
