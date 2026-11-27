/** Permission notices only: these helpers never request a signature or move funds. */
type Lang = "en" | "es" | "pt";
const DAY = 86_400_000;
export function permissionDue(expiry: string | null, now = Date.now(), days = 5): boolean {
  const at = expiry ? Date.parse(expiry) : NaN;
  return Number.isFinite(at) && at <= now + days * DAY;
}

export function permissionNotice(expiry: string, lang: Lang, now = Date.now()): string {
  const date = new Date(expiry).toLocaleDateString({ en: "en-GB", es: "es-AR", pt: "pt-BR" }[lang], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const expired = Date.parse(expiry) <= now;
  return {
    en: `Arbolito's permission ${expired ? "expired" : "expires"} on ${date} (UTC). Your money stays in your wallet.`,
    es: `El permiso de Arbolito ${expired ? "venció" : "vence"} el ${date} (UTC). Tu plata sigue en tu billetera.`,
    pt: `A permissão do Arbolito ${expired ? "expirou" : "expira"} em ${date} (UTC). Seu dinheiro continua na sua carteira.`,
  }[lang];
}

export function permissionRenewal(lang: Lang): string {
  return {
    en: "Open Arbolito in MiniPay → Account → autonomy → Renew permission. Review the limits and confirm in MiniPay. A stopped rule stays stopped; review and create it again if you want it to run.",
    es: "Abrí Arbolito en MiniPay → Cuenta → autonomía → Renovar permiso. Revisá los límites y confirmá en MiniPay. Una regla detenida sigue detenida; revisala y creala de nuevo si querés que se ejecute.",
    pt: "Abra o Arbolito no MiniPay → Conta → autonomia → Renovar permissão. Revise os limites e confirme no MiniPay. Uma regra interrompida continua assim; revise e crie novamente se quiser executá-la.",
  }[lang];
}

export function permissionStopped(lang: Lang): string {
  return {
    en: "Arbolito's permission expired or was revoked.",
    es: "El permiso de Arbolito venció o fue revocado.",
    pt: "A permissão do Arbolito expirou ou foi revogada.",
  }[lang] + " " + permissionRenewal(lang);
}
