import { describe, expect, it } from "vitest";
import type { Hex } from "viem";
import { TOKENS } from "@arbolito/config";
import type { Call } from "../src/lib/miniapp/contract";
import { forWallet, miniT } from "../src/i18n/miniapp";
import { hasNetworkFees, spendableBalance } from "../src/lib/miniapp/client/derive";
import { checkFeeReserve } from "../src/lib/miniapp/server/fees";
import { createApiClient } from "../src/lib/miniapp/client/api";
import {
  ConnectError,
  connectInjected,
  createInjectedWallet,
  discoverWallets,
  ensureCelo,
  isPlainAccount,
  legacyWalletName,
  paysFeesInDollars,
  sendCallsInOrder,
  txLink,
  type Eip1193Provider,
  type ReceiptWaiter,
} from "../src/lib/miniapp/client/wallet";
import { ACCOUNT as RIG_ACCOUNT, makeRig } from "./miniapp-helpers";

const ACCOUNT = "0x1111111111111111111111111111111111111111" as const;
const NO_CODE = async () => "0x" as Hex;

/** A browser wallet (MetaMask-like): starts on `chain`, records every request, can refuse or not know Celo. */
function browserWallet(opts: { chain?: string; refuseSwitch?: boolean; unknownChain?: boolean; refuseAccounts?: boolean; accounts?: string[] } = {}) {
  let chain = opts.chain ?? "0xa4ec";
  const calls: { method: string; params?: unknown }[] = [];
  const provider: Eip1193Provider & { isMetaMask: boolean } = {
    isMetaMask: true,
    async request({ method, params }) {
      calls.push({ method, params });
      if (method === "eth_chainId") return chain;
      if (method === "eth_accounts") return opts.accounts ?? [ACCOUNT];
      if (method === "eth_requestAccounts") {
        if (opts.refuseAccounts) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        return opts.accounts ?? [ACCOUNT];
      }
      if (method === "wallet_switchEthereumChain") {
        if (opts.refuseSwitch) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        if (opts.unknownChain) throw Object.assign(new Error("Unrecognized chain ID"), { code: 4902 });
        chain = (params as { chainId: string }[])[0]!.chainId;
        return null;
      }
      if (method === "wallet_addEthereumChain") {
        chain = (params as { chainId: string }[])[0]!.chainId;
        return null;
      }
      if (method === "eth_sendTransaction") return `0x${"ab".repeat(32)}`;
      if (method === "eth_signTypedData_v4") return `0x${"cd".repeat(65)}`;
      throw new Error(`unexpected ${method}`);
    },
  };
  return { provider, calls, chain: () => chain };
}

/** A window where wallets answer EIP-6963's request with their announcement. */
function fakeWindow(announce: { info: Record<string, unknown>; provider: Eip1193Provider }[], ethereum?: Eip1193Provider) {
  const w = new EventTarget() as EventTarget & { ethereum?: Eip1193Provider };
  w.ethereum = ethereum;
  w.addEventListener("eip6963:requestProvider", () => {
    for (const a of announce) w.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: a }));
  });
  return w as unknown as Window & { ethereum?: Eip1193Provider };
}

describe("finding wallets outside MiniPay", () => {
  it("lists each EIP-6963 wallet once, skips MiniPay, keeps only data: icons, and adds an unannounced window.ethereum", async () => {
    const mm = browserWallet().provider;
    const rabby = browserWallet().provider;
    const legacy = { ...browserWallet().provider, isMetaMask: false, isCoinbaseWallet: true } as Eip1193Provider;
    const minipay = { ...browserWallet().provider, isMiniPay: true };
    const w = fakeWindow(
      [
        { info: { rdns: "io.metamask", name: "MetaMask", icon: "data:image/svg+xml;base64,AAAA" }, provider: mm },
        { info: { rdns: "io.metamask", name: "MetaMask again" }, provider: mm },
        { info: { rdns: "io.rabby", name: "Rabby", icon: "https://evil.example/icon.png" }, provider: rabby },
        { info: { rdns: "com.minipay", name: "MiniPay" }, provider: minipay },
        { info: { rdns: "x.noname", name: "  " }, provider: rabby },
      ],
      legacy,
    );
    const found = await discoverWallets(5, w);
    expect(found.map((x) => [x.id, x.name, x.icon ?? null])).toEqual([
      ["io.metamask", "MetaMask", "data:image/svg+xml;base64,AAAA"],
      ["io.rabby", "Rabby", null],
      ["injected", "Coinbase Wallet", null],
    ]);
  });

  it("does not list window.ethereum twice when it also announced itself, and never lists MiniPay's", async () => {
    const mm = browserWallet().provider;
    expect((await discoverWallets(5, fakeWindow([{ info: { rdns: "io.metamask", name: "MetaMask" }, provider: mm }], mm))).map((x) => x.id)).toEqual(["io.metamask"]);
    expect(await discoverWallets(5, fakeWindow([], { ...mm, isMiniPay: true }))).toEqual([]);
  });

  it("names wallets that only set flags (Rabby also claims to be MetaMask)", () => {
    expect(legacyWalletName({ isRabby: true, isMetaMask: true })).toBe("Rabby");
    expect(legacyWalletName({ isMetaMask: true })).toBe("MetaMask");
    expect(legacyWalletName({})).toBe("");
    expect(legacyWalletName({ isTokenPocket: true })).toBe("TokenPocket");
  });
});

