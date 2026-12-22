import { beforeEach, describe, expect, it, vi } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { MemoryLedger, USD } from "@arbolito/chain";
import { TOKENS } from "@arbolito/config";
import { PaymentUncertainError, PriceTooHighError, payRequest, type Quote } from "../src/client";
import { priceOptions } from "../src/seller";
import { payV2, quoteV2 } from "../src/v2";
import { checkBeforePay, resetVet402Cache, Vet402BlockError } from "../src/vet402";

beforeEach(() => {
  resetVet402Cache();
});

const VET_BASE = "https://vet402.test/api/v1";
const VET_KEY = "test-key";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function envWith(base = VET_BASE) {
  return { VET402_API_KEY: VET_KEY, VET402_BASE_URL: base };
}

function assertBearer(init?: RequestInit) {
  expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${VET_KEY}`);
}

describe("checkBeforePay", () => {
  it("does not call fetch when the key is missing or blank", async () => {
    let called = false;
    const fetchFn: typeof fetch = async () => {
      called = true;
      throw new Error("fetch called");
    };
    const absent = await checkBeforePay("https://seller.example/no-key", "GET", {}, fetchFn);
    const blank = await checkBeforePay("https://seller.example/blank-key", "GET", { VET402_API_KEY: "   " }, fetchFn);
    expect(absent).toEqual({ checked: false });
    expect(blank).toEqual({ checked: false });
    expect(called).toBe(false);
  });

  it("returns ALLOW, WARN, and BLOCK with role=payer and a bearer token", async () => {
    for (const recommendation of ["ALLOW", "WARN", "BLOCK"]) {
      const seller = `https://seller.example/${recommendation}`;
      const id = `res_${recommendation.toLowerCase()}`;
      const calls: string[] = [];
      const fetchFn: typeof fetch = async (url, init) => {
        const href = String(url);
        calls.push(href);
        assertBearer(init);
        expect(init?.signal).toBeTruthy();
        if (href.includes("/resolve?")) {
          expect(href).toBe(`${VET_BASE}/resolve?method=GET&network=eip155%3A42220&q=${encodeURIComponent(seller)}`);
          return json({ resource: { resource_id: id } });
        }
        expect(href).toBe(`${VET_BASE}/resources/${id}/decision?role=payer&network=eip155%3A42220`);
        return json({ recommendation });
      };
      const result = await checkBeforePay(seller, "GET", envWith(), fetchFn);
      expect(result).toEqual({ checked: true, recommendation, resourceId: id });
      expect(calls).toHaveLength(2);
    }
  });

  it("treats a resolve without a resource as not checked", async () => {
    const seller = "https://seller.example/unlisted";
    const calls: string[] = [];
    const fetchFn: typeof fetch = async (url, init) => {
      calls.push(String(url));
      assertBearer(init);
      expect(String(url)).toBe(`${VET_BASE}/resolve?method=POST&network=eip155%3A42220&q=${encodeURIComponent(seller)}`);
      return json({ endpoints: [] });
    };
    const result = await checkBeforePay(seller, "POST", envWith(), fetchFn);
    expect(result).toEqual({ checked: false, note: "vet402: url not listed" });
    expect(calls).toHaveLength(1);
  });

  it("does not use a record for another method", async () => {
    const seller = "https://seller.example/method-mismatch";
    const calls: string[] = [];
    const fetchFn: typeof fetch = async (url, init) => {
      calls.push(String(url));
      assertBearer(init);
      return json({
        endpoints: [{ canonical_url: seller, method: "GET" }],
        method_fallback: { matched_method: "GET" },
      });
    };
    const result = await checkBeforePay(seller, "POST", envWith(), fetchFn);
    expect(result.checked).toBe(false);
    expect(result.note).toBe("vet402: method mismatch (only GET on record)");
    expect(calls).toHaveLength(1);
  });

  it("fails open on HTTP 500", async () => {
    const fetchFn: typeof fetch = async (url, init) => {
      assertBearer(init);
      expect(String(url)).toMatch(/\/resolve\?/);
      return new Response("down", { status: 500 });
    };
    const result = await checkBeforePay("https://seller.example/http-500", "GET", envWith(), fetchFn);
    expect(result.checked).toBe(false);
    expect(result.note).toBe("vet402: vet402 HTTP 500");
  });

  it("fails open on timeout", async () => {
    const fetchFn: typeof fetch = async (_url, init) => {
      assertBearer(init);
      expect(init?.signal).toBeTruthy();
      expect(init?.signal?.aborted).toBe(false);
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    };
    const result = await checkBeforePay("https://seller.example/timeout", "GET", envWith(), fetchFn);
    expect(result.checked).toBe(false);
    expect(result.note).toMatch(/^vet402: The operation was aborted due to timeout/);
  });

  it("does not resolve again on the second call for the same method", async () => {
    const seller = "https://seller.example/cached";
    const calls: string[] = [];
    const fetchFn: typeof fetch = async (url, init) => {
      const href = String(url);
      calls.push(href);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer k");
      if (href.includes("/resolve?")) {
        const method = new URL(href).searchParams.get("method");
        return json({ resource: { resource_id: `res_${method}` } });
      }
      expect(href).toMatch(/\/decision\?role=payer&network=eip155%3A42220$/);
      return json({ recommendation: "ALLOW" });
    };
    const env = { VET402_API_KEY: "k", VET402_BASE_URL: `${VET_BASE}/` };
    const first = await checkBeforePay(seller, "GET", env, fetchFn);
    const second = await checkBeforePay(seller, "GET", env, fetchFn);
    const otherMethod = await checkBeforePay(seller, "POST", env, fetchFn);
    expect(first.resourceId).toBe("res_GET");
    expect(second.resourceId).toBe("res_GET");
    expect(otherMethod.resourceId).toBe("res_POST");
    expect(calls.filter((url) => url.includes("/resolve?"))).toEqual([
      `${VET_BASE}/resolve?method=GET&network=eip155%3A42220&q=${encodeURIComponent(seller)}`,
      `${VET_BASE}/resolve?method=POST&network=eip155%3A42220&q=${encodeURIComponent(seller)}`,
    ]);
    expect(calls.filter((url) => url.includes("/decision?"))).toHaveLength(3);
  });

  it("treats a lowercase block as BLOCK", async () => {
    const seller = "https://seller.example/block-lower";
    const id = "res_block_lower";
    const fetchFn: typeof fetch = async (url, init) => {
      assertBearer(init);
      if (String(url).includes("/resolve?")) return json({ resource: { resource_id: id } });
      return json({ recommendation: " block " });
    };
    const result = await checkBeforePay(seller, "GET", envWith(), fetchFn);
    expect(result).toEqual({ checked: true, recommendation: "BLOCK", resourceId: id });
  });

  it("fails open on an unknown recommendation", async () => {
    const fetchFn: typeof fetch = async (url, init) => {
      assertBearer(init);
      if (String(url).includes("/resolve?")) return json({ resource: { resource_id: "res_maybe" } });
      return json({ recommendation: "MAYBE" });
    };
    const result = await checkBeforePay("https://seller.example/maybe", "GET", envWith(), fetchFn);
    expect(result).toEqual({ checked: false, note: "vet402: unknown recommendation" });
  });

  it("drops a cached id when the decision returns HTTP 500", async () => {
    const seller = "https://seller.example/decision-500";
    let decisions = 0;
    const calls: string[] = [];
    const fetchFn: typeof fetch = async (url, init) => {
      const href = String(url);
      calls.push(href);
      assertBearer(init);
      if (href.includes("/resolve?")) return json({ resource: { resource_id: "res_d500" } });
      decisions += 1;
      if (decisions === 1) return new Response("down", { status: 500 });
      return json({ recommendation: "ALLOW" });
    };
    const env = envWith();
    const first = await checkBeforePay(seller, "GET", env, fetchFn);
    expect(first.checked).toBe(false);
    expect(first.note).toBe("vet402: vet402 HTTP 500");
    const second = await checkBeforePay(seller, "GET", env, fetchFn);
    expect(second).toEqual({ checked: true, recommendation: "ALLOW", resourceId: "res_d500" });
    const third = await checkBeforePay(seller, "GET", env, fetchFn);
    expect(third.checked).toBe(true);
    expect(calls.filter((url) => url.includes("/resolve?"))).toHaveLength(2);
    expect(calls.filter((url) => url.includes("/decision?"))).toHaveLength(3);
  });

  it("drops a cached id when the decision fetch fails", async () => {
    const seller = "https://seller.example/decision-network";
    let decisions = 0;
    const calls: string[] = [];
    const fetchFn: typeof fetch = async (url) => {
      const href = String(url);
      calls.push(href);
      if (href.includes("/resolve?")) return json({ resource: { resource_id: "res_net" } });
      decisions += 1;
      if (decisions === 1) throw new TypeError("network down");
      return json({ recommendation: "WARN" });
    };
    const env = envWith();
    const first = await checkBeforePay(seller, "GET", env, fetchFn);
    expect(first.checked).toBe(false);
    expect(first.note).toMatch(/network down/);
    const second = await checkBeforePay(seller, "GET", env, fetchFn);
    expect(second).toEqual({ checked: true, recommendation: "WARN", resourceId: "res_net" });
    expect(calls.filter((url) => url.includes("/resolve?"))).toHaveLength(2);
  });

  it("keys the id cache by base url, method, and url", async () => {
    const seller = "https://seller.example/base-key";
    const calls: string[] = [];
    const fetchFn: typeof fetch = async (url) => {
      const href = String(url);
      calls.push(href);
      if (href.includes("/resolve?")) {
        const id = href.startsWith("https://other.test/") ? "res_b" : "res_a";
        return json({ resource: { resource_id: id } });
      }
      return json({ recommendation: "ALLOW" });
    };
    const first = await checkBeforePay(seller, "GET", envWith(), fetchFn);
    const again = await checkBeforePay(seller, "GET", envWith(), fetchFn);
    const other = await checkBeforePay(seller, "GET", envWith("https://other.test/api/v1"), fetchFn);
    expect(first.resourceId).toBe("res_a");
    expect(again.resourceId).toBe("res_a");
    expect(other.resourceId).toBe("res_b");
    expect(calls.filter((url) => url.includes("/resolve?"))).toEqual([
      `${VET_BASE}/resolve?method=GET&network=eip155%3A42220&q=${encodeURIComponent(seller)}`,
      `https://other.test/api/v1/resolve?method=GET&network=eip155%3A42220&q=${encodeURIComponent(seller)}`,
    ]);
  });

  it("encodes the method", async () => {
    const seller = "https://seller.example/encode-method";
    const method = "FOO BAR/baz";
    let href = "";
    const fetchFn: typeof fetch = async (url) => {
      href = String(url);
      return json({ endpoints: [] });
    };
    const result = await checkBeforePay(seller, method, envWith(), fetchFn);
    expect(result.note).toBe("vet402: url not listed");
    expect(href).toBe(`${VET_BASE}/resolve?method=${encodeURIComponent(method)}&network=eip155%3A42220&q=${encodeURIComponent(seller)}`);
  });

  it("encodes a resource id that contains a slash", async () => {
    const seller = "https://seller.example/slash-id";
    const id = "res/a/b";
    let decision = "";
    const fetchFn: typeof fetch = async (url, init) => {
      assertBearer(init);
      const href = String(url);
      if (href.includes("/resolve?")) return json({ resource: { resource_id: id } });
      decision = href;
      return json({ recommendation: "ALLOW" });
    };
    const result = await checkBeforePay(seller, "GET", envWith(), fetchFn);
    expect(result).toEqual({ checked: true, recommendation: "ALLOW", resourceId: id });
    expect(decision).toBe(`${VET_BASE}/resources/${encodeURIComponent(id)}/decision?role=payer&network=eip155%3A42220`);
  });

  it("drops the oldest cached id past 500", async () => {
    const fetchFn: typeof fetch = async (url) => {
      const href = String(url);
      if (href.includes("/resolve?")) {
        const q = new URL(href).searchParams.get("q") ?? "";
        return json({ resource: { resource_id: `id:${q}` } });
      }
      return json({ recommendation: "ALLOW" });
    };
    const env = envWith();
    for (let i = 0; i < 500; i++) {
      const result = await checkBeforePay(`https://seller.example/cap/${i}`, "GET", env, fetchFn);
      expect(result.resourceId).toBe(`id:https://seller.example/cap/${i}`);
    }
    await checkBeforePay("https://seller.example/cap/500", "GET", env, fetchFn);
    let resolves = 0;
    const counting: typeof fetch = async (url, init) => {
      if (String(url).includes("/resolve?")) resolves += 1;
      return fetchFn(url, init);
    };
    await checkBeforePay("https://seller.example/cap/1", "GET", env, counting);
    expect(resolves).toBe(0);
    await checkBeforePay("https://seller.example/cap/0", "GET", env, counting);
    expect(resolves).toBe(1);
  });

  const HOUR_MS = 60 * 60 * 1000;

  async function withClock(start: number, run: (advance: (ms: number) => void) => Promise<void>): Promise<void> {
    const realNow = Date.now;
    let now = start;
    Date.now = () => now;
    try {
      await run((ms) => {
        now += ms;
      });
    } finally {
      Date.now = realNow;
    }
  }

  it("resolves a cached id again after 1 hour", async () => {
    const seller = "https://seller.example/cache-old";
    let resolves = 0;
    const fetchFn: typeof fetch = async (url) => {
      if (String(url).includes("/resolve?")) {
        resolves += 1;
        return json({ resource: { resource_id: `res_old_${resolves}` } });
      }
      return json({ recommendation: "ALLOW" });
    };
    await withClock(1_700_000_000_000, async (advance) => {
      const first = await checkBeforePay(seller, "GET", envWith(), fetchFn);
      advance(HOUR_MS + 1);
      const second = await checkBeforePay(seller, "GET", envWith(), fetchFn);
      expect(first.resourceId).toBe("res_old_1");
      expect(second.resourceId).toBe("res_old_2");
      expect(resolves).toBe(2);
    });
  });

  it("keeps a cached id younger than 1 hour", async () => {
    const seller = "https://seller.example/cache-young";
    let resolves = 0;
    const fetchFn: typeof fetch = async (url) => {
      if (String(url).includes("/resolve?")) {
        resolves += 1;
        return json({ resource: { resource_id: "res_young" } });
      }
      return json({ recommendation: "ALLOW" });
    };
    await withClock(1_700_000_000_000, async (advance) => {
      const first = await checkBeforePay(seller, "GET", envWith(), fetchFn);
      advance(HOUR_MS - 1);
      const second = await checkBeforePay(seller, "GET", envWith(), fetchFn);
      expect(first.resourceId).toBe("res_young");
      expect(second.resourceId).toBe("res_young");
      expect(resolves).toBe(1);
    });
  });

  it("keeps a 5 second budget for bad VET402_TIMEOUT_MS values", async () => {
    const bad = ["", "0", "-1", "abc", "1e20", "6000"];
    const seen: number[] = [];
    const orig = AbortSignal.timeout;
    AbortSignal.timeout = (ms: number) => {
      seen.push(ms);
      return orig.call(AbortSignal, ms);
    };
    try {
      for (const raw of bad) {
        const seller = `https://seller.example/timeout-knob/${encodeURIComponent(raw || "empty")}`;
        const fetchFn: typeof fetch = async (url, init) => {
          expect(init?.signal?.aborted, raw).toBe(false);
          if (String(url).includes("/resolve?")) return json({ resource: { resource_id: "res_knob" } });
          return json({ recommendation: "ALLOW" });
        };
        const result = await checkBeforePay(seller, "GET", { ...envWith(), VET402_TIMEOUT_MS: raw }, fetchFn);
        expect(result).toEqual({ checked: true, recommendation: "ALLOW", resourceId: "res_knob" });
      }
      expect(seen).toEqual([5_000, 5_000, 5_000, 5_000, 5_000, 5_000]);
    } finally {
      AbortSignal.timeout = orig;
    }
  });

  it("uses the default resolve URL when VET402_BASE_URL is empty or whitespace", async () => {
    const seller = "https://seller.example/default-base";
    const expected = `https://vet402.com/api/v1/resolve?method=GET&network=eip155%3A42220&q=${encodeURIComponent(seller)}`;
    for (const base of ["", "   "]) {
      const seen: string[] = [];
      const fetchFn: typeof fetch = async (url) => {
        seen.push(String(url));
        return json({ endpoints: [] });
      };
      const result = await checkBeforePay(seller, "GET", { VET402_API_KEY: VET_KEY, VET402_BASE_URL: base }, fetchFn);
      expect(result.note).toBe("vet402: url not listed");
      expect(seen).toEqual([expected]);
    }
  });

  function hangUntilAbort(init?: RequestInit): Promise<Response> {
    return new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) {
        reject(new Error("missing signal"));
        return;
      }
      const abort = () => {
        const reason = signal.reason;
        reject(reason instanceof Error ? reason : new DOMException("The operation was aborted due to timeout", "TimeoutError"));
      };
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    });
  }

  function withDeadline<T>(ms: number, work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`still running after ${ms}ms`)), ms);
    });
    return Promise.race([work, limit]).finally(() => clearTimeout(timer));
  }

  it("fails open within one 5 second budget when fetch hangs until abort", async () => {
    const timeoutMs = 300;
    const env = { ...envWith(), VET402_TIMEOUT_MS: String(timeoutMs) };
    const seller = "https://seller.example/hang-budget";
    const started = Date.now();
    const result = await withDeadline(5_500, checkBeforePay(seller, "GET", env, (_url, init) => hangUntilAbort(init)));
    const elapsed = Date.now() - started;
    expect(result.checked).toBe(false);
    expect(result.note).toMatch(/aborted due to timeout/);
    expect(elapsed).toBeLessThan(5_500);
    expect(elapsed).toBeLessThan(timeoutMs + 1_000);

    const signals: AbortSignal[] = [];
    const shared = "https://seller.example/shared-budget";
    const fetchFn: typeof fetch = (url, init) => {
      const signal = init?.signal;
      expect(signal).toBeTruthy();
      signals.push(signal!);
      if (String(url).includes("/resolve?")) return Promise.resolve(json({ resource: { resource_id: "res_budget" } }));
      return hangUntilAbort(init);
    };
    const startedShared = Date.now();
    const second = await withDeadline(5_500, checkBeforePay(shared, "POST", env, fetchFn));
    const elapsedShared = Date.now() - startedShared;
    expect(second.checked).toBe(false);
    expect(second.note).toMatch(/aborted due to timeout/);
    expect(signals).toHaveLength(2);
    expect(signals[0]).toBe(signals[1]);
    expect(elapsedShared).toBeLessThan(5_500);
    expect(elapsedShared).toBeLessThan(timeoutMs + 1_000);
  });
});

