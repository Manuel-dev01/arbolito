"use client";

import { useEffect, useState } from "react";
import { pickLang } from "../../i18n/miniapp";
import type { Lang } from "../../lib/miniapp/client/format";
import { createStore } from "../../lib/miniapp/client/store";

const COPY: Record<Lang, { title: string; body: string; check: string; reload: string }> = {
  en: {
    title: "The screen stopped working",
    body: "If you were in the middle of a payment, it may still have gone through.",
    check: "Reload, then check your receipts and your wallet before you try again.",
    reload: "Reload",
  },
  es: {
    title: "La pantalla dejó de funcionar",
    body: "Si estabas en medio de un pago, puede que igual se haya hecho.",
    check: "Recargá y revisá tus comprobantes y tu billetera antes de intentar de nuevo.",
    reload: "Recargar",
  },
  pt: {
    title: "A tela parou de funcionar",
    body: "Se você estava no meio de um pagamento, ele pode ter sido concluído mesmo assim.",
    check: "Recarregue e confira seus comprovantes e sua carteira antes de tentar de novo.",
    reload: "Recarregar",
  },
};

/**
 * Replaces Next's generic "This page couldn't load" inside the app. A render crash says nothing about
 * the payment, so this never claims "no money moved" and never retries anything by itself.
 */
export default function MiniAppError({ error }: { error: Error & { digest?: string } }) {
  const [lang, setLang] = useState<Lang>("es");
  useEffect(() => {
    console.error(error);
    setLang(pickLang(new URLSearchParams(window.location.search).get("lang") ?? createStore().lang(), navigator.language));
  }, [error]);
  const c = COPY[lang];
  return (
    <div className="mp-root notranslate" translate="no">
      <div className="mp-app" lang={lang}>
        <div className="mp-scroll">
          <div className="mp-center" role="alert" style={{ gap: 16, padding: "32px 24px" }}>
            <div className="mp-circle warn">!</div>
            <h1 className="mp-h1">{c.title}</h1>
            <p className="mp-p">{c.body}</p>
            <p className="mp-p">{c.check}</p>
            <button type="button" className="mp-btn" onClick={() => window.location.reload()}>
              {c.reload}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
