/**
 * MiniPay Mini App ⇄ backend API contract (route handlers under /api/miniapp/*).
 *
 * Shared by the Mini App UI (consumer) and the backend (implementer). Change it only with
 * both sides in mind.
 *
 * Ground rules:
 * - The server never moves money. It quotes and returns UNSIGNED calls; the user's own MiniPay
 *   wallet signs and sends them (MiniPay's native confirmation sheet is the approval).
 * - No sign-in (MiniPay rule). Requests name the user's wallet `account`. Endpoints only prepare
 *   txs or return public data, so an untrusted `account` can't move anyone's money.
 * - Contacts (name, phone, currency) live on the phone (localStorage). Only autonomy contacts go
 *   onchain, as guard allowlist entries the user's own tx sets.
 * - Every prepared call's `data` already carries the ERC-8021 attribution suffix.
 * - Amounts are decimal strings of ATOMIC units (bigint-safe JSON). Format only at the UI edge
 *   (wFIAT 18 decimals, USD stables 6).
 * - Errors: `{ error: { code, message } }` with an HTTP status; `code` is one of ApiErrorCode.
 */
import { z } from "zod";
import { PayrollParams } from "@arbolito/rules";

/** Display/prepare buffer for MiniPay's dollar-denominated gas, including approval and swap. */
export const DOLLAR_FEE_RESERVE = 50_000n;
/** Least CELO a wallet outside MiniPay needs for network fees (0.1 CELO: a few approvals and fills). */
export const CELO_FEE_RESERVE = 100_000_000_000_000_000n;
/**
 * How the wallet pays network fees. MiniPay picks a dollar (fee abstraction) and is the default;
 * other wallets (MetaMask, Rabby…) pay in CELO.
 */
export const Gas = z.enum(["dollar", "celo"]);
export type Gas = z.infer<typeof Gas>;

export const SYMBOLS = ["wARS", "wBRL", "wCOP", "wMXN", "cNGN", "USDT", "USAT", "USDC"] as const;
export const Sym = z.enum(SYMBOLS);
/** Currencies that can be paid to the exact amount: Textile is their only market, and it quotes by what arrives. */
export const EXACT_OUT: readonly z.infer<typeof Sym>[] = ["cNGN", "wCOP"];
export type Sym = z.infer<typeof Sym>;

const Address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const Hex = z.string().regex(/^0x[0-9a-fA-F]*$/);
const Atomic = z.string().regex(/^\d+$/);
/** A human decimal amount as typed by the user, e.g. "200" or "10.5" ("." separator). */
const HumanAmount = z.string().regex(/^\d+(\.\d+)?$/);
export const Lang = z.enum(["es", "pt", "en"]);

