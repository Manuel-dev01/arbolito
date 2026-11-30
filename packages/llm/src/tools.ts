import { z } from "zod";
import { TOKENS } from "@arbolito/config";
import type { ToolDefinition } from "./client";

/**
 * The agent's tools: zod schemas are the single source of truth; the JSON Schema sent to the
 * model is generated from them, and the same schemas validate the model's arguments.
 *
 * Autonomy policy: there is deliberately NO tool that moves funds.
 * prepare_convert / prepare_send only create a quote card; money moves only when the user
 * confirms it in their own MiniPay wallet, outside the LLM. prepare_scheduled_send and
 * prepare_payday_split only draft a rule: it turns on when the user signs it in MiniPay, and its
 * runs are bounded onchain by ArbolitoGuard (caps and contacts the user set).
 */

export const TOKEN_SYMBOLS = ["wARS", "wBRL", "wCOP", "wMXN", "cNGN", "USDT", "USAT", "USDC"] as const;
/** Automatic rules run through ArbolitoGuard and Uniswap, which has no wCOP, wMXN or cNGN pool: they stay out of rules. */
const RULE_TOKENS = ["wARS", "wBRL", "USDT", "USAT", "USDC"] as const;
export type TokenSymbol = (typeof TOKEN_SYMBOLS)[number];

const tokenDecimals = (t: TokenSymbol): number => TOKENS[t].decimals;

const token = z.enum(TOKEN_SYMBOLS);

/** Human units as a plain decimal string ("200", "10.5"). Never a float. */
const amount = z
  .string()
  .regex(/^(0|[1-9]\d{0,17})(\.\d{1,18})?$/, 'plain decimal with "." and no thousands separators, e.g. "200" or "10.5"')
  .refine((s) => /[1-9]/.test(s), "must be greater than zero")
  .describe('Amount in human units of the token being spent, as a plain decimal string with "." as decimal separator and no thousands separators, e.g. "200" or "10.5".');

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** Rejects more fractional digits than the token supports (6 for USD tokens, 18 for wFIAT). */
function fitsDecimals(ctx: z.RefinementCtx, value: string, t: TokenSymbol, path: string) {
  const frac = value.split(".")[1] ?? "";
  if (frac.length > tokenDecimals(t)) {
    ctx.addIssue({ code: "custom", path: [path], message: `${t} supports at most ${tokenDecimals(t)} decimals` });
  }
}

const pairArgs = z
  .strictObject({
    from: token.describe("Token the user spends."),
    to: token.describe("Token the user receives."),
    amount,
  })
  .superRefine((a, ctx) => {
    if (a.from === a.to) ctx.addIssue({ code: "custom", path: ["to"], message: "from and to must differ" });
    fitsDecimals(ctx, a.amount, a.from, "amount");
  });

