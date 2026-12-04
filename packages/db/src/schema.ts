import { bigint, boolean, date, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * Money columns are numeric(78,0): atomic units (or micro-USD) as exact decimal strings.
 * Convert to bigint at the edge; never store floats. Column names map to snake_case
 * through the `casing` option in client.ts and drizzle.config.ts.
 */
const atomic = () => numeric({ precision: 78, scale: 0 });
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const users = pgTable("users", {
  id: uuid().primaryKey().defaultRandom(),
  /** Null for MiniPay-only users; set when the user talks to the Telegram bot (or links it). */
  telegramId: bigint({ mode: "bigint" }).unique(),
  telegramUsername: text(),
  displayName: text(),
  /** es | pt | en */
  language: text().notNull().default("es"),
  /** Lowercased wallet address. For MiniPay users this is their MiniPay wallet (unique). */
  walletAddress: text().unique(),
  /** smart | server_eoa (decided in the Phase 2 wallet spike) */
  walletKind: text(),
  /** Per-user caps in micro-USD. Product defaults: $25 per action, $100/day. */
  maxActionMicros: atomic().notNull().default("25000000"),
  maxDailyMicros: atomic().notNull().default("100000000"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const contacts = pgTable(
  "contacts",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** Lowercased, trimmed name for lookups ("Lucía" → "lucía"). */
    nameKey: text().notNull(),
    /** Recipient wallet; null if the contact is an Arbolito user resolved via contactUserId. */
    address: text(),
    contactUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    /** Token the contact prefers to receive (e.g. wARS), if known. */
    preferredToken: text(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("contacts_user_name_key").on(t.userId, t.nameKey)],
);

/** One row per executed route. The bundle JSON is what /r/:id serves and anyone can re-hash. */
export const receipts = pgTable(
  "receipts",
  {
    /** = ProofBundle.routeId (UUID) */
    id: uuid().primaryKey(),
    userId: uuid().references(() => users.id, { onDelete: "set null" }),
    bundleHash: text().notNull().unique(),
    bundle: jsonb().notNull(),
    tokenIn: text().notNull(),
    tokenOut: text().notNull(),
    amountIn: atomic().notNull(),
    amountOut: atomic().notNull(),
    usdMicros: atomic().notNull(),
    taker: text().notNull(),
    executionTx: text().notNull().unique(),
    executionBlock: bigint({ mode: "bigint" }).notNull(),
    anchorTx: text(),
    anchorBlock: bigint({ mode: "bigint" }),
    savingsBps: integer(),
    /** Set when a corrected bundle replaces this one (see scripts/reanchor-receipt.ts). */
    supersededBy: uuid(),
    createdAt: createdAt(),
  },
  (t) => [index("receipts_user_idx").on(t.userId, t.createdAt), index("receipts_created_idx").on(t.createdAt)],
);

/**
 * Persistent spend ledger behind the caps (replaces .arbolito/spend-ledger.json).
 * scope = lowercased signer address, so caps hold per wallet across processes.
 */
export const spendLedger = pgTable(
  "spend_ledger",
  {
    id: uuid().primaryKey(),
    scope: text().notNull(),
    day: date().notNull(),
    purpose: text().notNull(),
    usdMicros: atomic().notNull(),
    /** reserved | sent | confirmed | released */
    status: text().notNull(),
    txHash: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("spend_ledger_scope_day_idx").on(t.scope, t.day)],
);

/** A quote card waiting for the user's tap (Confirmar / Cancelar), with its expiry. */
export const pendingActions = pgTable(
  "pending_actions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** convert | send */
    kind: text().notNull(),
    /** Serialized request + chosen route + alternatives (bigints as decimal strings). */
    payload: jsonb().notNull(),
    /** pending | confirmed | executed | cancelled | expired | failed */
    status: text().notNull().default("pending"),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    receiptId: uuid(),
    error: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("pending_actions_user_status_idx").on(t.userId, t.status)],
);

/** Agent conversation history, per user (kept short; trimmed by the agent). */
export const messages = pgTable(
  "messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** user | assistant | tool */
    role: text().notNull(),
    content: jsonb().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("messages_user_created_idx").on(t.userId, t.createdAt)],
);


/**
 * A quote shown in the MiniPay Mini App (or chat) and its lifecycle. The server only ever
 * prepares unsigned calls; the user's own wallet sends them. See apps/web/src/lib/miniapp/contract.ts.
 */
export const miniappQuotes = pgTable(
  "miniapp_quotes",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Lowercased wallet the quote is for (may be unknown at quote time). */
    account: text(),
    fromSym: text().notNull(),
    toSym: text().notNull(),
    amountIn: atomic().notNull(),
    /** Serialized route, alternatives and references (bigints as decimal strings). */
    payload: jsonb().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    /** quoted | prepared | submitted | expired | failed */
    status: text().notNull().default("quoted"),
    /**
     * What /prepare returned (calls, firm rfqId, Textile claim token). The claim token is a
     * bearer capability: server-side only, never returned to clients or logged.
     */
    prepared: jsonb(),
    receiptId: uuid(),
    error: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("miniapp_quotes_account_idx").on(t.account, t.createdAt)],
);

/** "Conectá tu MiniPay": a short-lived 4-digit code the bot shows, confirmed from the Mini App. */
export const linkCodes = pgTable(
  "link_codes",
  {
    id: uuid().primaryKey().defaultRandom(),
    code: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    /** Wallet that confirmed the code. */
    account: text(),
    createdAt: createdAt(),
  },
  (t) => [index("link_codes_code_idx").on(t.code, t.expiresAt)],
);

// ── Arbolito Desk (apps/desk): fills, inventory snapshots, indexer cursor ──────────────

/** A taker's settlement that moved the desk wallet's tokens: one row per transaction. */
export const deskFills = pgTable(
  "desk_fills",
  {
    txHash: text().primaryKey(),
    blockNumber: bigint({ mode: "bigint" }).notNull(),
    /** Block timestamp. */
    at: timestamp({ withTimezone: true }).notNull(),
    /** wars-usdt | wbrl-usdt */
    pair: text().notNull(),
    /** From the desk's side: buy = paid USDT for the soft asset; sell = sold the soft asset for USDT. */
    side: text().notNull(),
    softAmount: atomic().notNull(),
    usdtAmount: atomic().notNull(),
    /** Executed USDT per soft unit (decimal string). */
    price: text().notNull(),
    /** The feed's fair USDT per soft unit when the fill was seen; null when backfilled later. */
    fairPrice: text(),
    /** Price vs fair from the desk's side (positive = earned spread), bps. */
    edgeBps: numeric({ precision: 12, scale: 2 }),
    /** tx.from (the taker or its relayer) and tx.to (the settlement contract). */
    taker: text().notNull(),
    settlement: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("desk_fills_at_idx").on(t.at)],
);

/** Desk inventory and NAV (at the feed's fair prices) every few minutes. */
export const deskSnapshots = pgTable(
  "desk_snapshots",
  {
    id: uuid().primaryKey().defaultRandom(),
    at: timestamp({ withTimezone: true }).notNull(),
    blockNumber: bigint({ mode: "bigint" }).notNull(),
    usdt: atomic().notNull(),
    wars: atomic().notNull(),
    wbrl: atomic().notNull(),
    /** Stable corridors (2026-10-17); null on older rows. */
    usdc: atomic(),
    usat: atomic(),
    celo: atomic().notNull(),
    /** Fair USDT per soft unit at the time (decimal strings); null when the feed was holding. */
    fairWars: text(),
    fairWbrl: text(),
    /** Fair USDT per soft unit for every corridor, by pair (supersedes fairWars/fairWbrl). */
    fairs: jsonb(),
    /** Every token balance by symbol, atomic decimal strings (2026-10-19; covers wCOP/wMXN and later corridors). */
    balances: jsonb(),
    /** USDT + soft at fair, micro-USD (CELO gas float excluded). */
    navMicros: atomic(),
    /** Per pair: was the corridor quoting (feed published, not held or paused) at this snapshot (2026-10-20). */
    quoting: jsonb(),
  },
  (t) => [index("desk_snapshots_at_idx").on(t.at)],
);

/** An RFQ outcome Stitch reported for one of our quotes (it logs only the selected ones). */
export const deskRfqs = pgTable(
  "desk_rfqs",
  {
    rfqId: text().primaryKey(),
    /** selected | … as Stitch prints it */
    result: text().notNull(),
    at: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index("desk_rfqs_at_idx").on(t.at)],
);

/** Small key/value state for the desk (e.g. the fills indexer's last scanned block). */
export const deskState = pgTable("desk_state", {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: updatedAt(),
});

// ── Standing rules (packages/rules): drafts, active rules, and every run ───────────────

/** A user's automatic rule. Turned on only by the account's own signature over its text. */
export const rules = pgTable(
  "rules",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** The MiniPay wallet (lowercase) the rule acts for, through ArbolitoGuard. */
    account: text().notNull(),
    /** send | split | guardian | payroll */
    kind: text().notNull(),
    /** Validated by @arbolito/rules (SendParams | SplitParams). */
    params: jsonb().notNull(),
    /** draft → active (signed) → cancelled (by the account) | stopped (by the runner after a failure). */
    status: text().notNull().default("draft"),
    lang: text().notNull().default("es"),
    /** The exact text the account signed (ruleText) and its signature. */
    message: text().notNull(),
    signature: text(),
    confirmedAt: timestamp({ withTimezone: true }),
    /** send, payroll: when it runs next. */
    nextRunAt: timestamp({ withTimezone: true }),
    /** split: last block scanned for incoming transfers. */
    cursorBlock: bigint({ mode: "bigint" }),
    stoppedReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("rules_account_idx").on(t.account), index("rules_status_idx").on(t.status)],
);