export const ApiErrorCode = z.enum([
  "bad_request",
  "no_route", // no market can quote this pair/size now
  "below_minimum", // under the market's minimum order (Textile: about US$ 1): ask for a larger amount
  "quote_expired", // past expiresAt: request a new quote
  "price_changed", // re-quote at prepare moved below the shown minimum
  "needs_taker_proof", // Textile firm quote needs the user's one-time proof (see PrepareResponse)
  "not_ready", // feature needs config not yet deployed (e.g. guard address)
  "rate_limited",
  "funds_reserved", // an earlier Textile quote holds funds until its reservation expires
  "fee_reserve", // leave dollars available for MiniPay's upfront gas debit
  "network_fee_required", // a fiat sale still needs dollars for MiniPay network fees
  "via_dollars", // this market needs two independently confirmed conversions through USDT
  "upstream", // RPC / Textile / LLM failure; nothing moved
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCode>;
export const ApiError = z.object({ error: z.object({ code: ApiErrorCode, message: z.string() }) });

/** One unsigned call for the wallet to send, in order. */
export const Call = z.object({ to: Address, data: Hex, value: Atomic, label: z.string() });
export type Call = z.infer<typeof Call>;

// ── GET /api/miniapp/rates ─────────────────────────────────────────────────
export const Reference = z.object({ name: z.string(), pair: z.string(), rate: z.string(), source: z.string(), at: z.string() });
export const RatesResponse = z.object({ at: z.string(), references: z.array(Reference) });

// ── GET /api/miniapp/balances?account=0x… ──────────────────────────────────
export const BalancesResponse = z.object({
  account: Address,
  /** Largest supported dollar fee balance in micro-USD, including USDm (18 decimals). */
  networkFeeMicros: Atomic.optional(),
  /** The account's CELO (wei): what a wallet outside MiniPay pays network fees with. */
  celoWei: Atomic.optional(),
  balances: z.array(z.object({ sym: Sym, amount: Atomic, decimals: z.number().int() })),
  /** Approximate USD value of each balance (micro-USD), for totals in the display currency. */
  usdMicros: z.record(Sym, Atomic),
  blockNumber: Atomic,
});

// ── POST /api/miniapp/quote ────────────────────────────────────────────────
export const QuoteRequest = z
  .object({
    from: Sym,
    to: Sym,
    /** How much of `from` to spend. */
    amount: HumanAmount.optional(),
    /** Or exactly how much of `to` must arrive (EXACT_OUT currencies, paid in USDT). */
    amountOut: HumanAmount.optional(),
    account: Address.optional(),
    /** Binds the quote to a payment: it can only be prepared for this wallet, and is never offered again as a change. */
    recipient: Address.optional(),
    lang: Lang.optional(),
  })
  .refine((r) => (r.amount === undefined) !== (r.amountOut === undefined), "Pass amount or amountOut, not both.");
export const QuoteResponse = z.object({
  quoteId: z.string().uuid(),
  /** ISO time; the card counts down to it and dims after. */
  expiresAt: z.string(),
  from: Sym,
  to: Sym,
  amountIn: Atomic,
  expectedOut: Atomic,
  /** Guaranteed minimum after slippage ("Mínimo garantizado"). */
  minOut: Atomic,
  /** to-units per 1 from-unit, decimal string ("317.74"). */
  rate: z.string(),
  /** vs the official reference for this pair; null if none. deltaOut is in `to` atomic units. */
  vsOfficial: z.object({ pct: z.number(), pair: z.string(), deltaOut: z.string() }).nullable(),
  /** Dollars → pesos/reais only: % and amount more than Western Union's rate (before its fee), read through buy. */
  vsWesternUnion: z.object({ pct: z.number(), rate: z.string(), deltaOut: z.string(), at: z.string() }).nullable().default(null),
  /** Plain-language route: number of steps and venues ("2 pasos, por el mejor mercado"). */
  steps: z.number().int().min(1),
  venues: z.array(z.enum(["uniswap", "textile"])),
  /** True if executing needs a Textile firm quote (and possibly the one-time taker proof). */
  usesTextile: z.boolean(),
  alternatives: z.array(z.object({ expectedOut: Atomic, venues: z.array(z.enum(["uniswap", "textile"])), diffBps: z.number().int() })),
  references: z.array(Reference),
});
export type QuoteResponse = z.infer<typeof QuoteResponse>;

// ── GET /api/miniapp/quotes/open?account=0x… ───────────────────────────────
/**
 * The user's most recent unsigned conversion intent (retained for 15 minutes), e.g. one created from
 * Telegram. MiniPay's mini-app deeplink (link.minipay.xyz/miniapp?id=…) may drop our query
 * params, so on open the Mini App resumes this instead of relying on ?quote=.
 */
export const OpenQuoteResponse = z.object({ quote: QuoteResponse.nullable() });

// ── POST /api/miniapp/prepare ──────────────────────────────────────────────
/** Turn a live quote into calls for the user's wallet. Textile routes take a firm quote here. */
export const TakerProof = z.object({ nonce: Hex, issuedAt: z.number().int(), signature: Hex, scheme: z.enum(["eip712", "eip191"]) });
export const PrepareRequest = z.object({ quoteId: z.string().uuid(), account: Address, takerProof: TakerProof.optional(), gas: Gas.optional() });
export const PrepareResponse = z.object({
  quoteId: z.string().uuid(),
  /** Send in order; wait for each receipt before the next (approval first if needed). */
  calls: z.array(Call),
  /** Firm-quote deadline for Textile routes (earlier than the quote's expiresAt). */
  expiresAt: z.string(),
  expectedOut: Atomic,
  minOut: Atomic,
  /** On an exact-output quote: what it costs, from the firm quote. */
  amountIn: Atomic.optional(),
});
/**
 * 409 needs_taker_proof body: what the wallet must sign (once per ~12 h) before retrying
 * /prepare with `takerProof`. EIP-712 by default; `eip191Message` when typed data isn't supported.
 */
export const NeedsTakerProof = z.object({
  error: z.object({ code: z.literal("needs_taker_proof"), message: z.string() }),
  typedData: z.unknown(),
  eip191Message: z.string(),
  nonce: Hex,
  issuedAt: z.number().int(),
});

// ── POST /api/miniapp/send/prepare ─────────────────────────────────────────
/**
 * Send to a contact. Same currency: one transfer, no quote. Cross currency: the live quote
 * (from /quote, same pair and amount) is prepared with the contact as recipient; submit it with
 * /submit like a conversion, and its receipt names the recipient.
 */
export const SendPrepareRequest = z.object({ account: Address, recipient: Address, from: Sym, to: Sym, amount: HumanAmount.optional(),
  /** On an exact payment: what must arrive, as quoted. */
  amountOut: HumanAmount.optional(), quoteId: z.string().uuid().optional(), takerProof: TakerProof.optional(),
  /** In a batch payout: what's left to pay in this currency (atomic `from`), so one approval covers it. Capped by the balance. */
  approveUpTo: Atomic.optional(), gas: Gas.optional() });
/** amountIn: what an exact payment costs, from its firm quote. */
export const SendPrepareResponse = z.object({ calls: z.array(Call), expectedOut: Atomic, minOut: Atomic, amountIn: Atomic.optional(), quoteId: z.string().uuid().optional() });

// ── POST /api/miniapp/submit ───────────────────────────────────────────────
/** After the wallet sent the calls: register the result, build and anchor the receipt. */
export const SubmitRequest = z.object({ quoteId: z.string().uuid(), account: Address, txHashes: z.array(Hex).min(1) });
export const ReceiptStatus = z.enum(["registering", "verified", "mismatch", "failed"]);
export const SubmitResponse = z.object({ receiptId: z.string().uuid(), status: ReceiptStatus, url: z.string() });

// ── Agent payouts through ArbolitoPayGuard (the guard is the Textile taker) ──
/** The operator's TakerControl proof for taker = the guard (EIP-1271: account ‖ r ‖ s ‖ v, 85 bytes). */
export const GuardTakerProof = z.object({ nonce: Hex, issuedAt: z.number().int(), signature: z.string().regex(/^0x[0-9a-fA-F]{170}$/) });
/** POST /agent/prepare: after the bot staged the payment, a firm quote bound to the guard and the fill call. */
export const AgentPrepareRequest = z.object({ quoteId: z.string().uuid(), account: Address, takerProof: GuardTakerProof });
export const AgentPrepareResponse = z.object({
  quoteId: z.string().uuid(),
  /** The fill, untagged: the operator's sender appends the attribution and sends it to the guard. */
  call: z.object({ to: Address, data: Hex }),
  buyAmount: Atomic,
  takerPays: Atomic,
  expiresAt: z.string(),
});
/** POST /agent/submit: the fill's hash; the server checks it onchain and registers the receipt. */
export const AgentSubmitRequest = z.object({ quoteId: z.string().uuid(), account: Address, txHash: Hex });
/** A rule the agent ran through ArbolitoGuard (v2): its swap, and the send that paid the contact when there was one. */
export const AgentRuleReceiptRequest = z.object({ account: Address, swapTx: Hex, deliveryTx: Hex.optional() });

/** GET /payguard?account=: the payer's "pay for me" limits, read from the guard. */
export const PayGuardStatus = z.object({
  available: z.boolean(),
  guard: Address.nullable(),
  configured: z.boolean(),
  paused: z.boolean(),
  operatorActive: z.boolean(),
  expiry: z.string().nullable(),
  maxPerPayment: Atomic,
  maxPerDay: Atomic,
  spentToday: Atomic,
  allowance: Atomic,
  /** Local currency per 1 USD₮, the least each payment may get. */
  floors: z.partialRecord(Sym, z.string()),
});
/** POST /payguard/plan: the two calls the payer's wallet sends (approve, setup). */
export const PayGuardPlanRequest = z.object({
  account: Address,
  payees: z.array(Address).min(1).max(20),
  maxPerPaymentUsd: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/),
  maxPerDayUsd: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/),
  /** The least local currency per USD₮ each currency may be paid at. */
  floors: z.array(z.object({ to: Sym, rate: z.string().regex(/^\d{1,12}(\.\d{1,12})?$/) })).min(1).max(5),
  days: z.number().int().min(1).max(90),
});
export const PayGuardPlanResponse = z.object({ calls: z.array(Call), guard: Address, operator: Address, expiry: z.string() });