describe("connecting a wallet outside MiniPay", () => {
  it("asks for the account, moves the wallet to Celo, and accepts a plain account", async () => {
    const w = browserWallet({ chain: "0x1" });
    expect(await connectInjected(w.provider, { prompt: true, getCode: NO_CODE })).toBe(ACCOUNT);
    expect(w.calls.map((c) => c.method)).toContain("eth_requestAccounts");
    expect(w.chain()).toBe("0xa4ec");
  });

  it("adds Celo when the wallet doesn't know it", async () => {
    const w = browserWallet({ chain: "0x1", unknownChain: true });
    await connectInjected(w.provider, { prompt: true, getCode: NO_CODE });
    expect(w.calls.some((c) => c.method === "wallet_addEthereumChain")).toBe(true);
    expect(w.chain()).toBe("0xa4ec");
  });

  it("says why it couldn't connect: refused, wrong network, smart-contract account, no account", async () => {
    const reason = (p: Promise<unknown>) => p.then(() => "connected", (e: unknown) => (e instanceof ConnectError ? e.reason : "other"));
    expect(await reason(connectInjected(browserWallet({ refuseAccounts: true }).provider, { prompt: true, getCode: NO_CODE }))).toBe("rejected");
    expect(await reason(connectInjected(browserWallet({ chain: "0x1", refuseSwitch: true }).provider, { prompt: true, getCode: NO_CODE }))).toBe("chain");
    expect(await reason(connectInjected(browserWallet().provider, { prompt: true, getCode: async () => "0x6080604052" }))).toBe("contract");
    expect(await reason(connectInjected(browserWallet({ accounts: [] }).provider, { prompt: false, getCode: NO_CODE }))).toBe("no-account");
  });

  it("a returning visit reuses the shared account without a popup or a network switch", async () => {
    const w = browserWallet({ chain: "0x1" });
    expect(await connectInjected(w.provider, { prompt: false, getCode: NO_CODE })).toBe(ACCOUNT);
    expect(w.calls.map((c) => c.method)).toEqual(["eth_accounts"]);
  });

  it("an EIP-7702 account (a delegation, still its own key) is a plain account", async () => {
    expect(await isPlainAccount(ACCOUNT, async () => "0xef0100aabbccddeeff00112233445566778899aabbcc")).toBe(true);
    expect(await isPlainAccount(ACCOUNT, async () => undefined)).toBe(true);
    expect(await isPlainAccount(ACCOUNT, async () => "0x6080")).toBe(false);
  });
});