/** One execution of a rule. Inserted before any transaction; (rule, trigger) is unique, so a run never repeats. */
export const ruleRuns = pgTable(
  "rule_runs",
  {
    id: uuid().primaryKey().defaultRandom(),
    ruleId: uuid()
      .notNull()
      .references(() => rules.id, { onDelete: "cascade" }),
    /** sendTrigger / splitTrigger from @arbolito/rules. */
    trigger: text().notNull(),
    /** payroll: ready | held (priced, nothing sent). Others: running → done | partial (swap done, send failed: the funds stayed in the account) | failed | skipped */
    status: text().notNull(),
    amountIn: atomic(),
    amountOut: atomic(),
    txHashes: jsonb().notNull().default([]),
    error: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("rule_runs_rule_trigger_key").on(t.ruleId, t.trigger), index("rule_runs_created_idx").on(t.createdAt)],
);

/**
 * "Pause Arbolito" (2026-10-26): the account's signed pause, honoured by the rules runner. No
 * transaction and no fee; revoking the guard is still the onchain stop. signedAt only moves
 * forward, so an old signature can't be replayed to undo a newer choice.
 */
export const autonomyPauses = pgTable("autonomy_pauses", {
  /** The MiniPay wallet, lowercase. */
  account: text().primaryKey(),
  paused: boolean().notNull(),
  /** The time inside the signed text (pauseText). */
  signedAt: timestamp({ withTimezone: true }).notNull(),
  signature: text().notNull(),
  updatedAt: updatedAt(),
});

