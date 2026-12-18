# STATUS: progress log

Update at the end of every work block: what shipped, what's blocked, what's next. Newest entry on top.

## Hackathon facts (fill in as confirmed)
| Item | Value |
|---|---|
| Kickoff | 2026-10-06 12:00 GMT |
| Deadline | **2026-11-09** (founder, 2026-10-07; time/timezone TBD). Window is ~33 days, not the 10 PLAN.md assumed |
| Official track rules | Published 2026-10-08. **Read them before locking scope** |
| T1 (Ripio, "Stable Agents LatAm") | $2K: 🥇 $1.5K, 🥈 $500. "Build a solution a real user in Latin America would pay to use." Judged on **functionality, UX, impact, innovation, verified onchain wFIAT use** |
| Hub / submission form | TBD. Organizers also offer an agent skill: `npx loopshouse add agents-on-open-rails` (installs the loops CLI and an `.agents` skill, plus a browser sign-in). Founder to decide/run |
| Multi-track eligibility | TBD |
| Attribution code | **`celo_e054d92430a5`** (founder, 2026-10-09). Public by design (it is in every tx's calldata); set in `.env` |
| x402 attribution | Facilitator tagging is not live yet (x402-rs#99). Declare the builder-code extension now. **Judges credit x402 volume by `payTo`.** See [04-reference](04-reference.md#celo-x402-facilitator) |
| Ripio ramps | Deep links (`ramp.ripio.com`), no credentials needed. The full API is KYB, legal entities only. See [04-reference](04-reference.md#ripio-ramps-wfiat-onoff-ramp) |

## Infrastructure (2026-10-09)
| Piece | Where | State |
|---|---|---|
| Repo | https://github.com/Manuel-dev01/arbolito | **Public** (checked 2026-11-02). History scanned (gitleaks clean, 2026-10-30): no `.env` value appears in any commit |
| Web (Mini App, `/r/:id`, `/metrics`) | **https://arbolito-livid.vercel.app** (Vercel project `arbolito`, root `apps/web`, Next.js 16.4) | **Public** (founder, 2026-10-09). Git-connected: pushes to `main` deploy to production. Vercel Authentication turned off so the production URL isn't behind a login. First deploy `dpl_D2U8uhBT9HDwTLpKQoj7CzzEgjRB` (commit `6b1195c`) READY. `PUBLIC_BASE_URL` set. Not reachable from the Claude sandbox until `*.vercel.app` is allowlisted |
| Postgres | Neon `arbolito-db` via Vercel marketplace (us-east-1, pooled) | `DATABASE_URL` set in `.env` and in Vercel env. No billing balance attached (free plan). Unreachable from the Claude sandbox until `*.neon.tech` is allowlisted |
| Bot / API hosting | Railway project `arbolito` (`e8a7b24e-50ec-4f14-88d5-7e93bf85a796`), service **`arbolito-bot`** | **Live** (2026-10-11), long polling as @arbolitoo_bot; private beta `TELEGRAM_ALLOWED_USERS=@ola_nuell`. Built from `Dockerfile.bot` (via `RAILWAY_DOCKERFILE_PATH`; Railpack failed on pnpm 11). Deployed from a clean `git archive` snapshot with `railway up`, because GitHub auto-deploy isn't connected (Railway's GitHub app likely lacks access to the private repo). 20 env vars, least privilege: **no private keys** on Railway |
| Desk wallet | `0xBCB8B7dcEB8B39457Ef6D5dC95520A562b13EdbE` (`DESK_PRIVATE_KEY`) | **Unfunded.** Inventory cap to be agreed first |
| Loops entry | CLI signed in (emmanuelolamiye@gmail.com). Event skill installed; criteria in [08-judging-criteria.md](08-judging-criteria.md) | **Assigned tag confirmed = `celo_e054d92430a5`** (dataSuffix matches ours byte for byte), so every mainnet tx so far counts. Enrolled (profile: Olamiye Emmanuel, Lagos, 18-24). **Entry creation paused by the founder (2026-10-09) to keep the repo private** (Loops cannot read a private repo via the CLI; the web form may support it). The approved draft text is ready. **Deadline: the entry, with a readable repo, ≥ 1 screenshot and a demo URL, must exist by 2026-11-09 09:00 UTC.** No project yet, `agent-wallet` unset, no ERC-8004 identity yet |

## Decisions
- **2026-10-11: MiniPay is the primary surface; the wallet architecture is MiniPay-native** (founder). Supersedes the smart-accounts and session-keys decision of 2026-10-09.
  - **Why MiniPay:** it's live as a standalone app in AR, BR, CL, CO, PE, UY and MX (and NG), with 7M+ activations and 50M+ weekly Discover impressions. It's Celo's flagship distribution, and MiniPay apps are the first priority of the attribution-tags SDK.
  - **Users are MiniPay EOAs.** There are no sign-in screens; the wallet is injected and auto-connects.
  - **User-initiated** convert, send and Textile fills are signed by the user's own MiniPay wallet. That also satisfies Textile's taker-exclusive fills.
  - **Autonomous** rules run through **ArbolitoGuard v2**: a bounded ERC-20 allowance plus a revocable **operator**, with config only by the account's own transactions, Uniswap only.
  - **Telegram stays as a second channel:** chat, voice, quotes, receipts, notifications. Its Confirm becomes "Confirm in MiniPay", a deep link to the mini app at that pending action. Each Telegram user links their MiniPay wallet once.
  - The thirdweb smart-account and session-key code (`packages/chain/src/smartAccount.ts`, guard v1) stays in the repo as a verified alternative but is not used.
  - **To verify inside MiniPay (Developer Mode):** whether the attribution suffix survives in MiniPay-sent txs, whether `feeCurrency` gets overridden, whether `eth_signTypedData`/`personal_sign` work for Textile's one-time takerProof (eip191 fallback), and how to prove wallet ownership for Telegram linking without auth-style message signing.
- **2026-10-09: LLM provider is DeepSeek, not Anthropic** (founder). `LLM_PROVIDER=deepseek`, OpenAI-compatible API at `https://api.deepseek.com`, models verified via `GET /models` on 2026-10-09: **`deepseek-flash`** (agent: fast, cheap) and **`deepseek-v4-pro`** (risk officer). The older names `deepseek-chat`/`deepseek-reasoner` are not served. This supersedes the Claude models in MASTER_PROMPT §2. Voice notes use Groq `whisper-large-v3-turbo` (key verified). Telegram bot: **@arbolitoo_bot** (token verified via getMe).

## Day 0 checklist
- [ ] Textile email sent (draft kept internal). **Less critical now:** taker paths are keyless and maker enrollment is self-serve (`/v2/maker/enroll`). Still ask how "quoted volume" is measured.
- [ ] x402.celo.org API key
- [ ] `npx @celo/buy setup` done; ~$10 USA₮ funded; 1 browser session + 1 X search tested
- [ ] Ops wallet funded; test swaps into wARS and wBRL done (record slippage below)
- [ ] Telegram bot handle reserved; domain reserved
- [ ] Kickoff questions asked (draft kept internal)

## Phase 1 exit criteria
- [x] `pnpm verify:addresses` green: **67/67** at block 79491985. It covers tokens, pools (+ `factory.getPool`), periphery `factory()`, fee adapters vs FeeCurrencyDirectory, and code presence.
- [~] `pnpm quote wBRL wARS 200`: best route + alternatives + references. **2.3–2.6 s** measured from process start with 6 quotes (Uniswap + Textile previews). Wall time via `pnpm` is 4.0–4.2 s, because pnpm's own startup on Windows adds ~1.6 s; `node scripts/run.mjs quote …` is ~2.6 s. On a degraded network the Textile and dolarapi timeouts (1.5 s each) bound it.
- [x] Fork e2e passes in `pnpm test`: 10 forge + 63 vitest, including 8 fork e2e tests (wBRL→wARS executed, receipt anchored, verified; tampered and foreign-emitter bundles rejected).
- [x] Mainnet BRL→ARS conversion with a verified receipt. **Done 2026-10-09:** 10 wBRL → 3,177.4119 wARS (exactly as quoted), +524 bps vs official BRL/ARS. Swap [`0xa8a3c639…71b7`](https://celoscan.io/tx/0xa8a3c6399979525de3706127a183b9e87d9f7e24a3b2626a7e88c5deccac71b7), receipt anchored [`0x83bbf7a6…1263`](https://celoscan.io/tx/0x83bbf7a6fd68ca0b0bfd632b931b80fbc078b3dc00ff0125ac0eee3772f91263). `pnpm verify:receipt docs/receipts/bf28b8ab-31a9-4679-8028-bcb471f7d980.json` returns OK.
- [x] Spikes "Textile v2 taker flow" and "smart-account taker" have written findings and decisions (below).
- [x] STATUS updated with evidence.

## Spikes
| Spike | Status | Finding | Decision |
|---|---|---|---|
| Textile v2 taker flow | **done** | From `openapi-v2.json`: preview is keyless and free. A firm `/rfq/request` is keyless with `takerProof` (EIP-712 TakerControl), checks proof of funds and returns `transactions.{approval,swap}`. **The taker broadcasts** (approve `quote.spender`, then `swap` = reactor `executeBatch`), then reports to `/rfq/{id}/submit` with the `X-Rfq-Claim` header. The reactor is UniswapX `LimitOrderReactor` (verified onchain). Live previews priced both USDT legs. | Textile previews compete in the planner now (best wBRL→wARS today is Textile→Uniswap, +44 bps vs all-Uniswap). Firm quotes and Textile-leg execution are built in `TextileClient` and gated by `TEXTILE_RFQ_ENABLED` until a funded taker runs them on mainnet. No partner key is needed. |
| Smart-account taker vs Textile/Permit2 | **done** | **API:** takerProof accepts EIP-1271 *and* counterfactual ERC-6492 smart accounts (Safe, 4337). **Onchain:** an RFQ taker is just `msg.sender` of `executeBatch`, so any account type can settle. For gasless limit orders the user is the *swapper*: `contracts/test/fork/TextileReactorSmartAccount.t.sol` executes a LimitOrder signed by an EIP-1271 contract wallet on Textile's deployed reactor, and rejects a foreign signature (2/2 pass on a Celo fork). Caveat: Permit2 verifies 1271 only for *deployed* accounts (no 6492), so deploy before the first limit order. | Keep the default: smart accounts plus scoped session keys (thirdweb). Deploy the account at onboarding. No 7702 or EOA fallback needed for Textile. |
| Smart accounts + session keys (self-bundled) | **done** | The fork spike (25 fork tests green on main) shows the relayer EOA can submit zero-fee UserOps for thirdweb v0.6/v0.7 accounts with no bundler or paymaster. Onboarding is one op (deploy + approve + grant); grants and revokes are gasless. Session keys are target-scoped only, so a key scoped to a router can send tokens to arbitrary recipients (`exactInputSingle` recipient, `sweepToken`). | **Founder chose smart accounts.** Close the router gap with an Arbolito guard contract as the only session-key target (hard-coded recipient = account, token allowlist, account-set caps, minOut floor). Relayer: fresh plain EOA with a capped CELO float, simulating before every send. Tag both outer and inner calldata. |
| Stitch headless + custom feed | open | Maker enrollment is self-serve via `/v2/maker/enroll` (wallet signature). | Phase 2 |
| buy browser session control | open | | Phase 3 |
| x402 permit2 assets seller config | open | Builder-code extension: see 04-reference | Phase 3 |

## Log
### 2026-12-16: desk money withdrawn, desk restarted on 50 USDT; /desk counts withdrawals
- **Withdrawal (founder-approved, sent by the founder):** 2026-12-15 20:48 UTC, 101.150253 USDT, 14.984047 USA₮, 18,456.795 wARS, 118.124 wBRL and 28,336.2 wCOP (about US$ 155.22) from the desk to the founder's wallet. All five confirmed onchain (blocks 85466959 to 85466967). New `pnpm desk:withdraw`: plan by default, founder's address only, refuses while the desk quotes.
- **Desk quoting was off** from 2026-12-15 20:27 to 2026-12-16 15:41 UTC (`DESK_STITCH_BIN` emptied on Railway). The price feed stayed up: rates over x402, the peso guardian and /desk use it.
- **Restarted by the founder on a smaller float:** [50 USDT](https://celoscan.io/tx/0xe19c54236fcfeb480bf7723a855f1ef8bd43cc20c9df12e91de0430ac3cf4250), Permit2 approvals renewed (160,000 wARS, 300 wBRL), Stitch back on. Textile accepted the maker session at 15:41:36 UTC; all six pairs bid, and each sells once it has bought some. Stitch caps every quote at the wallet's balance less its open quotes, so the caps didn't need to change.
- **/desk was wrong after that:** it showed a result of −US$ 158.81 and corridors as "Quoting". Now the result counts what was taken out (−US$ 3.59), pairs read "Price only" while quoting is off, and those hours count as not quoting. `desk_state` over MCP and A2A gains `quoting`.
- **Found:** the desk's Permit2 approvals for wARS (0.63) and wBRL (0.0006) are spent, so it could buy them but not sell them. Their last sales: 25 Nov (wARS), 4 Dec (wBRL). Both renewed on 16 Dec.
- **Totals at switch-off:** 176 fills, US$ 1,167.64, 35 counterparty wallets, 919 RFQs won, spread +US$ 0.04.

### 2026-12-15: a translated page crashed the app at "Confirm in MetaMask"
- **What happened:** during the Celo Builder Showcase, the app showed Next's "This page couldn't load" after Confirm in MetaMask. The USDT approval landed (14:30:39 UTC), the swap was never sent, and no dollars were spent on that change.
- **Cause:** Google Translate replaces the text nodes React holds. The next update (the spinner on the Confirm button) throws `insertBefore`/`removeChild`. Reproduced on production in mock mode, with and without simulated translation.
- **Fix:** `/app` opts out of page translation (`translate="no"`, the `google: notranslate` meta tag) and sets the page language to the one shown. New `app/app/error.tsx` replaces Next's generic screen and says to check receipts and the wallet before trying again.
- **Checked:** type-check, 325 web tests, production build, and the same simulated-translation run on the fixed build (chat and change flows both finish). Not checked: a real MetaMask payment in Chrome on the fixed build.
### 2026-12-07: Joseph's first wARS payday, paid by the agent
- 08:08 UTC: the agent paid Joseph's weekly payday through ArbolitoPayGuard on Textile FX, US$ 2 → ARS 3,540.35 (wARS). [Fill](https://celoscan.io/tx/0x1e6e3be1d9eff074247196d3a3d3ccbe4fe6077bd0ea102931a45d05e47f69ce), [receipt](https://arbolito-livid.vercel.app/r/e8e83e33-86d5-47fa-a475-480217fdef00). Tagged with both codes; the payer got the Telegram notice with the receipt. Third agent payday, first in pesos.
- Loops demo URL is now the live `/app` (founder's confirm).
- Western Union reader: it stopped on 5 Dec on a buy payment with no recorded outcome (reserved 22:59 UTC). Checked onchain: it settled at 23:02 UTC, 0.004212 USD₮ to buy's usual address ([tx](https://celoscan.io/tx/0xd31c58a39cacdf43842662851706b6e9c5ab210c7c3ca9bea2237011d42e7195)). Marked `sent` in spend_ledger, bot restarted; the next reading paid ([tx](https://celoscan.io/tx/0x6bb9927ca7e5a0d41fd62bac92b7ef1ece1b78d6fc9b709ba133080ffe1dc2f1)) and stored USD→BRL 5.4814, ARS 1,751.25, NGN 1,394.43.

### 2026-12-06: the agent's first paydays on mainnet; named users; submission package
- **Shipped (pushed, Vercel and arbolito-bot deployed):**
  - `e2e59e2`: *Pay for me* sends record in the database ledger. Without one, `sendGuarded` wrote a local file, which the bot's container can't (`EACCES mkdir /app/.arbolito`).
  - `d4bbe6d`: the runner pays *Pay for me* paydays at least 75 s apart. Textile holds a firm quote's amount against its taker for about a minute, and every such payday has the same taker (the guard), so the second quote was refused (400).
  - `64d880c`: every payee left unpaid is logged with the reason.
- **First agent payouts through ArbolitoPayGuard** (Textile FX firm quotes, taker = the guard, no signature from the payer):
  - Sat 5 Dec: US$ 4 → ₦5,811.86 to Dami. [Fill](https://celoscan.io/tx/0x2604f854827e930da659a9f67a02bd7415d9d0d8d35f4e4374ffd1041067cbaf), [receipt](https://arbolito-livid.vercel.app/r/3d8dfe03-d272-416d-9d7c-821a74a2e20e).
  - Sun 6 Dec: Isaiah's weekly payday, US$ 3.50 → ₦5,102.41. [Fill](https://celoscan.io/tx/0xe285fb5ba90139f176f08fac2a327d564621088b39fca5c856987d466b44945a), [receipt](https://arbolito-livid.vercel.app/r/c14392a8-24a9-45c5-b812-78f9ccb672db).
  - Both receipts were confirmed by Chainstack through buy (the outside check).
- **Named users:** Isaiah, Dami and Joseph, in Akure, Nigeria (from the founder). In the README and the Loops draft.
- **Edition-2 numbers (live /metrics, 6 Dec):** 9 tagged Textile conversions, 4 independent payers, 3 repeat payers, 6 people paid in local currency, US$ 23.90. The payee tile now shows everyone the app paid in local currency (any route, any payer), with the track-rule count under it.
- **Submission package:** an X thread on how the agent pays on Textile ([post](https://x.com/arbolitoo_/status/2129246674765984010)). The edition-2 video (2:17, with the founder's voiceover): https://youtu.be/K3FQAqvzhw8, linked from the README. The Loops entry is updated with the founder's confirm (video, payTo `0x7e03…6c3c`, 41 buy transactions, the X post, named users, track details); Loops reports nothing missing.
- **Found:**
  - A payment the guard refuses after `stage` still counts against the payer's day cap: `unstage` returns the dollars, not the cap. A payday moved past 00:00 UTC to get a fresh day was then held anyway, because there was no naira price at 00:15 UTC. Refunding the cap on `unstage` needs a new guard contract, so it waits until after the hackathon.
  - The founder's own *Pay for me* payday hasn't paid yet. Next run: 12 Dec 08:00 UTC.
- **Next:** Joseph's wARS payday, Mon 7 Dec 08:00 UTC. The video link goes into the README and the Loops entry, which is submitted before 7 Dec 09:00 GMT once the founder confirms.

### 2026-12-04 (evening): an outside check per receipt; naira vs Western Union; pay-for-me rehearsal
- **Shipped:** migration 0010 applied; pushed `8f44916..56ea965` (Vercel and arbolito-bot deployed); `AGENT_BUYS=live`, `AGENT_BUYS_MAX_USD=10` on arbolito-bot. First run: 5 receipts confirmed by Chainstack, US$ 0.01 each, shown on the receipt pages. CeloFX refused its purchase on its side ("Invalid chain: 42220" from its settler); nothing moved (ledger released, USDC unchanged).
- **Built:**
  - **Receipt checks** (`apps/agent/src/receipt-checks.ts`): for each new receipt, the bot buys one Chainstack Celo RPC batch through buy (US$ 0.01, USDT, from the buy payer). It confirms that the execution succeeded at the receipt's block and delivered the receipt's amount to its receiver. The receipt page shows "Outside check" with the payment. Each receipt is claimed before paying, so it is never paid twice. Limits: at most 60 a day, receipts from the last 48 h, the `AGENT_BUYS_MAX_USD` budget (shared with the CeloFX purchases), the build caps, and a stop on an unclear payment. On only with `AGENT_BUYS=live`.
  - Migration `0010_agent_purchase_receipt` adds `agent_purchases.receipt_id`. Apply it before deploying.
  - **Naira vs Western Union:** the 6-hourly browser session also reads USD→NGN (no extra cost). cNGN quotes and receipts compare against it, with cNGN's 6 decimals; they never compared before.
- **Checked:** 739 unit tests, typechecks (root and web). Fork rehearsal of the live ArbolitoPayGuard against today's state passes: setup, stage US$ 1.20, the agent's taker proof accepted, a stranger's rejected, the payer's unstage. The Textile fill itself can't be rehearsed on a fork: Textile's firm quote checks the guard's mainnet balance. Indicative quote: US$ 1.20 → ₦1,741.88 on Textile.
- **Found:** the live buy payer is `0x7e03…6c3c` (4.77 USDT, 0.40 USDC), not `0xD07b…` (0.06 USDT, last used 28 Oct). 04-reference is corrected. 125 buy payments so far.
- **Next:** the founder's first real pay-for-me payday (US$ 1.20) from a team wallet to an independent payee. Friends' own USD₮→naira sends.

### 2026-12-04: funded wallets are counted per token; a bare `vitest run` is offline
- **Edition-2 counting, per token.** A payer the team once sent tokens to is left out only when it spends one of those tokens.
  - `FUNDED_WALLETS` entries are now `wallet:token:token` (`pnpm funded:wallets --write` records the tokens from Blockscout); a plain `wallet` still means any token.
  - Why: Joseph (the founder's friend, outside the team) was paid wARS by a rule on 1 Dec, which put his wallet on the funded list for good. He was sent only wARS and wCOP, so a send of his own USD₮ now counts.
  - Payees the team ever sent tokens to still never count. One hop only; every counted conversion links its transaction, so the USD₮'s origin can be checked onchain.
  - The 6 edition-2 receipts so far all stay out: the payer on each is the founder's MiniPay wallet (`team_taker`).
- **AskBots round 2 (8.5/10): "some tests fail".** A clean clone passes `pnpm test` with no `.env` (125 Solidity, 731 unit). A bare `vitest run` also started the db and fork projects, which need Postgres and anvil. Those now run only when named (`--project db`, `--project fork`, `pnpm test:all`).
- **README:** the edition-2 section is now headed "Built during this hackathon (since 20 November 2026)", as AskBots asked.
- **Checks:** 734 unit tests and 125 Solidity tests pass (`pnpm test`); typecheck clean.
- **Next:** update `FUNDED_WALLETS` on Vercel to the per-token list (needs the founder's yes), then Joseph sends his own USD₮ through the app.

### 2026-12-02: monthly sends on Textile FX first; receipts for every rule run (live)
- **Why:** the 1 Dec monthly send to Joseph (3 USDT → 5,217.70 wARS, [swap](https://celoscan.io/tx/0x485fe799e7f6b29f071119bfdc0927d5470eaac3782d8228b4fde0252508733a), [send](https://celoscan.io/tx/0x39e14e54cc4965d054879c8ddc5de1a277e5d4d89008e59b600144e843e11797)) was real, tagged and run by the agent. It went through Uniswap, though, and left no receipt, so no edition-2 count, /metrics or /agent could see it.
- **Built (`4e9da21`):**
  - **Textile first:** a monthly send that changes currency pays through ArbolitoPayGuard on Textile FX when the payer's *Pay for me* covers that contact, with a minimum rate for the currency. Otherwise, or when Textile isn't within 0.10% of the best route, it uses Uniswap through ArbolitoGuard as before. An unconfirmed Textile fill stops the rule. A paused account is paid on neither.
  - **Receipts:** `POST /api/miniapp/agent/rule-receipt` registers each guard swap, and the send that paid the contact, from the operator's tagged transactions and the guard's `Swapped`/`Sent` events. Sends, splits and guardian moves all get one; the Telegram notice links it.
  - **One operator transaction at a time:** the rules runner and *Pay for me* now share one queue, so they can't collide on a nonce.
- **Checked:**
  - `pnpm test:unit` passes (731), with new tests for the endpoint, the runner's Textile branch, the bot's Textile sender and the queue. Typecheck and web build pass.
  - Fork test (`runner.fork.test.ts`) passes on an anvil fork of mainnet against the deployed guard, and checks the receipt hook. One older assertion now expects the stop reason in the rule's language.
  - Read-only against mainnet: the endpoint builds Joseph's 1 Dec receipt from the real transactions (in-memory store, nothing written or anchored).
- **Live:** pushed `3eb4123..9ea66df`; Vercel and the bot deployed (the bot logs "monthly sends try Textile FX first"). Joseph's 1 Dec run backfilled through the endpoint: [receipt](https://arbolito-livid.vercel.app/r/85b6f7d2-e58b-41cd-9076-ab124a3a3fdd), verified and anchored ([anchor](https://celoscan.io/tx/0x937d369192f60919b89616c2216fc3adcd58602957a8e162f14d4c8f7643ee41)): 3 USDT → 5,217.70 wARS, +5.72% vs official. The taker is a team wallet, so it doesn't count for edition 2.
- **Not yet:** no monthly send has paid on Textile; it needs a payer whose *Pay for me* lists the contact.

### 2026-12-01: connect a wallet outside MiniPay (live 2 Dec)
- **Why:** a payee's phone number was unlinked from the MiniPay wallet they had exported. Anyone holding a key outside MiniPay could not use Arbolito, so pay several people, paydays and *Pay for me* were out of their reach.
- **Built (`4e75b3e`):**
  - **Entry screen:** outside MiniPay, it lists the browser's wallets (EIP-6963, then `window.ethereum`) with a Connect button each. With no wallet, it shows MetaMask's app link on phones.
  - **Connecting:** it asks for the account, then switches the wallet to Celo, adding the network if the wallet doesn't know it. It refuses smart-contract accounts; EIP-7702 delegations are fine. A return visit reconnects without a popup, and Settings has Disconnect.
  - **Fees:** paid in CELO. No fee currency is sent, and Celo is checked before every send and typed signature. The server requires 0.1 CELO instead of the US$ 0.05 dollar buffer, and `/balances` adds `celoWei`.
  - **Copy:** the text names the connected wallet. Add Cash, Withdraw, the contacts picker and activity get their own words: copy my address, Celoscan links, contacts by address. The chat is told the wallet's name.
  - **Demo:** `/app?mock=1&wallet=metamask`.
- **Checked:**
  - `pnpm test:unit` passes (708), including 18 new tests in `apps/web/test/miniapp-wallets.test.ts`: discovery, connect, chain switch and refusal, contract accounts, CELO fees on the client and the server, and the copy in three languages. Typecheck and web build pass.
  - Headless Chrome on the local production build, with a fake MetaMask that cannot sign or send:
    - The wallet is listed and connects. It switches to Celo and lands in the app.
    - A reload reconnects without a popup.
    - A refusal and a contract account are both explained.
    - Nine demo screens in en, es and pt show no MiniPay wording and no horizontal overflow, while the MiniPay demo keeps its words.
- **Live (2 Dec):** pushed `ad253d5..27a1e5d`; Vercel and the bot deployed. The same headless walk passes on `arbolito-livid.vercel.app` (35 checks, no console errors).
- **Not yet:** no transaction from a real non-MiniPay wallet. The first one should be small, from a wallet holding a little CELO.

### 2026-11-30: the agent pays on its own (ArbolitoPayGuard), payouts from the chat, Textile preference (live)
- **Shipped:** pushed `9501030..6f7f1e4` (Vercel and arbolito-bot deployed). ArbolitoPayGuard deployed on mainnet at `0xd22D0B2DAb46f7936FC2893f4C86039524b44Df4` (tx `0xa6b0439e8705fb70ed08de3518f785801ba9327493eca0c620f3f59d83daabee`, gas paid in USD₮, ≈ US$ 0.03); reactor and tokens read back. `PAY_GUARD_ADDRESS` on Vercel (redeployed) and arbolito-bot, `AGENT_PAYOUTS=live` on arbolito-bot; the bot logs `[agent-pay] on`, up to US$ 5 a payment. `GET /api/miniapp/payguard` reads the guard in production.
- **Not yet:** no agent payout has run. The first one tests whether Textile FX accepts a contract taker (EIP-1271 and proof of funds) on its live API.
- **ArbolitoPayGuard** (`contracts/src/ArbolitoPayGuard.sol`): the guard is the Textile FX taker, so the agent can fill a firm quote and pay a payee without the payer signing each payment. The payer sets the limits onchain first: per payment, per day, saved payees, a minimum rate per currency, and the operator with its expiry. `stage` → firm quote (taker = guard, EIP-1271 proof) → `fill` → payee; `unstage` returns anything left, and the payer can always call it.
  - 20 unit tests (hostile reactor, reentry, caps, floor, recipients, EIP-1271). Fork test against Textile's LimitOrderReactor: a maker order made exclusive to the guard with Textile's own validation contract fills, the reactor's fee output is paid, the payee gets the exact amount and the rest is refunded. Found and fixed on the way: Textile's exclusivity data is `(address[] fillers, uint256 exclusiveUntil)` (04-reference corrected).
  - `pnpm deploy:payguard` rehearsed on an anvil fork: 2,632,653 gas (≈ 0.56 CELO). `pnpm payguard:fork-check`: a payer's setup, a stage, the agent's taker proof accepted by the guard's EIP-1271 (85 bytes), a stranger's rejected, the payer's unstage.
- **"Pay for me"** on a schedule (Mini App): the switch shows the limits it will set (the largest payment +2%, the payday +5%, today's price less the tolerance, 30 days), then MiniPay asks for 2 confirmations (approve, setup) and the schedule's signature, whose text says the agent pays. On a ready payday the bot pays each person through the guard (`apps/agent/src/agent-payouts.ts`) and sends the receipts. Server: `POST /agent/prepare`, `POST /agent/submit`, `GET /payguard`, `POST /payguard/plan`. Off until `AGENT_PAYOUTS=live` and `PAY_GUARD_ADDRESS` are set.
- **Chat payouts:** `prepare_payout` turns "pay Ada ₦5,000 and Chinedu 10 dollars" into a payout card (prices, routes, total); *Review payments* opens the batch with the amounts filled in. Demo chat too.
- **Textile preference:** a payment to a person takes Textile FX when it is within 0.10% of the best route.
- Checked: `pnpm test` (125 Solidity, 690 TypeScript), typechecks, the web build, the demo in Chrome at phone width in en/es/pt (chat payout card and prefilled review; pay for me switch, limits, 3 confirmations, the schedule list). (Deployed the same day; see Shipped.)
- Next (founder): a first US$ 1.20 “pay for me” payday from a team wallet to an independent payee, then the named payers.

### 2026-11-27: AskBots fixes and guard permission notices (live since 30 Nov, `9501030`)
- Default contract tests exclude RPC-dependent fork tests and use Forge's offline mode. Unit setup ignores `.env`, removes application environment values and blocks network access. The desk supervisor regression uses a simulated crash and fake timers instead of OS scheduling. Fork and database suites remain opt-in.
- README lists every public agent discovery endpoint and transport, explains the expected unpaid x402 response, and gives the founder the Vercel Firewall checks for the crawler's 403. The firewall cause is still unconfirmed; no production settings changed.
- README now explicitly identifies work built from 20 Nov 2026, links the edition-2 comparison and separates inherited edition-1 functionality.
- Guard permissions: Account warns during the last five days and after expiry, shows the expiry date and opens the existing limits/confirmation flow. Inactive permissions no longer show as On. The bot checks linked accounts with active guard rules, even monthly sends not yet due, and claims one notice per permission expiry in the final three days. Claims survive restarts using the oldest historical guard-rule id; no schema migration is required. Notifications are best effort and not retried after a claim. Payroll does not need guard permission and is excluded.
- Expired/revoked-permission pause messages and stored reasons explain renewal in English, Spanish and Portuguese. Renewal leaves stopped rules stopped; users must review and recreate them. No transaction, cursor or rule schedule is changed by a notice.
- Phone coin fade is already live in `607bc34`.
- Validation: installation unchanged; root and web typechecks and the production web build passed. `pnpm test` passed 105 Solidity tests and all 648 TypeScript tests across 70 files, with no skips. An isolated Solidity copy without `.env` or application environment values also passed all 105 tests with the compiler offline. The suite includes ten permission/UI tests and two unit-isolation checks. The initial supervisor timing failure was replaced with deterministic fake timers; a UI run overlapped a local history rewrite and was rerun successfully once the files were stable. Tracked Markdown link check: 64 local links, none missing or untracked.
- No push, deployment, paid call, mainnet transaction or Loops update. Next: founder checks the 27 Nov Firewall request logs; review local commits before any approved push. Real batch payout, payday, independent payer, named user and edition-2 video still need the founder.

### 2026-11-23: edition 2 build starts (Stablecoin Corridors)
- **Tagging:** `ATTRIBUTION_CODE` takes a comma-separated list, current edition first.
  - With both codes listed, every call prepared for a user and every tx the web app or bot sends carries `celo_0acfe36b6ea3` and `celo_e054d92430a5`. Vercel and arbolito-bot list both since 2026-11-23 07:20 UTC; the first mainnet transaction with both was sent the same day (below).
  - "Is this ours" checks match the first code. The x402 builder code carries one code, the first.
  - desk-feed keeps only edition 1's code on purpose: maker activity doesn't count in edition 2. It also runs code from before the list (5a8361c), which rejects one.
- **cNGN for users:** the Mini App, bot and chat hold, convert and send naira (Textile only, 6 decimals, ₦).
  - References: Textile's USDT_NGN mid and ER-API's USD/NGN (labelled interbank).
  - Free previews on 2026-11-23: 1 USDT → ₦1,443.07, fee ≈ 0.02%, about 43.8k USDT of depth.
  - The CBN's official rate was ₦1,389.23 on 20 Nov. Its API is an 8 MB, 15–30 s download, so receipts can cite it only after a daily cache is built.
- **Textile facts (docs read 2026-11-23):**
  - There is no recipient field: a quote is bound to the taker, so payouts forward the exact fill.
  - A maker can't be excluded. The only options are `preferredLiquidityWallets` and `restrictedLiquidityWallets`.
- **Self-trade guard:** a team wallet (packages/config/src/team.ts + `TEAM_WALLETS`) never takes a firm quote our desk would fill. The quote is released before anything is signed.
  - Independent users keep the best price.
  - Own-desk fills are logged and left out of the edition-2 counts.
  - The founder's second MiniPay wallet was missing from the list; added before anything was pushed.
- **/metrics edition-2 view:** counts receipts tagged with the new code since 20 Nov whose Textile taker leg is in a listed corridor (USD₮ with cNGN, IDRX, wARS, wBRL, wMXN or wCOP, either way, labelled in the direction traded).
  - Payers and payees are outside the team and not funded directly by it: `FUNDED_WALLETS`, every address our public wallets sent tokens to (`pnpm funded:wallets`; one hop, private).
- **Checks:** 556 unit tests (1 skipped), 105 contract tests (3 skipped), both typechecks and the production build pass. /metrics checked against the real database at 1280 and 360 px in three languages; edition-1 numbers are unchanged.
  - Fork tests: the guardian and rules-runner tests pass. The proof and router ones time out on this machine (about 1 s per RPC call), on 470c09a too. The chain ones did not finish.
  - cNGN payout rehearsed on a fork: 1 USDT → 1,449.346142 cNGN through a real Textile firm quote, forwarded in full to the payee; all three calls carry both codes.
  - First cNGN conversion on mainnet (the founder's MiniPay wallet, so it proves the flow and isn't traction): 1 USDT → 1,448.567082 cNGN through a Textile firm quote from an outside maker, both codes onchain, receipt anchored and verified ([tx](https://celoscan.io/tx/0x7e6906f1959bf93cc98127bc9a84f9c7acb952e34da28759ee4bf2996ffedd9c), [receipt](https://arbolito-livid.vercel.app/r/b49c8dd4-d4bc-4f52-aca5-a888ae1237a2)).
  - Next.js upgraded 16.4.0 → 16.4.5 (critical and high advisories).

- **Batch payouts (live):** Send → Pay several people. One review, then each payee gets a fresh quote, their own fill and forward, and their own receipt.
  - A payee who would get over 0.5% less than reviewed is held, unsigned. A cancel or failure stops the run; what was paid stays paid.
  - Progress is saved on the phone before each confirmation. A payment found mid-flight becomes "unknown" and is never retried on its own.
  - `/payouts/<id>`: the id is the list of receipts, so nothing is stored and every row comes from an anchored receipt. Names travel only in the link's fragment.
  - 15 tests; the demo run, a rejection and the statement (with sample receipts) checked in a browser. MiniPay asks for up to 3 confirmations for the first payee in a currency, then 2: the first approval covers what's left to pay in that currency, capped by the balance (fork-rehearsed: approve 2, pay 1, 1 left).
- **Exact payments (live, `a5c5603`):** in a batch, type what must arrive (cNGN and wCOP, whose one market is Textile).
  - Textile is asked for the output (`buyAmount`); the firm quote must match it exactly, and may cost at most 0.5% over the preview. The receipt records the real cost.
  - Fork-rehearsed: exactly ₦1,500 arrived for 1.036215 USDT, as previewed. Production answers exact quotes (₦5,000 for 3.457896 USDT, free, 2026-11-23).
- **Payout quotes bound to their payee (fix, live):** an unsigned payout quote could be offered again on Home as a plain change, which would have converted the money to the payer. Quotes now carry the payee: they can't be resumed or prepared for anyone else.
- **Scheduled payroll (live, `d6f8aff`):** "every Friday, pay these people", from a payout's review or its result ("Repeat this payout on a schedule").
  - The payer signs the exact text (each full address and amount, the dates, the tolerance, today's prices). It moves no money and needs no guard.
  - On the payday the bot claims the run, gets a fresh quote per payee (bound to that payee), and compares each currency with the last payday's price. Past the payer's tolerance (1, 3 or 5%), or with no price, it is held and says why. Then it messages the payer on Telegram, with the total and what is missing. The app's home shows the payday for three days either way.
  - The payer reviews fresh prices and confirms each payment, as in any batch. A payment that went out is never offered again: this phone's runs and the wallet's receipts on the server are both checked.
  - No names leave the phone, and GET /rules shows only how many people a schedule pays.
  - No database migration: `rules` kind `payroll`, runs `ready` or `held`.
  - Checked: 24 new unit tests, a database test, create / tamper / repeat / cancel against the real API and database (rows deleted), a payday priced with live free quotes (one ready, one held at −4.87%), and the demo in a browser in three languages. Not yet run on a real payday.
- **Batch payouts and payday in the landing page, welcome screen, bot greeting and what the bot and chat say they can do (live, `aadee36`).** On phones the landing's coins are faded so the text reads (built, not deployed).
- **Walkthrough fixes, second round (live, `618fbbd`):**
  - The wBRL/USDT Uniswap pool holds 17 USDT, so its price (R$ 5.3197, unchanged for weeks) is no longer a reference: a pool needs 500 USDT. The real now comes from Textile (R$ 5.94 on 2026-11-24). Balances were already valued at the better of both.
  - Without a market price, the real crosses the official peso with the official real.
  - Receipt times are in the reader's time zone; a schedule starts on the day it's set up, never due hours later.
  - Copy: naira joins pesos, reais and dollars instead of leading the list; the FAQ also names Colombian and Mexican pesos.
- **Walkthrough fixes (live, `d1ebb59`):**
  - The demo's contacts include naira payees, and its chat reads "change 20 dollars to naira" correctly ("dollars" contains "ars", so it was read as pesos).
  - The batch review names the market that priced each payment.
  - Naira is on the home rate card and wherever the app, the site and the bot say what they change.
  - A receipt without an official rate says it has none, instead of saying none is published.
- **Security:** zod 4.6.7, x402 2.32.0 and @hono/node-server 2.1.11; `pnpm audit --prod` reports none. The 402 offer is identical to before. The free wBRL and wARS `/verify` checks answer `unexpected_error` with a throwaway key, with the old packages too.
- **CBN official USD/NGN (live; the first read from Railway worked):** the bot reads the CBN every 6 h and stores its newest US dollar rate under its own date (no payment). Quotes and receipts use it as "official" only on that date and the next day, so Monday's price is never compared with Friday's rate. A receipt shows a reference's date when it isn't the day of the trade.
- **Agent wallet:** first transaction with the edition-2 tag, a 0.10 USDT gas top-up to the rules wallet ([tx](https://celoscan.io/tx/0x4fd71bb3770597f7503ca26f5a2496fa9b4b897ff4fc3e780e84382a56ef4a88)).
- **Loops:** edition-2 project created (founder's go-ahead). It shows the ERC-8004 identity; the first tagged transaction must be one the agent wallet sent (a user's conversion is refused there).
- **README:** edition-2 section on top (what's new, requirements, how to verify).
- **/metrics showing 1 wallet (2026-11-23, 06:54–06:59 UTC):** a Vercel instance failed its receipt queries four times while the database was up, and the fallback (the 2 receipts in the repo) was cached as the answer. Now a failed read is retried once, its real cause is logged, and a failure is never cached: the last good numbers stay, or the page says the database can't be reached. Why those queries failed isn't known: the old log had only the SQL.

### 2026-11-22: Neon quota outage fixed, desk restarted and approvals topped up
- **Cause:** the Neon free plan ran past its 100 CU-hour monthly quota (error 53000). The desk ticks every 10 s and the bot every 60 s, so the database never suspended.
- **Effect:**
  - /metrics fell back to the 2 receipts in the repo.
  - The bot's rules ticks failed.
  - The desk's ledger and rebalancer failed. The rebalancer latched "stopped" before signing, so nothing was sent.
- **Fixed:**
  - The founder upgraded Neon to a paid plan.
  - /metrics is back on the database: 13 wallets, 60 conversions and anchored receipts, US$476.71 routed.
  - The bot's rules run again.
  - desk-feed restarted (founder-approved). The rebalancer is live, buying is on for every pair, and Stitch shows restart #3.
- **Desk Permit2 top-ups (founder-approved, fork-rehearsed):** wARS was at 0.12 and USDC at 5.01.
  - [wARS 160,000](https://celoscan.io/tx/0xbc1c15082670b05b82d2fa1e682dbf9f465d91052079b97c58afc544c1767400)
  - [USDC 1,000](https://celoscan.io/tx/0xe769f8547851dad2cdee4d8d08ca07e0e2e000ce915fcf49ea3b57de1d739f6f)
- **Still open:**
  - wCOP stays paused (a single price source).
  - The Stitch restart churn (1,046 before the restart) comes from config changes as caps moved. Quantize the caps.
  - Cut the database writes: keep desk state in memory and write only on change.

### 2026-11-08: receipts stuck registering (anchor wallet out of gas); fixed for good
- **Cause:** the receipt-anchoring wallet `0x89dC…7CA4` ran out of CELO on 2026-11-07 12:36 UTC (0.0048 left; an anchor costs ~0.0098 at 200 gwei). 12 receipts sat "registering"; the conversions themselves were fine.
- **Fixed (founder's yes, each fork-rehearsed):** [0.2 CELO](https://celoscan.io/tx/0xd3302bf317f0120ddadbfeda2fb3322164b5db6543f35add19b1190751b203ff) and [3 USDT](https://celoscan.io/tx/0xbbd296eec09717ff1cb35b737b17d8f5a6ad7dfe6c401556c0b0d0bee294a4f6) from ops to the anchor wallet; `pnpm anchor:wallet pending --live` anchored all 12. Desk approvals topped up: [wARS 160,000](https://celoscan.io/tx/0x556cdc66d6ffaf96f87aec10ac8fbb9637077f2866942b9bacd045c148974ac8), [USA₮ 1,000](https://celoscan.io/tx/0x72839ad15dffaea3e77a205745367114aafc5f2daacba124c2812404d519d14c).
- **Won't recur silently:** anchors pay gas in USDT (fee adapter) when the wallet is under 0.02 CELO; a receipt still registering 15 s after it was saved retries its anchor when it is viewed (at most once a minute; duplicates are rejected onchain before gas). Test added; 533 unit tests pass.
- **Desk:** 89 fills, US$ 594 volume, 160 RFQs won, all six pairs quoting. Users: 42 receipts from 9 wallets.
- **Submission refresh:** Loops entry updated (founder's go-ahead): demo video https://youtu.be/lB6YraoRJ7g and current numbers (44 conversions from 10 wallets, US$ 333.51 routed; desk 89 fills from 19 wallets). docs/TEXTILE-WRITEUP.md: all 89 fills with hashes, P&L as of 2026-11-08 (−1.82 on 160, spread +0.10), points 10–11. README links the video.
- **Theme choice in the Mini App:** Settings → Appearance (match phone / light / dark), saved on the device and applied before first paint. Before, the app only followed the phone, so a dark-mode phone could never see the light theme.
- **Rules failing on gas, fixed:** the rules operator had 0.046 CELO, and a guarded swap needs ~0.07 up front at a 200 gwei base fee, so every rule since 2026-11-04 failed before sending ("total cost ... exceeds the balance"; nothing moved). The runner now pays gas in USDT below 0.1 CELO, and an out-of-gas failure tells the user plainly. Operator funded with 3 USDT from ops (https://celoscan.io/tx/0x72743935e7736f34ef99c5b4e9e4257567cc20ac6014183b88c4c3be7b5727bc); arbolito-bot redeployed.

### 2026-11-11: buy reads back; desk at 119 fills
- **Western Union through buy:** no reading from 2026-11-08 09:20 until today. Each deploy overlapped the old bot, the new one died on Telegram 409 and restarted, and every start paid buy at once: 3 payments in 10 s on 11-08 and on 11-10 (6 × US$ 0.0042, all settled, none answered), then the runner stopped itself, in memory only. Fixed in 0de26b4: the runner decides from spend_ledger (an unresolved payment in 7 days stops it, any attempt in 6 h skips) and waits 3 min after start. The six payments are marked sent with their onchain hashes. Back on 11-11 10:19: one payment, both rates stored (https://celoscan.io/tx/0x72e627a80e8e5cb27a39eb98a7b9ae8db101536374a08e87d9c8f51bbfb2f3d5); a second deploy minutes later skipped as designed.
- **Desk:** 119 fills, US$ 826.64, 227 RFQs won, 21 counterparty wallets; result −2.33 on 160 (spread +0.12, ≈ +1.4 bps). TEXTILE-WRITEUP lists all 119. wCOP paused at times by the risk officer (its sources disagree).
- **Today's dollar card:** priced from market references (Uniswap/Textile mids first), not the official rate, which dolarapi has not updated since 11-05 (a46aa16).

### 2026-11-05: saved-contact sends in MiniPay chat and demo scrolling
- **Root cause:** MiniPay chat received local contacts but offered neither `list_contacts` nor `prepare_send`; the model could only apologize or misdescribe the missing tools as an outage. Connected both tools and added recipient-bound send cards that open the existing Send review before MiniPay confirmation.
- **Amounts and recipients:** balances expose exact spendable amounts after the dollar fee reserve for “send all”. Saved contact labels containing “number” work as names; missing wallets and duplicate names receive actionable errors. Explicit source/destination tokens and full saved labels survive review (including non-USDT dollar tokens). Cross-currency chat quotes are bound to their recipient and cannot resume or prepare as conversions to self. Submitted/uncertain drafts cannot be reused.
- **First-time Textile sends:** the send preparation endpoint now accepts the wallet’s taker proof. The client signs once when requested and retries only unsigned preparation with the same recipient; rejecting the proof sends nothing.
- **Demo scrollbar:** a thin rounded thumb, transparent track, no arrow buttons, and a stable content gutter keep scrolling inside the page body while the navigation and confirmation buttons stay fixed. Checked at mobile size in light and dark themes.
- **Validation:** the full unit sweep passed 530 tests (one skipped); the subsequent 23 wallet checks passed with the two new first-time-proof cases. Fake-chain regression tests cover exact fee-reserved sends, recipient/token preservation, unsafe recipients and quote binding. Browser tests exercise chat → recipient review → send preparation for USDC→USDC and USDT→wARS; the injected test wallet rejects confirmation. No real funds moved. Root typecheck and the final production build passed; the build initially surfaced a Next.js dependency security advisory notice, then succeeded on retry. Dependency versions were not changed.

### 2026-11-04: updated demo and narration synchronized with the working MiniPay flow
- Rebuilt the existing 22-scene demo at **4:06**, with November 4 public receipts for the founder’s ARS conversion and COP delivery, refreshed metrics/desk captures, the dollar fee prerequisite, and current unlisted MiniPay access instructions. Removed blanket MXN availability and stale desk fill-count claims; example autonomy screens are explicitly labelled.
- Produced an English timed script and full-length synthetic guide audio, Spanish subtitles burned into the video, editable English/Spanish/Portuguese captions, and a music-only version for recording the final voice-over. Original video preserved. Artifacts remain local for the founder’s review/upload; no competition submission was changed.
- **Deployment:** web and Telegram bot confirmed successful for `509bc6e`. Telegram cannot sign for an existing MiniPay wallet; direct mini-app opening still requires an approved Discover listing. Current testing uses the copy/load handoff and retains unsigned intents for 15 minutes while respecting price expiry.
- No mainnet transactions sent for this work. Remaining submission gaps: independent LatAm users and the external listing/submission steps.

### 2026-11-04: Telegram approval handoff for the unlisted MiniPay app
- Telegram quote cards now say **How to approve in MiniPay** and explain that the signature happens in MiniPay. The browser gate has a copyable app link and developer-mode instructions in English, Spanish and Portuguese. MiniPay’s documented mini-app deep link requires a Discover listing ID; unlisted access remains manual.
- Opening a quote link only opens review. Unsigned intents can be recovered for 15 minutes when opening MiniPay or returning to its home screen; expired prices must be refreshed. Cancelled, prepared and completed intents are excluded, and an older action cannot resurface after the newest is prepared.
- All 58 unit files passed: 523 tests passed, one skipped. Targeted handoff/card/format checks: 56 passed. Root typecheck and production web build passed. No transactions sent for this change.
- Next: finish the synchronized demo with English guide narration and Spanish subtitles; Discover approval remains an external distribution prerequisite.

### 2026-11-04: fee top-up confirmed; ARS conversion now successful on mainnet
- **Founder-approved fee top-up:** 0.10 USDT from ops to the founder's existing MiniPay wallet, fork-rehearsed and sent once through the guarded sender. [Top-up transaction](https://celoscan.io/tx/0x027211b767e76dc5bc079fdc46b0b9169510ba44e70310898ac2c38cf5865455), success at block 81883213; Transfer log confirms 100,000 atomic USDT received. Recorded in the local treasury ledger.
- **Real conversion confirmed:** the founder's wallet subsequently sold **167,368.4422 wARS → 100.878700 USDT** through Uniswap ([transaction](https://celoscan.io/tx/0x31ba6ddf57e7febc3e8d778e2055b5121a3d0a11be2d0020660ab5b55fbc40f9)), success at block 81884250. Both token movements are verified in the receipt; the 0.001017 USDT gas refund is excluded from conversion output. The agent only sent the approved fee top-up; the swap was the user's MiniPay transaction.
- **Next:** check remaining corridors from the phone and continue real-user testing. MXN buy-side liquidity remains external.

### 2026-11-04: MiniPay fee blocker reproduced; chat routing corrected
- **Confirmed wallet blocker:** the founder holds 167,368.442234… wARS, 0.001664 USDT, no USDC/USDm/USA₮, and ~0.9478 CELO. MiniPay selects dollar stablecoins for network fees; the peso holding and native CELO did not prevent the wallet refusing the swap before broadcast. The earlier dollar-input buffer did not check fees on fiat sales.
- **Exact-call fork reproduction:** the saved Uniswap call for 167,368.44 wARS executed successfully on an isolated Celo fork, delivering 100.878699 USDT (133,197 execution gas). The existing allowance and swap calldata work. No mainnet transaction was sent. A separate 0.10 USDT ops→founder funding rehearsal also passed on the fork, followed by the exact same successful swap.
- **Fix:** every fiat sale/send checks a dollar fee balance before requesting a firm RFQ. Balances expose the largest fee balance (USDm normalized from 18 decimals); the amount and quote screens show a persistent Add dollars for network fees action when under US$ 0.05. A fee error returns to that screen instead of a generic transaction failure.
- **Chat:** `via_dollars` was becoming `tool_failed`, which made the model describe an outage and offer repeated retries. Mini App chat now explains the two-step route and prepares only the first USDT card. Telegram handles the same condition explicitly; the shared prompt requires a confirmed first step and refreshed balance before preparing the second, with no promised final rate or background notification.
- **Checks:** 58 unit files passed (521 tests, 1 skipped); root/web typechecks and production build passed. No LLM payments or mainnet transactions made. Funding plan only: 0.10 USDT from ops (30.778815 USDT available) to the founder's existing MiniPay wallet; explicit approval still required before sending.
- **Deployed:** `0468c9f`, Vercel and Railway both success. Live wallet balances return `networkFeeMicros: "1664"`; a fresh 6,600 wARS→USDT prepare returns `network_fee_required` before any firm request.
- **Next:** approval of the 0.10 USDT ops→founder fee top-up, then the founder confirms the swap in MiniPay. Mainnet success remains unverified until that signature.

### 2026-11-04: deployment and market conversion hardening
- **First fixes deployed:** `cd11686` pushed to main; GitHub reports Vercel production success and Railway bot success. The local Vercel token is expired; deployment was verified through GitHub deployment statuses.
- **COP revert identified:** the failed swap approved/spent 97.42 USDT. At block 81843058 the wallet held 97.420862 USDT, leaving only 0.000862 before the swap's upfront gas debit (~0.004945 USDT). The reactor could not pull the full amount. Change/Send now leave a US$ 0.05 buffer when spending dollars; All uses the spendable amount, and prepare rejects a near-full-balance trade before requesting a firm RFQ. This buffer stays in the wallet; it is not a fee charged by Arbolito.
- **Live market audit (free previews):** USDT↔wARS, USDT↔wBRL, USDT↔wCOP and wMXN→USDT quoted at roughly US$ 4. USDT→wMXN returned `no_makers_online`; buying MXN needs external liquidity. Preview responses from this machine took ~2–3 s; the adapter's 1.5 s timeout is now 5 s, and failed venue requests no longer masquerade as no market.
- **Cross-currency routing:** R$ 22→ARS had offered ~0.12 ARS through the drained Uniswap pool while a two-step Textile route was worth ~6,600 ARS. If a staged route beats the atomic fallback by >1%, the app now explains the two independent conversions and offers Change to dollars. Each conversion gets its own quote and MiniPay approval; the second rate is not locked and dollars may remain if it is unavailable. Mixed routes are still not executed atomically.
- **Checks:** the unit sweep passed 57 files (516 tests, 1 skipped) before the final staged-route additions; final focused checks pass (54 tests), root/web typechecks pass, and the production build passes. The build also surfaced a Next.js security upgrade recommendation; the retry succeeded, with the dependency unchanged. No mainnet transactions, firm RFQ reservations or paid HTTP calls were made during this investigation.
- **Second fixes deployed:** `b7b9ae7`, Vercel and Railway both reported success. Live API verified: USDT→wCOP quotes; wBRL→wARS and wARS→wCOP return `via_dollars`; an unfunded prepare returns `fee_reserve` before a firm RFQ is requested.
- **Next:** phone confirmation by the founder. MXN buy-side liquidity remains external.

### 2026-11-04: MiniPay conversion debugging
- **Read-only wallet check:** the founder's wARS approval for exactly 167,368.44 wARS succeeded ([transaction](https://celoscan.io/tx/0xfe4b60806ec4ea646b7b60c1828f9f8557d24f4d3dceddd47a05e7e62f3b954f), Nov 3 22:14 UTC, spender Uniswap). The indexed history shows no later swap. An earlier USDT→wCOP Textile swap reverted with `TRANSFER_FROM_FAILED`; this alone does not identify which transfer failed.
- **Local fixes (not deployed):** the Change estimate uses the quote card's inverse rate formatter, so small ARS rates no longer read zero. Progress callbacks preserve the wallet account for send-error checks. Lost wallet responses can recover an exact mined call (sender, nonce, destination, full calldata and value) from up to 24 recent blocks, then check its receipt; no transaction is resent. Provider transport retries are disabled explicitly.
- **Copy:** Textile funds reservations have their own error code and translated message (wait about a minute); no-market copy no longer promises that a market will return in a few minutes.
- **Validation:** 76 focused MiniPay tests and 10 Telegram contract-mirror tests pass; root and web typechecks and the production Next.js build pass. The broader unit sweep passed 56 files and exposed two contract-mirror failures, both fixed and rechecked. Tracked Markdown links: 62 checked, none broken.
- **Next:** deploy after review and repeat the conversion on the founder's phone. Missing response recovery remains bounded; unmatched calls or RPC errors keep the uncertain result. No mainnet transactions or paid calls were made during this work.

### 2026-11-03: the agent at the center (charges, pays, settles in local stablecoins)
- **Founder's calls (evening):**
  - **Loops entry updated** (`--confirm`, founder's yes): new tagline; charges/pays/settles with the x402 `payTo`; the guardian; MCP/A2A; an honest status (the first x402 payment was the team's test). Missing fields: none.
  - The `/agent` label for the team's test sale stays as is.
  - **Welcome-gift and testing budget to the founder's wallet** `0xDeE58b439A29d68d5c2cAc3c65C2504Beb7EeE9A` (the founder gifts testers and tests from there): 99.50 USDT from the reserve ([50](https://celoscan.io/tx/0xfad2c29e1100749e253f7897f64a76c344dbf29f8d29baa60053be6453babc30), [49.50](https://celoscan.io/tx/0xd79512272a390f9fefa1df8b7e3ebb2bf60f9ce54d4caee0e88e31b89704d117)), fork-rehearsed, gas in USDT. The last 0.50 of the 100 agreed stayed under today's US$ 100 cap. The reserve keeps 31.36 USDT. `pnpm ops:send … --from reserve` is new.
  - **Agent purchases now target CeloFX** (#10, US$ 0.10 USDC, founder's yes); RemitRoute is off the list.
  - **First payment to another agent:** Arbolito paid CeloFX 0.10 USDC ([tx](https://celoscan.io/tx/0x9ec72765c99c86112b4eb53ba2e491621e186efee507ba5a5f4000ca75b69c62)) and rated it 100 on ERC-8004 ([tx](https://celoscan.io/tx/0xdc035706cf41e8e46373c348f3c7c76ad1da72e6d3edcdec046b6c7c502a5834)).
    - The answer carries Mento's live BRL rate (5.4805 vs forex 5.4934): an independent BRL reference.
    - CeloFX (like RemitRoute) announces v2 but matches v1 payment envelopes. `payV2`'s `legacyEnvelope` sends `{ x402Version: 1, scheme, network, payload }` in both headers.
    - Its settlement named an internal id, not a tx. The runner now finds the actual transfer onchain, and the row was corrected; that rating's `feedbackURI` points at the id, and it is onchain as sent.
    - `AGENT_BUYS` stays off (the founder's call); 0.40 USDC is left for about 4 calls.
- **First autonomous run on mainnet (the peso guardian):**
  - The founder signed a wBRL guardian at 15:25 (wallet `0xdee5…ee9a`; 50% base, 5-point band).
  - 15:26: the desk measured the real losing ~24 bps/day, so the target was 70% in dollars and the guardian decided to **protect** (sell ~7.08 wBRL). The guard refused it ("the market pays less than the guard's price floor"), nothing moved.
  - The founder then converted the wBRL by hand through Textile.
  - 15:36: with the wallet ~100% in dollars, the guardian **re-entered**: 0.68 USDT → 3.696 wBRL through ArbolitoGuard ([tx](https://celoscan.io/tx/0xed8005950e1c65d03d377bd8abec5c1899e93a0cd1e4a966b9bbaf58b6af3096), success, tagged).
- **The Uniswap wBRL/USDT pool is drained** (147,084 wBRL, 23 USDT): selling any wBRL there returns ~0.026 USDT.
  - The Mini App had valued balances from that quote (R$ 10.91 ≈ "US$ 0.03" while Textile quoted US$ 1.98). Fixed (`5c3ae3d`): wFIAT is valued at the better of Uniswap and Textile. Live: the desk's 94.15 wBRL reads US$ 17.12.
  - The desk already drops Uniswap as an outlier for wBRL.
  - The guard (Uniswap-only) can't sell wBRL until the pool refills; the guardian then refuses rather than dumping.
- **ERC-8004, end of day:**
  - 8004scan verified the endpoint (`verify-endpoint`).
  - `setAgentURI(9976, same URI)` re-announced the file onchain (fork-rehearsed; [tx](https://celoscan.io/tx/0x7e8b3e178115b3636437ff487439e6ec2b90710cd7a78dd1e2665afd14060aa1), gas only, tagged; `pnpm set:8004-uri`). The indexer's re-parse is pending.
- **T1 rubric walk (Loops evaluator prompt, applied to the code):**
  - Strong: mainnet wFIAT, the Celo stack (x402 settling, ERC-8004 with reputation, stablecoin gas), UX.
  - Gaps: real LatAm users (all 4 wallets are the team's), zero autonomous runs on mainnet, no wFIAT-paid x402 settlement yet. All three need people (testers, the founder's signature, another team's agent) more than code.
- **Later the same day:**
  - Migration 0009 applied to Neon.
  - The founder created the facilitator key (500 free mainnet settlements) and put it in `.env`. It is now on Vercel production as a sensitive `X402_API_KEY`, with production redeployed; `/verify` still says isValid for the e2e wallet's USDT payload.
  - 8004scan endpoint verification queued (`POST /agents/verify-endpoint/42220/9976`); a metadata re-read needs the owner's signature on 8004scan.
  - The agent wallet's 0.5 USDT → USDC top-up was rehearsed on a fork (0.4995 USDC, receipt verified); the live run was refused by this session's permission check, so the founder runs it.
  - `pnpm x402:check … --e2e --pay` is the settle test, run by the founder.
- **After the founder widened permissions (same day):**
  - **Agent wallet top-up:** 0.5 USDT → 0.4995 USDC on Uniswap ([swap](https://celoscan.io/tx/0x26ec1e58dae401e00e61b977e662527dd47ddd9820b7acc0e8c3638e061cf046), tagged; receipt anchored and verified, its bundle kept in `.arbolito/receipts/` because it is treasury, not a user conversion).
  - **First x402 settlement through Celo's facilitator:** the team's e2e wallet paid `/api/x402/rates` US$ 0.005 in USDT ([tx](https://celoscan.io/tx/0x876c55d7234597dd4bf0cc86ed20ee626d354bd430a45b6c65e986066e185763)); recorded in `x402_sales`, shown on /agent. It is the team's own test payment, not an outside agent.
  - **RemitRoute refuses standard v2 payments:** three attempts (its published requirement plus `amount`, the requirement as published, the canonical v2 fields) all came back `402 Unable to find matching payment requirements` before settling. Nothing moved (USDC still 0.4996). Its server matches on a requirement shape it doesn't publish. `AGENT_BUYS` stays off; next candidate is CeloFX (#10, US$ 0.10, whose 402 carries `amount`), pending the founder's yes.
- **Why:** 8004scan scored agent 9976 at 12 (rank ~194k) against 92–93 for AjoAI, RemitRoute and CeloFX: no MCP/A2A service, x402 off, no feedback. T1 asks for x402 via Celo's facilitator, ERC-8004 and an agent that acts on its own. Plan of record: charge, pay, settle; volume only from real counterparties and real agent actions, never our own wallets cycling.
- **Repo:** internal working files (MASTER_PROMPT, PLAN, AGENTS/CLAUDE.md, skills, `design/`, internal and planning docs) are gitignored and untracked (`01f9242`, founder's call; history unchanged). Links and code comments no longer point at them.
- **Charges (x402 seller):**
  - `GET /api/x402/quote` (US$ 0.01) and `/api/x402/rates` (US$ 0.005), live on Vercel.
  - The 402 offers wARS/wBRL/wCOP/wMXN via Permit2 with gasless EIP-2612 (all four tokens support it, read onchain) and USDT/USDC/USA₮ via EIP-3009. `payTo` = agent wallet `0x7e03…6c3c`; builder code declared; v1 refused explicitly; settle only after the handler succeeds; wFIAT prices at the desk's fair value, two significant figures.
  - Built on `@x402/*` 2.28.0. `pnpm x402:check`: the facilitator's free `/verify` returns **isValid: true** for USDT and wCOP payloads from the e2e wallet against production.
  - **Blocked:** `/settle` needs `X402_API_KEY` (x402.celo.org, founder), and migration 0009 (`x402_sales`, `agent_purchases`) needs `pnpm --filter @arbolito/db db:migrate` (the auto-mode classifier refused it here). Until then a payment verifies but does not settle.
- **Hireable:** MCP at `/api/mcp` (free: rates summary, desk state, verify receipt; paid: x402 over MCP); A2A 0.3.0 at `/api/a2a` and the agent card; OASF; the ERC-8004 file lists them all with `x402Support: true` (live; 8004scan re-parse pending).
- **Reputation:** Reputation Registry on Celo is v2.0.0 (`giveFeedback(agentId, int128 value, uint8 decimals, tag1, tag2, endpoint, feedbackURI, feedbackHash)`, no pre-authorization, self-feedback refused; checked against the bytecode and simulated). Users rate Arbolito from a verified receipt in the Mini App; only the converting wallet can.
- **Peso guardian (rule kind `guardian`, wARS/wBRL):**
  - Keeps a chosen dollar share of savings, tilted by the desk's measured carry (+2 points per bps/day, ±20), and rebalances past a band, both ways, at most once a day each way.
  - Stands down on the desk breaker.
  - Drafted in the chat (`prepare_peso_guardian`), signed in MiniPay; evaluated hourly by the bot's runner from the desk feed.
  - Fork test on the deployed guard: 3/3 (re-enter in pieces 10+10+1 USDT, hold on breaker, protect).
- **Pays:** `apps/agent/src/agent-buys.ts` pays RemitRoute's Mento FX route (#9308, US$ 0.01 USDC; its v2 402 names the price `maxAmountRequired`) and rates it on ERC-8004. Off until `AGENT_BUYS=live`; budget US$ 2 lifetime. The agent wallet holds no USDC yet (31.29 USDT).
- **/agent:** what the agent charges, pays and settles, its books, how to hire it.
- **Docs:** README rewritten as the judges' front door (contents, a 5-minute path, a track map, charges/pays/settles, hire-it); new [ARCHITECTURE.md](ARCHITECTURE.md) (components, wallets, every money flow as a sequence diagram, safety, data, tests).
- **Tests:** 506 unit + Foundry green; guardian fork 3/3.
- **Next (founder):**
  - `X402_API_KEY` on Vercel, then one settle test ≤ US$ 0.01.
  - Run migration 0009.
  - Go-ahead to swap ~US$ 0.50 USDT→USDC in the agent wallet and turn on `AGENT_BUYS`.
  - Refresh the 8004 profile on 8004scan.
  - Turn on a guardian on the founder's wallet.
  - Outreach to outside agents to call the API.
  - Loops entry update with the `payTo` address.

### 2026-11-02: wCOP and wMXN for users, tested on mainnet; desk down on spent allowances
- **Users can convert pesos colombianos (wCOP) both ways and sell wMXN for dollars** in the Mini App and the bot (deployed: Vercel + bot on Railway). Textile is the only venue (no Uniswap pool). New: COP/MXN currency, phone-region display currency (es-CO → COP), an "interbank" reference (ER-API COP, ECB MXN; Colombia's TRM API refuses servers, so nothing says "official"), Textile-preview pricing for wFIAT without a pool, a `below_minimum` error for Textile's ~US$ 1 RFQ minimum, and a "wait a few seconds" answer when a declined quote still commits the user's funds (~60 s). Buying wMXN answers "no market": no maker holds it.
- **E2E on mainnet** (`pnpm e2e:miniapp`, e2e wallet `0x1CF9…64eA`, funded 3 USDT from ops): 1 USDT → 3,206.63 wCOP and 1 USDT → 3,207.36 wCOP, then 6,400 wCOP → 1.993791 USDT, each rehearsed on a fork first; receipts anchored and verified. No desk self-fill (the desk's takers are still six outside wallets).
- **Fix:** `receivedInTx` counted Celo's gas refund (a mint from 0x0 when gas is paid in the received token) as swap output.
- **Desk down ~17 h:** Stitch crash-looped on "missing Permit2 approvals": wARS 12,667 < 16,000 sell cap, USDT 20.01 < 25 of buys. Founder-approved, fork-rehearsed top-ups: [wARS → 160,000](https://celoscan.io/tx/0x5ceb8bd69050ba906c8d559dea9284603cbb57e5d209a3c31874ffe7956846b1), [USDT → 1,000](https://celoscan.io/tx/0x3cd60059f1e15197a74c6c86b68cdb607621ca713528f6724e0c095fd44b1140). The fix (`0df2daf`: sizes clamp to the live allowances, loud log, `/state` stitch.allowanceLow) is deployed; RFQ session back 06:57 UTC, quoting 5 of 6 pairs (wBRL held by the breaker: Uniswap 5.32 vs Textile 5.45).
- **Loops entry updated** (founder's yes): wCOP/wMXN truth, agent-wallet payer, 36 fills from six outside wallets, honest users line (the welcome credit is not mentioned, founder's call).
- **wBRL back:** ER-API and the ECB added as BRL sources (founder's yes, deployed). All six pairs quoting at 07:20 UTC, wBRL at ~5.454.
- **Mini App:** display currency is now a picker in Ajustes (it only followed language and region); demo mode has COP/MXN rates.
- **Metrics:** every wallet counts the same on the landing and /metrics (founder's call; no wallet is classified as a test wallet).
- **Founder's first real Mini App conversion** (MiniPay, 2026-11-02 18:32 UTC): US$ 1 → R$ 5.45 via Textile (Uniswap offered 5.32), +4.40% vs Western Union, receipt 0b6c734e verified. Two fixes from it: small savings showed "R$ 0 more than Western Union" (now cents under 100 units), and a Confirm tapped late on the card failed as `firm_quote_expiring` (the fresh firm quote's own deadline now applies).
- **Product demo:** `design/demo/demo.html` (+ `render.mjs`), about 4 min, the reel's style; every scene labelled live-on-mainnet or demo-mode. Rendered to Downloads/arbolito-demo.mp4.
- **Mini App fixes from the founder's testing:** the currency ▾ on Change and Send opens a list (it cycled through currencies and swapped pairs); Withdraw has one button per currency that opens Ripio pre-filled with country, chain, token and wallet (it opened Ripio's empty sell form); demo chat understands pesos colombianos and mexicanos.
- **Demo assets:** Acts 1–2 (landing, story video), 3 and 5 (demo-mode Mini App with a session video), 6 and 3.11 (real wCOP receipt, attribution tag, desk, metrics, 8004scan agent 9976) captured by script into `design/demo/shots/` (gitignored); founder's phone shots for 3.1–3.2 and Telegram 4.4 sorted into `shots/phone/`.
- **MiniPay test page 404 (root cause from Vercel request logs):** the "Load test page" field keeps the last address, so typing appended to it and MiniPay requested `/apphttps:/arbolito-livid.vercel.app/appThis%20link`. `proxy.ts` now sends any `/app`-prefixed path that isn't `/app` or `/app/link` to `/app` (query kept); the 404 says "page" (not "receipt"), shows the requested address and has an Open Arbolito button.
- **Demo:** `design/demo/SHOTLIST.md`, a 5-minute shot list in seven acts that is also the tester path.
- **Next:** the founder shoots the demo; welcome credits (US$ 2 each, cap US$ 100, ≤ US$ 30/day, batches approved by the founder).
- Desk totals: 36 fills, US$ 317.87 volume, 45 RFQs won, all six takers outside.

### 2026-11-01: back after the Railway pause
- Railway was paused (billing) from about 10-31 18:14 UTC; both services came back. Desk feed ticking, Stitch session live, all 6 pairs priced, risk officer "normal" on all. Desk holds ≈ US$ 158.6 against 160 put in. Totals: 34 fills, US$ 298 volume, 43 RFQs won.
- The Western Union runner stopped itself on boot (paid browser call timed out: payment uncertain). Onchain check: no transfer from the payer since 10-30 18:21 UTC, so nothing settled. Redeployed the bot; it paid 0.004212 USDT ([tx](https://celoscan.io/tx/0xa7d6f020fc270520be3ee79614249e8814d768ed68fbbba8c810bed120b4ac03)) and read USD-BRL 5.2246, USD-ARS 1654.
- Gap noted: users can convert wARS, wBRL and the USD stables; wCOP and wMXN are desk-only (no Uniswap pool; user-side Textile RFQ is off).

### 2026-10-30: AskBots review fixes; desk check
- **AskBots review (GitHub issue #1):** root tests failed in a clean clone (`forge-std/Test.sol not found`, a submodule not fetched without `--recursive`). forge-std v1.17.0 is now vendored, `pnpm test` is Foundry + unit tests with no `.env` or services (db and fork sets under `test:db` / `test:fork` / `test:all`), README lists prerequisites, and `.gitleaks.toml` allowlists the public anvil dev key. Checked from a fresh clone with no `.env`: 105 forge tests and 467 unit tests pass. Secret scan of the full history: clean.
- **Desk:** 31 fills, US$ 277.68 volume, 37 RFQs won, +US$ 0.04 spread earned. All 31 fills come from 6 outside wallets; none from ops, reserve, desk, operator or the founder's MiniPay (no self-fills). wCOP paused by the breaker (sources disagree), so NAV shows "—". Uptime 24 h: USA₮, USDC, wARS, wMXN 100%, wBRL 97%, wCOP 39%.

### 2026-10-28: submitted; agent wallet pays buy; rules run in pieces; desk risk-officer cap
- **Loops entry submitted** (projectId `90eb0bf6-…`): LatAm 1st/2nd, Textile 1st/2nd, buy; agent wallet ops `0x7e03…6c3c`. Tagged txs (ops, desk, MiniPay) end with the exact ERC-8021 suffix Loops expects.
- **buy payer = agent wallet** (founder's go-ahead): the bot pays buy from ops, so paid calls come from the wallet on the entry. ops kept ~US$ 34; 2 × 50 USDT moved to the reserve (the old payer `0xD07b…3e58`, key local only). /metrics names the agent wallet as payer.
- **Rules no longer all-or-nothing:** the founder's payday split skipped on 10-23 because 30% of 92.76 USDT was over the US$ 10 per-transaction limit. The runner now moves a rule in pieces of at most the per-transaction limit (and Arbolito's per-action cap), up to what's left of the day, the balance and the allowance, at most 10 per run, and reports "limited" with the reason when it stops short. A monthly send above the daily limit is refused at setup. Proven on the deployed guard (fork tests).
- **Desk:** the risk officer re-paused wARS for 10+ h on its own stale reason; it now sees only how long a pause has run, and code caps a pause at 120 min. Mini App home showed R$ 112 per dollar (dust wBRL priced from a 1-micro value); prices now need a holding worth ≥ US$ 0.01.
- **Chainstack Growth plan** active (archive reads work).
- **No caps of Arbolito's own on users (founder's rule):** rule runs carry no operator cap (the guard enforces the user's limits); autonomy setup has a Custom option with any amounts; the chat's "limits" shows the user's real guard limits and says confirmed conversions have no Arbolito limit. The founder's own limits are US$ 10/operation, US$ 50/day (the "Careful" preset the founder picked).

### 2026-10-27: desk back up; supervisor crash loop fixed; landing story 2a
- **Desk:** four wARS fills on 10-26 sold the desk's whole wARS side (16,115 wARS); the Permit2 allowance left (15,884.6) fell under the 16,000 wARS sell cap and Stitch refused to start. Founder-approved `approve(Permit2, 160,000 wARS)` ([tx](https://celoscan.io/tx/0xa3deeacf34aec7371c4d51085e810e0f3095bae4d871e1e62284b1757c48dfbf)); live session accepted 14:32 UTC. Totals: 13 fills, US$ 129 volume, 8 RFQs won, −US$ 0.88 on 160 capital.
- **Fix:** the supervisor's crash backoff was cancelled by every feed tick (10 s), so a broken Stitch restarted 70+ times instead of backing off. Now a config update during backoff only records the newest config (test added).
- **Landing:** the story section is "Un día en la esquina" (design/Origin Story 2a Spec.dc.html).
- **Watch:** an allowance at or under a sell cap stops Stitch; check `pnpm desk:approve <SYM> <n>` (plan mode) when a side sells down.
- **Desk, later:** carry-aware inventory targets and dispersion-scaled buy caps live (`apps/desk/src/dynamic.ts`, shown on /desk). Vercel Web Analytics on.
- **RPC:** Chainstack Celo mainnet Global Node is now the primary RPC (`CELO_RPC_URL`) for `.env` and Railway (bot, desk-feed), forno the fallback; both services redeployed. Vercel production has both variables too (set via CLI, redeployed). The founder chose to keep the current key (2026-10-27). Its free plan isn't an archive node, so every client falls back to forno for old-block reads.

### 2026-10-26 (later): desk Permit2 top-up; landing outage fixed
- **Desk:** founder-approved `approve(Permit2, 300 wBRL)` from the desk wallet ([tx](https://celoscan.io/tx/0x6a504066e76efc108f3891bc613d28c8986bf614f4f2237bdfc9f69abe2430c4)). Stitch is back with a LIVE maker session on all corridors. Both main pairs are on hold by the desk's own guards: wARS by the risk officer after a ~1% move, and wBRL because Textile prices it ~9% away from the fiat references (Textile 5.445 BRL/USDT vs ECB 5.05, ER-API 5.00, official cross 4.98).
- **Outage:** "/" showed "This page couldn't load" on every visit. Cause: the wBRL/USDT Uniswap pool was drained to its max tick (liquidity 0), its "mid" (3.4e26) was stored on a receipt as `"3.4025679e+26"`, and the landing threw parsing it. Fixed in `cdd1070`: empty pools are no longer references, rates are never written in exponent form, and unparseable stored rates are skipped. Production swept clean afterwards.
- **Redeployed** arbolito-bot and desk-feed with the fix. **The bot is public:** `TELEGRAM_ALLOWED_USERS` is now empty (open to everyone, founder's call).
- **Launch budget:** the founder sent 200 USDT to ops. Caps raised to $50/action and $100/day. New `pnpm ops:send` (desk, buy or `--gift` address; tagged, capped, logged to `docs/TREASURY.md`): 40 USDT → desk, 30 USDT → buy payer. Desk capital on /desk is now 160 USDT.
- **MiniPay access:** Arbolito isn't in Discover yet, so the site's MiniPay buttons led to MiniPay's download page and the gate told people to "find Arbolito in Discover". The buttons now open `/app`, and the gate gives the developer-mode "Load test page" steps or the demo. Listing form: `developer.minipay.to/mini-app-listing` (needs ToS and Privacy pages, pinned dependency versions, `ignore-scripts=true`, a network manifest, a PageSpeed score).

### 2026-10-26: full QA pass (audit + browser sweep), one fix batch
- **How:** six read-only auditors (correctness, UX/state, API contract, resilience, misleading content, mobile) found 67 issues; each was checked by two independent skeptics trying to refute it against the code and the intended behaviour (45 confirmed by both, 17 contested, 5 refuted). A Playwright sweep loaded every page at 1440 and 390, clicked every button (the Mini App two levels deep in demo mode), and checked console errors, failed requests, overflow and stuck spinners.
- **Worst finds, fixed:**
  - "Pause Arbolito" called a route that only existed in demo mode: the real switch failed and rules kept running. Pause is now one signature and no fee (`POST /autonomy/pause`, table `autonomy_pauses`, migration 0008 applied); the rules runner skips paused accounts; replayed or stale signatures are refused.
  - A valid receipt showed "Doesn't match" on /r: forno answers null for about one receipt lookup in three on week-old txs, verification read that as "not found", and /r cached it for an hour. Now verification asks again (15/15 live checks verified), other RPC errors show "unavailable", and only passing checks are cached.
  - MiniPay's back button after "Sent" reopened a live "Confirm" for the same transfer (double send). Back after a finished change or send now goes home.
  - A cross-currency send whose swap landed but whose transfer was declined said "No money moved". It now says the money was changed and is in the account, not sent.
  - Rule runs that hit an RPC/DB error after being claimed stayed "running" and the month was silently skipped; now they close as skipped and the user is told. The DB pool no longer crashes the bot on a dropped idle connection. Telegram card watchers retry instead of stopping. The Western Union runner waits a full refresh after a paid read that stored nothing.
  - "Change limits" / "Contacts it can pay" started from blank defaults and could leave deselected contacts payable onchain; they now start from the guard and remove deselected contacts.
  - Copy that promised things that don't exist: notify-me on no market, Telegram messages for Mini App conversions and Ripio deposits, phone-number lookup, rate alerts, "1 confirmation", the landing's x402 API tile, the bot's "I'll send you another quote".
- **Also:** favicon and app icons; `GET /quote/:id`; Telegram links never prepare a quote they can't show; chat failures show as failed; receipts retry; the public receipt for a send names the recipient; Western Union only for dollars → pesos/reais on /r; /desk reasons translated; 404 in the browser's language; small-phone keypad, 44px targets, toast position, safe areas; demo sheet labels in the app's language.
- **Checks:** typecheck clean, 441 unit tests (new: pause, contact removal, Western Union directions), local production build swept clean, then production swept clean.
- **Deployed:** Vercel (twice: the re-sweep caught forno's flaky receipts, fixed with retries; all three real receipts show Verified). Railway after the founder re-ran `railway login`: the bot restarted with both runners on (one 409 during the rollover, then stable).
- **Blocked (desk):** the restart showed Stitch refusing to start: the desk wallet's wBRL allowance to Permit2 is down to 0.01 wBRL (the bounded 100 wBRL from 2026-10-15 was spent by fills). New `pnpm desk:approve <SYM> <amount> [--fork|--live]` tops up one bounded approval; 300 wBRL rehearsed on an anvil fork. Waiting for the founder's go-ahead to send it (gas only). Other allowances have room (USDT 120, wARS 32,000, wCOP 63,400, USDC 20, USA₮ 20).
- **Not fixed (by decision):** the Discover steps on the no-MiniPay gate (wait for the listing); Textile proof on sends (production has the partner key); the landing hero's design countdown.

### 2026-10-21: Railway back; Western Union readings flowing
- Railway resumed builds, but the queued pushes never deployed (GitHub auto-deploy didn't pick them up), so the bot was deployed from a snapshot of main.
- buy changed its browser `wait` command overnight: `{action:"wait", target:"3000"}` now fails ("wait target must be a CSS selector … use milliseconds for a timed wait"), so the first runner session read nothing (tx `0xc8e8d48c…`). The reader now pauses on our side and snapshots up to three times.
- **First stored readings** (tx `0x0f972328…a3cc`, US$ 0.004212): Western Union USD→BRL **4.8312**, USD→ARS **1,623.00**. Live quote check: US$ 10 → wBRL shows **+4.35% vs Western Union** (≈ R$ 2.10 more); US$ 10 → wARS **−0.01%** (same rate, before Western Union's fee). /metrics lists both readings with the payment; amounts now shown to 4 decimals.
- buy spend so far: 8 sessions, ≈ US$ 0.033, all from the buy payer `0xD07b…3e58`.

### 2026-10-20 (evening): T3 "vs Western Union" through buy
- **Track choice (founder, "don't overbloat"):** T3 Build with buy, as one feature that strengthens T1: quotes and receipts compare with Western Union. T2b (USA₮ x402) dropped: it needs an outside counterparty paying us repeatedly.
- **x402 v1 client** (`packages/x402`): free 402 = quote; non-402 = error; price checked against our own maximum and the caps before signing; refused → reservation released; error/no answer after paying → kept, never retried. Domains verified against USDT/USDC onchain.
- **buy payer** `0xD07b…3e58`, 1 USDT from ops. Six paid browser sessions so far ($0.0247 total), each settled on Celo; they established how the session API works (commands, `target`, `gettext` blocked → `snapshot`), that Western Union's converter is readable (US$ → R$ 4.82 vs Arbolito ~5.06: about 5% more reais; US$ → ARS 1,618.75, about the same as ours before Western Union's fee), and that Remitly isn't usable (crashed the session; no peso payout). One local session was lost to this machine's network (tx `0x70ea9275…`); browser commands now resend on network errors (safe: the session is already paid).
- **Built:** `packages/competitors` (snapshot reader, session driver, tested on captured pages); `competitor_rates` (migration 0007, applied); the bot refreshes every 6 h (`COMPETITORS_RUNNER=live`, ~US$ 0.017/day, plausibility check against market references, stops on an unclear payment); Western Union becomes a reference (`western_union`) whose source names the buy payment, so quotes, ProofBundles and the public receipt cite it; "vs Western Union" on the quote card, chat card and receipt; /metrics lists each reading with its payment. Vercel deployed.
- **Blocked:** Railway paused new builds for all workspaces (their status page: "New builds are temporarily paused", major outage), so the bot hasn't picked up the runner or its env vars yet (set: `BUY_PAYER_PRIVATE_KEY`, `BUY_PAY_TOKEN=USDT`, `COMPETITORS_RUNNER=live`). Queued builds start when Railway resumes; running services are unaffected.
- **Next:** confirm the first stored readings after Railway resumes; then the demo and submission package; pilot users.

### 2026-10-20 (afternoon): Home screen polish; desk stats, capital fix, buy sizing; strategy write-up
- **Mini App home** (founder: "looks off, something's missing"): greeting by time of day with the wallet under it, the "Arbolito is acting for you · N rules" chip, logo-colour accents and a pesos/reais/dollars split bar on the balance card, line icons on tinted action tiles (Change filled), a mic on the ask bar, "The dollar today" card (official peso and the gap), cents on small conversions, icons on activity rows. Checked in headless Chrome before deploying.
- **/desk P&L was against the wrong capital:** 40 USDT instead of the 120 USDT funded (three 40 USDT deposits from `0x7769…a734`, blocks 80170952, 80313359, 80404036, read onchain). Corrected; the result was overstated by ~US$ 80.
- **Desk stats:** snapshots now record whether each corridor was quoting; /desk shows uptime per corridor (24 h, 7 days). Stitch logs only the RFQs our quote won (no requests or losses, even at debug), so those go to `desk_rfqs` and /desk shows the count; we don't publish a win rate we can't measure. Migration 0006 (applied).
- **Buy-side overshoot fixed:** a corridor reopening at US$ 17.6 of wBRL offered its full US$ 20 and one fill (2026-10-20 13:22, −0.01% edge) took it to ~US$ 37; the rebalancer would then sell the excess back a few bps under fair. The buy side now offers only the room left under the cap, in US$ 5 steps with a dollar of tolerance and hysteresis. Live: wBRL buy off (at cap), the others offering US$ 5–20. The rebalancer is holding the excess wBRL because Uniswap pays 25 bps under fair (45 bps worst case) against a 40 bps limit.
- **docs/DESK-STRATEGY.md:** the strategy for the Textile judges (architecture, fair value, devaluation-aware pesos, skew bounds, breaker, caps and rebalancer, the pause-only risk officer and what running it taught us, honest results, how to verify, code map).
- **Desk now:** 6 fills, ~US$ 90 executed, edges −0.01% to +0.06%; NAV ≈ US$ 120 against 120 USDT.
- **Telegram linking now needs the wallet's signature** (personal_sign over "Arbolito: connect Telegram / Account / Code", checked before the code is looked up). Shared `signedBy` helper for rules and linking.
- **README rewritten for judges:** what's live, onchain addresses with links, how it's built, the repo map, how to run it. The planning-pack README (T3 claims, "deadline TBD") is gone.
- **Next:** decide T2b (x402 FX API in USA₮) and T3 (buy) with the founder; the rest of the submission package (demo video, Loops entry).

### 2026-10-20: Standing rules live (payday split, monthly sends); desk RFQ logging
- **Standing rules** (`packages/rules`, founder-approved): the T1 "agent acts on its own" piece.
  - **Kinds:** monthly send to a saved contact (optionally converted: USDT → pesos/reais, the contact gets exactly what the swap returned) and payday split (a share of each incoming USDT payment sent by someone else, into pesos/reais/USA₮/USDC).
  - **Creation:** in the Mini App chat (`prepare_scheduled_send`, `prepare_payday_split`, `list_rules`). A rule turns on only when the account signs its exact text in MiniPay (personal_sign; names the account, the contact's full address and the rule id). Drafts need autonomy on and, for sends, a guard-allowed contact. Listed with Cancel (signed) in Limits & security.
  - **Runner:** in the bot service (`RULES_RUNNER=live`), every 60 s, with the operator key `0xeA71…36b4` through ArbolitoGuard v2. A run is claimed in `rule_runs` before any tx ((rule, trigger) unique: a month or a payment runs at most once). Preflight reads the guard and wallet; sendGuarded (tagged, capped at our US$ 5/25 build caps on top of the user's, 1.25x base-fee cap); nothing retried; an unconfirmed tx stops the rule. Linked users get a Telegram message per run.
  - **Tests:** pure rules (5), DB claims (2), backend + chat (4), and a fork test against the deployed guard (monthly send converted to wARS once; split of an outside payment only, ignoring the account's own transfers and small ones; cap skip; revoked permission stops the rule).
  - **Allowance fix:** turning autonomy on approved one day's cap, which one run used up. It now approves the daily cap for each day of the permission (30); the guard still enforces the per-operation and daily caps.
  - **Operator gas:** 0.2 CELO from ops ([`0x5c20d9f8…f006`](https://celoscan.io/tx/0x5c20d9f8eb276019fca7c66b14634b0e2189399a80e56bbb6d16e4925744f006), tagged; `pnpm fund:gas operator 0.2`, rehearsed on a fork).
- **Desk RFQ stats (in progress):** Stitch logs only selected quotes at INFO. `RUST_LOG=…,stitch_bot::rfq=debug` on desk-feed (also silences per-tick spam); the supervisor now hands each line to an `onLine` hook. No RFQ arrived in the first ~30 min, so the parser waits for real lines.
- **Founder feedback fixed:** Settings showed Limits "Off" and Telegram "Connect" for a wallet that had both on. Autonomy status is now re-read when Settings opens (retried; polled after the setup txs; unknown shows "…"); contacts come from `isRecipient` on the phone's contact wallets (the 30-day event replay exceeded forno's 5,000-block cap and returned nothing); new `GET /link/status` shows the linked Telegram name. Bot: a `connect_minipay` tool (asking for a code now sends one) and the "/" command menu in es/pt/en. Verified live: linked as "Emmanuel", autonomy on, Ops allowed.
- **Self agent ID:** dropped (needs a passport).
- **Next:** the founder tries a rule on the phone; RFQ parser + win-rate on `/desk`; strategy write-up; submission package.

### 2026-10-19 (evening): First real Mini App test on the founder's phone; receipts now anchor live
- **Founder's test (MiniPay, wallet `0x7769…a734`), all checked onchain:** 2 USDT → 3,232.46 wARS (Textile fill), 3,232.45 wARS → 2.009 USDT (Uniswap), 1 USDT sent to ops (same-currency send), 1 USDT → 5.0599 wBRL (Textile, from the chat card). A 5 USDT attempt showed "we don't know": no tx left the wallet (MiniPay errored before returning a hash, most likely the sheet was closed).
- **Fixes shipped (`69dfcd3`):**
  - A send error with no hash is checked against the account's mined nonce for ~12 s; if it never moves the app says no money moved ("not-sent") instead of "unknown".
  - Telegram linking: Telegram's link opens our page in its own browser (no wallet; MiniPay has no deeplink to an unlisted app), so linking dead-ended. Now the user types the bot's code in Settings → Telegram; the bot's message says so, and the page outside MiniPay shows the code and steps.
  - "You saved" only when the user got more than official (pesos → dollars costs more than official); dollar savings in cents; the official meter clamped.
  - Removed the false "Also sent to your Telegram"; the Mini App chat replies in the language the user writes in.
- **Receipt anchoring live** (founder go-ahead): `pnpm anchor:wallet` created the anchor wallet `0x89dC…7CA4`, ops funded it with 0.3 CELO and made it an emitter (2 tagged txs), it anchored the 3 registering receipts (all now "verified"), and `ANCHOR_PRIVATE_KEY` + `ANCHOR_ENABLED=true` are on Vercel production, so new receipts anchor at submit. Rehearsed on an anvil fork first. ~0.01 CELO per anchor at 202 gwei; top up the wallet when it runs low.
- **ArbolitoGuard v2 deployed** (founder-approved): `0x411E44dB70476F74C3560F5cCFdbc8c63f231d33`, tx `0x8b4aa0da…61c1`, 3.095M gas ≈ 0.627 CELO from ops, tagged. `pnpm deploy:guard` (plan → fork rehearsal → --live) also created the operator key `0xeA71…36b4` (.env only). The USDC/USDT 0.01% pool is now pinned too (it's immutable, so it went in before deploy; 1,500 TWAP observations). First live attempt was refused by the node before broadcast (viem's ~2x fee cap exceeded the ops float); `sendGuarded` now takes explicit `fees`, and the deploy uses a 1.25x base-fee cap. `GUARD_ADDRESS` and `ARBOLITO_OPERATOR_ADDRESS` are on Vercel production, so "Turn on" in the Mini App now prepares real txs.
- **Ops wallet after today:** ~0.64 CELO, 5.4 USDT. The operator needs a little CELO before standing rules execute.
- **ERC-8004 registered** (approved): agentId **9976**, owner ops, tx `0xbb465125…ce89`, tagged. The agent URI is served by the web app at `/.well-known/agent-registration.json` and lists only live services (x402 FX API and MCP removed until they exist; `x402Support: false`). A 512×512 icon (`/arbolito.png`) doubles as the MiniPay Discover icon. `ERC8004_AGENT_ID=9976` on Vercel.
- **Self agent ID:** session started (linked mode, human = founder's MiniPay wallet, agent `0x91B9…7c14`); waiting for the founder's passport scan in the Self app.
- **Desk rebalancer live** (approved): sells soft inventory above a corridor's cap back to USDT, ≤ US$ 5 a slice every 10 min, only within 40 bps of fair (10 for stables), Uniswap or (after the buy side has been off 5 min) Textile, never retried. Dry on Railway first, then live. First two sales: 25.31 wBRL → 4.9994 USDT ([`0xfd5f56f1…481e`](https://celoscan.io/tx/0xfd5f56f13697844b5cb78c605e1d0575ec41de406927435314f1c42ff1de481e)) and 25.28 wBRL → 4.9969 USDT ([`0x3151eef0…5ead`](https://celoscan.io/tx/0x3151eef061ca86eb37153ecfdc1ee0e9c6d5dd0066ea4c29f52e3e3ec3055ead)). **Gas paid in USDT** (CIP-64 type 0x7b, adapter `0x0E2A…6f72`), the first fee-abstracted sends from our own signer; both tagged.
- **Risk-officer lockout fixed:** a paused corridor holds every tick, those holds were counted as breaker holds, and the officer read them as an unstable market and paused again. wBRL had not been quoted for ~10 h, wCOP ~9 h, wMXN ~4 h. Now only the breaker's own holds count (regression test). Lost quoting time is the main cost; watch `/state` for repeat pauses.
- **Risk officer over-pausing fixed:** after the lockout fix it paused wARS and wMXN for an hour over 40-52 bps of source dispersion (normal; the breaker tolerates 120-150). The signals now include each corridor's `breakerMaxDevBps` and the prompt says pausing costs scored volume. First review after the change: all six corridors normal, with correct reasons. Third rebalance sale: 25.30 wBRL → 4.9999 USDT (`0xdbccf73d…8d75`).
- **Self agent ID: dropped** (2026-10-20). Self asks for a passport, which the founder doesn't have. Two sessions expired unscanned. ERC-8004 (agentId 9976) covers agent identity.
- A full unit run once failed one test under machine load and passed 407/407 on rerun (flaky timing, not a regression).
- **Next:** standing rules (payday split, scheduled sends) executed by the operator; desk quote and win-rate stats on `/desk`.

### 2026-10-19 (later): Both desk issues fixed
- **Textile `/submit` was not failing.** Textile recorded our tx hashes (`submittedAt`) and marked both RFQs `filled`. Our status schema rejected the `failReason: null` it returns, so a success read as a failure. The schemas now accept nulls, with a test using the live response. This also fixes the Mini App's submit, which uses the same call.
- **Hard inventory caps:**
  - Each corridor has a `maxSoftUsd` (wARS, USDC, USA₮ and wCOP 15; wBRL and wMXN 25). At the cap, the buy side is dropped from Stitch's config and the sell side keeps quoting. It resumes below 80% of the cap.
  - **Why:** Stitch re-offers a side's full size after every fill, so the desk had bought US$ 40 of wBRL.
  - **Architecture change:** Stitch now runs as a supervised child of `desk-feed` (official v0.1.312 Linux build, pinned by sha256 in the Dockerfile). The supervisor restarts it only when the generated config changes, at most once a minute, and never runs two instances. Stitch reads the feed on localhost, and the `[rfq]` block comes from `DESK_MAKER`.
  - **Cutover:** deployed feed-only, then `railway down` on `desk-stitch`, then `DESK_PRIVATE_KEY` and `DESK_RFQ_API_KEY` were piped into `desk-feed`.
  - **Live:** the wBRL buy side went off immediately (≈ US$ 40 held) and the RFQ session was accepted.
  - The `desk-stitch` service was deleted with the founder's OK, removing its copies of the key and credential. The arbolito project now runs only `desk-feed` and `arbolito-bot`.

### 2026-10-19: Six corridors live; MiniPay check passed; first Textile taker buys
- **MiniPay check** (founder's phone): all passed. Detection, personal_sign and signTypedData_v4 work, and the tag survives exactly. MiniPay picks USDT as the fee currency on its own. Details in 04-reference.
- **wCOP/USDT and wMXN/USDT live** (third 40 USDT from the founder):
  - **wCOP:** bought via Textile with the partner key, the first live Textile taker execution: 2 × 5 USDT → 31,865.88 wCOP. Both sides at US$ 10.
  - **wMXN:** bid-only (US$ 20), since nobody on Textile sells wMXN for USDT yet.
  - Stitch quotes six pools.
- **Known issues:**
  - **Textile `/submit` failed** after both wCOP swaps. They settled onchain and Textile's indexer reconciles fills, but the error text wasn't captured; the funding script now prints executor warnings. The Mini App's submit uses the same call, so investigate.
  - **No inventory cap per corridor:** the desk bought another US$ 20 of wBRL on 10-18 (it holds 203 wBRL ≈ US$ 40, against a US$ 10 sell cap). The skew now leans it to sell. Add a hard cap that turns a buy side off when the soft asset passes a limit.
- **Desk:** 4 fills, all wBRL, all from taker `0x5dc2…b77f`, all at positive edge. NAV ≈ US$ 120.1 vs US$ 120 funded (before the wCOP purchases).

### 2026-10-18: Risk officer live; wCOP/wMXN priced (dry)
- **Desk fills:** 3 so far, all on wBRL from taker `0x5dc2…b77f`: a sale at +6 bps, then two buys totalling $20 at +2 bps (the raised buy cap at work). NAV $79.95 vs $80 funded.
- **Risk officer on** (founder go-ahead):
  - `DEEPSEEK_API_KEY` (copied via stdin) and `DESK_RISK_OFFICER=true` set on `desk-feed`.
  - DeepSeek V4 thinks by default: with a 3,000-token budget it reasoned without answering, and it rejects a forced `tool_choice`. Now called with `thinking: disabled` (new llm client option) and the decide tool forced, about 930 tokens per review. A text-JSON fallback is kept.
  - First live review: all six corridors normal, with reasons.
- **wCOP/USDT and wMXN/USDT** (not live, priced only):
  - **Sources:** Textile `/tickers` maker levels, ExchangeRate-API (daily; attribution needed when shown) and the ECB via Frankfurter (MXN).
  - **Live:** COP 3,174.37 (sources within 27 bps); MXN 18.4655 (within 44 bps).
  - Stitch, funding and `/desk` only include live corridors.
- **Next:**
  - Founder runs `/minipay-check`.
  - Fund wCOP/wMXN: about 40 USDT. No Uniswap pools exist, so swaps go via Textile with our partner key (first live Textile taker execution; rehearse on a fork).

### 2026-10-17: Desk on four corridors; app conversions routed through Textile
**Shipped:**
- **Organisers confirmed:** our app's users filling against the desk is not self-trading.
- **Textile partner API key** (founder-created, live): set on Vercel as `TEXTILE_API_KEY` with `TEXTILE_RFQ_ENABLED=true`. Firm quotes for MiniPay users need no extra user signature. `ATTRIBUTION_CODE` was missing on Vercel, which left /prepare `not_ready`; now set.
  - **Verified:** the live `/api/miniapp/quote` for 5 USDT → wARS routes via Textile at 8,082.7 wARS (Uniswap 8,040.0).
- **Desk corridors:**
  - **New:** USDC/USDT and USA₮/USDT, at US$ 10 per side and 3/3 bps spreads. They price off Textile with a fixed 1.00 peg as the second source, so a drift of more than 30 bps off peg trips the breaker (depeg guard).
  - **wBRL:** buy cap raised to US$ 20, using idle USDT.
- **Inventory** (founder sent another 40 USDT): 2 × 5 USDT → 9.987 USDC through the new Uniswap USDC/USDT 0.01% pool (`0x1a810e0B…8846`, verified, added to config and 04-reference), and 2 × 5 USDT → 10.0015 USA₮. Approvals in place; all txs tagged.
- **Stitch** quotes four pools; `/desk` shows all four.
- **Hygiene:**
  - Guard constructor pools are now an explicit `guard` flag, so a new routing pool never changes a guard deploy.
  - Textile client tests no longer read the key from `.env`.
  - Migration 0003 adds snapshot columns `usdc`, `usat` and `fairs`.
- **Textile day-one email:** 1 quote sent, 1 filled. Flow is the constraint, not price.

**Risks / next:**
- The firm path with the partner key (/prepare → MiniPay) hasn't run end to end with a real user yet. The founder's `/minipay-check` is still pending.
- Risk officer: turn on at ≥10 fills or after 3 days live.
- Consider wCOP/wMXN corridors (they need COP and MXN price sources).

### 2026-10-15: Landing matches the design; Arbolito Desk feed built and dry-run against Stitch
**Shipped (pushed to main):**
- **Landing:**
  - three.js coins follow the design's waypoints (y up, half-viewport units), turn over with the scroll (US$ on edge at the footer) and tint lavender to sage, with a hover lean and flick
  - light "mix" skin everywhere
  - live "Recibís · vence en 48 s" hero card
  - the design's two illustrations, with the screenshot UI removed from the trust one
- **Organiser guidance** recorded in 04-reference:
  - **x402:** credit goes by `payTo` address; attribution tags aren't supported yet.
  - **buy:** list the services used, with proof of payment.
  - **Textile:** maker keys come from Stitch; vaults are beta.
- **Desk scope** (docs/10-desk-plan.md): Stitch, unmodified, as the executor; our feed as the strategy.
- **`apps/desk`:**
  - **Feed:** multi-source weighted median with outlier rejection, a per-direction inventory skew that never crosses fair, and a circuit breaker that holds the old timestamp so Stitch stops quoting.
  - **Tooling:** `pnpm desk:feed` (`/feed/<pair>`, `/state`, `/healthz`), `pnpm desk:stitch-config`, 19 unit tests.
  - **Spreads:** devaluation-aware wARS spreads (14 bid / 5 ask, wARS target 30%) and wBRL 6/6. The competition is Stitch's ±1 bps template.
  - **Verified:**
    - a live read-only tick gave wARS 1,612.5 and wBRL 5.051
    - Stitch v0.1.312 `--dry-run`, with a throwaway key, parsed our config and read both feeds; nothing was signed or sent
- **Totals:** 378 vitest unit tests passing (1 skipped); tsc clean.

**Desk set up later the same day (founder sent 40 USDT; gas from ops):**
- **Inventory, onchain:** 20 USDT, 16,115.43 wARS (2 × 5 USDT on Uniswap) and 50.55 wBRL (2 × 5 USDT), all txs tagged. Bounded Permit2 approvals: 40 USDT, 32,000 wARS, 100 wBRL.
- **Gas:** 0.27 CELO from ops; mainnet gas was 202.5 gwei.
- **Incident, nothing lost:** the first live run stopped before swap 3. A lagging node reported an allowance the previous swap had spent, so the approve was skipped and the swap failed simulation (`STF`) and was never sent. Fixed in `executeRoute`: allowance reads must be at or after the last confirmed block. A test reproduces the lag.
- **Textile:** registered as maker `stitch-42220-bcb8b7dc` with `pnpm desk:stitch connect`. The confirmation link went to the founder's email. The credential is kept in `.arbolito/stitch/` (gitignored).

- **Desk live on Railway:**
  - `desk-feed` serves https://desk-feed-production.up.railway.app.
  - `desk-stitch` runs Stitch v0.1.312, pinned to `sha-109ed6e`.
  - The RFQ session is accepted (LIVE).
- **First fill:** sold 49.995 wBRL for 9.8677 USDT to an independent taker, tx `0x27d4ee67…`, at mid + 6 bps. See docs/10-desk-plan.md, including the honest P&L note (the inventory was bought on the thin Uniswap pool).
- **Cleanup:** the accidental Railway project `snap-desk-feed` was deleted with the founder's OK. Deploys now always pass `--project/--environment/--service`.
- **Ledger (migration 0002):** `desk_fills`, `desk_snapshots` and `desk_state` in Neon. The feed service indexes the desk wallet's transfers every tick. A fill is a tx someone else sent that moves the soft asset and USDT in opposite directions; it is recorded with the fair price of the moment. Inventory and NAV snapshots run every 5 min.
  - The first fill's fair price was recovered from Stitch's tick log: edge +6.00 bps.
  - First NAV: $39.957 vs the $40 funded.
- **Live `/desk` page:**
  - per-corridor quoting status (fair, skew, our bid and ask, sources, breaker reason)
  - fills with edge vs fair and tx links
  - inventory at fair, and P&L vs the 40 USDT funded
  - the strategy in plain words
  - The landing's desk tile shows the real fill count.
- **Risk officer:** `apps/desk/src/risk.ts`. An LLM reviews hourly signals (move, volatility, dispersion, holds, fills, average edge, inventory) every 15 min. It can only pause a corridor for 15–120 min, clamped in code; malformed output or a failed call does nothing. Off by default (`DESK_RISK_OFFICER`).
- **Totals:** 388 vitest unit tests passing (1 skipped).

**Next:**
- Founder decision: enable the risk officer on Railway (needs `DEEPSEEK_API_KEY` on `desk-feed`; ~100 calls/day).
- Watch fill quality: if edge goes negative, widen spreads.
- Rebuild wBRL inventory at fair (the bid side does this on its own).
- **Hosting:** a Railway service for the feed and Stitch.
- **Organisers:** ask whether our app's users filling against our desk counts as self-trading.

**Next:** with approval, fund the desk wallet; send exact Permit2 approvals through `sendGuarded` (tagged); connect and go live at small caps. Then the fills indexer, P&L ledger and the live `/desk` page.

### 2026-10-12: Design implemented end to end (Mini App, backend, public site, bot)
**Shipped (merged to main, pushed; Vercel deploys from main):**
- **Telegram bot:** HTTP quotes from the web API, "Confirmar en MiniPay" links, self-editing cards and `/conectar` wallet linking. LLM copy updated so money moves only when the user confirms in MiniPay.
- **Mini App backend** (`/api/miniapp/*`): rates, balances, quote, quotes/open, prepare (with Textile `needs_taker_proof`), reject, submit (checks the sender, calls and attribution tag; `amountOut` from Transfer logs), receipt, autonomy status/plan/revoke-plan, chat (voice included), link/confirm. Also `/minipay-check` diagnostics.
- **Mini App UI** (`/app`, `/app/link`): every design state, MiniPay auto-connect, stablecoin `feeCurrency` adapters, "No sabemos si se completó" on uncertain sends (never retries), demo mode only with `?mock=1`.
- **Public site:** redesigned landing (live calculator, in-browser fingerprint check), receipt story page, metrics, and a `/desk` placeholder, in es/pt/en.
- **Totals:** tsc clean, 359 vitest unit tests passing (1 skipped), web build green.

**Blocked on the founder:**
- Run `/minipay-check` in MiniPay Developer Mode. Submit rejects txs whose attribution tag MiniPay changes or strips, so this decides whether real submits work.
- Vercel env vars: `ATTRIBUTION_CODE` (without it prepare and autonomy return `not_ready`), `DEEPSEEK_API_KEY` and `STT_API_KEY` for chat. Anchoring stays off until a funded anchor wallet is approved.
- Guard v2 mainnet deploy (≈3.04M gas). MiniPay Discover listing (name, URL, 512×512 icon).

**Open risks:**
- The Textile eip191 proof text is unconfirmed against the live API, and the 12-hour grant is probably IP-bound. Keep `TEXTILE_RFQ_ENABLED=false` for MiniPay users.
- The `account` field is unauthenticated; anyone can name any wallet, but nothing can move money. A wallet-signature proof on reject and link is still TODO.
- Rate limits are in-memory, per server instance.
- Nothing re-anchors receipts left `registering`.

**Contract gaps flagged by the UI** (`TODO(contract)`): send-to-contact prepare, `GET /quote/:id`, instant autonomy pause, receipts list, phone → address lookup, no-market notify, in-app withdraw, link status. *(2026-10-26: all closed except phone lookup, no-market notify and in-app withdraw, whose promises were removed from the copy.)*

**Next:** close the send-to-contact and receipts-list gaps, redeploy the bot to Railway against the live quote API, then the wallet-signature proof once `/minipay-check` shows which signing methods MiniPay supports.

### 2026-10-11: MiniPay pivot, bot live, oracle grown, Textile answered
**Shipped:**
- **Bot live on Railway** (@arbolitoo_bot, private beta allowlist, no private keys on the host).
- **wBRL/USDT oracle** `cardinalityNext` 1 → 64 on mainnet (tx `0x4706ee55…4dab`, 0.29 CELO, tagged).
- **Textile:** firm quotes are taker-exclusive. Proven with a real firm quote (cancelled) replayed on a fork; see 04-reference.
- **Decision: MiniPay primary, MiniPay-native wallets** (see Decisions).
- **ArbolitoGuard v2** (`contracts/src/ArbolitoGuard.sol`):
  - The user's MiniPay EOA is the account. It sets a revocable operator (`setOperator`/`revokeOperator`) and configures caps, contacts, slippage and price refs with its own transactions (`configure`, `msg.sender == account`).
  - The operator can only `swapFor` (recipient hard-coded to the account, pinned pools, caps, TWAP/price-ref floor) and `sendFor` (saved contacts), or pause.
  - No Textile operator path, because fills are taker-exclusive. The `reactor` constructor arg was dropped.
  - **Tests:** 43 unit tests (incl. a fuzz showing the operator can only pay the account or contacts), 7 fork tests, and a TS fork test of a MiniPay-style EOA + operator (7/7).
  - **Gas:** `swapFor` 1-hop ≈ 244k, `sendFor` ≈ 80–97k, `configure` ≈ 110k, `setOperator` ≈ 47k, deploy ≈ 3.04M.
- **Fixed two stale tests:** the v1 wBRL fork test now forces the oracle outage; the executor test's fake hung tx now throws viem's timeout error.
- **Totals:** 105 forge + 21 forge fork; 186 vitest unit.

**Next:** the MiniPay mini app in `apps/web` (auto-connect, quote → MiniPay confirmation → receipt), Telegram's "Confirm in MiniPay" deep link + wallet linking, and the in-MiniPay checks listed under Decisions. The guard v2 mainnet deploy needs the founder's go-ahead.

### 2026-10-10: Session guard contract + bot core
**Shipped (merged to main):**
- **ArbolitoSessionExecutor** (`contracts/src/ArbolitoSessionExecutor.sol`): an ownerless, immutable guard that is the session key's **only** approved target.
  - Swaps go only through 3 pinned pools, with the recipient hard-coded to the account. The approval is exact and reset afterwards.
  - Sends go only to admin-approved contacts.
  - The Textile passthrough measures balance deltas, refunds unspent input, forwards output to the account, and never trusts order contents.
  - Per-token per-tx and per-day caps, contacts, slippage and unpause change **only with an EIP-712 signature from an account admin** (`isAdmin`), with nonce and deadline. The session key can't raise its own limits.
  - **Price floor:** `minOut >= max(10-min TWAP, admin-signed PriceRef) * (1 - slippage)`. A never-configured account is fully blocked.
  - **Tests:** 47 unit + 12 fork Foundry tests (real Celo pools and the real Textile reactor); TS fork test with the guard as the only session-key target (v0.6/v0.7).
- **Math verified against upstream:** our TickMath/FullMath ports match Uniswap v4-core (MIT, commit 46c6834) **exactly**. All 21 TickMath constants are identical, and 5 differential fuzz properties pass at 20,000 runs each (`contracts/test/UniswapV3MathDifferential.t.sol`; the upstream copies are test-only in `contracts/test/reference/uniswap-v4/`).
- **Telegram bot core** (`apps/agent`): /start, /quote, text and voice via the DeepSeek tool loop, cards with atomic pending actions, Ripio deep links. Confirm does not execute yet.
- **Test totals:** 62 forge + 14 forge fork; 179 vitest unit.

**Blocked / waiting:**
- **TS fork suite:** anvil timed out on forno (5.7 s per request, network degraded on this machine); it passed 16/16 in the agent's run. Re-run when the network recovers.
- **Postgres:** Neon port 5432 times out from this machine (HTTPS fine); the db tests are pending.
- **Founder decisions:**
  1. Deploy the bot to Railway with a beta allowlist.
  2. Mainnet tx `increaseObservationCardinalityNext` on the wBRL/USDT pool (cardinality 1 makes the TWAP unusable for 10 min after any wBRL trade; ~20–25k gas per slot).
  3. Ask Textile whether a firm quote bound to the account settles when the guard is `msg.sender`.
  4. Guard mainnet deploy (~3.8M gas), when ready.

**Next:** Mini App onboarding (thirdweb login → account → one-op setup: deploy + approve the guard + grant the key + signed config); wire Confirm → session-key UserOp via the guard → relayer `handleOps` → receipt.

### 2026-10-09: Phase 2 block 1 (parallel build)
**Shipped (merged to main):**
- **packages/db:** Drizzle on Neon. Tables users, contacts, receipts, spend_ledger, pending_actions, messages; migration applied. `DbLedger` keeps caps per signing wallet across restarts (4 integration tests against Neon).
- **packages/llm** (agent branch, 57 tests):
  - DeepSeek chat client with bounded retries and typed errors
  - strict zod tool schemas (no tool moves funds; the user must tap Confirm)
  - a tool-use loop with injected handlers
  - es-AR/pt-BR/en prompts and language detection
  - Groq Whisper speech-to-text
- **Textile firm execution** (agent branch, 18 unit + fork tests): `executeRoute` runs mixed Uniswap/Textile routes leg by leg.
  - Each firm quote is taken for the actual amount the previous leg delivered (from its Transfer logs).
  - Before broadcasting, it checks spender, reactor, minOut and expiry; any failure cancels the RFQ. Approvals are exact.
  - It reports to `/submit`, and a later-leg failure returns a `partial` result naming exactly what the user holds.
  - `sendGuarded` raises `BroadcastError` carrying the tx hash. Still gated by `TEXTILE_RFQ_ENABLED`.
- **apps/agent (started):** es/pt/en strings, route card with Confirmar/Ver alternativas/Cancelar buttons, route serde.
- **Tests:** `pnpm test` is 10 forge + 144 vitest (unit, db and fork projects), all green.

**Wallet spike (founder chose smart accounts):**
- thirdweb factories (v0.6 `0x85e2…DF00`, v0.7 `0x4bE0…dceb`) and both EntryPoints are live on Celo.
- Session-key permissions are target-level only (approvedTargets, native limit, time window). **There are no ERC-20 amount limits, so caps stay server-side.**
- On a fork, `execute` from a non-admin reverts "Account: not admin or EntryPoint.", so a session key must act through UserOps.
- **Running now:** a fork spike to prove Arbolito can self-bundle zero-fee UserOps (no hosted bundler or paymaster) and to settle attribution placement.

**Track 2 (Textile):** organizer suggestions recorded in docs/08. The "treasury bot that quotes to manage its own currency exposure" fits Arbolito Desk.

### 2026-10-09: Textile-leg execution (`executeRoute`), no mainnet sends
**Shipped:**
- **`packages/router/src/executor.ts`:** `executeRoute` runs routes leg by leg. Every send goes through `sendGuarded`.
  - Consecutive Uniswap legs run as one atomic swap, sized to what the previous step actually delivered (from Transfer logs).
  - Each Textile leg takes a firm RFQ for that exact amount. Before anything is broadcast, it checks the bound taker, `sellAmount`, `takerPays ≤ input`, spender and swap target equal to the verified LimitOrderReactor, chainId and value, `buyAmount ≥ leg.minOut`, and `expiresAt` with a 15 s margin (checked again after the approve). Any failure cancels the RFQ.
  - It approves exactly `takerPays` with its own calldata (not the API's), sends `transactions.swap`, then calls `/submit` with the hash. If `/submit` fails, it reads the status and records both, with no retry. On a fork it cancels instead of submitting.
  - A failure stops the route and returns `partial` or `failed`, with every tx, the error and the exact holding. An unconfirmed swap is looked up onchain once. If it is still unknown, the holding is marked uncertain and shows both possible outcomes; the swap is never re-sent or cancelled.
  - The route's USD value is charged to the caps once, on the first value-moving send.
- **`sendGuarded`:** throws `BroadcastError {hash, outcome: reverted | unconfirmed}` after broadcast.
- **`executableRoutes(..., { textileFirm: true })`** returns Uniswap+Textile RFQ routes. It never returns other venues.
- **`pnpm smoke:convert`:** runs via `executeRoute` and picks Textile routes only when `TEXTILE_RFQ_ENABLED=true`. A partial run prints the txs and the holding, saves `<routeId>.execution.json` and anchors no receipt.
- **Tests:**
  - Unit: 73 pass, 18 of them new (mocked clients and Textile).
  - Fork: 11 pass. The new Uniswap→Textile run uses `MockRfqReactor` etched at the reactor address, because firm quotes can't be fetched for fork wallets.

**Not yet exercised:** a real firm Textile fill on mainnet. That needs a founder go-ahead and a funded taker. Note that `--fork` with `TEXTILE_RFQ_ENABLED=true` takes a **real** firm quote, which locks maker inventory and is cancelled after the fork fill.
### 2026-10-09: apps/web v0 (receipt pages, metrics, landing)
**Shipped:**
- **`/r/[id]`:** public receipt page.
  - **Amounts:** shown in the users' currencies (`R$ 10 → ARS 3.177,41`), with the effective rate and the savings line.
  - **Comparison table:** official, MEP, CCL, crypto and blue rates, plus the market mid. USD/ARS references are crossed through the USD/BRL mid.
  - **Route:** the chosen route with per-hop venues, the alternatives considered, and celoscan links for the execution and anchor txs.
  - **Verification panel:**
    - The browser canonicalizes the JSON, recomputes keccak256, and looks the hash up over forno: `anchoredAt`, then the `ReceiptAnchored` log, then routeId and `isEmitter`.
    - The JSON is editable, so a one-character change visibly stops matching.
    - `verifyBundle` also runs server-side, cached for 1 h.
  - **Raw JSON:** served at `/r/[id]/bundle.json`.
  - **Superseded receipts:** `*.superseded.json` is served at `/r/<id>.superseded`. Rows with `superseded_by` get a "superseded by …" notice, and the corrected receipt links back.
- **`/metrics` v0:**
  - **Numbers:** unique wallets, onchain conversions (+ anchors), receipts, routed USD volume, median savings vs official (ARS corridor), wFIAT volume by token, and corridors. Each one links to its receipts or to celoscan.
  - **Superseded receipts:** listed but not counted.
  - **Refresh:** data is cached for 60 s and the page refreshes itself every 60 s.
  - **Placeholders:** Desk, USA₮, buy and API sales show "coming soon".
- **`/`:** a landing page with links to @arbolitoo_bot, the metrics and the latest receipt.
- **Languages:** copy in es/pt/en via `?lang=`; Spanish is the default.
- **Data:**
  - The `receipts` table is read first; `packages/db` gained read queries.
  - It falls back to `docs/receipts/*.json` when `DATABASE_URL` is unset or the DB doesn't have the receipt.
  - The JSON files ship with the functions via `outputFileTracingIncludes`, and the DB pool is attached with `attachDatabasePool`.
- **Tests:** 35 new unit tests in `apps/web/test`.
  - **Coverage:** formatting; the browser canonical/hash vs `packages/proof`, pinned to the 3 anchored hashes; the ABI slice; the file fallback; the receipt view; and metrics.
  - **Setup:** the vitest `unit` project now includes `apps/*/test`.
  - **Typecheck:** `apps/web` has its own tsconfig (`pnpm --filter @arbolito/web typecheck`) and is excluded from the root one.

**Gap:** nothing writes to the `receipts` table yet. Until the bot or smoke path inserts rows, the site serves the committed JSON files.

**Next:**
- Insert receipts into the DB when they are anchored.
- Connect Vercel (root dir `apps/web`).
- Set `PUBLIC_BASE_URL` once the domain is known.

### 2026-10-09: Phase 1 mainnet smoke (founder go-ahead; ops wallet `0x7e0316b2533F6dF2E651295A9B11481BB8346c3c`)
Funded by the founder with 6.9 USDT + 2.73 CELO. `verify:addresses` 68/68 before any send. Every tx carries `celo_e054d92430a5`.

| # | Action | Tx | Result |
|---|---|---|---|
| 1 | Deploy ArbolitoReceipts | [`0xd3e1a5f6…421a`](https://celoscan.io/tx/0xd3e1a5f6585c19d13d89491b47f597ed9b61f77fd074c9c14b86c30162ba421a) | `0x5C0b…2d34`. Owner and emitter are the ops wallet; attribution suffix confirmed in the initcode |
| 2 | approve USDT | [`0x3564c91c…0fd5`](https://celoscan.io/tx/0x3564c91cbc427e957a9c2376f7cb3ccb17186de1f4310246f14d2ae616750fd5) | |
| 3 | 2.5 USDT → wBRL (Uniswap) | [`0x43ab6cca…e743`](https://celoscan.io/tx/0x43ab6ccad6b56d72e76cdfba312b7f42923016da8d361eb26aba9da23f5ee743) | 12.647118 wBRL, exactly as quoted |
| 4 | Receipt #1 anchor (**flawed**) | [`0x741eba2d…6d6a`](https://celoscan.io/tx/0x741eba2d59e19642f1afaca5c8bde7b05eeeee2947f5d71478539b0656fa6d6a) | Recorded amountOut 0. Kept as `.superseded.json`; now fails verify |
| 5 | Receipt #1 corrected | [`0xbda9ac2c…4255`](https://celoscan.io/tx/0xbda9ac2ca3ad520a87a2db6fdd2a7c3fbb0f0af1882d14f0a7877f9aad4b4255) | verify OK |
| 6 | approve wBRL | [`0x3ad763ab…d2ef`](https://celoscan.io/tx/0x3ad763ab5e73436f85b4b4d1c4c032b3720f65a29c418dba887287f5ce90d2ef) | The swap that followed failed simulation (`STF`, lagging node) and was **never broadcast** |
| 7 | **10 wBRL → wARS** (Uniswap, 2 hops) | [`0xa8a3c639…71b7`](https://celoscan.io/tx/0xa8a3c6399979525de3706127a183b9e87d9f7e24a3b2626a7e88c5deccac71b7) | **3,177.4119 wARS**, exactly as quoted; +524 bps vs official |
| 8 | Receipt #2 anchor | [`0x83bbf7a6…1263`](https://celoscan.io/tx/0x83bbf7a6fd68ca0b0bfd632b931b80fbc078b3dc00ff0125ac0eee3772f91263) | verify OK |

- **Spend:** the cap ledger counts $4.48 of the $25 day; gas was 0.195 CELO for 8 txs.
- **Balances after:** 4.4 USDT, 2.647 wBRL, 3,177.41 wARS, 2.536 CELO.
- **Two production bugs, both caused by forno being load-balanced (read-after-write lag), both fixed:**
  1. The amount was measured from balance diffs and read 0. Executed amounts now come from the swap's Transfer logs, and `verifyBundle` rejects a bundle whose amountOut differs from what the tx delivered. Fork regression test added.
  2. Simulating right after an approve reverted. Simulation now retries read-only and passes its gas estimate to signing; the smoke script skips an approve when the allowance already covers the swap.
- **Textile:** the best route was Textile→Uniswap, but firm Textile execution is still opt-in, so the best executable all-Uniswap route ran.

### 2026-10-09: Phase 1 build block (steps 1–9)
**Shipped (commits `cda1065`…):**
- **Scaffold:** pnpm monorepo (apps/agent, fx-api, mcp, desk, web; packages/config, chain, router, proof, buy-client, x402, db, llm), strict TS, Vitest unit and fork projects, Foundry + forge-std, zod env schema (a test keeps it in sync with `.env.example`). Added 07-keys-setup.md.
- **`packages/config` + `pnpm verify:addresses`:** 67/67 green. New verified facts recorded in 04-reference: QuoterV2 `0x8282…a8E8`, SwapRouter02 `0x5615…abc4`, fee adapters for USDT `0x0E2A…6f72` and USDC `0x2F25…602B` (from FeeCurrencyDirectory), cNGN 6 decimals, onchain symbols `USAT` and `USD₮`, Multicall3.
- **`packages/chain`:** `sendGuarded` is the single send path.
  - **Mode checks:** fork mode talks only to anvil; live mode needs `--live`, chainId 42220 and a real `ATTRIBUTION_CODE`.
  - **Caps:** per-action and daily caps are checked **before signing**, with reserve-then-settle ledger entries.
  - **Every tx:** gets the ERC-8021 suffix, deploys included, and is simulated first.
  - Fee currency resolves 6-decimal stables to their adapters.
- **`packages/router`:**
  - Uniswap v3 adapter (QuoterV2, pinned block).
  - Textile v2 client and preview adapter.
  - Planner: direct + 2-hop via USDT across venues, exact chained amounts, alternatives and every quote kept.
  - References: dolarapi USD/ARS official/MEP/CCL/crypto/blue, BRL/ARS official, Uniswap mids, Textile mids.
  - `pnpm quote` runs as a cached esbuild bundle. Node's ESM loader took 7–17 s to boot viem on this Windows machine.
- **`packages/proof` + `ArbolitoReceipts.sol`:**
  - **Contract:** emitter allowlist, anchor-once, `anchoredAt`. 10 forge tests, including a fuzz test and a deploy with a trailing attribution suffix.
  - **Bundle:** zod v1 schema, RFC 8785 canonical JSON, keccak256, savings vs official.
  - **Verifier:** checks the hash is anchored, the log's routeId and emitter, and the execution tx's success, block and attribution.
- **Fork e2e** (`packages/proof/test/e2e.fork.test.ts`):
  - **Money path:** 200 wBRL→wARS executed through `sendGuarded`, receiving exactly `expectedOut`. The default $5 cap refuses the swap; it runs under an explicit fork cap.
  - **Receipt:** bundle anchored, `verifyBundle` OK; a tampered bundle and a foreign emitter are rejected.
- **Mainnet smoke tooling:** `pnpm deploy:receipts` and `pnpm smoke:convert`. Both are dry-run by default, `--live` for mainnet (typed confirmation), and `--fork` for rehearsal. **Rehearsed on a fork:**
  - deploy `0xac47…4a3a`
  - 10 wBRL ($1.98) → 3,173.9887 wARS, exactly as quoted
  - bundle `0x9880…a649` anchored, `verifyBundle: OK`, +513 bps vs official BRL/ARS
- **Identity prep (not executed):** `identity/agent-registration.template.json` (ERC-8004 registration-v1: `services`, `x402Support: true`); `pnpm register:8004` (render, simulate, `--live`), with `register(string)` confirmed by eth_call simulation; identity-steps.md with the Self Agent ID CLI (`--network mainnet`; it defaults to testnet).

**Fixed along the way:**
- **Process exit:** the CLIs called `process.exit()`, which tripped a libuv assertion on Windows. They now exit via `exitCode` plus an unref'd timer.
- **Fork test hang:** anvil's on-demand mining raced viem's receipt watcher and hung the fork suite intermittently. anvil now runs with `--block-time 1`.

**Blocked on the founder:**
- **Mainnet smoke:** done (see the 2026-10-09 mainnet smoke entry above).
- **Identity:** ERC-8004 registration and Self Agent ID wait on a domain (`PUBLIC_BASE_URL`), a bot handle and the go-ahead.
- **Decision:** whether to run `npx loopshouse add agents-on-open-rails`.
- **Untracked file:** `AGENTS.md` is the founder's file and is left uncommitted. Its "Codex-api" skill reference came from a find-and-replace of "Claude" and should probably read `claude-api`.

**Next:** the Phase 2 plan (proposed in the session report). Re-map the roadmap to the 11-09 deadline. Read the official track rules first.

### 2026-10-06
- Project pack created: README, CLAUDE.md, PLAN.md, MASTER_PROMPT.md, docs 01–06, .env.example.
- Next: Day 0 checklist, then run MASTER_PROMPT.md to start Day 1.