describe("sending from a wallet outside MiniPay", () => {
  const call: Call = { to: "0x0000000000000000000000000000000000000002", data: "0x3593564cbb", value: "0", label: "swap" };
  const ok: ReceiptWaiter = { wait: async () => "success" };

  it("sends without a fee currency (fees in CELO) after putting the wallet back on Celo", async () => {
    const w = browserWallet({ chain: "0x1" });
    const wallet = createInjectedWallet(w.provider, ACCOUNT, "MetaMask");
    const out = await sendCallsInOrder([call], wallet.sender, ok);
    expect(out.kind).toBe("sent");
    const sent = w.calls.find((c) => c.method === "eth_sendTransaction")!.params as Record<string, unknown>[];
    expect(sent[0]!.feeCurrency).toBeUndefined();
    expect(w.calls.findIndex((c) => c.method === "wallet_switchEthereumChain")).toBeLessThan(w.calls.findIndex((c) => c.method === "eth_sendTransaction"));
    expect([wallet.kind, wallet.gas, wallet.name]).toEqual(["injected", "celo", "MetaMask"]);
  });

  it("TokenPocket pays fees in a dollar: the USDT adapter goes out as feeCurrency, as in MiniPay", async () => {
    const w = browserWallet();
    const tp = { id: "injected", name: "TokenPocket", provider: Object.assign(w.provider, { isTokenPocket: true }) };
    expect(paysFeesInDollars(tp)).toBe(true);
    expect(paysFeesInDollars({ id: "pro.tokenpocket", name: "TP", provider: browserWallet().provider })).toBe(true);
    expect(paysFeesInDollars({ id: "io.metamask", name: "MetaMask", provider: browserWallet().provider })).toBe(false);
    const adapter = "0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72" as const;
    const wallet = createInjectedWallet(tp.provider, ACCOUNT, tp.name, () => adapter);
    expect((await sendCallsInOrder([call], wallet.sender, ok)).kind).toBe("sent");
    const sent = w.calls.find((c) => c.method === "eth_sendTransaction")!.params as Record<string, unknown>[];
    expect(String(sent[0]!.feeCurrency).toLowerCase()).toBe(adapter.toLowerCase());
    expect([wallet.kind, wallet.gas]).toEqual(["injected", "dollar"]);
  });

  it("refusing the switch to Celo cancels: nothing is sent", async () => {
    const w = browserWallet({ chain: "0x1", refuseSwitch: true });
    const out = await sendCallsInOrder([call], createInjectedWallet(w.provider, ACCOUNT, "MetaMask").sender, ok);
    expect(out).toEqual({ kind: "cancelled", hashes: [], atIndex: 0 });
    expect(w.calls.some((c) => c.method === "eth_sendTransaction")).toBe(false);
  });

  it("puts the wallet on Celo before a typed signature (wallets refuse another chain's domain)", async () => {
    const w = browserWallet({ chain: "0x1" });
    await createInjectedWallet(w.provider, ACCOUNT, "MetaMask").signer.signTypedData({ domain: { chainId: 42220 } });
    expect(w.chain()).toBe("0xa4ec");
    await expect(ensureCelo(browserWallet({ chain: "0x1", refuseSwitch: true }).provider)).rejects.toMatchObject({ code: 4001 });
  });

  it("has no contacts picker and links transactions to Celoscan", async () => {
    expect(await createInjectedWallet(browserWallet().provider, ACCOUNT, "").requestContact()).toBeNull();
    expect(txLink("injected", "0xabc")).toBe("https://celoscan.io/tx/0xabc");
    expect(txLink("minipay", "0xabc", true)).toBe("https://link.minipay.xyz/receipt?tx=0xabc&celebrate");
  });
});

describe("network fees in CELO", () => {
  const bal = (celoWei?: string) => ({ account: ACCOUNT, balances: [{ sym: "USDT", amount: "5000000", decimals: 6 }], usdMicros: {}, blockNumber: "1", networkFeeMicros: "5000000", ...(celoWei !== undefined ? { celoWei } : {}) }) as never;

  it("needs 0.1 CELO and keeps no dollar reserve", () => {
    expect(hasNetworkFees(bal("100000000000000000"), "celo")).toBe(true);
    expect(hasNetworkFees(bal("99999999999999999"), "celo")).toBe(false);
    expect(hasNetworkFees(bal(), "celo")).toBeNull();
    expect(hasNetworkFees(bal("0"))).toBe(true); // MiniPay: its dollars pay, CELO doesn't matter
    expect(spendableBalance(bal(), "USDT", "celo")).toBe(5_000_000n);
    expect(spendableBalance(bal(), "USDT")).toBe(4_950_000n);
  });

  it("the server checks CELO, not dollars, for a wallet outside MiniPay", async () => {
    const rig = makeRig();
    rig.chain.balances.set(`${TOKENS.USDT.address}:${RIG_ACCOUNT}`.toLowerCase(), 5_000_000n);
    // The whole dollar balance can go: fees come out of CELO.
    rig.chain.celo.set(RIG_ACCOUNT.toLowerCase(), 10n ** 17n);
    await expect(checkFeeReserve(rig.deps, RIG_ACCOUNT, "USDT", 5_000_000n, "celo")).resolves.toBeUndefined();
    await expect(checkFeeReserve(rig.deps, RIG_ACCOUNT, "USDT", 5_000_000n)).rejects.toMatchObject({ code: "fee_reserve" });
    rig.chain.celo.set(RIG_ACCOUNT.toLowerCase(), 10n ** 16n);
    await expect(checkFeeReserve(rig.deps, RIG_ACCOUNT, "wARS", 10n ** 18n, "celo")).rejects.toMatchObject({ code: "network_fee_required" });
  });
});

