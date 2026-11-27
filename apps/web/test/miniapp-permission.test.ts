import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PermissionNotice } from "../src/components/miniapp/screens/Autonomy";

const state = vi.hoisted(() => ({ auto: { configured: true, operatorActive: true, paused: false, operatorExpiry: "" as string | null }, lang: "en", editAuto: vi.fn() }));
vi.mock("../src/components/miniapp/context", () => ({ useApp: () => state, Frame: () => null }));
const NOW = Date.parse("2026-11-27T12:00:00Z");
const at = (days: number) => new Date(NOW + days * 86_400_000).toISOString();
afterEach(() => { vi.useRealTimers(); state.auto.configured = true; state.auto.operatorActive = true; });

describe("account permission notice", () => {
  it("shows the expiry and renewal guidance in en/es/pt during the final five days", () => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    state.auto.operatorExpiry = at(5);
    for (const [lang, label] of [["en", "Renew permission"], ["es", "Renovar permiso"], ["pt", "Renovar permissão"]]) {
      state.lang = lang!;
      const html = renderToStaticMarkup(createElement(PermissionNotice));
      expect(html).toContain(label);
      expect(html).toContain("2026");
      expect(html).toContain("UTC");
      expect(html).toContain("MiniPay");
    }
  });
  it("hides absent, unconfigured and distant permissions; keeps expired permission visible", () => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    for (const expiry of [null, at(6)]) {
      state.auto.operatorExpiry = expiry;
      expect(renderToStaticMarkup(createElement(PermissionNotice))).toBe("");
    }
    state.auto.operatorExpiry = at(-1);
    expect(renderToStaticMarkup(createElement(PermissionNotice))).toContain("MiniPay");
    state.auto.configured = false;
    expect(renderToStaticMarkup(createElement(PermissionNotice))).toBe("");
  });
  it("opens the limits review when renewal is selected", () => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    state.auto.operatorExpiry = at(1);
    const notice = PermissionNotice()!;
    notice.props.children[2].props.onClick();
    expect(state.editAuto).toHaveBeenCalledWith("auto-limits");
  });
  it("also offers renewal after revocation removes the expiry", () => {
    state.lang = "en";
    state.auto.operatorActive = false;
    state.auto.operatorExpiry = null;
    expect(renderToStaticMarkup(createElement(PermissionNotice))).toContain("Renew permission");
  });
});