const SELLER = "https://gateway.usebuy.ai/v1/browser/sessions";
const USDT = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e";
const account = privateKeyToAccount(("0x" + "11".repeat(32)) as `0x${string}`);
const caps = { maxActionMicros: USD(5), maxDailyMicros: USD(25) };
const NOW = new Date("2026-10-20T15:00:00Z");
const DAY = "2026-10-20";

function quoteFor(url: string): Quote {
  return {
    requirement: {
      scheme: "exact",
      network: "celo",
      maxAmountRequired: "4212",
      resource: url,
      payTo: "0x20faAca5F980E29639A0FCC6dcA6988E18ed333B",
      maxTimeoutSeconds: 300,
      asset: USDT,
      extra: { name: "Tether USD", version: "1" },
    },
    amount: 4212n,
  };
}

const VET_KEYS = ["VET402_API_KEY", "VET402_BASE_URL", "VET402_TIMEOUT_MS"] as const;

function saveVetEnv() {
  return Object.fromEntries(VET_KEYS.map((key) => [key, process.env[key]])) as Record<(typeof VET_KEYS)[number], string | undefined>;
}

function restoreVetEnv(saved: ReturnType<typeof saveVetEnv>) {
  for (const key of VET_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
}

async function withPayEnv(env: NodeJS.ProcessEnv, run: () => Promise<void>) {
  const saved = saveVetEnv();
  delete process.env.VET402_API_KEY;
  delete process.env.VET402_BASE_URL;
  delete process.env.VET402_TIMEOUT_MS;
  Object.assign(process.env, env);
  try {
    await run();
  } finally {
    restoreVetEnv(saved);
  }
}

describe("payRequest vet402", () => {
  const signed = vi.spyOn(account, "signTypedData");

  beforeEach(() => {
    signed.mockClear();
  });

  it("does not call vet402 when the key is missing", async () => {
    const urls: string[] = [];
    const fetchFn: typeof fetch = async (input, init) => {
      const href = String(input);
      urls.push(href);
      if (href.startsWith(VET_BASE) || href.includes("/resolve?") || href.includes("/decision?")) throw new Error(`vet402 called: ${href}`);
      expect(new Headers(init?.headers).get("x-payment")).toBeTruthy();
      return json({ ok: true });
    };
    const ledger = new MemoryLedger();
    await withPayEnv({}, async () => {
      const paid = await payRequest(
        { url: SELLER, body: { durationMinutes: 2 } },
        { account, quote: quoteFor(SELLER), maxAmount: 10_000n, ledger, caps, purpose: "buy browser 2m", now: () => NOW, fetch: fetchFn },
      );
      expect(paid.status).toBe(200);
    });
    expect(urls).toEqual([SELLER]);
    expect(signed).toHaveBeenCalledOnce();
    expect(await ledger.spent(DAY)).toBe(4212n);
  });

  it("pays on ALLOW and WARN, and does not pay on BLOCK", async () => {
    const cases = [
      { recommendation: "ALLOW", method: undefined },
      { recommendation: "WARN", method: "GET" as const },
      { recommendation: "BLOCK", method: "POST" as const },
    ];
    await withPayEnv(envWith(), async () => {
      for (const item of cases) {
        signed.mockClear();
        const seller = `${SELLER}/${item.recommendation}`;
        const id = `res_pay_${item.recommendation.toLowerCase()}`;
        const method = item.method ?? "POST";
        const urls: string[] = [];
        const payments: string[] = [];
        const fetchFn: typeof fetch = async (input, init) => {
          const href = String(input);
          urls.push(href);
          if (href.startsWith(VET_BASE)) {
            assertBearer(init);
            if (href.includes("/resolve?")) {
              expect(href).toBe(`${VET_BASE}/resolve?method=${encodeURIComponent(method)}&network=eip155%3A42220&q=${encodeURIComponent(seller)}`);
              return json({ resource: { resource_id: id } });
            }
            expect(href).toBe(`${VET_BASE}/resources/${id}/decision?role=payer&network=eip155%3A42220`);
            return json({ recommendation: item.recommendation });
          }
          const payment = new Headers(init?.headers).get("x-payment");
          if (payment) payments.push(payment);
          expect(href).toBe(seller);
          expect(init?.method).toBe(method);
          return json({ ok: true });
        };
        const ledger = new MemoryLedger();
        const request = { url: seller, ...(item.method ? { method: item.method } : {}), body: { durationMinutes: 2 } };
        const options = { account, quote: quoteFor(seller), maxAmount: 10_000n, ledger, caps, purpose: "buy", now: () => NOW, fetch: fetchFn };
        if (item.recommendation === "BLOCK") {
          let caught: unknown;
          try {
            await payRequest(request, options);
          } catch (e) {
            caught = e;
          }
          expect(caught).toBeInstanceOf(Vet402BlockError);
          expect(caught).not.toBeInstanceOf(PaymentUncertainError);
          const err = caught as Vet402BlockError;
          expect(err.message).toContain("vet402");
          expect(err.message).toContain(id);
          expect(err.resourceId).toBe(id);
          expect(err.url).toBe(seller);
          expect(urls.some((url) => url === seller)).toBe(false);
          expect(payments).toEqual([]);
          expect(signed).not.toHaveBeenCalled();
          expect(await ledger.spent(DAY)).toBe(0n);
        } else {
          const paid = await payRequest(request, options);
          expect(paid).toMatchObject({ status: 200, amount: 4212n });
          expect(payments).toHaveLength(1);
          expect(JSON.parse(Buffer.from(payments[0]!, "base64").toString("utf8")).payload.signature).toEqual(expect.any(String));
          expect(signed).toHaveBeenCalledOnce();
          expect(await ledger.spent(DAY)).toBe(4212n);
        }
      }
    });
  });

  it("still pays when resolve has no resource, returns 500, or times out", async () => {
    const cases: { name: string; respond: () => Response | Promise<Response> }[] = [
      { name: "unlisted", respond: () => json({ endpoints: [] }) },
      { name: "http-500", respond: () => new Response("down", { status: 500 }) },
      {
        name: "timeout",
        respond: () => {
          throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        },
      },
    ];
    await withPayEnv(envWith(), async () => {
      for (const item of cases) {
        signed.mockClear();
        const seller = `${SELLER}/pay-${item.name}`;
        const urls: string[] = [];
        const fetchFn: typeof fetch = async (input, init) => {
          const href = String(input);
          urls.push(href);
          if (href.startsWith(VET_BASE)) {
            assertBearer(init);
            expect(href).toMatch(/\/resolve\?method=POST/);
            expect(new URL(href).searchParams.get("q")).toBe(seller);
            return item.respond();
          }
          expect(href).toBe(seller);
          expect(new Headers(init?.headers).get("x-payment")).toBeTruthy();
          return json({ ok: true });
        };
        const ledger = new MemoryLedger();
        const paid = await payRequest(
          { url: seller, method: "POST", body: { durationMinutes: 2 } },
          { account, quote: quoteFor(seller), maxAmount: 10_000n, ledger, caps, purpose: "buy", now: () => NOW, fetch: fetchFn },
        );
        expect(paid.status, item.name).toBe(200);
        expect(urls.filter((url) => url === seller), item.name).toHaveLength(1);
        expect(signed, item.name).toHaveBeenCalledOnce();
        expect(await ledger.spent(DAY), item.name).toBe(4212n);
      }
    });
  });

  it("still refuses a price above the limit before calling vet402", async () => {
    const urls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      urls.push(String(input));
      throw new Error("fetch called");
    };
    const ledger = new MemoryLedger();
    await withPayEnv(envWith(), async () => {
      await expect(
        payRequest(
          { url: SELLER },
          { account, quote: quoteFor(SELLER), maxAmount: 4_000n, ledger, caps, purpose: "x", now: () => NOW, fetch: fetchFn },
        ),
      ).rejects.toBeInstanceOf(PriceTooHighError);
    });
    expect(urls).toEqual([]);
    expect(signed).not.toHaveBeenCalled();
    expect(await ledger.spent(DAY)).toBe(0n);
  });
});

