/**
 * Wallet layer. The user's own wallet signs and sends every transaction: MiniPay (connects on its
 * own, fees in dollars) or another wallet in the browser, connected with a button (fees in CELO).
 * The wallet's confirmation is the only approval. Nothing here sends unless a real provider is
 * injected (or a test/mock passes its own fake), and nothing retries a send on its own.
 */
import { createPublicClient, createWalletClient, custom, http, toHex, type Address, type Hex } from "viem";
import { celo } from "viem/chains";
import type { Call } from "../contract";
import type { NeedsProof } from "./api";
import type { Sym } from "../contract";

export interface Eip1193Provider {
  request(args: { method: string; params?: unknown }): Promise<unknown>;
  isMiniPay?: boolean;
}

/** The injected provider, read without a global `Window` augmentation (other pages declare their own). */
const injected = (): { ethereum?: Eip1193Provider } | undefined => (typeof window === "undefined" ? undefined : (window as unknown as { ethereum?: Eip1193Provider }));

export const CELO_CHAIN_ID = 42220;
/** Public RPC for receipts (never a keyed server URL). */
export const PUBLIC_RPC = "https://forno.celo.org";

/**
 * Fee-abstraction adapters for the 6-decimal dollars (pass the adapter, not the token, as
 * `feeCurrency`). Mirrors packages/config/src/tokens.ts and docs/04-reference.md, also listed in
 * MiniPay's send-transaction docs; a unit test asserts they match the config package.
 */
export const FEE_ADAPTERS: Partial<Record<Sym, Address>> = {
  USDT: "0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72",
  USDC: "0x2F25deB3848C207fc8E0c34035B3Ba7fC157602B",
  USAT: "0x0357EE22278c922e1D36cFe6b899269b161880C4",
};

/** Picks the fee adapter of the dollar the user holds most of (USDT if none). MiniPay may override it. */
export function pickFeeCurrency(balances: { sym: Sym; amount: string }[] | undefined): Address {
  let best: { sym: Sym; amount: bigint } | null = null;
  for (const b of balances ?? []) {
    if (!FEE_ADAPTERS[b.sym]) continue;
    const a = BigInt(b.amount);
    if (a > 0n && (!best || a > best.amount)) best = { sym: b.sym, amount: a };
  }
  return FEE_ADAPTERS[best?.sym ?? "USDT"]!;
}

export type Environment = { kind: "minipay"; provider: Eip1193Provider } | { kind: "none" };

