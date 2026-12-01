"use client";

import { fill, type MiniDict } from "../../../i18n/miniapp";
import { useEffect, useRef, useState } from "react";
import { discoverWallets, type ConnectFailure, type InjectedWallet } from "../../../lib/miniapp/client/wallet";
import { ActionBar, Logo, NoMoneyMoved } from "../ui";
import { CodeDigits } from "./Link";

/**
 * Outside MiniPay: connect another wallet in this browser, or open Arbolito in MiniPay. Inside
 * MiniPay there is no connect button (it connects on its own); only "connection failed" shows.
 */
export function Gate({ kind, t, onRetry, linkCode, onConnect }: { kind: "no-minipay" | "conn-fail"; t: MiniDict; onRetry(): void; linkCode?: string | null; onConnect?(w: InjectedWallet): Promise<ConnectFailure | null> }) {
  const [appUrl, setAppUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setAppUrl(window.location.href); }, []);
  const [wallets, setWallets] = useState<InjectedWallet[] | null>(null);
  useEffect(() => {
    if (!onConnect) return;
    let live = true;
    void discoverWallets().then((w) => { if (live) setWallets(w); });
    return () => { live = false; };
  }, [onConnect]);
  const copyUrl = async () => {
    try { await navigator.clipboard.writeText(appUrl); setCopied(true); }
    catch { input.current?.focus(); input.current?.select(); }
  };
  if (kind === "conn-fail")
    return (
      <>
        <div className="mp-scroll">
          <div className="mp-center" style={{ gap: 16, padding: "32px 24px" }}>
            <div className="mp-circle warn">!</div>
            <h1 className="mp-h1">{t.connTitle}</h1>
            <p className="mp-p">{t.connBody}</p>
            <NoMoneyMoved t={t} />
          </div>
        </div>
        <ActionBar primary={{ label: t.retry, onClick: onRetry }} />
      </>
    );
  const demo = () => {
    const u = new URL(window.location.href);
    u.searchParams.set("mock", "1");
    window.location.href = u.toString();
  };
  // A browser with a wallet sees Connect first; without one, the MiniPay steps lead and Connect explains why not.
  const found = !!onConnect && !!wallets && wallets.length > 0;
  return (
    <>
      <div className="mp-scroll">
        <div className="mp-center" style={{ gap: 20, padding: "32px 24px" }}>
          <Logo size={64} />
          {found ? (
            <>
              <h1 className="mp-h1 lg">{t.gwT}</h1>
              <ConnectWallet t={t} wallets={wallets} onConnect={onConnect} lead />
              <h2 className="mp-h1" style={{ marginTop: 12 }}>{linkCode ? t.lnkGateT : t.noMpTitle}</h2>
            </>
          ) : (
            <h1 className="mp-h1 lg">{linkCode ? t.lnkGateT : t.noMpTitle}</h1>
          )}
          {linkCode ? <CodeDigits code={linkCode} /> : <p className="mp-p">{t.noMpBody}</p>}
          <p className="mp-p" style={{ fontSize: 15 }}>{t.handoffNote}</p>
          <input ref={input} className="mp-input" aria-label={t.appLink} readOnly value={appUrl} onFocus={(e) => e.currentTarget.select()} />
          <ol className="mp-soft" style={{ margin: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 12 }}>
            {(linkCode ? [t.lnkGate1, t.lnkGate2, t.lnkGate3] : [t.noMp1, t.noMp2, t.noMp3]).map((s, i) => (
              <li key={s} className="mp-row" style={{ alignItems: "baseline" }}>
                <span className="mp-mono mp-save" style={{ fontWeight: 600, fontSize: 14 }}>
                  {i + 1}
                </span>
                <span style={{ fontSize: 16, lineHeight: 1.4 }}>{s}</span>
              </li>
            ))}
          </ol>
          {onConnect && wallets && !found ? <ConnectWallet t={t} wallets={wallets} onConnect={onConnect} /> : null}
        </div>
      </div>
      <ActionBar primary={{ label: copied ? t.appLinkCopied : t.copyAppLink, onClick: () => void copyUrl() }} secondary={{ label: t.openMP, onClick: () => (window.location.href = "https://link.minipay.xyz/balance") }} />
      <button type="button" className="mp-link" onClick={demo}>{t.tryDemo}</button>
    </>
  );
}

const ERRORS: Record<ConnectFailure, keyof MiniDict> = { rejected: "gwErrRejected", chain: "gwErrChain", contract: "gwErrContract", "no-account": "gwErr", error: "gwErr" };

/**
 * The wallets this browser has (EIP-6963), each a Connect button; MetaMask's app link on a phone
 * without one. `lead`: it opens the screen, under the page's own "Connect your wallet" title.
 */
function ConnectWallet({ t, wallets, onConnect, lead = false }: { t: MiniDict; wallets: InjectedWallet[]; onConnect(w: InjectedWallet): Promise<ConnectFailure | null>; lead?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ConnectFailure | null>(null);
  const [mobile, setMobile] = useState(false);
  useEffect(() => { setMobile(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)); }, []);
  const connect = async (w: InjectedWallet) => {
    setBusy(w.id);
    setErr(null);
    const failure = await onConnect(w);
    setBusy(null);
    setErr(failure);
  };
  // MetaMask's universal link opens this page inside its own browser, where it can connect.
  const metaMaskLink = typeof window === "undefined" ? "" : `https://metamask.app.link/dapp/${window.location.host}${window.location.pathname}${window.location.search}`;
  return (
    <section className="mp-card pad" style={{ gap: 12, width: "100%", textAlign: "left" }} aria-label={lead ? t.gwT : undefined} aria-labelledby={lead ? undefined : "gw-title"}>
      {lead ? null : <h2 id="gw-title" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{t.gwOrT}</h2>}
      <p className="mp-small" style={{ margin: 0 }}>{t.gwB}</p>
      {wallets.length > 0 ? (
        wallets.map((w) => (
          <button key={w.id} type="button" className="mp-btn" disabled={busy !== null} aria-busy={busy === w.id} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }} onClick={() => void connect(w)}>
            {w.icon ? <img src={w.icon} alt="" width={24} height={24} style={{ borderRadius: 6 }} /> : null}
            {busy === w.id ? t.gwConnecting : fill(t.gwBtn, { x: w.name || t.gwBrowser })}
          </button>
        ))
      ) : (
        <>
          <p className="mp-small" style={{ margin: 0 }}>{t.gwNone}</p>
          {mobile ? (
            <a className="mp-btn" href={metaMaskLink} style={{ textAlign: "center", textDecoration: "none" }}>
              {t.gwOpenMM} ↗
            </a>
          ) : null}
        </>
      )}
      {err ? (
        <p role="alert" className="mp-small" style={{ margin: 0, color: "var(--danger)" }}>
          {t[ERRORS[err]] as string}
        </p>
      ) : null}
    </section>
  );
}