// ── GET /api/miniapp/receipt/:id ───────────────────────────────────────────
export const ReceiptResponse = z.object({
  receiptId: z.string().uuid(),
  status: ReceiptStatus,
  url: z.string(),
  from: Sym,
  to: Sym,
  amountIn: Atomic,
  amountOut: Atomic,
  savings: z.object({ pct: z.number(), deltaOut: z.string(), pair: z.string() }).nullable(),
  /** From the receipt's own references (Western Union's rate at the time, with the buy payment that read it). */
  vsWesternUnion: z.object({ pct: z.number(), rate: z.string(), deltaOut: z.string(), at: z.string() }).nullable().default(null),
  executionTx: Hex,
  anchorTx: Hex.nullable(),
  createdAt: z.string(),
});

// ── GET /api/miniapp/receipts?account=0x… ─────────────────────────────────
/** The wallet's receipts, newest first (up to 50): a send names its recipient wallet. */
export const ReceiptsListResponse = z.object({
  receipts: z.array(
    z.object({ receiptId: z.string().uuid(), kind: z.enum(["change", "send"]), recipient: Address.nullable(), at: z.string(), from: Sym, to: Sym, amountIn: Atomic, amountOut: Atomic }),
  ),
});

// ── Autonomy ("Dejá que Arbolito actúe por vos") via ArbolitoGuard v2 ──────
export const TokenLimit = z.object({ sym: Sym, perTx: Atomic, perDay: Atomic });
/** POST /api/miniapp/autonomy/plan → calls: bounded approvals to the guard, setOperator, configure. */
export const AutonomyPlanRequest = z.object({
  account: Address,
  limits: z.array(TokenLimit).min(1),
  /** Contact wallets the operator may pay (already resolved from phone numbers on the phone). */
  contacts: z.array(Address),
  /** Contacts allowed today that the user switched off: the guard is told to stop paying them. */
  removeContacts: z.array(Address).max(50).default([]),
  maxSlippageBps: z.number().int().min(1).max(1000),
  operatorDays: z.number().int().min(1).max(365),
});
export const CallsResponse = z.object({ calls: z.array(Call) });
/**
 * POST /api/miniapp/rate/prepare { account, receiptId, stars } → one call: ERC-8004 giveFeedback
 * for Arbolito, signed by the wallet that made the conversion (its receipt is the evidence).
 */