/** MiniPay injects window.ethereum with isMiniPay. Any other wallet counts as "open from MiniPay". */
export function detectMiniPay(w: { ethereum?: Eip1193Provider } | undefined = injected()): Environment {
  const eth = w?.ethereum;
  return eth && eth.isMiniPay === true ? { kind: "minipay", provider: eth } : { kind: "none" };
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/**
 * Auto-connect: MiniPay exposes the account without a prompt, so there is no connect button and no
 * "connecting" state. eth_accounts first; eth_requestAccounts only if MiniPay hasn't exposed it yet.
 */
export async function getAccount(provider: Eip1193Provider): Promise<Address> {
  const first = (r: unknown) => (Array.isArray(r) && typeof r[0] === "string" && ADDRESS_RE.test(r[0]) ? (r[0] as Address) : null);
  const a = first(await provider.request({ method: "eth_accounts" }));
  if (a) return a;
  const b = first(await provider.request({ method: "eth_requestAccounts" }));
  if (b) return b;
  throw new Error("MiniPay exposed no account");
}

/** True for EIP-1193 4001 / viem's UserRejectedRequestError anywhere in the cause chain. */
export function isUserRejection(e: unknown): boolean {
  let cur: unknown = e;
  for (let depth = 0; cur && depth < 8; depth++) {
    const o = cur as { code?: unknown; name?: unknown; cause?: unknown };
    if (o.code === 4001 || o.name === "UserRejectedRequestError") return true;
    cur = o.cause;
  }
  return false;
}

// ── The call sequencer ─────────────────────────────────────────────────────

export interface TxSender {
  /** Sends one call through the wallet (MiniPay shows its sheet) and returns the tx hash. */
  send(call: Call, index: number): Promise<Hex>;
  /** The sending account, so a send that errors without a hash can be checked onchain. */
  account?: Address;
}
export interface ReceiptWaiter {
  /** Waits for the receipt. Throws on timeout/RPC failure (the outcome is then unknown). */
  wait(hash: Hex): Promise<"success" | "reverted">;
  /** The account's nonce at the latest block: if it never moves, a send that errored went nowhere. */
  nonce?(account: Address): Promise<number>;
  /** Recover only an exact mined call after the provider lost its response. Never broadcasts. */
  findCall?(account: Address, nonce: number, call: Call): Promise<Hex | null>;
}

export type SendOutcome =
  | { kind: "sent"; hashes: Hex[] }
  /** The user rejected in MiniPay. Calls before `atIndex` (if any) went through; nothing was swapped or paid. */
  | { kind: "cancelled"; hashes: Hex[]; atIndex: number }
  /** A tx reverted onchain: the swap or payment didn't happen. */
  | { kind: "failed"; hashes: Hex[]; atIndex: number; reason: "reverted" }
  /** We can't tell whether the tx went out (send error that isn't a rejection, or receipt timeout). Never retry blindly. */
  | { kind: "failed"; hashes: Hex[]; atIndex: number; reason: "unknown"; error: string }
  /** MiniPay errored without a hash and the account's nonce didn't move: call `atIndex` never went out. */
  | { kind: "failed"; hashes: Hex[]; atIndex: number; reason: "not-sent"; error: string };

export interface SettleOptions {
  /** How long the nonce must stay put before "not sent" (Celo blocks are ~1 s). */
  settleMs?: number;
  pollMs?: number;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * After a send error with no hash: true only if the account's mined nonce stays at `before` for
 * `settleMs`. Any RPC failure, or a nonce that moved, means we can't say (the caller keeps "unknown").
 */
async function stayedUnsent(waiter: ReceiptWaiter, account: Address, before: number, o: SettleOptions): Promise<boolean> {
  const settleMs = o.settleMs ?? 12_000;
  const pollMs = o.pollMs ?? 2_000;
  try {
    for (let waited = 0; ; waited += pollMs) {
      if ((await waiter.nonce!(account)) !== before) return false;
      if (waited >= settleMs) return true;
      await pause(pollMs);
    }
  } catch {
    return false;
  }
}

export interface SequencerHooks {
  /** Called right after MiniPay returns a hash for call `index`. */
  onSent?(index: number, hash: Hex): void;
  /** Called after call `index`'s receipt succeeded. */
  onConfirmed?(index: number, hash: Hex): void;
}

/** Sends each call in order, waiting for each receipt before the next (approval first, then swap). */
export async function sendCallsInOrder(
  calls: readonly Call[],
  sender: TxSender,
  waiter: ReceiptWaiter,
  hooks: SequencerHooks = {},
  settle: SettleOptions = {},
): Promise<SendOutcome> {
  const hashes: Hex[] = [];
  const account = sender.account;
  for (let i = 0; i < calls.length; i++) {
    let hash: Hex;
    // Each call waits for the previous receipt, so the mined nonce before a send is a fixed baseline.
    const before = account && waiter.nonce ? await waiter.nonce(account).catch(() => null) : null;
    try {
      hash = await sender.send(calls[i]!, i);
    } catch (e) {
      if (isUserRejection(e)) return { kind: "cancelled", hashes, atIndex: i };
      const error = e instanceof Error ? e.message : String(e);
      const recovered = account && before !== null && waiter.findCall
        ? await waiter.findCall(account, before, calls[i]!).catch(() => null)
        : null;
      if (recovered) {
        hash = recovered;
      } else {
        // Some MiniPay dismissals don't arrive as 4001. If nothing left the wallet, say so.
        if (account && before !== null && (await stayedUnsent(waiter, account, before, settle))) return { kind: "failed", hashes, atIndex: i, reason: "not-sent", error };
        return { kind: "failed", hashes, atIndex: i, reason: "unknown", error };
      }
    }
    hashes.push(hash);
    hooks.onSent?.(i, hash);
    let status: "success" | "reverted";
    try {
      status = await waiter.wait(hash);
    } catch (e) {
      return { kind: "failed", hashes, atIndex: i, reason: "unknown", error: e instanceof Error ? e.message : String(e) };
    }
    if (status !== "success") return { kind: "failed", hashes, atIndex: i, reason: "reverted" };
    hooks.onConfirmed?.(i, hash);
  }
  return { kind: "sent", hashes };
}

/** A sender backed by a viem wallet client over the injected provider, on Celo. */
export function createViemSender(provider: Eip1193Provider, account: Address, feeCurrency?: () => Address | undefined): TxSender {
  const wallet = createWalletClient({ account, chain: celo, transport: custom(provider, { retryCount: 0 }) });
  return {
    account,
    async send(call) {
      const fc = feeCurrency?.();
      return wallet.sendTransaction({
        account,
        chain: celo,
        to: call.to as Address,
        data: call.data as Hex,
        value: BigInt(call.value),
        ...(fc ? { feeCurrency: fc } : {}),
      });
    },
  };
}

export function createFornoWaiter(timeoutMs = 90_000): ReceiptWaiter {
  const client = createPublicClient({ chain: celo, transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 10_000 }) });
  return {
    // One RPC error must not turn a landed swap into "unknown": keep polling until the deadline
    // (a missing receipt and a transient error look the same here). Only the deadline gives up.
    async wait(hash) {
      const deadline = Date.now() + timeoutMs;
      let last: unknown;
      for (;;) {
        try {
          const r = await client.getTransactionReceipt({ hash });
          return r.status;
        } catch (e) {
          last = e;
        }
        if (Date.now() >= deadline) throw last instanceof Error ? last : new Error(`no receipt for ${hash} after ${timeoutMs} ms`);
        await new Promise((r) => setTimeout(r, 1_000));
      }
    },
    nonce: (address) => client.getTransactionCount({ address, blockTag: "latest" }),
    async findCall(account, nonce, call) {
      // The provider normally returns after mining. Bound recovery to recent blocks; an older or
      // unavailable match remains unknown. A different transaction using this nonce is never enough.
      if ((await client.getTransactionCount({ address: account, blockTag: "latest" })) <= nonce) return null;
      const latest = await client.getBlockNumber({ cacheTime: 0 });
      for (let offset = 0n; offset < 24n && offset <= latest; offset++) {
        const block = await client.getBlock({ blockNumber: latest - offset, includeTransactions: true });
        const tx = block.transactions.find((t) => t.from.toLowerCase() === account.toLowerCase() && t.nonce === nonce);
        if (tx) return tx.to?.toLowerCase() === call.to.toLowerCase() && tx.input.toLowerCase() === call.data.toLowerCase() && tx.value === BigInt(call.value) ? tx.hash : null;
      }
      return null;
    },
  };
}