describe("the API client outside MiniPay", () => {
  it("tells the server fees are in CELO on prepare, send and chat, and names the wallet to the chat", async () => {
    const bodies: Record<string, unknown> = {};
    const fetch = async (url: string, init?: RequestInit) => {
      bodies[url.replace("/api/miniapp", "")] = init?.body ? JSON.parse(String(init.body)) : undefined;
      return new Response("{}", { status: 500 });
    };
    const api = createApiClient({ fetch, wallet: { gas: "celo", name: "MetaMask" } });
    const quoteId = "00000000-0000-4000-8000-000000000000";
    await api.prepare({ quoteId, account: ACCOUNT }).catch(() => null);
    await api.sendPrepare({ account: ACCOUNT, recipient: "0x2222222222222222222222222222222222222222", from: "USDT", to: "USDT", amount: "1" }).catch(() => null);
    await api.chat({ account: ACCOUNT, lang: "en", text: "hi" }).catch(() => null);
    expect(bodies["/prepare"]).toMatchObject({ gas: "celo" });
    expect(bodies["/send/prepare"]).toMatchObject({ gas: "celo" });
    expect(bodies["/chat"]).toMatchObject({ gas: "celo", wallet: "MetaMask" });
    // MiniPay's client sends neither.
    const plain = createApiClient({ fetch });
    await plain.prepare({ quoteId, account: ACCOUNT }).catch(() => null);
    expect(bodies["/prepare"]).not.toHaveProperty("gas");
  });
});

describe("copy for a wallet outside MiniPay", () => {
  it("MiniPay's copy is unchanged", () => {
    const t = miniT("es");
    expect(forWallet(t, "es", { kind: "minipay", name: "MiniPay" })).toBe(t);
    expect(forWallet(t, "es", null)).toBe(t);
  });

  it("names the connected wallet where the text means the payer's wallet", () => {
    const en = forWallet(miniT("en"), "en", { kind: "injected", name: "MetaMask" });
    expect(en.confirmMP).toBe("Confirm in MetaMask");
    expect(en.toastCancelled).toBe("You cancelled in MetaMask. No money moved.");
    expect(en.walletName).toBe("MetaMask");
    // What only MiniPay has gets its own words; the MiniPay gate and someone else's MiniPay stay as written.
    expect(en.networkFeeNote).toContain("CELO");
    expect(en.addNetworkFees).toBe("Copy my address");
    expect(en.seeInMP).toBe("See on Celoscan");
    expect(en.noMpTitle).toBe(miniT("en").noMpTitle);
    expect(en.ctNoAddr).toBe(miniT("en").ctNoAddr);
    const pt = forWallet(miniT("pt"), "pt", { kind: "injected", name: "Rabby" });
    expect(pt.toastMP).toBe("Abrindo o Rabby…");
  });

  it("a wallet paying fees in a dollar gets the dollar fee notes, in its own name", () => {
    for (const lang of ["es", "pt", "en"] as const) {
      const d = forWallet(miniT(lang), lang, { kind: "injected", name: "TokenPocket", gas: "dollar" });
      expect(d.networkFeeNote).toContain("US$ 0");
      expect(d.networkFeeNote).toContain("TokenPocket");
      expect(d.networkFeeNote).not.toContain("CELO");
      expect(d.feeReserveNote).not.toContain("CELO");
    }
  });

  it("the CELO fee note still points to MiniPay inside a named wallet", () => {
    for (const lang of ["es", "pt", "en"] as const) {
      const note = forWallet(miniT(lang), lang, { kind: "injected", name: "TokenPocket" }).networkFeeNote;
      expect(note).toContain("CELO");
      expect(note).toContain("MiniPay");
      expect(note).not.toContain("TokenPocket");
    }
  });

  it("an unnamed wallet reads naturally in each language", () => {
    const es = forWallet(miniT("es"), "es", { kind: "injected", name: "" });
    expect(es.confirmMP).toBe("Confirmar en tu billetera");
    expect(es.notSent.startsWith("Tu billetera no envió")).toBe(true);
    const pt = forWallet(miniT("pt"), "pt", { kind: "injected", name: "" });
    expect(pt.confirmMP).toBe("Confirmar na sua carteira");
    expect(pt.toastMP).toBe("Abrindo a sua carteira…");
    expect(pt.notSent.startsWith("A sua carteira não enviou")).toBe(true);
    const en = forWallet(miniT("en"), "en", { kind: "injected", name: "" });
    expect(en.confirmMP).toBe("Confirm in your wallet");
    expect(en.walletName).toBe("browser wallet");
    for (const d of [es, pt, en]) for (const [k, v] of Object.entries(d)) if (typeof v === "string" && !["copyAppLink", "handoffNote", "noMpTitle", "noMpBody", "noMp1", "noMp2", "noMp3", "openMP", "lookupOk", "lookupNo", "askAddrMsg", "ctNoAddr", "fromPhone", "mpRef", "networkFeeNote"].includes(k)) expect(v, k).not.toContain("MiniPay");
  });
});
