/**
 * The slice of the Mini App API contract the bot consumes, mirrored from
 * apps/web/src/lib/miniapp/contract.ts (the source of truth). The bot image installs only
 * @arbolito/agent's dependencies, so it can't import from apps/web at runtime. A unit test
 * (test/contract.test.ts) fails if this mirror drifts from the web contract.
 */
import { z } from "zod";

export const SYMBOLS = ["wARS", "wBRL", "wCOP", "wMXN", "cNGN", "USDT", "USAT", "USDC"] as const;
export const Sym = z.enum(SYMBOLS);
export type Sym = z.infer<typeof Sym>;

const Address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const Hex = z.string().regex(/^0x[0-9a-fA-F]*$/);
const Atomic = z.string().regex(/^\d+$/);
const HumanAmount = z.string().regex(/^\d+(\.\d+)?$/);
export const Lang = z.enum(["es", "pt", "en"]);

export const ApiErrorCode = z.enum([
  "bad_request",
  "no_route",
  "below_minimum", // under the market's minimum order (Textile: about US$ 1): ask for a larger amount
  "quote_expired",
  "price_changed",
  "needs_taker_proof",
  "not_ready",
  "rate_limited",
  "funds_reserved", // an earlier Textile quote holds funds until its reservation expires
  "fee_reserve", // leave dollars available for MiniPay's upfront gas debit
  "network_fee_required", // a fiat sale still needs dollars for MiniPay network fees
  "via_dollars", // this market needs two independently confirmed conversions through USDT
  "upstream",
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCode>;
export const ApiError = z.object({ error: z.object({ code: ApiErrorCode, message: z.string() }) });

export const Reference = z.object({ name: z.string(), pair: z.string(), rate: z.string(), source: z.string(), at: z.string() });

export const QuoteRequest = z
  .object({ from: Sym, to: Sym, amount: HumanAmount.optional(), amountOut: HumanAmount.optional(), account: Address.optional(), recipient: Address.optional(), lang: Lang.optional() })
  .refine((r) => (r.amount === undefined) !== (r.amountOut === undefined), "Pass amount or amountOut, not both.");
export type QuoteRequest = z.infer<typeof QuoteRequest>;
export const QuoteResponse = z.object({
  quoteId: z.string().uuid(),
  expiresAt: z.string(),
  from: Sym,
  to: Sym,
  amountIn: Atomic,
  expectedOut: Atomic,
  minOut: Atomic,
  rate: z.string(),
  vsOfficial: z.object({ pct: z.number(), pair: z.string(), deltaOut: z.string() }).nullable(),
  vsWesternUnion: z.object({ pct: z.number(), rate: z.string(), deltaOut: z.string(), at: z.string() }).nullable().default(null),
  steps: z.number().int().min(1),
  venues: z.array(z.enum(["uniswap", "textile"])),
  usesTextile: z.boolean(),
  alternatives: z.array(z.object({ expectedOut: Atomic, venues: z.array(z.enum(["uniswap", "textile"])), diffBps: z.number().int() })),
  references: z.array(Reference),
});
export type QuoteResponse = z.infer<typeof QuoteResponse>;

export const ReceiptStatus = z.enum(["registering", "verified", "mismatch", "failed"]);
export const ReceiptResponse = z.object({
  receiptId: z.string().uuid(),
  status: ReceiptStatus,
  url: z.string(),
  from: Sym,
  to: Sym,
  amountIn: Atomic,
  amountOut: Atomic,
  savings: z.object({ pct: z.number(), deltaOut: z.string(), pair: z.string() }).nullable(),
  vsWesternUnion: z.object({ pct: z.number(), rate: z.string(), deltaOut: z.string(), at: z.string() }).nullable().default(null),
  executionTx: Hex,
  anchorTx: Hex.nullable(),
  createdAt: z.string(),
});
export type ReceiptResponse = z.infer<typeof ReceiptResponse>;

/** Case-insensitive symbol lookup for user input ("wbrl", "usa₮" → canonical), or null. */
export function parseSym(input: string): Sym | null {
  const norm = input.trim().toLowerCase().replace("₮", "t");
  return SYMBOLS.find((s) => s.toLowerCase() === norm) ?? null;
}

// ── Agent payouts through ArbolitoPayGuard (mirrored from the web contract) ──
export const GuardTakerProof = z.object({ nonce: Hex, issuedAt: z.number().int(), signature: z.string().regex(/^0x[0-9a-fA-F]{170}$/) });
export const AgentPrepareRequest = z.object({ quoteId: z.string().uuid(), account: Address, takerProof: GuardTakerProof });
export const AgentPrepareResponse = z.object({
  quoteId: z.string().uuid(),
  /** The fill, untagged: the operator's sender appends the attribution and sends it to the guard. */
  call: z.object({ to: Address, data: Hex }),
  buyAmount: Atomic,
  takerPays: Atomic,
  expiresAt: z.string(),
});
export const AgentSubmitRequest = z.object({ quoteId: z.string().uuid(), account: Address, txHash: Hex });
/** A rule the agent ran through ArbolitoGuard (v2): its swap, and the send that paid the contact when there was one. */
export const AgentRuleReceiptRequest = z.object({ account: Address, swapTx: Hex, deliveryTx: Hex.optional() });
export const SubmitResponse = z.object({ receiptId: z.string().uuid(), status: ReceiptStatus, url: z.string() });
export type AgentPrepareRequest = z.infer<typeof AgentPrepareRequest>;
export type AgentPrepareResponse = z.infer<typeof AgentPrepareResponse>;
export type AgentSubmitRequest = z.infer<typeof AgentSubmitRequest>;
export type AgentRuleReceiptRequest = z.infer<typeof AgentRuleReceiptRequest>;
export type SubmitResponse = z.infer<typeof SubmitResponse>;