// ── Signing (Textile's one-time taker proof) ───────────────────────────────

export interface ProofSigner {
  signTypedData(typedData: unknown): Promise<Hex>;
  personalSign(message: string): Promise<Hex>;
}

export interface TakerProof {
  nonce: Hex;
  issuedAt: number;
  signature: Hex;
  scheme: "eip712" | "eip191";
}

/**
 * Signs the taker proof: EIP-712 first, falling back to personal_sign of `eip191Message` when the
 * wallet doesn't support typed data. A user rejection is rethrown (→ the cancelled end state).
 */
export async function signTakerProof(signer: ProofSigner, needs: Pick<NeedsProof, "typedData" | "eip191Message" | "nonce" | "issuedAt">): Promise<TakerProof> {
  const base = { nonce: needs.nonce as Hex, issuedAt: needs.issuedAt };
  if (needs.typedData) {
    try {
      return { ...base, signature: await signer.signTypedData(needs.typedData), scheme: "eip712" };
    } catch (e) {
      if (isUserRejection(e)) throw e;
    }
  }
  return { ...base, signature: await signer.personalSign(needs.eip191Message), scheme: "eip191" };
}

export function createProviderSigner(provider: Eip1193Provider, account: Address): ProofSigner {
  return {
    async signTypedData(typedData) {
      return (await provider.request({ method: "eth_signTypedData_v4", params: [account, JSON.stringify(typedData)] })) as Hex;
    },
    async personalSign(message) {
      return (await provider.request({ method: "personal_sign", params: [toHex(message), account] })) as Hex;
    },
  };
}

