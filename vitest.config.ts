import { defineConfig } from "vitest/config";

/**
 * A bare `vitest run` (or `pnpm test`) runs only the offline unit suite, so a clean clone passes with no
 * .env, database or anvil. The db and fork projects run only when named: `--project db`, `--project fork`
 * (pnpm test:db, pnpm test:fork, pnpm test:all).
 */
const named = (p: string) => process.argv.some((a, i) => a === `--project=${p}` || (a === "--project" && process.argv[i + 1] === p));

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          pool: "threads",
          maxWorkers: 1,
          setupFiles: ["./test/unit-setup.ts"],
          include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
          exclude: ["**/*.fork.test.ts", "**/*.db.test.ts", "**/node_modules/**"],
        },
      },
      ...(named("db") ? [{
        // Integration tests against the real Postgres (DATABASE_URL); they clean up after themselves.
        test: {
          name: "db",
          include: ["packages/*/test/**/*.db.test.ts", "apps/*/test/**/*.db.test.ts"],
          testTimeout: 30_000,
          fileParallelism: false,
        },
      }] : []),
      ...(named("fork") ? [{
        test: {
          name: "fork",
          include: ["packages/*/test/**/*.fork.test.ts"],
          globalSetup: ["./test/fork-setup.ts"],
          testTimeout: 120_000,
          hookTimeout: 180_000,
          fileParallelism: false,
        },
      }] : []),
    ],
  },
});
