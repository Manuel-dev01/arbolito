/** Unit tests must be safe with a production .env present and work with no network. */
import { Socket } from "node:net";
import { vi } from "vitest";
import { envSchema } from "../packages/config/src/env";

vi.mock("dotenv", () => ({ config: () => ({ parsed: {} }) }));
vi.mock("@arbolito/config", async (original) => {
  const config = await original<typeof import("@arbolito/config")>();
  return { ...config, loadEnv: (overrides = {}) => config.envSchema.parse({ ...process.env, ...overrides }) };
});
for (const key of Object.keys(envSchema.shape)) delete process.env[key];

globalThis.fetch = async () => { throw new Error("Network disabled in unit tests: mock fetch or use the fork/db project"); };
Socket.prototype.connect = function () { throw new Error("Network disabled in unit tests: mock the transport or use the fork/db project"); } as typeof Socket.prototype.connect;