// ── Competitor rates (packages/competitors): read in a browser rented through buy ────────

/** One reading of a competitor's rate, and the buy payment that paid for the browser. */
export const competitorRates = pgTable(
  "competitor_rates",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** western_union, or cbn: Nigeria's official rate, free, `at` = the rate's own date */
    provider: text().notNull(),
    /** USD-ARS | USD-BRL | USD-NGN */
    corridor: text().notNull(),
    /** Local currency per US$ (decimal string), before the provider's transfer fee. */
    rate: text().notNull(),
    sendAmount: text().notNull(),
    receiveAmount: text().notNull(),
    sourceUrl: text().notNull(),
    /** The buy x402 settlement that paid for the browser session, and its price (atomic, 6 dp). */
    paymentTx: text(),
    paidAtomic: atomic(),
    at: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index("competitor_rates_corridor_at_idx").on(t.corridor, t.at)],
);

// ── x402 (packages/x402): what Arbolito charges other agents, and what it pays them ────────

/** One paid call to Arbolito's x402 API, settled by Celo's facilitator to our payTo. */
export const x402Sales = pgTable(
  "x402_sales",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** The paid path, e.g. /api/x402/rates */
    resource: text().notNull(),
    payer: text().notNull(),
    /** Token symbol (wARS, wBRL, USDT…) and address; amount in that token's atomic units. */
    asset: text().notNull(),
    assetAddress: text().notNull(),
    amount: atomic().notNull(),
    /** The price in micro-USD we asked for, at the rate used when the 402 was issued. */
    usdMicros: atomic().notNull(),
    payTo: text().notNull(),
    txHash: text().notNull(),
    at: createdAt(),
  },
  (t) => [uniqueIndex("x402_sales_tx_idx").on(t.txHash), index("x402_sales_at_idx").on(t.at)],
);

/** One x402 call Arbolito paid to another agent, and the ERC-8004 feedback it left after. */
export const agentPurchases = pgTable(
  "agent_purchases",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Provider's name and ERC-8004 agentId on Celo (null if it has none). */
    provider: text().notNull(),
    providerAgentId: integer(),
    url: text().notNull(),
    asset: text().notNull(),
    amount: atomic().notNull(),
    usdMicros: atomic().notNull(),
    /** sent | uncertain | failed */
    status: text().notNull(),
    paymentTx: text(),
    /** What the purchase fed (e.g. "desk fair value wARS"), and whether it was used. */
    usedFor: text().notNull(),
    used: boolean().notNull().default(false),
    feedbackTx: text(),
    feedbackScore: integer(),
    /** The receipt an outside check confirmed (receipt checks bought per conversion); null otherwise. */
    receiptId: uuid(),
    at: createdAt(),
  },
  (t) => [index("agent_purchases_at_idx").on(t.at), index("agent_purchases_receipt_idx").on(t.receiptId)],
);
