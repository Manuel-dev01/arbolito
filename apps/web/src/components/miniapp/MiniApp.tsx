"use client";

/**
 * The MiniPay Mini App shell and controller. Boots the environment (real MiniPay or ?mock=1),
 * owns the flow state, keeps the in-app ‹ in sync with history.pushState, and renders the screen.
 *
 * Real money rule: in real mode the only way a transaction leaves is the user's own MiniPay sheet,
 * triggered by a button that says "en MiniPay". Nothing is sent or re-sent automatically.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUnits, type Address } from "viem";
import { displayCurFor, fill, forWallet, miniT, pickLang, type Lang } from "../../i18n/miniapp";
import { cancelText, pauseText } from "@arbolito/rules";
import { createApiClient, type ApiClient, type AutoStatus, type Balances, type Quote, type Rates, type Rule } from "../../lib/miniapp/client/api";
import { pricesFrom, limitsFromUsd } from "../../lib/miniapp/client/derive";
import { mapApiError, type ClientErrorCode } from "../../lib/miniapp/client/errors";
import { executeCalls, executeQuote, prepareSendWithProof, submitWithRetry, type ExecResult, type ExecStage } from "../../lib/miniapp/client/execute";
import { CUR_OF, DECIMALS, SYM_OF, fmtNumber, fmtPct, fmtSym, parseHuman, shortHex, toApiAmount, type Cur } from "../../lib/miniapp/client/format";
import {
  createMockServer,
  createMockWallet,
  memoryKV,
  MOCK_ACCOUNT,
  MOCK_CONTACTS,
  MOCK_PERSONA,
  mockGas,
  type MockFail,
  type MockScenario,
  type SheetRequest,
} from "../../lib/miniapp/client/mock";
import { createStore, newId, type Contact, type ReceiptIndexEntry, type Store, type ThemePref } from "../../lib/miniapp/client/store";
import {
  ConnectError,
  connectInjected,
  createInjectedWallet,
  createMiniPayWallet,
  detectMiniPay,
  discoverWallets,
  getAccount,
  isUserRejection,
  paysFeesInDollars,
  pickFeeCurrency,
  rememberedWallet,
  rememberWallet,
  type ConnectFailure,
  type InjectedWallet,
  type Wallet,
} from "../../lib/miniapp/client/wallet";
import { ADD_CASH_URL } from "./screens/Onboarding";
import { AppContext, PRESETS, draftLimits, type AppCtx, type AutoDraft, type BalState, type ChangeState, type ChatMsg, type ExecState, type SendState } from "./context";
import { HEADER, STATE_ALIASES, STEP, TABS, TAB_SCREENS, isScreen, type Screen } from "./screens";
import { Header } from "./ui";
import { Gate } from "./screens/Gate";
import { ScreenView } from "./screens/ScreenView";
import { usePaydays } from "./use-paydays";
import { usePayout } from "./use-payout";
import { CurSheet, DetailsSheet, LangSheet, MiniPaySheet, ThemeSheet } from "./sheets";
import { codeFromUrl, LinkScreen } from "./screens/Link";

const MOCK_FAILS: MockFail[] = ["reject", "revert", "no_route", "price_changed", "proof", "expired", "not_ready", "upstream", "mismatch"];

interface Boot {
  mock: boolean;
  state: string | null;
  quoteId: string | null;
  lang: string | null;
  fail: MockFail | null;
  chat: string | null;
  /** Mock only: /quotes/open returns a waiting Telegram quote. */
  resume: boolean;
  /** Mock only: act as a wallet outside MiniPay with this name ("" = unnamed). */
  wallet: string | null;
}

function readBoot(): Boot {
  const p = new URLSearchParams(window.location.search);
  const fail = p.get("fail");
  return {
    mock: p.get("mock") === "1",
    state: p.get("state"),
    quoteId: /^[0-9a-f-]{36}$/i.test(p.get("quote") ?? "") ? p.get("quote") : null,
    lang: p.get("lang"),
    fail: MOCK_FAILS.includes(fail as MockFail) ? (fail as MockFail) : null,
    chat: p.get("chat"),
    resume: p.get("resume") === "1",
    wallet: mockWalletName(p.get("wallet")),
  };
}

/** Demo only: ?wallet=metamask shows the app as a wallet outside MiniPay would see it. */
function mockWalletName(v: string | null): string | null {
  if (!v) return null;
  const named: Record<string, string> = { metamask: "MetaMask", rabby: "Rabby", valora: "Valora", tokenpocket: "TokenPocket", injected: "" };
  return named[v.toLowerCase()] ?? null;
}

type Env =
  | { phase: "boot" }
  | { phase: "no-minipay" }
  | { phase: "conn-fail" }
  | { phase: "ready"; mock: boolean; account: Address; api: ApiClient; wallet: Wallet; store: Store; persona: { name: string; phone: string } | null; scenario: MockScenario };

/** A quote's input as a keypad amount ("10", "10.5"): 2 decimals, for the keypad only. */
/** A quote's exact input, for re-quoting the same size (chat quotes can carry more than 2 decimals). */
const exactAmountOf = (q: Quote) => formatUnits(BigInt(q.amountIn), DECIMALS[q.from]);

/** Screens that confirm or show money in flight: back must not land on them once the flow is done. */
const FLOW_SCREENS: readonly Screen[] = ["quote", "quote-loading", "quote-changed", "quote-expired", "send-quote", "processing", "tg-quote"];

const EMPTY_EXEC: ExecState ={ flow: "change", stage: null, result: null, total: 0, from: null, to: null, amountIn: null, expectedOut: null, contactName: null, receiptId: null };