export const RatePrepareRequest = z.object({ account: Address, receiptId: z.string().uuid(), stars: z.number().int().min(1).max(5) });
/** GET /api/miniapp/autonomy/status?account= */
export const AutonomyStatus = z.object({
  account: Address,
  configured: z.boolean(),
  paused: z.boolean(),
  operatorActive: z.boolean(),
  operatorExpiry: z.string().nullable(),
  maxSlippageBps: z.number().int(),
  limits: z.array(TokenLimit.extend({ spentToday: Atomic })),
  contacts: z.array(Address),
});
/** POST /api/miniapp/autonomy/pause: the account's signature over pauseText(account, paused, at). No transaction. */
export const PauseRequest = z.object({ account: Address, paused: z.boolean(), at: z.string().datetime(), signature: Hex });
export const PauseResponse = z.object({ paused: z.boolean() });
/** POST /api/miniapp/autonomy/revoke-plan { account } → calls: revokeOperator + approvals back to 0. */
export const RevokePlanRequest = z.object({ account: Address });

// ── POST /api/miniapp/chat ─────────────────────────────────────────────────
/** One chat turn in the mini app (text, or a voice note as base64). Rate-limited per account. */
export const ChatRequest = z.object({
  account: Address,
  lang: Lang,
  text: z.string().max(1000).optional(),
  audioBase64: z.string().max(8_000_000).optional(),
  audioMime: z.string().optional(),
  /** The phone's saved contacts (a null address means a wallet must be attached in Send), so the chat can resolve sends and name them in rules. */
  contacts: z.array(z.object({ name: z.string().max(40), address: Address.nullable(), receive: Sym.optional() })).max(200).optional(),
  gas: Gas.optional(),
  /** The wallet's name when it isn't MiniPay ("MetaMask"), so replies name the right wallet. */
  wallet: z.string().max(40).optional(),
});

