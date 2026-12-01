"use client";

import { useEffect } from "react";
import { fill } from "../../../i18n/miniapp";
import { balanceOf } from "../../../lib/miniapp/client/derive";
import { CUR_OF, fmtSym, maskPhone, shortHex } from "../../../lib/miniapp/client/format";
import { Frame, useApp } from "../context";
import { Badge, Logo, Spinner, Switch } from "../ui";
import { fmtDate, useLocalEq, PermissionNotice } from "./Autonomy";
import { permissionDue } from "@arbolito/rules/permission";

/** The account's automatic rules, each with Cancel (signed in MiniPay). */
function RulesList() {
  const { t, lang, rules, rulesError, cancellingRule, refreshRules, cancelRule } = useApp();
  useEffect(() => refreshRules(), [refreshRules]);
  return (
    <div className="mp-card">
      <div style={{ padding: "14px 16px 4px", fontSize: 16, fontWeight: 700 }}>{t.rulesT}</div>
      {rules === null && rulesError ? (
        <div className="mp-between" style={{ padding: "4px 16px 12px", gap: 10 }}>
          <span className="mp-small">{t.rulesErr}</span>
          <button type="button" className="mp-link inline" style={{ padding: "0 8px" }} onClick={refreshRules}>
            {t.retry}
          </button>
        </div>
      ) : rules === null ? (
        <div style={{ padding: 16 }}>
          <Spinner />
        </div>
      ) : rules.length === 0 ? (
        <div className="mp-small" style={{ padding: "4px 16px 16px" }}>
          {t.rulesNone}
        </div>
      ) : (
        rules.map((r) => (
          <div key={r.ruleId} className="mp-col" style={{ padding: "12px 16px", gap: 6, borderTop: "1px solid var(--hairline)" }}>
            <span style={{ fontSize: 16, lineHeight: 1.4 }}>{r.description}</span>
            <div className="mp-between" style={{ gap: 10 }}>
              <span className="mp-meta" style={r.status === "stopped" ? { color: "var(--attention-text)" } : undefined}>
                {r.status === "stopped"
                  ? fill(t.ruleStopped, { r: r.stoppedReason ?? "" })
                  : r.nextRunAt
                    ? fill(t.ruleNext, { d: fmtDate(new Date(r.nextRunAt), lang) })
                    : t.ruleWaiting}
              </span>
              <button type="button" className="mp-link inline" style={{ padding: "0 8px" }} disabled={cancellingRule !== null} onClick={() => cancelRule(r.ruleId)}>
                {cancellingRule === r.ruleId ? <Spinner size={16} color="currentColor" /> : t.ruleCancel}
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export function Security() {
  const { t, lang, auto, contacts, setPaused, go, editAuto } = useApp();
  const eq = useLocalEq();
  const on = !!auto?.configured;
  const available = on && !!auto?.operatorActive && !permissionDue(auto?.operatorExpiry ?? null, Date.now(), 0);
  const paused = on && !!auto?.paused;
  const usd = auto?.limits.find((l) => l.sym === "USDT") ?? auto?.limits[0];
  const perTx = usd ? Number(BigInt(usd.perTx) / 10_000n) / 100 : null;
  const perDay = usd ? Number(BigInt(usd.perDay) / 10_000n) / 100 : null;
  const spent = usd ? Number(BigInt(usd.spentToday) / 10_000n) / 100 : 0;
  const names = (auto?.contacts ?? [])
    .map((a) => contacts.find((c) => c.address?.toLowerCase() === a.toLowerCase())?.name.split(" ")[0])
    .filter(Boolean)
    .join(", ");
  const expiry = auto?.operatorExpiry ? fmtDate(new Date(auto.operatorExpiry), lang) : "";
  const tone = paused || (on && !available) ? { bg: "var(--attention-bg)", fg: "var(--attention-text)" } : available ? { bg: "var(--save-bg)", fg: "var(--save-text)" } : { bg: "var(--surface-2)", fg: "var(--text)" };
  const money = (n: number | null) => (n === null ? "—" : usd ? fmtSym(BigInt(Math.round(n * 1e6)), "USDT", lang, { dp: 0 }) : "—");
  return (
    <div className="mp-scroll">
      <div className="mp-pad" style={{ gap: 14, paddingTop: 4 }}>
        <PermissionNotice />
        {on && expiry ? <div className="mp-meta">{t.conExp}: {expiry}</div> : null}
        <div className="mp-col" style={{ gap: 6, borderRadius: 18, padding: "16px 18px", background: tone.bg, color: tone.fg }}>
          <span className="mp-mono" style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".06em" }}>
            {paused ? t.secTagPaused : available ? t.secTagOn : t.secTagOff}
          </span>
          <span style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.3 }}>{paused ? t.secTitlePaused : available ? t.secTitleOn : t.secTitleOff}</span>
          <span style={{ fontSize: 15, lineHeight: 1.45 }}>{paused ? t.secSubPaused : available ? fill(t.secSubOn, { op: money(perTx), day: money(perDay), date: expiry }) : t.secSubOff}</span>
        </div>
        {on ? (
          <>
            <div className="mp-card">
              <button type="button" role="switch" aria-checked={paused} className="mp-list-row" onClick={() => setPaused(!paused)}>
                <span className="mp-grow mp-col" style={{ gap: 3 }}>
                  <span style={{ fontSize: 17, fontWeight: 600 }}>{t.secPause}</span>
                  <span className="mp-meta">{t.secPauseSub}</span>
                </span>
                <Switch on={paused} />
              </button>
              {usd ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "14px 16px", borderBottom: "1px solid var(--hairline)" }}>
                  <div className="mp-between" style={{ fontSize: 16 }}>
                    <span style={{ color: "var(--muted)" }}>{t.secPerOp}</span>
                    <span style={{ fontWeight: 600 }}>
                      {money(perTx)} <span style={{ color: "var(--muted)", fontWeight: 400 }}>{perTx !== null ? eq(perTx) : ""}</span>
                    </span>
                  </div>
                  <div className="mp-between" style={{ fontSize: 16 }}>
                    <span style={{ color: "var(--muted)" }}>{t.secPerDay}</span>
                    <span style={{ fontWeight: 600 }}>
                      {money(perDay)} <span style={{ color: "var(--muted)", fontWeight: 400 }}>{perDay !== null ? eq(perDay) : ""}</span>
                    </span>
                  </div>
                  <div className="mp-col" style={{ gap: 6 }}>
                    <div style={{ height: 8, borderRadius: 4, background: "var(--surface-2)" }}>
                      <div style={{ width: `${perDay ? Math.min(100, (spent / perDay) * 100) : 0}%`, height: 8, borderRadius: 4, background: "var(--save-text)" }} />
                    </div>
                    <span className="mp-meta">{fill(t.secUsed, { x: money(spent), y: money(perDay) })}</span>
                  </div>
                </div>
              ) : null}
              <button type="button" className="mp-list-row" style={{ minHeight: 56, justifyContent: "space-between", fontWeight: 600 }} onClick={() => editAuto("auto-limits")}>
                <span>{t.secChangeLimits}</span>
                <span className="mp-meta" style={{ fontWeight: 400 }}>
                  {t.secOneConfirm} ›
                </span>
              </button>
              <button type="button" className="mp-list-row" style={{ minHeight: 56, justifyContent: "space-between", fontWeight: 600 }} onClick={() => editAuto("auto-contacts")}>
                <span>{t.secContacts}</span>
                <span className="mp-meta" style={{ fontWeight: 400 }}>
                  {names || auto?.contacts.length || 0} ›
                </span>
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="mp-btn" onClick={() => go("auto-intro")}>
            {t.secTurnOn}
          </button>
        )}
        {on ? <RulesList /> : null}
        <div className="mp-card pad" style={{ gap: 4 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>{t.secPhoneT}</span>
          <span className="mp-small">{t.secPhoneB}</span>
        </div>
        {on ? (
          <button type="button" className="mp-btn" style={{ borderRadius: 14, minHeight: 52, fontSize: 16, background: "transparent", color: "var(--danger)", border: "1px solid var(--danger)" }} onClick={() => go("revoke")}>
            {t.secRevoke}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function Revoke() {
  const { t, autoDraft, revokeAuto, go, setPaused } = useApp();
  return (
    <Frame primary={autoDraft.busy ? { label: t.openingMP, kind: "busy" } : { label: t.revokeMP, onClick: revokeAuto, kind: "danger" }} secondary={{ label: t.cancel, onClick: () => go("security") }}>
      <div className="mp-pad wide">
        <h1 className="mp-h1">{t.revT}</h1>
        <div style={{ borderTop: "1px dashed var(--hairline)" }}>
          {[
            t.rev1,
            <>
              <b>{t.rev2a}</b> {t.rev2b}
            </>,
            t.rev3,
            t.rev4,
          ].map((x, i) => (
            <div key={i} style={{ padding: "14px 0", borderBottom: "1px dashed var(--hairline)", fontSize: 16, lineHeight: 1.45 }}>
              {x}
            </div>
          ))}
        </div>
        <div className="mp-small">
          {t.revBreath}{" "}
          <button
            type="button"
            className="mp-link inline"
            onClick={() => {
              setPaused(true);
              go("security", { replace: true });
            }}
          >
            {t.revPauseInstead}
          </button>
        </div>
      </div>
    </Frame>
  );
}

export function Settings() {
  const { t, persona, contacts, auto, telegram, displayCur, theme, setSheet, go, mock, toast, wallet, account, disconnect } = useApp();
  const active = auto?.operatorActive && !permissionDue(auto.operatorExpiry, Date.now(), 0);
  const tag = auto === null ? "…" : auto.configured ? (auto.paused ? t.secTagPaused : active ? t.secTagOn : t.secTagOff) : t.secTagOff;
  const tgLabel = mock ? "@lucia.dg" : telegram === null ? "…" : telegram.linked ? (telegram.telegramName ?? t.tgLinked) : t.setTgHow;
  const row = { minHeight: 56, justifyContent: "space-between", fontWeight: 600, padding: "0 16px" } as const;
  return (
    <div className="mp-scroll">
      <div className="mp-pad" style={{ gap: 14 }}>
        <PermissionNotice />
        <div className="mp-row" style={{ gap: 14, padding: 4 }}>
          <span className="mp-avatar" style={{ width: 56, height: 56, fontSize: 22, fontWeight: 800 }}>
            {persona ? persona.name[0] : <Logo size={32} />}
          </span>
          <span className="mp-col" style={{ gap: 3 }}>
            {persona ? <span style={{ fontSize: 19, fontWeight: 700 }}>{persona.name}</span> : null}
            {persona ? (
              <span className="mp-mono" style={{ fontSize: 14, color: "var(--muted)" }}>
                {maskPhone(persona.phone)}
              </span>
            ) : null}
            <span className="mp-meta">{t.setAccount}</span>
            {wallet.kind === "injected" ? <span className="mp-mono" style={{ fontSize: 14, color: "var(--muted)" }}>{shortHex(account)}</span> : null}
          </span>
        </div>
        {wallet.kind === "injected" ? (
          <div className="mp-card pad" style={{ gap: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <span className="mp-small">{fill(t.gwConnected, { x: t.walletName })}</span>
            <button type="button" className="mp-link inline" onClick={disconnect}>
              {t.gwDisconnect}
            </button>
          </div>
        ) : null}
        <div className="mp-card">
          <button type="button" className="mp-list-row" style={row} onClick={() => setSheet("lang")}>
            <span>{t.setLang}</span>
            <span style={{ fontWeight: 400, color: "var(--muted)" }}>{t.langName} ›</span>
          </button>
          <button type="button" className="mp-list-row" style={row} onClick={() => setSheet("cur")}>
            <span>{t.setDisp}</span>
            <span className="mp-row" style={{ gap: 8, fontWeight: 400, color: "var(--muted)" }}>
              <Badge cur={displayCur} size={24} /> {t.curName[displayCur]} ({displayCur}) ›
            </span>
          </button>
          <button type="button" className="mp-list-row" style={row} onClick={() => setSheet("theme")}>
            <span>{t.setTheme}</span>
            <span style={{ fontWeight: 400, color: "var(--muted)" }}>{t.themeName[theme]} ›</span>
          </button>
          <button type="button" className="mp-list-row" style={row} onClick={() => go("send")}>
            <span>{t.setContacts}</span>
            <span style={{ fontWeight: 400, color: "var(--muted)" }}>{contacts.length} ›</span>
          </button>
          <button type="button" className="mp-list-row" style={row} onClick={() => go("paydays")}>
            <span>{t.hPaydays}</span>
            <span style={{ fontWeight: 400, color: "var(--muted)" }}>›</span>
          </button>
          <button type="button" className="mp-list-row" style={row} onClick={() => go("security")}>
            <span>{t.setSecurity}</span>
            <span style={{ fontWeight: 400, color: "var(--muted)" }}>{tag} ›</span>
          </button>
          <button
            type="button"
            className="mp-list-row"
            style={row}
            onClick={() => {
              // Linked or not, the code screen can (re)link this wallet to a Telegram account.
              if (mock) toast("@lucia.dg");
              else window.location.href = `${window.location.pathname.replace(/\/$/, "")}/link${window.location.search}`;
            }}
          >
            <span>{t.setTelegram}</span>
            <span style={{ fontWeight: 400, color: telegram?.linked ? "var(--save-text)" : "var(--muted)" }}>{tgLabel} ›</span>
          </button>
        </div>
        <div className="mp-meta" style={{ padding: "0 4px", lineHeight: 1.5 }}>
          {t.setFoot}
        </div>
      </div>
    </div>
  );
}

/**
 * Ripio off-ramp (docs/04-reference.md); dollars stay in MiniPay (its Pockets screen). With country,
 * chain, token and the wallet, Ripio opens its sell form pre-filled (checked 2026-11-02; the bare URL
 * opened an empty form). No amount: with one, Ripio jumps straight into a fixed-amount sale.
 */
const RIPIO_OFFRAMP = "https://ramp.ripio.com/offramp";
const offrampUrl = (sym: "wARS" | "wBRL", account: string) =>
  `${RIPIO_OFFRAMP}?${new URLSearchParams({ country: sym === "wBRL" ? "BR" : "AR", chain: "42220", token: sym === "wBRL" ? "WBRL" : "WARS", address: account }).toString()}`;
const MINIPAY_POCKETS = "https://link.minipay.xyz/balance";

export function Withdraw() {
  const { t, lang, account, bal, openLink, toast, mock, wallet } = useApp();
  const open = (url: string, msg: string) => {
    toast(msg);
    if (!mock) openLink(url);
  };
  return (
    // TODO(contract): the design's in-app "ARS 50.000 → tu cuenta Ripio" needs an off-ramp prepare endpoint; until then this hands off to Ripio.
    <div className="mp-scroll">
      <div className="mp-pad" style={{ gap: 14, paddingTop: 4 }}>
        <p className="mp-small" style={{ margin: 0 }}>
          {t.wdRipioB}
        </p>
        {(["wARS", "wBRL"] as const).map((sym) => (
          <button key={sym} type="button" className="mp-option" style={{ border: "2px solid var(--save-text)", borderRadius: 18 }} onClick={() => open(offrampUrl(sym, account), t.toastRipio)}>
            <span className="mp-between" style={{ width: "100%" }}>
              <span style={{ fontSize: 17, fontWeight: 700 }}>{t.curName[CUR_OF[sym]]} → Ripio</span>
              <Badge cur={CUR_OF[sym]} size={32} />
            </span>
            <span className="mp-small">
              {t.available} {fmtSym(balanceOf(bal.data, sym), sym, lang)}
            </span>
            <span className="mp-link inline" style={{ minHeight: 0 }}>
              {t.openRipioOff} ↗
            </span>
          </button>
        ))}
        {wallet.kind === "minipay" ? (
          <button type="button" className="mp-option" onClick={() => open(MINIPAY_POCKETS, t.toastMP)}>
            <span className="mp-between" style={{ width: "100%" }}>
              <span style={{ fontSize: 17, fontWeight: 700 }}>{t.wdUsdT}</span>
              <span className="mp-mono" style={{ fontSize: 13, color: "var(--muted)" }}>
                {t.opensMP} ↗
              </span>
            </span>
            <span className="mp-small">{t.wdUsdB}</span>
          </button>
        ) : (
          <div className="mp-option" style={{ cursor: "default" }}>
            <span style={{ fontSize: 17, fontWeight: 700 }}>{t.wdUsdT}</span>
            <span className="mp-small">{t.wdUsdB}</span>
          </div>
        )}
      </div>
    </div>
  );
}