// ── MiniPay custom methods ─────────────────────────────────────────────────

/** Opens MiniPay's native contact picker. Null if unsupported or dismissed. */
export async function requestContact(provider: Eip1193Provider): Promise<{ name: string; address: Address } | null> {
  try {
    const r = (await provider.request({ method: "minipay_requestContact", params: [] })) as { name?: unknown; address?: unknown } | null;
    if (r && typeof r.name === "string" && typeof r.address === "string" && ADDRESS_RE.test(r.address)) return { name: r.name, address: r.address as Address };
    return null;
  } catch {
    return null;
  }
}

/** MiniPay's own exchange rate (e.g. USDT → ARS) for display; null if unsupported. */
export async function getExchangeRate(provider: Eip1193Provider, from: string, to: string): Promise<number | null> {
  try {
    const r = await provider.request({ method: "minipay_getExchangeRate", params: [from, to] });
    return typeof r === "number" && Number.isFinite(r) ? r : null;
  } catch {
    return null;
  }
}

/** Everything the UI needs from a wallet; the real one wraps MiniPay, the mock one the fake sheet. */
export interface Wallet {
  account: Address;
  sender: TxSender;
  waiter: ReceiptWaiter;
  signer: ProofSigner;
  requestContact(): Promise<{ name: string; address: Address } | null>;
  /** True when this is a real wallet (vs. the demo/mock wallet). */
  real: boolean;
  /** MiniPay, or another wallet in the browser (MetaMask, Rabby…), connected with a button. */
  kind: "minipay" | "injected";
  /** What the screens call it: "MiniPay", "MetaMask"… Empty when the wallet gave no name. */
  name: string;
  /** MiniPay and the wallets in DOLLAR_GAS_WALLETS pay network fees in a dollar; other wallets pay in CELO. */
  gas: "dollar" | "celo";
}

export function createMiniPayWallet(provider: Eip1193Provider, account: Address, feeCurrency?: () => Address | undefined): Wallet {
  return {
    account,
    sender: createViemSender(provider, account, feeCurrency),
    waiter: createFornoWaiter(),
    signer: createProviderSigner(provider, account),
    requestContact: () => requestContact(provider),
    real: true,
    kind: "minipay",
    name: "MiniPay",
    gas: "dollar",
  };
}

/** A transaction in the wallet's own activity view: MiniPay's receipt, or Celoscan for any other wallet. */
export function txLink(kind: Wallet["kind"], hash: string, celebrate = false): string {
  return kind === "minipay" ? `https://link.minipay.xyz/receipt?tx=${hash}${celebrate ? "&celebrate" : ""}` : `https://celoscan.io/tx/${hash}`;
}

// ── Wallets outside MiniPay ────────────────────────────────────────────────
// Any EIP-1193 wallet in the browser (MetaMask, Rabby, Coinbase Wallet, a wallet app's own browser).
// Connecting takes a button press; every transaction and signature is still confirmed in the wallet,
// and nothing here sends on its own. Network fees are paid in CELO (no fee currency is passed),
// except in wallets that send Celo's fee-currency transactions (CIP-64), listed below.

export interface InjectedWallet {
  /** EIP-6963 rdns ("io.metamask"), or "injected" for a wallet only found at window.ethereum. */
  id: string;
  name: string;
  /** EIP-6963 icon: data: URIs only (never fetched from elsewhere). */
  icon?: string;
  provider: Eip1193Provider;
}

type Announce = { info?: { rdns?: unknown; name?: unknown; icon?: unknown; uuid?: unknown }; provider?: Eip1193Provider };