// ── Standing rules ("Dejá que Arbolito actúe por vos": packages/rules) ─────
/** payroll: a schedule (POST /payroll); it sends nothing, so it needs no guard. */
export const RuleKind = z.enum(["send", "split", "guardian", "payroll"]);
/** A rule as the app shows it. A draft is turned on by signing `message` in MiniPay (POST /rules/confirm). */
export const RuleCard = z.object({
  ruleId: z.string().uuid(),
  kind: RuleKind,
  status: z.enum(["draft", "active", "stopped"]),
  /** One line in the user's language. */
  description: z.string(),
  /** The exact text to sign (personal_sign) to turn it on. Empty on a payroll: it lists who is paid and how much. */
  message: z.string(),
  nextRunAt: z.string().nullable(),
  stoppedReason: z.string().nullable(),
});
/** GET /api/miniapp/rules?account= */
export const RulesListResponse = z.object({
  rules: z.array(RuleCard),
  runs: z.array(z.object({ ruleId: z.string().uuid(), kind: RuleKind, status: z.string(), at: z.string(), txHashes: z.array(z.string()), error: z.string().nullable() })),
});
/** POST /api/miniapp/rules/confirm: the account's personal_sign over the rule's message. */
export const RuleConfirmRequest = z.object({ ruleId: z.string().uuid(), account: Address, signature: Hex });
/** POST /api/miniapp/rules/cancel: the account's personal_sign over cancelText(ruleId, account). */
export const RuleCancelRequest = z.object({ ruleId: z.string().uuid(), account: Address, signature: Hex });
export const RuleResponse = z.object({ rule: RuleCard });

/**
 * POST /api/miniapp/payroll: creates a payroll schedule, signed. The phone builds the text (payrollText)
 * with an id of its own and signs it; the server rebuilds it, so nothing unsigned is ever stored.
 */
export const PayrollCreateRequest = z.object({ id: z.string().uuid(), account: Address, lang: Lang, params: PayrollParams, signature: Hex });

/** A send intent only: no wallet calls are prepared until the user reviews it in Send. */
export const ChatSend = z.object({
  id: z.string().uuid(),
  recipient: Address,
  recipientName: z.string().min(1).max(64),
  from: Sym,
  to: Sym,
  amount: HumanAmount,
  quote: QuoteResponse.nullable(),
});

/** A payout the chat drafted: Review payout opens Pay several people with these amounts filled in. Prices are indicative. */
export const ChatPayout = z.object({
  id: z.string().uuid(),
  items: z
    .array(
      z.object({
        recipient: Address,
        name: z.string().min(1).max(64),
        to: Sym,
        /** Dollars to spend, or the exact local amount that must arrive: one of the two. */
        usd: HumanAmount.optional(),
        exact: HumanAmount.optional(),
        /** Indicative, from a free quote: USDT in (6 decimals) and local currency out. */
        amountIn: Atomic,
        amountOut: Atomic,
        via: z.enum(["Textile", "Uniswap"]).nullable(),
      }),
    )
    .min(1)
    .max(20),
  totalIn: Atomic,
});

export const ChatResponse = z.object({
  transcript: z.string().nullable(),
  reply: z.string(),
  /** Quote cards to render under the reply; Confirm goes through /prepare like the Change flow. */
  quotes: z.array(QuoteResponse),
  /** Rule drafts to render under the reply; Confirm signs the rule in MiniPay (POST /rules/confirm). */
  rules: z.array(RuleCard).default([]),
  sends: z.array(ChatSend).default([]),
  payouts: z.array(ChatPayout).default([]),
});

// ── Telegram linking ("Conectá tu MiniPay": 4-digit code shown in both apps) ──
/** POST /api/miniapp/link/confirm { code, account, proof? } — proof format decided by the MiniPay check. */
/** proof: the wallet's personal_sign over linkMessage(code, account), so a guessed code can't link someone else's wallet. */
export const LinkConfirmRequest = z.object({ code: z.string().regex(/^\d{4}$/), account: Address, proof: Hex });
/** The text a wallet signs to link a Telegram account (shown in MiniPay's signing sheet). */
export const linkMessage = (code: string, account: string) => `Arbolito: connect Telegram\nAccount: ${account.toLowerCase()}\nCode: ${code}`;
export const LinkConfirmResponse = z.object({ linked: z.boolean(), telegramName: z.string().nullable() });
/** GET /api/miniapp/link/status?account=: is this wallet linked to a Telegram account, and as whom. */
export const LinkStatusResponse = z.object({ linked: z.boolean(), telegramName: z.string().nullable() });