export function MiniApp({ mode = "app" }: { mode?: "app" | "link" }) {
  const [lang, setLangState] = useState<Lang>("es");
  /** navigator.language, read on boot (not during render, so server and client markup match). */
  const [locale, setLocale] = useState<string | null>(null);
  /** The display currency the user picked in Settings (null = from language and region). */
  const [curPick, setCurPick] = useState<Cur | null>(null);
  const [theme, setThemeState] = useState<ThemePref>("system");
  const [env, setEnv] = useState<Env>({ phase: "boot" });
  // The copy names the connected wallet (MiniPay's copy as written; another wallet gets its own words).
  const readyWallet = env.phase === "ready" ? env.wallet : null;
  const t = useMemo(() => forWallet(miniT(lang), lang, readyWallet), [lang, readyWallet]);
  const bootRef = useRef<Boot | null>(null);
  const [screen, setScreen] = useState<Screen>("home");
  const depth = useRef(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sheet, setSheet] = useState<"lang" | "cur" | "theme" | "details" | null>(null);
  const [mpReq, setMpReq] = useState<{ req: SheetRequest; resolve(ok: boolean): void } | null>(null);
  const sheetAmount = useRef<string>("");

  const [bal, setBal] = useState<BalState>({ status: "loading", data: null, at: null });
  const [rates, setRates] = useState<Rates | null>(null);
  const [auto, setAuto] = useState<AutoStatus | null>(null);
  const [telegram, setTelegram] = useState<{ linked: boolean; telegramName: string | null } | null>(null);
  const [receipts, setReceipts] = useState<ReceiptIndexEntry[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [rulesError, setRulesError] = useState(false);
  const [cancellingRule, setCancellingRule] = useState<string | null>(null);
  /** Set when a change or send finishes, so MiniPay's back can't reopen its confirm screen. */
  const flowDone = useRef(false);
  /** Which flow opened the no-market screen. */
  const noMarketFlow = useRef<"change" | "send">("change");
  const requestSendQuoteRef = useRef<() => Promise<void>>(async () => {});
  const [ch, setChState] = useState<ChangeState>({ from: "wBRL", to: "wARS", amount: "10", quote: null, quoteAt: 0, prev: null, busy: false });
  const [exec, setExec] = useState<ExecState>(EMPTY_EXEC);
  const [send, setSendState] = useState<SendState>({ contactId: null, pay: "USD", amount: "20", quote: null, quoteAt: 0, busy: false });
  const [autoDraft, setAutoDraftState] = useState<AutoDraft>({ preset: "mid", custom: [25, 100], contactIds: [], busy: false });
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [chat, setChat] = useState<{ msgs: ChatMsg[]; recording: boolean; busy: boolean }>({ msgs: [], recording: false, busy: false });

  const setCh = useCallback((p: Partial<ChangeState>) => setChState((s) => ({ ...s, ...p })), []);
  const setSend = useCallback((p: Partial<SendState>) => setSendState((s) => ({ ...s, ...(p.contactId !== undefined ? { recipient: undefined, draftId: undefined, from: undefined, to: undefined } : {}), ...p })), []);
  const setAutoDraft = useCallback((p: Partial<AutoDraft>) => setAutoDraftState((s) => ({ ...s, ...p })), []);

  const toast = useCallback((msg: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToastMsg(msg);
    toastTimer.current = setTimeout(() => setToastMsg(null), 2600);
  }, []);

  // ── Navigation, synced with history so MiniPay's back and our ‹ agree ──
  const go = useCallback((s: Screen, o?: { replace?: boolean }) => {
    setScreen(s);
    setSheet(null);
    try {
      if (o?.replace) window.history.replaceState({ mp: s }, "");
      else {
        window.history.pushState({ mp: s }, "");
        depth.current++;
      }
    } catch {
      /* history unavailable: in-app state still works */
    }
  }, []);

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const s = (e.state as { mp?: unknown } | null)?.mp;
      depth.current = Math.max(0, depth.current - 1);
      if (isScreen(s)) {
        // After a finished change or send, back skips its confirm screens: the money already moved.
        if (flowDone.current && FLOW_SCREENS.includes(s)) {
          window.history.replaceState({ mp: "home" }, "");
          setScreen("home");
          setSheet(null);
          return;
        }
        setScreen(s);
        setSheet(null);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const back = useCallback(() => {
    if (depth.current > 0) window.history.back();
    else go(HEADER[screen]?.[1] ?? "home", { replace: true });
  }, [go, screen]);

  const openLink = useCallback((url: string) => {
    window.location.href = url;
  }, []);

  const setFeeBalancesRef = useRef<(b: Balances) => void>(() => {});

  // ── A wallet outside MiniPay (MetaMask, Rabby…): connected with a button, fees in CELO ──
  // (TokenPocket and other fee-currency wallets pay in a dollar, picked as in MiniPay.)
  const startInjected = useCallback((w: InjectedWallet, account: Address) => {
    const store = createStore();
    let feeBalances: Balances | null = store.cachedBalances<Balances>(account)?.data ?? null;
    const dollars = paysFeesInDollars(w);
    const wallet = createInjectedWallet(w.provider, account, w.name, dollars ? () => pickFeeCurrency(feeBalances?.balances) : undefined);
    if (dollars) setFeeBalancesRef.current = (b) => (feeBalances = b);
    const api = createApiClient({ wallet: { gas: wallet.gas, name: w.name } });
    setEnv({ phase: "ready", mock: false, account, api, wallet, store, persona: null, scenario: {} });
    // Another account picked in the wallet: start over with it (nothing in flight carries over).
    const on = (w.provider as { on?: (event: string, cb: (a: unknown) => void) => void }).on;
    on?.call(w.provider, "accountsChanged", (accounts: unknown) => {
      if (!Array.isArray(accounts) || String(accounts[0] ?? "").toLowerCase() !== account.toLowerCase()) window.location.reload();
    });
  }, []);

  /** The Connect button: asks the wallet for an account and Celo, then opens the app. Null when connected. */
  const connect = useCallback(async (w: InjectedWallet): Promise<ConnectFailure | null> => {
    try {
      const account = await connectInjected(w.provider, { prompt: true });
      rememberWallet(w.id);
      startInjected(w, account);
      return null;
    } catch (e) {
      return e instanceof ConnectError ? e.reason : "error";
    }
  }, [startInjected]);

  // ── Boot: detect MiniPay (or mock), auto-connect, pick the first screen ──
  const boot = useCallback(async () => {
    const b = bootRef.current ?? readBoot();
    bootRef.current = b;
    const store0 = createStore();
    const navLang = typeof navigator !== "undefined" ? navigator.language : null;
    const l = pickLang(b.lang ?? store0.lang(), navLang);
    setLangState(l);
    setLocale(navLang);
    setCurPick(store0.displayCur());
    setThemeState(store0.theme());

    if (b.mock) {
      const alias = b.state ? STATE_ALIASES[b.state] : undefined;
      const scenario: MockScenario = { ...(alias?.scenario ?? {}), fail: b.fail, openQuote: b.resume, lang: l };
      const server = createMockServer(scenario);
      const injected = b.wallet ?? undefined;
      const api = createApiClient({ fetch: server.fetch, ...(injected !== undefined ? { wallet: { gas: mockGas(injected), name: injected } } : {}) });
      const store = createStore(memoryKV());
      if (!scenario.noContacts) for (const c of MOCK_CONTACTS[l]) store.saveContact(MOCK_ACCOUNT, { ...c, id: newId() });
      for (const s of server.schedules()) store.saveSchedule(MOCK_ACCOUNT, s);
      for (const r of [...server.receiptIndex()].reverse()) store.addReceipt(MOCK_ACCOUNT, r);
      store.setOnboarded(MOCK_ACCOUNT);
      const wallet = createMockWallet({ lang: l, fail: b.fail, injected, confirm: (req) => new Promise<boolean>((resolve) => setMpReq({ req, resolve })) });
      setEnv({ phase: "ready", mock: true, account: MOCK_ACCOUNT, api, wallet, store, persona: MOCK_PERSONA[l], scenario });
      return;
    }

    const det = detectMiniPay();
    if (det.kind === "none") {
      // A wallet this browser connected before reconnects without a popup (eth_accounts only).
      const remembered = rememberedWallet();
      const found = remembered ? (await discoverWallets()).find((w) => w.id === remembered) : undefined;
      if (found) {
        try {
          startInjected(found, await connectInjected(found.provider, { prompt: false }));
          return;
        } catch {
          // Not shared with this site anymore, or now a contract account: the connect screen decides.
        }
      }
      setEnv({ phase: "no-minipay" });
      return;
    }
    try {
      const account = await getAccount(det.provider);
      const store = createStore();
      const api = createApiClient();
      let feeBalances: Balances | null = null;
      const wallet = createMiniPayWallet(det.provider, account, () => pickFeeCurrency(feeBalances?.balances));
      setEnv({ phase: "ready", mock: false, account, api, wallet, store, persona: null, scenario: {} });
      // Keep the fee currency pick fresh from the cached balances.
      feeBalances = store.cachedBalances<Balances>(account)?.data ?? null;
      setFeeBalancesRef.current = (b) => (feeBalances = b);
    } catch {
      setEnv({ phase: "conn-fail" });
    }
  }, [startInjected]);
  useEffect(() => {
    void boot();
  }, [boot]);

  const ready = env.phase === "ready" ? env : null;

  const setLang = useCallback(
    (l: Lang) => {
      setLangState(l);
      ready?.store.setLang(l);
      setSheet(null);
    },
    [ready],
  );

  const setDisplayCur = useCallback(
    (c: Cur) => {
      setCurPick(c);
      ready?.store.setDisplayCur(c);
      setSheet(null);
    },
    [ready],
  );

  // A device setting, so it is saved to this phone even in the sample account (whose store is in memory).
  const setTheme = useCallback((t: ThemePref) => {
    setThemeState(t);
    createStore().setTheme(t);
    setSheet(null);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [theme]);

  // The root layout is always lang="es"; say what the app really shows, so browsers don't offer to translate it.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // ── Data ──
  const refreshBalances = useCallback(async () => {
    if (!ready) return;
    try {
      const b = await ready.api.balances(ready.account);
      setBal({ status: "ok", data: b, at: Date.now() });
      ready.store.cacheBalances(ready.account, b);
      setFeeBalancesRef.current(b);
    } catch {
      const c = ready.store.cachedBalances<Balances>(ready.account);
      setBal((prev) => ({ status: "offline", data: prev.data ?? c?.data ?? null, at: prev.at ?? c?.at ?? null }));
    }
  }, [ready]);

  /**
   * Reads the guard (retrying twice: a slow RPC used to leave Settings saying "Off" for a wallet
   * that was on). The phone's contact wallets go along so the guard says which are allowed.
   * `until` keeps polling while the answer doesn't match yet (right after the setup txs).
   */
  const refreshAuto = useCallback(
    async (until?: (s: AutoStatus) => boolean) => {
      if (!ready) return;
      const candidates = ready.store.contacts(ready.account).flatMap((c) => (c.address ? [c.address] : []));
      for (let i = 0; i < (until ? 8 : 3); i++) {
        try {
          const s = await ready.api.autonomyStatus(ready.account, candidates);
          setAuto(s);
          if (!until || until(s)) return;
        } catch {
          /* status unknown: keep what we had */
        }
        await new Promise((r) => setTimeout(r, until ? 3_000 : 1_500 * (i + 1)));
      }
    },
    [ready],
  );

  const refreshTelegram = useCallback(() => {
    if (!ready) return;
    ready.api.linkStatus(ready.account).then(setTelegram, () => {});
  }, [ready]);

  // Settings and Limits & security always show fresh state.
  useEffect(() => {
    if (screen !== "settings" && screen !== "security") return;
    void refreshAuto();
    refreshTelegram();
  }, [screen, refreshAuto, refreshTelegram]);

  // A new schedule says whether the agent can message this payer.
  useEffect(() => {
    if (screen === "payday-new") refreshTelegram();
  }, [screen, refreshTelegram]);

  useEffect(() => {
    if (!ready) return;
    const { store, account, api } = ready;
    setReceipts(store.receipts(account));
    setContacts(store.contacts(account));
    const cached = store.cachedBalances<Balances>(account);
    if (cached) setBal({ status: "loading", data: cached.data, at: cached.at });
    void refreshBalances();
    void refreshAuto();
    api.rates().then(setRates, () => {});
    // Receipts made from another phone (or before a cleared app) come back from the server.
    api.listReceipts(account).then(
      (list) => {
        const names = new Map(store.contacts(account).filter((c) => c.address).map((c) => [c.address!.toLowerCase(), c.name]));
        store.mergeReceipts(
          account,
          list.map((r) => ({ receiptId: r.receiptId, kind: r.kind, to: r.recipient ? (names.get(r.recipient.toLowerCase()) ?? shortHex(r.recipient)) : undefined, at: r.at })),
        );
        setReceipts(store.receipts(account));
      },
      () => {},
    );
    // Re-register receipts whose /submit didn't go through last time (submit moves no money).
    const pending = store.pendingSubmits(account);
    if (pending.length) {
      void (async () => {
        const left = [];
        for (const p of pending) {
          try {
            const r = await api.submit({ quoteId: p.quoteId, account, txHashes: p.txHashes });
            store.addReceipt(account, { receiptId: r.receiptId, kind: p.kind ?? "change", to: p.to, at: p.at });
          } catch {
            left.push(p);
          }
        }
        store.setPendingSubmits(account, left);
        setReceipts(store.receipts(account));
      })();
    }
    const onOnline = () => void refreshBalances();
    window.addEventListener("online", onOnline);
    const iv = setInterval(() => void refreshBalances(), 30_000);
    return () => {
      window.removeEventListener("online", onOnline);
      clearInterval(iv);
    };
  }, [ready, refreshBalances, refreshAuto]);

  const prices = useMemo(() => pricesFrom(bal.data, rates), [bal.data, rates]);

  const showError = useCallback(
    (code: ClientErrorCode) => {
      const m = mapApiError(code);
      const key = m.kind === "toast" ? m.message : "generic";
      toast({ notReady: t.errNotReady, rateLimited: t.errRate, fundsReserved: t.errFundsReserved, feeReserve: t.errFeeReserve, networkFee: t.networkFeeNote, upstream: t.errUpstream, offline: t.errOffline, minimum: t.errMin, generic: t.errGeneric }[key]);
    },
    [t, toast],
  );

  const addReceipt = useCallback(
    (e: ReceiptIndexEntry) => {
      if (!ready) return;
      ready.store.addReceipt(ready.account, e);
      setReceipts(ready.store.receipts(ready.account));
    },
    [ready],
  );

  const onStage = useCallback((s: ExecStage) => {
    setExec((e) => ({ ...e, stage: s, total: s.stage === "confirming" || s.stage === "sent" ? s.total : e.total }));
  }, []);

  /** After a quote's execution: route to the right end state. Never re-sends. */
  const settle = useCallback(
    async (res: ExecResult, q: Quote | null, kind: "change" | "send", contactName: string | null) => {
      if (!ready) return;
      setExec((e) => ({ ...e, result: res }));
      if (res.kind === "done") {
        const rid = res.receipt?.receiptId ?? null;
        if (rid) addReceipt({ receiptId: rid, kind, to: contactName ?? undefined, at: new Date().toISOString() });
        else if (q && res.hashes.length) {
          const list = ready.store.pendingSubmits(ready.account);
          ready.store.setPendingSubmits(ready.account, [...list, { quoteId: q.quoteId, txHashes: res.hashes, at: new Date().toISOString(), kind, to: contactName ?? undefined }]);
        }
        flowDone.current = true;
        setExec((e) => ({ ...e, receiptId: rid, expectedOut: res.prepared?.expectedOut ?? e.expectedOut }));
        go(kind === "send" ? "send-done" : "done", { replace: true });
        void refreshBalances();
        return;
      }
      // A send whose swap went through but whose transfer didn't: the converted money is in the
      // account. That's not "no money moved", and back mustn't reopen the confirm.
      if ((res.kind === "cancelled" || res.kind === "failed") && res.converted) flowDone.current = true;
      if (res.kind === "cancelled") return go("cancelled", { replace: true });
      if (res.kind === "failed") return go("failed", { replace: true });
      if (res.code === "network_fee_required") {
        if (q) setCh({ from: q.from, to: q.to, amount: exactAmountOf(q), quote: null });
        showError(res.code);
        return go("change", { replace: true });
      }
      const m = mapApiError(res.code);
      // A send's quote is used up once refused (expired or price changed): fetch a new one.
      if (kind === "send" && (m.kind === "expired" || m.kind === "price-changed")) {
        toast(t.toastRefreshed);
        go("send-quote", { replace: true });
        return void requestSendQuoteRef.current();
      }
      if (m.kind === "expired") return go("quote-expired", { replace: true });
      if (m.kind === "no-market") {
        noMarketFlow.current = kind;
        setCh({ viaDollars: res.code === "via_dollars" });
        return go("quote-nomarket", { replace: true });
      }
      if (m.kind === "price-changed" && q && kind === "change") {
        try {
          const amount = exactAmountOf(q);
          const q2 = await ready.api.quote({ from: q.from, to: q.to, amount, account: ready.account, lang });
          setCh({ prev: q, quote: q2, quoteAt: Date.now() });
          return go("quote-changed", { replace: true });
        } catch (e) {
          showError((e as { code?: ClientErrorCode }).code ?? "network");
          return go("change", { replace: true });
        }
      }
      showError(res.code);
      if (screen === "processing") go(kind === "send" ? "send-quote" : "quote", { replace: true });
    },
    [ready, addReceipt, go, refreshBalances, lang, setCh, showError, screen, toast, t],
  );

  // ── Change flow ──
  const requestQuote = useCallback(async () => {
    if (!ready) return;
    const amount = toApiAmount(ch.amount);
    if (!amount) return;
    flowDone.current = false;
    setCh({ busy: true, prev: null, viaDollars: false });
    go("quote-loading", { replace: screen !== "change" });
    try {
      const q = await ready.api.quote({ from: ch.from, to: ch.to, amount, account: ready.account, lang });
      setCh({ quote: q, quoteAt: Date.now(), busy: false });
      go("quote", { replace: true });
    } catch (e) {
      setCh({ busy: false });
      const code = (e as { code?: ClientErrorCode }).code ?? "network";
      const m = mapApiError(code);
      if (m.kind === "no-market") {
        noMarketFlow.current = "change";
        setCh({ viaDollars: code === "via_dollars" });
        go("quote-nomarket", { replace: true });
      } else {
        showError(code);
        go("change", { replace: true });
      }
    }
  }, [ready, ch.amount, ch.from, ch.to, lang, go, screen, setCh, showError]);

  const runQuote = useCallback(
    async (q: Quote | null, quoteId: string) => {
      if (!ready) return;
      setCh({ busy: true });
      setExec({ ...EMPTY_EXEC, flow: "change", from: q?.from ?? null, to: q?.to ?? null, amountIn: q?.amountIn ?? null, expectedOut: q?.expectedOut ?? null });
      sheetAmount.current = q ? `${fmtNumber(BigInt(q.amountIn), DECIMALS[q.from], lang)} ${q.from} → ${q.to}` : "";
      let moved = false;
      const res = await executeQuote(
        {
          api: ready.api,
          wallet: ready.wallet,
          onStage: (s) => {
            onStage(s);
            if (s.stage === "sent" && !moved) {
              moved = true;
              go("processing");
            }
          },
        },
        quoteId,
      );
      setCh({ busy: false });
      await settle(res, q, "change", null);
    },
    [ready, lang, onStage, go, settle, setCh],
  );

  const confirmQuote = useCallback(() => {
    const q = ch.quote;
    if (!q || ch.busy) return;
    if (Date.parse(q.expiresAt) <= Date.now()) return go("quote-expired", { replace: true });
    void runQuote(q, q.quoteId);
  }, [ch.quote, ch.busy, go, runQuote]);

  // ── Send flow ──
  const sendContact = send.recipient ?? contacts.find((c) => c.id === send.contactId) ?? null;

  const requestSendQuote = useCallback(async () => {
    if (!ready || !sendContact) return;
    const amount = toApiAmount(send.amount);
    if (!amount) return;
    flowDone.current = false;
    if ((send.from ?? SYM_OF[send.pay]) === (send.to ?? SYM_OF[sendContact.cur])) {
      setSend({ quote: null, quoteAt: Date.now() });
      if (screen !== "send-quote") go("send-quote");
      return;
    }
    setSend({ busy: true });
    try {
      const q = await ready.api.quote({ from: send.from ?? SYM_OF[send.pay], to: send.to ?? SYM_OF[sendContact.cur], amount, account: ready.account, recipient: (sendContact.address ?? undefined) as Address | undefined, lang });
      setSend({ quote: q, quoteAt: Date.now(), busy: false });
      if (screen !== "send-quote") go("send-quote");
    } catch (e) {
      setSend({ busy: false });
      const code = (e as { code?: ClientErrorCode }).code ?? "network";
      if (mapApiError(code).kind === "no-market") {
        noMarketFlow.current = "send";
        setCh({ from: send.from ?? SYM_OF[send.pay], to: send.to ?? SYM_OF[sendContact.cur], amount: send.amount, viaDollars: code === "via_dollars" });
        go("quote-nomarket");
      } else showError(code);
    }
  }, [ready, sendContact, send.amount, send.pay, send.from, send.to, screen, lang, go, setSend, setCh, showError]);
  requestSendQuoteRef.current = requestSendQuote;

  const confirmSend = useCallback(async () => {
    if (!ready || !sendContact || send.busy) return;
    if (!sendContact.address) return toast(t.needAddr);
    const amount = toApiAmount(send.amount);
    if (!amount) return;
    const q = send.quote;
    if (q && Date.parse(q.expiresAt) <= Date.now()) return void requestSendQuote();
    const from = send.from ?? SYM_OF[send.pay];
    const to = send.to ?? SYM_OF[sendContact.cur];
    setSend({ busy: true });
    const amountIn = q?.amountIn ?? parseHuman(amount, DECIMALS[from]).toString();
    setExec({ ...EMPTY_EXEC, flow: "send", from, to, amountIn, expectedOut: q?.expectedOut ?? amountIn, contactName: sendContact.name });
    sheetAmount.current = `${fmtNumber(BigInt(amountIn), DECIMALS[from], lang)} ${from}`;
    let moved = false;
    const deps = {
      api: ready.api,
      wallet: ready.wallet,
      onStage: (s: ExecStage) => {
        onStage(s);
        if (s.stage === "sent" && !moved) {
          moved = true;
          go("processing");
        }
      },
    };
    const res = await executeCalls(deps, () => prepareSendWithProof(deps, { account: ready.account, recipient: sendContact.address!, from, to, amount, quoteId: q?.quoteId }));
    setSend({ busy: false });
    if (send.draftId && (res.kind === "done" || (res.kind === "failed" && (res.hashes.length > 0 || res.reason === "unknown")) || (res.kind === "cancelled" && !!res.converted))) {
      setChat((c) => ({ ...c, msgs: c.msgs.map((m) => m.kind === "send" && m.id === send.draftId ? { ...m, used: true } : m) }));
    }
    if (res.kind === "done") {
      const receipt = q ? await submitWithRetry(deps, q.quoteId, res.hashes) : null;
      await settle({ ...res, receipt }, q, "send", sendContact.name);
      return;
    }
    await settle(res, q, "send", null);
  }, [ready, sendContact, send.busy, send.amount, send.quote, send.pay, send.from, send.to, send.draftId, t, toast, requestSendQuote, setSend, lang, onStage, go, settle]);

  const payout = usePayout(ready, { contacts, lang, go, showError, refreshBalances: () => void refreshBalances(), addReceipt, sheetAmount: (s) => (sheetAmount.current = s) });

  const paydays = usePaydays(ready, {
    lang,
    payout,
    go,
    showError,
    toast,
    text: { allPaid: t.pdAllPaid, created: t.pdCreated, cancelled: t.pdCancelled, twice: t.pdTwice },
    async setupPayGuard(limits) {
      if (!ready) return false;
      sheetAmount.current = `US$ ${limits.maxPerPaymentUsd} / US$ ${limits.maxPerDayUsd}`;
      const res = await executeCalls({ api: ready.api, wallet: ready.wallet, onStage }, () => ready.api.payGuardPlan({ account: ready.account, ...limits, days: 30 }));
      if (res.kind === "done") return true;
      if (res.kind === "cancelled") toast(t.toastCancelled);
      else if (res.kind === "failed") toast(res.reason === "unknown" ? t.unknownB : t.errGeneric);
      else showError(res.code);
      return false;
    },
  });

  // ── Autonomy ──
  const activateAuto = useCallback(async () => {
    if (!ready || autoDraft.busy) return;
    const [op, day] = draftLimits(autoDraft);
    const limits = limitsFromUsd(op, day, prices);
    const addrs = contacts.filter((c) => autoDraft.contactIds.includes(c.id) && c.address).map((c) => c.address!) as Address[];
    // Contacts the guard allows today but the user switched off are removed onchain, not left payable.
    const picked = new Set(addrs.map((a) => a.toLowerCase()));
    const removeContacts = (auto?.contacts ?? []).filter((a) => !picked.has(a.toLowerCase()));
    setAutoDraft({ busy: true });
    sheetAmount.current = `US$ ${op} / US$ ${day}`;
    const res = await executeCalls({ api: ready.api, wallet: ready.wallet, onStage }, () =>
      ready.api.autonomyPlan({ account: ready.account, limits, contacts: addrs, removeContacts, maxSlippageBps: 50, operatorDays: 30 }),
    );
    setAutoDraft({ busy: false });
    if (res.kind === "done") {
      // The node we read from can lag the setup txs by a few seconds: poll until it shows them.
      void refreshAuto((s) => s.configured && s.operatorActive);
      return go("auto-on", { replace: true });
    }
    if (res.kind === "cancelled") return toast(t.toastCancelled);
    if (res.kind === "failed") return toast(res.reason === "unknown" ? t.unknownB : t.errGeneric);
    showError(res.code);
  }, [ready, autoDraft, auto, prices, contacts, setAutoDraft, onStage, refreshAuto, go, toast, t, showError]);

  const revokeAuto = useCallback(async () => {
    if (!ready || autoDraft.busy) return;
    setAutoDraft({ busy: true });
    sheetAmount.current = "";
    const res = await executeCalls({ api: ready.api, wallet: ready.wallet, onStage }, () => ready.api.revokePlan({ account: ready.account }));
    setAutoDraft({ busy: false });
    if (res.kind === "done") {
      void refreshAuto();
      toast(t.revokedToast);
      return go("home", { replace: true });
    }
    if (res.kind === "cancelled") return toast(t.toastCancelled);
    if (res.kind === "failed") return toast(res.reason === "unknown" ? t.unknownB : t.errGeneric);
    showError(res.code);
  }, [ready, autoDraft.busy, setAutoDraft, onStage, refreshAuto, toast, t, go, showError]);

  const rateArbolito = useCallback(
    async (receiptId: string, stars: number) => {
      if (!ready) return false;
      sheetAmount.current = "★".repeat(stars);
      const res = await executeCalls({ api: ready.api, wallet: ready.wallet, onStage }, () => ready.api.ratePrepare({ account: ready.account, receiptId, stars }));
      if (res.kind === "done") {
        toast(t.rateThanks);
        return true;
      }
      if (res.kind === "cancelled") toast(t.toastCancelled);
      else if (res.kind === "failed") toast(res.reason === "unknown" ? t.unknownB : t.errGeneric);
      else showError(res.code);
      return false;
    },
    [ready, onStage, toast, t, showError],
  );

  const setPaused = useCallback(
    async (paused: boolean) => {
      if (!ready) return;
      try {
        // One signature, no transaction: the rules runner honours it right away.
        const at = new Date().toISOString();
        const signature = await ready.wallet.signer.personalSign(pauseText(ready.account as Address, paused, at));
        const r = await ready.api.autonomyPause({ account: ready.account, paused, at, signature });
        // A signed resume does not renew an expired onchain permission.
        setAuto((a) => (a ? { ...a, paused: r.paused } : a));
        toast(r.paused ? t.pausedToast : t.resumedToast);
        void refreshAuto();
      } catch (e) {
        if (isUserRejection(e)) return;
        showError((e as { code?: ClientErrorCode }).code ?? "network");
      }
    },
    [ready, toast, t, refreshAuto, showError],
  );

  // ── Chat ──
  const pushMsgs = useCallback((...m: ChatMsg[]) => setChat((c) => ({ ...c, msgs: [...c.msgs.filter((x) => x.kind !== "typing"), ...m] })), []);

  const chatRequest = useCallback(
    async (req: { text?: string; audioBase64?: string; audioMime?: string }, voiceMsgId?: string) => {
      if (!ready) return;
      setChat((c) => ({ ...c, busy: true, msgs: [...c.msgs, { id: newId(), kind: "typing" }] }));
      try {
        // Sends and rules resolve the phone’s saved wallet contacts, including their receiving currency.
        const savedContacts = contacts.map((c) => ({ name: c.name.slice(0, 40), address: c.address, receive: SYM_OF[c.cur] }));
        const r = await ready.api.chat({ account: ready.account, lang, contacts: savedContacts, ...req });
        setChat((c) => ({
          ...c,
          busy: false,
          msgs: [
            ...c.msgs.filter((x) => x.kind !== "typing").map((m) => (m.id === voiceMsgId && m.kind === "voice" ? { ...m, text: r.transcript } : m)),
            { id: newId(), kind: "bot", text: r.reply },
            ...r.quotes.map((q): ChatMsg => ({ id: newId(), kind: "quote", quote: q, at: Date.now(), status: "live" })),
            ...(r.sends ?? []).map((send): ChatMsg => ({ id: newId(), kind: "send", send })),
            ...(r.payouts ?? []).map((payout): ChatMsg => ({ id: newId(), kind: "payout", payout })),
            ...(r.rules ?? []).map((rule): ChatMsg => ({ id: newId(), kind: "rule", rule, status: "draft" })),
          ],
        }));
      } catch (e) {
        setChat((c) => ({ ...c, busy: false, msgs: [...c.msgs.filter((x) => x.kind !== "typing"), { id: newId(), kind: "bot", text: t.chatErr }] }));
        const code = (e as { code?: ClientErrorCode }).code;
        if (code === "rate_limited") toast(t.errRate);
      }
    },
    [ready, lang, t, toast, contacts],
  );

  const refreshRules = useCallback(() => {
    if (!ready || ready.mock) return setRules([]);
    setRulesError(false);
    ready.api.listRules(ready.account).then(
      (r) => setRules(r.rules.filter((x) => x.status !== "draft" && x.kind !== "payroll")),
      () => setRulesError(true),
    );
  }, [ready]);

  const setRuleMsg = (id: string, patch: Partial<Extract<ChatMsg, { kind: "rule" }>>) =>
    setChat((c) => ({ ...c, msgs: c.msgs.map((m) => (m.id === id && m.kind === "rule" ? { ...m, ...patch } : m)) }));

  const chatRuleConfirm = useCallback(
    async (msgId: string) => {
      if (!ready) return;
      const m = chat.msgs.find((x) => x.id === msgId);
      if (!m || m.kind !== "rule" || m.status !== "draft") return;
      setRuleMsg(msgId, { status: "busy" });
      try {
        const signature = await ready.wallet.signer.personalSign(m.rule.message);
        const rule = await ready.api.confirmRule({ ruleId: m.rule.ruleId, account: ready.account, signature });
        setRuleMsg(msgId, { status: "active", rule });
        pushMsgs({ id: newId(), kind: "bot", text: `${t.ruleOnT}. ${t.ruleOnB}` });
        refreshRules();
      } catch (e) {
        setRuleMsg(msgId, { status: "draft" });
        if (isUserRejection(e)) return;
        showError((e as { code?: ClientErrorCode }).code ?? "network");
      }
    },
    [ready, chat.msgs, pushMsgs, t, refreshRules, showError],
  );

  const cancelRule = useCallback(
    async (ruleId: string) => {
      if (!ready || cancellingRule) return;
      setCancellingRule(ruleId);
      try {
        const signature = await ready.wallet.signer.personalSign(cancelText(ruleId, ready.account as Address));
        await ready.api.cancelRule({ ruleId, account: ready.account, signature });
        setRules((rs) => (rs ?? []).filter((r) => r.ruleId !== ruleId));
        toast(t.ruleCancelled);
      } catch (e) {
        if (isUserRejection(e)) return;
        showError((e as { code?: ClientErrorCode }).code ?? "network");
      } finally {
        setCancellingRule(null);
      }
    },
    [ready, cancellingRule, toast, t, showError],
  );

  const chatText = useCallback(
    (text: string) => {
      const s = text.trim();
      if (!s || chat.busy) return;
      pushMsgs({ id: newId(), kind: "user", text: s });
      void chatRequest({ text: s.slice(0, 1000) });
    },
    [chat.busy, pushMsgs, chatRequest],
  );

  const chatVoice = useCallback(
    async (blob: Blob, secs: number) => {
      const id = newId();
      pushMsgs({ id, kind: "voice", text: null, secs });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      const audioBase64 = btoa(bin);
      if (audioBase64.length > 8_000_000) return toast(t.chatErr);
      void chatRequest({ audioBase64, audioMime: blob.type || "audio/webm" }, id);
    },
    [pushMsgs, chatRequest, toast, t],
  );

  const setChatQuote = (id: string, status: "live" | "used" | "cancelled" | "busy" | "failed") =>
    setChat((c) => ({ ...c, msgs: c.msgs.map((m) => (m.id === id && m.kind === "quote" ? { ...m, status } : m)) }));

  const chatConfirm = useCallback(
    async (msgId: string) => {
      if (!ready) return;
      const m = chat.msgs.find((x) => x.id === msgId);
      if (!m || m.kind !== "quote" || m.status !== "live") return;
      const q = m.quote;
      setChatQuote(msgId, "busy");
      sheetAmount.current = `${fmtNumber(BigInt(q.amountIn), DECIMALS[q.from], lang)} ${q.from} → ${q.to}`;
      let procShown = false;
      const res = await executeQuote(
        {
          api: ready.api,
          wallet: ready.wallet,
          onStage: (s) => {
            if (s.stage === "sent" && !procShown) {
              procShown = true;
              setChatQuote(msgId, "used");
              pushMsgs({ id: newId(), kind: "proc", text: t.chatProc });
            }
          },
        },
        q.quoteId,
      );
      if (res.kind === "done") {
        const rid = res.receipt?.receiptId ?? null;
        if (rid) addReceipt({ receiptId: rid, kind: "change", at: new Date().toISOString() });
        else if (res.hashes.length) {
          // Same as the Change flow: register the receipt on the next launch (submit moves no money).
          const list = ready.store.pendingSubmits(ready.account);
          ready.store.setPendingSubmits(ready.account, [...list, { quoteId: q.quoteId, txHashes: res.hashes, at: new Date().toISOString(), kind: "change" }]);
        }
        setChatQuote(msgId, "used");
        const got = fmtSym(res.prepared?.expectedOut ?? q.expectedOut, q.to, lang);
        const pct = q.vsOfficial ? ` · ${fmtPct(q.vsOfficial.pct, lang)} ${t.vsOff}.` : ".";
        setChat((c) => ({
          ...c,
          msgs: [...c.msgs.filter((x) => x.kind !== "proc"), { id: newId(), kind: "done", title: fill(t.doneT, { x: got }), text: `${fill(t.doneSub, { y: fmtSym(q.amountIn, q.from, lang) })}${pct}`, receiptId: rid }],
        }));
        void refreshBalances();
        return;
      }
      if (res.kind === "cancelled") {
        setChatQuote(msgId, "cancelled");
        return pushMsgs({ id: newId(), kind: "cancel", quoteMsgId: msgId });
      }
      setChatQuote(msgId, res.kind === "failed" ? "failed" : "live");
      setChat((c) => ({ ...c, msgs: c.msgs.filter((x) => x.kind !== "proc") }));
      if (res.kind === "failed") return pushMsgs({ id: newId(), kind: "bot", text: res.reason === "unknown" ? `${t.unknownT}. ${t.unknownB}` : res.reason === "not-sent" ? t.notSent : `${t.failedT}. ${t.noMoneyMoved}` });
      const mm = mapApiError(res.code);
      if (mm.kind === "expired") setChat((c) => ({ ...c, msgs: c.msgs.map((x) => (x.id === msgId && x.kind === "quote" ? { ...x, quote: { ...x.quote, expiresAt: new Date(0).toISOString() } } : x)) }));
      else if (mm.kind === "price-changed") pushMsgs({ id: newId(), kind: "bot", text: `${t.changed}. ${t.noMoneyMoved}` });
      else showError(res.code);
    },
    [ready, chat.msgs, lang, t, pushMsgs, addReceipt, refreshBalances, showError],
  );

  const chatReviewSend = useCallback((msgId: string) => {
    const m = chat.msgs.find((x) => x.id === msgId);
    if (!m || m.kind !== "send" || m.used || send.busy) return;
    const d = m.send;
    const saved = contacts.find((c) => c.address?.toLowerCase() === d.recipient.toLowerCase() && c.name === d.recipientName);
    const recipient: Contact = { ...(saved ?? { id: d.id, name: d.recipientName, phone: "", tag: "" }), address: d.recipient, cur: CUR_OF[d.to] };
    flowDone.current = false;
    setSend({ contactId: recipient.id, recipient, draftId: m.id, pay: CUR_OF[d.from], from: d.from, to: d.to, amount: d.amount, quote: d.quote, quoteAt: Date.now(), busy: false });
    go("send-quote");
  }, [chat.msgs, contacts, send.busy, setSend, go]);

  const chatReviewPayout = useCallback((msgId: string) => {
    const m = chat.msgs.find((x) => x.id === msgId);
    if (!m || m.kind !== "payout" || payout.running) return;
    // Only saved contacts that can be paid, matched by wallet: the review shows exactly these.
    const rows = m.payout.items.flatMap((i) => {
      const c = contacts.find((x) => x.address?.toLowerCase() === i.recipient.toLowerCase() && x.cur !== "USD");
      return c ? [{ contactId: c.id, typed: i.exact ?? i.usd ?? "", exact: i.exact !== undefined }] : [];
    });
    if (!rows.length) return;
    payout.prefill(rows);
    go("payout");
  }, [chat.msgs, contacts, payout, go]);

  const chatCancel = useCallback(
    (msgId: string) => {
      setChatQuote(msgId, "cancelled");
      pushMsgs({ id: newId(), kind: "cancel", quoteMsgId: msgId });
    },
    [pushMsgs],
  );

  const chatRefresh = useCallback(
    async (msgId: string) => {
      if (!ready) return;
      const m = chat.msgs.find((x) => x.id === msgId);
      if (!m || m.kind !== "quote") return;
      const q = m.quote;
      const amount = exactAmountOf(q);
      setChat((c) => ({ ...c, msgs: [...c.msgs, { id: newId(), kind: "typing" }] }));
      try {
        const q2 = await ready.api.quote({ from: q.from, to: q.to, amount, account: ready.account, lang });
        pushMsgs({ id: newId(), kind: "quote", quote: q2, at: Date.now(), status: "live" });
      } catch (e) {
        setChat((c) => ({ ...c, msgs: c.msgs.filter((x) => x.kind !== "typing") }));
        showError((e as { code?: ClientErrorCode }).code ?? "network");
      }
    },
    [ready, chat.msgs, lang, pushMsgs, showError],
  );

  const chatAlts = useCallback(
    (msgId: string) => {
      const m = chat.msgs.find((x) => x.id === msgId);
      if (!m || m.kind !== "quote") return;
      setCh({ quote: m.quote, quoteAt: m.at, from: m.quote.from, to: m.quote.to, prev: null });
      go("alts");
    },
    [chat.msgs, setCh, go],
  );

  // Resume an unsigned Telegram intent when switching back to an already-open MiniPay view.
  const resumedIntents = useRef(new Set<string>());
  useEffect(() => {
    if (!ready || ready.mock) return;
    let active = true;
    const resume = async () => {
      if (document.visibilityState !== "visible" || screen !== "home" || ch.busy || send.busy) return;
      try {
        const q = await ready.api.openQuote(ready.account);
        if (!active || !q || resumedIntents.current.has(q.quoteId)) return;
        resumedIntents.current.add(q.quoteId);
        setCh({ quote: q, quoteAt: Date.now(), from: q.from, to: q.to, amount: exactAmountOf(q), prev: null });
        go(Date.parse(q.expiresAt) <= Date.now() + 3_000 ? "quote-expired" : "quote");
      } catch { /* leave the current screen usable offline */ }
    };
    document.addEventListener("visibilitychange", resume);
    return () => { active = false; document.removeEventListener("visibilitychange", resume); };
  }, [ready, screen, ch.busy, send.busy, go, setCh]);

  // ── First screen (after ready) ──
  const firstScreenDone = useRef(false);
  useEffect(() => {
    if (!ready || firstScreenDone.current) return;
    firstScreenDone.current = true;
    const b = bootRef.current!;
    const l = lang;
    const mockContacts = ready.store.contacts(ready.account);
    void (async () => {
      if (ready.mock && b.state) {
        const s = STATE_ALIASES[b.state]?.screen ?? (isScreen(b.state) ? b.state : "home");
        await seedState(s, b);
        window.history.replaceState({ mp: s }, "");
        setScreen(s);
        return;
      }
      if (b.quoteId) {
        window.history.replaceState({ mp: "tg-quote" }, "");
        setScreen("tg-quote");
        // Show the quote it opens: the account's open quote when it matches, else GET /quote/:id.
        let q: Quote | null = null;
        try {
          const open = await ready.api.openQuote(ready.account);
          q = open && open.quoteId === b.quoteId ? open : await ready.api.quoteById(b.quoteId, ready.account);
        } catch {
          q = null;
        }
        if (!q) {
          // Never prepare a quote we can't show: open home and say so.
          window.history.replaceState({ mp: "home" }, "");
          setScreen("home");
          showError("bad_request");
          return;
        }
        setCh({ quote: q, quoteAt: Date.now(), from: q.from, to: q.to, prev: null, amount: exactAmountOf(q) });
        go(Date.parse(q.expiresAt) <= Date.now() + 3_000 ? "quote-expired" : "quote", { replace: true });
        // A handoff opens a review card. Opening a link never prepares or sends transactions.
        return;
      }
      // MiniPay's mini-app deeplink may drop ?quote=, so resume the account's open quote (from Telegram).
      // It opens on the quote card; the user confirms with one tap and MiniPay's sheet.
      try {
        const open = await ready.api.openQuote(ready.account);
        if (open) {
          ready.store.setOnboarded(ready.account);
          setCh({ quote: open, quoteAt: Date.now(), from: open.from, to: open.to, prev: null, amount: exactAmountOf(open) });
          window.history.replaceState({ mp: "home" }, "");
          setScreen("home");
          go(Date.parse(open.expiresAt) <= Date.now() + 3_000 ? "quote-expired" : "quote");
          return;
        }
      } catch {
        /* no open quote (or endpoint not deployed yet): normal launch */
      }
      const pr = ready.store.pendingRipio(ready.account);
      const first: Screen = pr && Date.now() - pr.at < 30 * 60_000 ? "add-waiting" : ready.store.onboarded(ready.account) ? "home" : "welcome";
      window.history.replaceState({ mp: first }, "");
      setScreen(first);
    })();

    async function seedState(s: Screen, b: Boot) {
      if (!ready) return;
      const api = ready.api;
      const pers = l === "pt" ? { from: "wBRL" as const, to: "wARS" as const, amt: "200" } : { from: "wBRL" as const, to: "wARS" as const, amt: "10" };
      setCh({ from: pers.from, to: pers.to, amount: pers.amt });
      const needQuote = ["quote", "quote-expired", "quote-changed", "alts", "processing", "done", "failed", "cancelled"].includes(s);
      if (needQuote) {
        const q = await api.quote({ from: pers.from, to: pers.to, amount: pers.amt, account: ready.account, lang: l });
        if (s === "quote-expired") setCh({ quote: { ...q, expiresAt: new Date(Date.now() - 1000).toISOString() }, quoteAt: Date.now() - 48_000 });
        else if (s === "quote-changed") {
          const lower = (BigInt(q.expectedOut) * 9977n) / 10000n;
          setCh({ prev: q, quote: { ...q, expectedOut: lower.toString(), minOut: ((lower * 995n) / 1000n).toString() }, quoteAt: Date.now() });
        } else setCh({ quote: q, quoteAt: Date.now() });
        const base: ExecState = { ...EMPTY_EXEC, from: q.from, to: q.to, amountIn: q.amountIn, expectedOut: q.expectedOut };
        if (s === "processing") setExec({ ...base, stage: { stage: "sent", index: 1, total: 2, hash: "0x00" }, total: 2 });
        if (s === "done") setExec({ ...base, receiptId: ready.store.receipts(ready.account)[0]?.receiptId ?? null, result: { kind: "done", prepared: null, hashes: [], receipt: null } });
        if (s === "failed") setExec({ ...base, result: { kind: "failed", reason: "reverted", hashes: [] } });
        if (s === "cancelled") setExec({ ...base, result: { kind: "cancelled" } });
      }
      if (s.startsWith("send-")) {
        const c = mockContacts[0];
        if (c) setSendState({ contactId: c.id, pay: "USD", amount: "20", quote: null, quoteAt: 0, busy: false });
        if (c && (s === "send-quote" || s === "send-done")) {
          const q = c.cur === "USD" ? null : await api.quote({ from: "USDT", to: SYM_OF[c.cur], amount: "20", account: ready.account, lang: l });
          setSendState({ contactId: c.id, pay: "USD", amount: "20", quote: q, quoteAt: Date.now(), busy: false });
          if (s === "send-done") setExec({ ...EMPTY_EXEC, flow: "send", from: "USDT", to: SYM_OF[c.cur], amountIn: q?.amountIn ?? "20000000", expectedOut: q?.expectedOut ?? "20000000", contactName: c.name, receiptId: ready.store.receipts(ready.account)[1]?.receiptId ?? null });
        }
      }
      if (s === "auto-contacts" || s === "auto-consent" || s === "auto-on") setAutoDraftState({ preset: "mid", custom: [25, 100], contactIds: mockContacts.slice(0, 2).map((c) => c.id), busy: false });
      if (s === "receipt") setReceiptId(ready.store.receipts(ready.account)[0]?.receiptId ?? null);
      if (s === "chat") seedChat(b.chat ?? "quote");
    }

    function seedChat(stage: string) {
      if (!ready) return;
      const tt = miniT(l);
      const from = l === "pt" ? ("wBRL" as const) : ("USDT" as const);
      const amt = l === "pt" ? "200" : "100";
      if (stage === "empty") return;
      if (stage === "rec") return setChat((c) => ({ ...c, recording: true }));
      void (async () => {
        const voice: ChatMsg = { id: newId(), kind: "voice", text: `“${tt.chatAsk}”`, secs: 3 };
        if (stage === "typing") return setChat((c) => ({ ...c, msgs: [voice, { id: newId(), kind: "typing" }] }));
        const q = await ready.api.quote({ from, to: "wARS", amount: amt, account: ready.account, lang: l });
        const qid = newId();
        const quoteMsg: ChatMsg = { id: qid, kind: "quote", quote: stage === "expired" ? { ...q, expiresAt: new Date(0).toISOString() } : q, at: Date.now(), status: stage === "proc" || stage === "done" ? "used" : stage === "cancel" ? "cancelled" : "live" };
        const msgs: ChatMsg[] = [voice, quoteMsg];
        if (stage === "proc") msgs.push({ id: newId(), kind: "proc", text: tt.chatProc });
        if (stage === "done")
          msgs.push({ id: newId(), kind: "done", title: fill(tt.doneT, { x: fmtSym(q.expectedOut, "wARS", l) }), text: `${fill(tt.doneSub, { y: fmtSym(q.amountIn, from, l) })} · ${q.vsOfficial ? fmtPct(q.vsOfficial.pct, l) : ""} ${tt.vsOff}.`, receiptId: ready.store.receipts(ready.account)[0]?.receiptId ?? null });
        if (stage === "cancel") msgs.push({ id: newId(), kind: "cancel", quoteMsgId: qid });
        setChat((c) => ({ ...c, msgs }));
      })();
    }
  }, [ready, lang, go, runQuote, setCh, showError]);

  // ── Render ──
  // translate="no": a browser translator swaps the text nodes React holds, and the next update (the
  // spinner on "Confirm in MetaMask") then throws mid-payment. The app has its own languages.
  if (env.phase === "boot") return <div className="mp-root notranslate" translate="no" aria-busy="true" />;
  if (env.phase === "no-minipay" || env.phase === "conn-fail")
    return (
      <div className="mp-root notranslate" translate="no">
        <div className="mp-app" lang={lang}>
          <Gate kind={env.phase} t={t} linkCode={mode === "link" ? codeFromUrl() : null} onRetry={() => { setEnv({ phase: "boot" }); void boot(); }} onConnect={env.phase === "no-minipay" ? connect : undefined} />
        </div>
      </div>
    );

  const contactSave = (c: Contact) => {
    env.store.saveContact(env.account, c);
    setContacts(env.store.contacts(env.account));
  };

  const app: AppCtx = {
    t,
    lang,
    setLang,
    mock: env.mock,
    account: env.account,
    api: env.api,
    wallet: env.wallet,
    store: env.store,
    persona: env.persona,
    displayCur: curPick ?? displayCurFor(lang, locale),
    setDisplayCur,
    theme,
    setTheme,
    screen,
    go,
    back,
    toast,
    showError,
    setSheet,
    openLink,
    addDollars: () => {
      if (env.wallet.kind === "minipay") {
        toast(t.toastMP);
        if (!env.mock) openLink(ADD_CASH_URL);
        return;
      }
      // Outside MiniPay, dollars arrive by sending them on Celo to this address.
      const copied = navigator.clipboard?.writeText(env.account);
      if (copied) void copied.then(() => toast(t.addrCopied), () => toast(env.account));
      else toast(env.account);
    },
    disconnect: () => {
      rememberWallet(null);
      if (env.mock) return void (window.location.href = window.location.pathname);
      window.location.reload();
    },
    bal,
    rates,
    prices,
    refreshBalances: () => void refreshBalances(),
    auto,
    telegram,
    refreshAuto: () => void refreshAuto(),
    receipts,
    contacts,
    saveContact: contactSave,
    finishOnboarding: (next) => {
      env.store.setOnboarded(env.account);
      go(next);
    },
    startRipio: (sym) => {
      const before = (bal.data?.balances.find((b) => b.sym === sym)?.amount ?? "0").toString();
      env.store.setPendingRipio(env.account, { at: Date.now(), sym, before });
      const country = sym === "wBRL" ? "BR" : "AR";
      const url = `https://ramp.ripio.com/?country=${country}&chain=42220&token=${sym === "wBRL" ? "WBRL" : "WARS"}&address=${env.account}`;
      if (env.mock) {
        toast(t.toastRipio);
        go("add-waiting");
        return;
      }
      go("add-waiting");
      openLink(url);
    },
    ch,
    setCh,
    requestQuote: () => void requestQuote(),
    confirmQuote,
    exec,
    send,
    setSend,
    requestSendQuote: () => void requestSendQuote(),
    confirmSend: () => void confirmSend(),
    payout,
    paydays,
    autoDraft,
    setAutoDraft,
    activateAuto: () => void activateAuto(),
    revokeAuto: () => void revokeAuto(),
    rateArbolito,
    setPaused: (p) => void setPaused(p),
    receiptId,
    openReceipt: (id) => {
      setReceiptId(id);
      go("receipt");
    },
    chat,
    chatText,
    chatVoice: (b, s) => void chatVoice(b, s),
    setRecording: (r) => setChat((c) => ({ ...c, recording: r })),
    chatConfirm: (id) => void chatConfirm(id),
    chatCancel,
    chatRefresh: (id) => void chatRefresh(id),
    chatRuleConfirm: (id) => void chatRuleConfirm(id),
    rules,
    rulesError,
    cancellingRule,
    refreshRules,
    cancelRule: (id) => void cancelRule(id),
    chatAlts,
    chatReviewSend,
    chatReviewPayout,
    editAuto: (next) => {
      // Start from what the guard has now: its contacts on, and its own limits (a preset when they match one).
      const allowed = new Set((auto?.contacts ?? []).map((a) => a.toLowerCase()));
      const usd = auto?.limits.find((l) => l.sym === "USDT") ?? auto?.limits[0];
      const now: [number, number] | null = usd ? [Number(usd.perTx) / 1e6, Number(usd.perDay) / 1e6] : null;
      const match = now && (Object.entries(PRESETS) as [Exclude<AutoDraft["preset"], "custom">, [number, number]][]).find(([, [op, d]]) => op === now[0] && d === now[1]);
      const preset: AutoDraft["preset"] = now === null ? autoDraft.preset : match ? match[0] : "custom";
      setAutoDraft({ preset, custom: now ?? autoDraft.custom, contactIds: env.store.contacts(env.account).filter((c) => c.address && allowed.has(c.address.toLowerCase())).map((c) => c.id) });
      go(next);
    },
    retryNoMarket: () => (noMarketFlow.current === "send" ? void requestSendQuote() : void requestQuote()),
  };

  const head = HEADER[screen];
  const title = head ? (head[0] === "sendTo" ? fill(t.hSendTo, { n: sendContact?.name ?? "" }) : t[head[0]]) : null;
  const showTabs = mode === "app" && TAB_SCREENS.includes(screen);

  return (
    <AppContext.Provider value={app}>
      <div className="mp-root notranslate" translate="no">
        <div className="mp-app" lang={lang === "es" ? "es-AR" : lang === "pt" ? "pt-BR" : "en"}>
          {mode === "link" ? (
            <LinkScreen />
          ) : (
            <>
              {title ? <Header title={title} step={STEP[screen]} onBack={back} backLabel={t.back} /> : null}
              <ScreenView screen={screen} />
              {showTabs ? (
                <nav className="mp-tabs" aria-label="Arbolito">
                  {TABS.map((tb) => (
                    <button key={tb.screen} type="button" aria-current={tb.screen === screen ? "page" : undefined} onClick={() => tb.screen !== screen && go(tb.screen)}>
                      {t[tb.key]}
                    </button>
                  ))}
                </nav>
              ) : null}
            </>
          )}
          {toastMsg ? (
            <div className="mp-toast" role="status">
              {toastMsg}
            </div>
          ) : null}
          {sheet === "lang" ? <LangSheet /> : null}
          {sheet === "cur" ? <CurSheet /> : null}
          {sheet === "theme" ? <ThemeSheet /> : null}
          {sheet === "details" ? <DetailsSheet /> : null}
          {mpReq ? (
            <MiniPaySheet
              req={mpReq.req}
              amount={sheetAmount.current}
              onAnswer={(ok) => {
                mpReq.resolve(ok);
                setMpReq(null);
              }}
            />
          ) : null}
        </div>
      </div>
    </AppContext.Provider>
  );
}