const safeIcon = (icon: unknown) => (typeof icon === "string" && /^data:image\/(svg\+xml|png|webp|jpeg|gif)[;,]/i.test(icon) && icon.length < 200_000 ? icon : undefined);

/** A name for a wallet that only sets window.ethereum. Empty when it says nothing about itself. */
export function legacyWalletName(p: Record<string, unknown>): string {
  if (p.isRabby) return "Rabby";
  if (p.isCoinbaseWallet) return "Coinbase Wallet";
  if (p.isTrust || p.isTrustWallet) return "Trust Wallet";
  if (p.isOkxWallet) return "OKX Wallet";
  if (p.isTokenPocket) return "TokenPocket";
  if (p.isMetaMask) return "MetaMask";
  return "";
}

/**
 * The wallets in this browser: EIP-6963 announcements for `timeoutMs`, then window.ethereum if no
 * announcement carried it. MiniPay is never listed here (it connects on its own).
 */
export function discoverWallets(timeoutMs = 400, w: (Window & { ethereum?: Eip1193Provider }) | undefined = typeof window === "undefined" ? undefined : (window as Window & { ethereum?: Eip1193Provider })): Promise<InjectedWallet[]> {
  if (!w) return Promise.resolve([]);
  const found = new Map<string, InjectedWallet>();
  const onAnnounce = (e: Event) => {
    const d = (e as CustomEvent<Announce>).detail;
    const p = d?.provider;
    if (!p || typeof p.request !== "function" || p.isMiniPay || typeof d.info?.name !== "string" || !d.info.name.trim()) return;
    const id = [d.info.rdns, d.info.uuid].find((x): x is string => typeof x === "string" && x.length > 0) ?? d.info.name;
    if (!found.has(id)) found.set(id, { id, name: d.info.name.trim().slice(0, 40), icon: safeIcon(d.info.icon), provider: p });
  };
  w.addEventListener("eip6963:announceProvider", onAnnounce);
  w.dispatchEvent(new Event("eip6963:requestProvider"));
  return new Promise((resolve) =>
    setTimeout(() => {
      w.removeEventListener("eip6963:announceProvider", onAnnounce);
      const eth = w.ethereum;
      if (eth && typeof eth.request === "function" && !eth.isMiniPay && ![...found.values()].some((x) => x.provider === eth)) {
        found.set("injected", { id: "injected", name: legacyWalletName(eth as unknown as Record<string, unknown>), provider: eth });
      }
      resolve([...found.values()]);
    }, timeoutMs),
  );
}

export type ConnectFailure = "rejected" | "chain" | "contract" | "no-account" | "error";

export class ConnectError extends Error {
  constructor(readonly reason: ConnectFailure, message: string = reason) {
    super(message);
    this.name = "ConnectError";
  }
}

const CELO_HEX = "0xa4ec"; // 42220
const CELO_PARAMS = { chainId: CELO_HEX, chainName: "Celo", nativeCurrency: { name: "CELO", symbol: "CELO", decimals: 18 }, rpcUrls: [PUBLIC_RPC], blockExplorerUrls: ["https://celoscan.io"] };

/**
 * Puts the wallet on Celo (switch, or add then switch). A refusal is a user rejection (code 4001), so
 * a send that needed the switch ends as "cancelled", never as an unknown outcome.
 */
export async function ensureCelo(provider: Eip1193Provider): Promise<void> {
  const onCelo = async () => Number(await provider.request({ method: "eth_chainId" })) === CELO_CHAIN_ID;
  if (await onCelo()) return;
  const refused = () => Object.assign(new ConnectError("chain", "The wallet stayed off the Celo network."), { code: 4001 });
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CELO_HEX }] });
  } catch (e) {
    if (isUserRejection(e)) throw refused();
    // 4902 (unknown chain) and the wallets that report it differently: add Celo, which also switches.
    try {
      await provider.request({ method: "wallet_addEthereumChain", params: [CELO_PARAMS] });
    } catch {
      throw refused();
    }
  }
  if (!(await onCelo())) throw refused();
}