export const toolSchemas = {
  get_balances: z.strictObject({}),
  get_quote: pairArgs,
  prepare_convert: pairArgs,
  prepare_send: z
    .strictObject({
      recipient: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .describe("A saved contact's name exactly as the user wrote it, or a 0x address the user typed in this chat."),
      amount,
      token: token.describe("Token the user spends."),
      destinationToken: token
        .optional()
        .describe("Token the recipient should receive, when different from the one spent (e.g. send USDT, recipient gets wARS)."),
    })
    .superRefine((a, ctx) => {
      if (a.recipient.startsWith("0x") && !ADDRESS_RE.test(a.recipient)) {
        ctx.addIssue({ code: "custom", path: ["recipient"], message: "not a valid 0x address" });
      }
      fitsDecimals(ctx, a.amount, a.token, "amount");
    }),
  add_contact: z.strictObject({
    name: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[\p{L}\p{N} .'_-]+$/u, "letters, numbers, spaces and . ' _ - only")
      .describe("Contact name as the user wrote it."),
    address: z.string().regex(ADDRESS_RE, "must be a 0x address").describe("0x address the user typed in this chat."),
  }),
  list_contacts: z.strictObject({}),
  get_receipt: z.strictObject({
    id: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,80}$/, "receipt id")
      .describe('Receipt id, or "last" for the user\'s most recent receipt.'),
  }),
  prepare_scheduled_send: z.strictObject({
    contact: z.string().trim().min(1).max(40).describe("The saved contact's name exactly as the user wrote it."),
    amountUsd: z
      .string()
      .regex(/^(0|[1-9]d{0,9})(.d{1,6})?$/, 'plain decimal, e.g. "50" or "12.5"')
      .refine((x) => /[1-9]/.test(x), "must be greater than zero")
      .describe("US dollars spent each month (paid from the user's USDT), as a plain decimal string."),
    receive: z.enum(RULE_TOKENS).optional().describe("Currency the contact receives (default USDT). wARS/wBRL/USAT/USDC are bought with the USDT first."),
    dayOfMonth: z.number().int().min(1).max(28).describe("Day of the month it runs (1–28)."),
  }),
  prepare_payout: z.strictObject({
    payments: z
      .array(
        z
          .strictObject({
            recipient: z.string().trim().min(1).max(40).describe("A saved contact's name exactly as the user wrote it."),
            amountUsd: z
              .string()
              .regex(/^\d{1,6}(\.\d{1,2})?$/, 'plain decimal, e.g. "10" or "12.5"')
              .optional()
              .describe("US dollars to spend on this person (at least 1). Omit when the user named the amount that must arrive."),
            exactLocal: z
              .string()
              .regex(/^\d{1,9}(\.\d{1,2})?$/, 'plain decimal, e.g. "75000"')
              .optional()
              .describe("The exact amount of the contact's own currency that must arrive (e.g. naira: \"75000\"). Naira and Colombian pesos only."),
          })
          .refine((p) => (p.amountUsd === undefined) !== (p.exactLocal === undefined), "pass amountUsd or exactLocal, not both"),
      )
      .min(1)
      .max(20)
      .describe("Every payment in one call: one entry per person."),
  }),
  prepare_payday_split: z.strictObject({
    percent: z.number().int().min(1).max(90).describe("Share of each incoming payment to change, in percent."),
    to: z.enum(["wARS", "wBRL", "USAT", "USDC"]).describe("Currency to change that share into."),
    minIncomingUsd: z
      .string()
      .regex(/^(0|[1-9]d{0,9})(.d{1,6})?$/, 'plain decimal, e.g. "100"')
      .refine((x) => /[1-9]/.test(x), "must be greater than zero")
      .describe("Smallest incoming USDT payment that counts as pay (smaller ones are ignored)."),
  }),
  prepare_peso_guardian: z.strictObject({
    currency: z.enum(["wARS", "wBRL"]).describe("The savings currency to guard: wARS (Argentine pesos) or wBRL (Brazilian reais)."),
    baseDollarPercent: z.number().int().min(0).max(100).describe("Share of those savings to keep in dollars when the currency is stable, in percent (default 50)."),
    bandPoints: z.number().int().min(2).max(30).optional().describe("Rebalance only when the dollar share drifts more than this many points from its target (default 5)."),
  }),
  list_rules: z.strictObject({}),
  connect_minipay: z.strictObject({}),
  get_limits: z.strictObject({}),
  deposit_info: z.strictObject({ token: token.optional().describe("Token the user wants to deposit, if they said.") }),
  withdraw_guide: z.strictObject({ token: token.optional().describe("Token the user wants to cash out, if they said.") }),
  help: z.strictObject({}),
} as const;

export type ToolName = keyof typeof toolSchemas;
export const TOOL_NAMES = Object.keys(toolSchemas) as ToolName[];
export type ToolArgs = { [K in ToolName]: z.infer<(typeof toolSchemas)[K]> };