const V2_SELLER = "https://seller.example/api/x402/rates";
const V2_PAY_TO = "0x7e0316b2533F6dF2E651295A9B11481BB8346c3c";
const v2Account = privateKeyToAccount(("0x" + "22".repeat(32)) as `0x${string}`);

function v2Challenge(): Response {
  const accepts = priceOptions(5_000n, { wBRL: 5.45 }, V2_PAY_TO).map((o) => {
    const p = o.price as { asset: string; amount: string; extra: Record<string, unknown> };
    return { scheme: "exact", network: o.network, asset: p.asset, amount: p.amount, payTo: V2_PAY_TO, maxTimeoutSeconds: 120, extra: p.extra };
  });
  const pr = { x402Version: 2, error: "Payment required", resource: { url: V2_SELLER, description: "rates", mimeType: "application/json" }, accepts };
  return new Response("{}", { status: 402, headers: { "PAYMENT-REQUIRED": Buffer.from(JSON.stringify(pr)).toString("base64") } });
}

describe("payV2 vet402", () => {
  const signed = vi.spyOn(v2Account, "signTypedData");

  beforeEach(() => {
    signed.mockClear();
  });

  async function quoted() {
    return quoteV2(V2_SELLER, TOKENS.USDT.address, async () => v2Challenge());
  }

  it("does not call vet402 when the key is missing", async () => {
    const urls: string[] = [];
    const fetchFn: typeof fetch = async (input, init) => {
      const href = String(input);
      urls.push(href);
      if (href.startsWith(VET_BASE) || href.includes("/resolve?") || href.includes("/decision?")) throw new Error(`vet402 called: ${href}`);
      expect(new Headers(init?.headers).get("payment-signature")).toBeTruthy();
      return json({ ok: true });
    };
    const ledger = new MemoryLedger();
    const quote = await quoted();
    await withPayEnv({}, async () => {
      const paid = await payV2(V2_SELLER, {
        account: v2Account,
        quote,
        maxAmount: 10_000n,
        usdMicros: 5_000n,
        ledger,
        caps,
        purpose: "pay v2",
        now: () => NOW,
        fetch: fetchFn,
      });
      expect(paid).toMatchObject({ status: 200, amount: 5000n, body: { ok: true } });
    });
    expect(urls).toEqual([V2_SELLER]);
    expect(signed).toHaveBeenCalledOnce();
    expect(await ledger.spent(DAY)).toBe(5_000n);
  });

  it("pays on ALLOW and resolves with method GET", async () => {
    const id = "res_pay_v2_allow";
    const urls: string[] = [];
    const fetchFn: typeof fetch = async (input, init) => {
      const href = String(input);
      urls.push(href);
      if (href.startsWith(VET_BASE)) {
        assertBearer(init);
        if (href.includes("/resolve?")) {
          expect(href).toBe(`${VET_BASE}/resolve?method=GET&network=eip155%3A42220&q=${encodeURIComponent(V2_SELLER)}`);
          return json({ resource: { resource_id: id } });
        }
        expect(href).toBe(`${VET_BASE}/resources/${encodeURIComponent(id)}/decision?role=payer&network=eip155%3A42220`);
        return json({ recommendation: "ALLOW" });
      }
      expect(href).toBe(V2_SELLER);
      expect(init?.method).toBeUndefined();
      expect(new Headers(init?.headers).get("payment-signature")).toBeTruthy();
      return json({ ok: true });
    };
    const ledger = new MemoryLedger();
    const reserve = vi.spyOn(ledger, "reserve");
    const quote = await quoted();
    await withPayEnv(envWith(), async () => {
      const paid = await payV2(V2_SELLER, {
        account: v2Account,
        quote,
        maxAmount: 10_000n,
        usdMicros: 5_000n,
        ledger,
        caps,
        purpose: "pay v2",
        now: () => NOW,
        fetch: fetchFn,
      });
      expect(paid).toMatchObject({ status: 200, amount: 5000n, body: { ok: true } });
    });
    expect(urls.filter((url) => url === V2_SELLER)).toHaveLength(1);
    expect(reserve).toHaveBeenCalledOnce();
    expect(signed).toHaveBeenCalledOnce();
    expect(await ledger.spent(DAY)).toBe(5_000n);
  });

  it("does not reserve, sign, or fetch the seller on BLOCK", async () => {
    const id = "res_pay_v2_block";
    const urls: string[] = [];
    const fetchFn: typeof fetch = async (input, init) => {
      const href = String(input);
      urls.push(href);
      if (href.startsWith(VET_BASE)) {
        assertBearer(init);
        if (href.includes("/resolve?")) {
          expect(href).toBe(`${VET_BASE}/resolve?method=GET&network=eip155%3A42220&q=${encodeURIComponent(V2_SELLER)}`);
          return json({ resource: { resource_id: id } });
        }
        expect(href).toBe(`${VET_BASE}/resources/${encodeURIComponent(id)}/decision?role=payer&network=eip155%3A42220`);
        return json({ recommendation: "BLOCK" });
      }
      throw new Error(`seller fetched: ${href}`);
    };
    const ledger = new MemoryLedger();
    const reserve = vi.spyOn(ledger, "reserve");
    const quote = await quoted();
    await withPayEnv(envWith(), async () => {
      let caught: unknown;
      try {
        await payV2(V2_SELLER, {
          account: v2Account,
          quote,
          maxAmount: 10_000n,
          usdMicros: 5_000n,
          ledger,
          caps,
          purpose: "pay v2",
          now: () => NOW,
          fetch: fetchFn,
        });
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(Vet402BlockError);
      expect(caught).not.toBeInstanceOf(PaymentUncertainError);
      const err = caught as Vet402BlockError;
      expect(err.url).toBe(V2_SELLER);
      expect(err.resourceId).toBe(id);
      expect(err.message).toContain(id);
    });
    expect(urls.some((url) => url === V2_SELLER)).toBe(false);
    expect(reserve).not.toHaveBeenCalled();
    expect(signed).not.toHaveBeenCalled();
    expect(await ledger.spent(DAY)).toBe(0n);
  });
});