/**
 * True for an account that signs with its own key: no code, or an EIP-7702 delegation (0xef0100…).
 * Textile checks the taker's signature as an EOA's, so a smart-contract wallet can't take a quote.
 */
export async function isPlainAccount(account: Address, getCode: (a: Address) => Promise<Hex | undefined> = defaultGetCode): Promise<boolean> {
  const code = (await getCode(account)) ?? "0x";
  return code === "0x" || code.toLowerCase().startsWith("0xef0100");
}

const defaultGetCode = (address: Address) => createPublicClient({ chain: celo, transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 10_000 }) }).getCode({ address });

/**
 * Connects a wallet outside MiniPay. `prompt: false` only reuses an account the wallet already
 * shared with this site (no popup), for a returning visitor.
 */
export async function connectInjected(provider: Eip1193Provider, opts: { prompt: boolean; getCode?: (a: Address) => Promise<Hex | undefined> }): Promise<Address> {
  let accounts: unknown;
  try {
    accounts = await provider.request({ method: opts.prompt ? "eth_requestAccounts" : "eth_accounts" });
  } catch (e) {
    throw new ConnectError(isUserRejection(e) ? "rejected" : "error", e instanceof Error ? e.message : String(e));
  }
  const account = Array.isArray(accounts) && typeof accounts[0] === "string" && ADDRESS_RE.test(accounts[0]) ? (accounts[0] as Address) : null;
  if (!account) throw new ConnectError("no-account");
  if (opts.prompt) await ensureCelo(provider);
  let plain: boolean;
  try {
    plain = await isPlainAccount(account, opts.getCode);
  } catch (e) {
    throw new ConnectError("error", e instanceof Error ? e.message : String(e));
  }
  if (!plain) throw new ConnectError("contract");
  return account;
}

/**
 * Wallets that pay Celo network fees in a dollar when a transaction names a fee currency (CIP-64),
 * like MiniPay. MetaMask and most others drop the field and charge CELO, so they stay on CELO.
 * TokenPocket: confirmed by the founder, 2026-12-18.
 */
export function paysFeesInDollars(w: Pick<InjectedWallet, "id" | "name" | "provider">): boolean {
  const p = w.provider as unknown as Record<string, unknown>;
  return p.isTokenPocket === true || /tokenpocket/i.test(w.id) || /^tokenpocket$/i.test(w.name.trim());
}

/**
 * A wallet outside MiniPay, Celo checked before every send and typed signature. Gas in CELO, or,
 * with `feeCurrency` (a wallet in paysFeesInDollars), in the dollar it returns, as in MiniPay.
 */
export function createInjectedWallet(provider: Eip1193Provider, account: Address, name: string, feeCurrency?: () => Address | undefined): Wallet {
  const base = createViemSender(provider, account, feeCurrency);
  const signer = createProviderSigner(provider, account);
  return {
    account,
    sender: {
      account,
      async send(call, index) {
        await ensureCelo(provider);
        return base.send(call, index);
      },
    },
    waiter: createFornoWaiter(),
    signer: {
      async signTypedData(typedData) {
        // Wallets refuse typed data whose domain names another chain than the one they're on.
        await ensureCelo(provider);
        return signer.signTypedData(typedData);
      },
      personalSign: (message) => signer.personalSign(message),
    },
    requestContact: async () => null,
    real: true,
    kind: "injected",
    name,
    gas: feeCurrency ? "dollar" : "celo",
  };
}

const WALLET_KEY = "arbolito:wallet";

/** The wallet this browser connected last (its id), so a return visit reconnects without a popup. */
export function rememberedWallet(): string | null {
  try {
    return window.localStorage.getItem(WALLET_KEY);
  } catch {
    return null;
  }
}

export function rememberWallet(id: string | null): void {
  try {
    if (id) window.localStorage.setItem(WALLET_KEY, id);
    else window.localStorage.removeItem(WALLET_KEY);
  } catch {
    // Private mode or blocked storage: the visitor just presses Connect again next time.
  }
}