const descriptions: Record<ToolName, string> = {
  get_balances: "Read the user's wallet balances (all supported tokens). Read-only.",
  get_quote:
    "Get live quotes for converting `amount` of `from` into `to`: best route, alternatives and the official reference rate. Read-only; reserves nothing. Use it for every rate you mention.",
  prepare_convert:
    "Prepare a conversion for the user to confirm. Creates a quote card the user confirms in their own MiniPay wallet. It does NOT execute anything: money moves only when the user confirms in MiniPay.",
  prepare_send:
    "Prepare a payment to a saved contact or to an address the user typed. Creates a card the user confirms in their own MiniPay wallet. It does NOT send anything: money moves only when the user confirms in MiniPay.",
  add_contact: "Save a contact (name + 0x address) that the user dictated in this chat.",
  list_contacts: "List the user's saved contacts. Read-only.",
  get_receipt: "Fetch a verifiable receipt of a past transaction by id. Read-only.",
  prepare_scheduled_send:
    "Draft a monthly automatic payment to a saved contact (e.g. rent, sending money to family), optionally converted to pesos or reais. Creates a rule card the user turns on by signing it in MiniPay; nothing runs until then. Needs \"Let Arbolito act for you\" on, with that contact allowed there; every run stays within the user's limits.",
  prepare_payout:
    "Prepare a payout to several saved contacts at once (payroll, contractors, family): each person gets their own currency (naira, pesos or reais), priced on Textile FX or Uniswap. Creates a payout card; Review payout opens the batch review, where each payment gets a fresh firm price and the user confirms each one in MiniPay. It does NOT pay anyone. After paying, the user can repeat it on a schedule.",
  prepare_payday_split:
    "Draft a payday rule: when a USDT payment of at least minIncomingUsd arrives from someone else, change percent of it into another currency. Creates a rule card the user turns on by signing it in MiniPay; nothing runs until then. Needs \"Let Arbolito act for you\" on.",
  prepare_peso_guardian:
    "Draft a peso guardian: Arbolito keeps about baseDollarPercent of the user's pesos/reais + dollars savings in dollars, more when the currency is losing value against the dollar and less when it is gaining (Arbolito Desk's measured one-week trend, up to 20 points either way), and rebalances when the share drifts past the band, at most once a day each way. Creates a rule card the user turns on by signing it in MiniPay; nothing runs until then. Needs \"Let Arbolito act for you\" on, with limits in that currency and in dollars.",
  connect_minipay:
    "Connect (or reconnect) the user's MiniPay wallet to this Telegram chat: sends them a message with a fresh 4-digit code and where to type it in MiniPay. Use it whenever the user asks to connect, link, reconnect or for a code. Don't invent or repeat codes yourself.",
  list_rules: "List the user's automatic rules (monthly payments, payday splits, peso guardians), their status and the latest runs. Read-only.",
  get_limits: "Read the limits that apply to the user: none from Arbolito on conversions they confirm themselves, and, for automatic rules, the per-operation and daily limits the user set onchain (and how much is used today). Read-only. Limits can't be changed here.",
  deposit_info: "Show how to deposit into the user's Arbolito wallet (address, network, supported tokens).",
  withdraw_guide: "Explain how to cash out to a local bank account (off-ramp guide).",
  help: "List what Arbolito can do.",
};

function jsonSchemaFor(name: ToolName): Record<string, unknown> {
  // io "input" so optional fields stay optional; $schema is noise for the model.
  const { $schema: _drop, ...schema } = z.toJSONSchema(toolSchemas[name], { io: "input" }) as Record<string, unknown>;
  return schema;
}

/** OpenAI-format tool definitions, optionally restricted to `names`. */
export function toolDefinitions(names: readonly ToolName[] = TOOL_NAMES): ToolDefinition[] {
  return names.map((name) => ({
    type: "function",
    function: { name, description: descriptions[name], parameters: jsonSchemaFor(name) },
  }));
}

export function isToolName(name: string): name is ToolName {
  return Object.hasOwn(toolSchemas, name);
}

export type ParsedToolCall = { [K in ToolName]: { name: K; args: ToolArgs[K] } }[ToolName];

export type ParseToolArgsResult = ({ ok: true } & ParsedToolCall) | { ok: false; name: string; error: string };

/**
 * Validates a model-produced tool call. Never throws: errors are returned so the agent can
 * feed them back to the model. An empty argument string counts as `{}`.
 */
export function parseToolArgs(name: string, json: string): ParseToolArgsResult {
  if (!isToolName(name)) return { ok: false, name, error: `unknown tool "${name}"` };
  let raw: unknown;
  try {
    raw = json.trim() === "" ? {} : JSON.parse(json);
  } catch {
    return { ok: false, name, error: "arguments are not valid JSON" };
  }
  const parsed = toolSchemas[name].safeParse(raw);
  if (!parsed.success) {
    const error = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
    return { ok: false, name, error };
  }
  return { ok: true, name, args: parsed.data } as { ok: true } & ParsedToolCall;
}
