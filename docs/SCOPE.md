# Arbolito: build scope tracker

The one place to see what's done, what's next and what's left, mapped to how each track is
judged (docs/08-judging-criteria.md). Updated at the end of every work block, alongside the
STATUS.md log.

**Edition 1 deadline:** Nov 9, 2026, 09:00 UTC (won 1st, Textile FX). **Edition 2** (Agents Open for Business, Stablecoin Corridors) closes **Dec 7, 2026, 09:00 GMT**. **Last updated:** 2026-12-06.

Legend: ✅ done and live · 🟡 partly done · ⬜ not started · ➖ dropped · 👤 needs the founder (a decision, an approval, money or an account)

---

## Edition 2: Stablecoin Corridors (Textile FX), from 2026-11-20
Track rules: a tagged Textile FX taker conversion in the product flow; local-stablecoin payments reaching recipients outside the team; ERC-8004 identity; maker, self-trading and arbitrage don't count.

| Item | State |
|---|---|
| User and agent txs tagged with the edition-2 code `celo_0acfe36b6ea3` and edition 1's (`ATTRIBUTION_CODE` is a list). x402 carries the first code only; the desk keeps edition 1's | ✅ live on Vercel and arbolito-bot |
| Nigerian naira (cNGN) for users: hold, convert and send; Textile only; ₦ references | ✅ first mainnet conversion 2026-11-23; payouts to payees since 4 Dec |
| Payouts to a payee in cNGN, wARS or wBRL: Textile firm fill, then the exact amount forwarded; the receipt names the payee | ✅ (send to a contact) |
| Self-trade guard: a team wallet never takes a fill from our own desk; own-desk fills are left out of the counts | ✅ |
| /metrics edition-2 view: tagged Textile taker conversions in the listed corridors, by wallets outside the team; a wallet we once sent tokens to counts only when it spends a token we never sent it (per token, one hop: Joseph, paid wARS by a rule, counts when he sends his own USD₮); payees we ever sent tokens to never count | ✅ live |
| Pay an exact local amount ("₦75,000"), cNGN and wCOP | ✅ live; first real one 4 Dec (an exact ₦7,000) |
| CBN official USD/NGN on receipts, under its own date | ✅ live |
| Batch payouts (many payees, one review, a receipt each) and a payout statement at `/payouts/<id>` (link and PDF) | ✅ live; first real batch 4 Dec (₦1,448.90 and ARS 1,743.39, one review) |
| Scheduled payroll ("every Friday pay these 5") with fresh Textile quotes, held past a tolerance | ✅ live; paydays paid 5, 6 and 7 Dec (Joseph's first wARS payday, [receipt](https://arbolito-livid.vercel.app/r/e8e83e33-86d5-47fa-a475-480217fdef00)) |
| “Pay for me”: the agent pays a ready payday itself on Textile FX through ArbolitoPayGuard (the guard is the taker), within the payer's onchain limits | ✅ live: guard [deployed](https://celoscan.io/address/0xd22D0B2DAb46f7936FC2893f4C86039524b44Df4) 30 Nov; first agent payouts on mainnet: [5 Dec](https://arbolito-livid.vercel.app/r/3d8dfe03-d272-416d-9d7c-821a74a2e20e) (US$ 4 → ₦5,811.86, to Dami) and [6 Dec](https://arbolito-livid.vercel.app/r/c14392a8-24a9-45c5-b812-78f9ccb672db) (Isaiah's payday, US$ 3.50 → ₦5,102.41) and [7 Dec](https://arbolito-livid.vercel.app/r/e8e83e33-86d5-47fa-a475-480217fdef00) (US$ 2 → ARS 3,540.35 to Joseph). Fixes from those runs: database ledger for the bot (`e2e59e2`), paydays 75 s apart so the guard's quotes don't collide (`d4bbe6d`), a logged reason for every unpaid payee (`64d880c`) |
| Guard: `unstage` refunds the day cap, so a refused payment doesn't use up the payer's day | ⬜ needs a new guard contract; after the hackathon |
| The chat drafts a payout (“pay Ada ₦5,000 and Chinedu 10 dollars”) and opens the batch review | ✅ live (30 Nov) |
| Payments to people prefer Textile FX within 0.10% of the best route | ✅ live (30 Nov) |
| Monthly sends the agent runs try Textile FX first (through ArbolitoPayGuard when *Pay for me* covers the contact), Uniswap otherwise; every rule run writes a receipt naming the payee | ✅ live (2 Dec, `4e9da21`); first rule receipt backfilled ([Joseph, 1 Dec](https://arbolito-livid.vercel.app/r/85b6f7d2-e58b-41cd-9076-ab124a3a3fdd)); no send paid on Textile yet |
| Wallets outside MiniPay: MetaMask, Rabby or any Celo wallet connects with a button (switches to Celo, refuses contract accounts, fees in CELO) | ✅ live (2 Dec); connect checked on production, first real transaction from such a wallet still to come |
| Named users | ✅ Isaiah, Dami and Joseph, in Akure, Nigeria (in the README and the Loops draft) |
| AskBots: offline default tests; public agent endpoint list; explicit build-from-20-Nov README note | ✅ live (`9501030`). Crawler 403 needs the founder's Firewall logs |
| Guard permission expiry: five-day Account notice, three-day bot notice, expiry dates, en/es/pt renewal guidance | ✅ live (`9501030`) |
| Loops entry for edition 2: payTo, buy hashes, X post, named users, track details | ✅ submitted 6 Dec (founder's confirm), with the video |
| Edition-2 demo video (2:17, the agent's paydays, receipts, outside check, metrics) | ✅ [on YouTube](https://youtu.be/K3FQAqvzhw8), linked from the README |
| AskBots review (24 Nov, 4 Dec) | 👤 |

## MiniPay chat and demo fixes (2026-11-05)
- ✅ Saved-contact lookup and recipient-bound send drafts in MiniPay chat, with an explicit review before confirmation. “All” leaves the dollar network-fee reserve. Exact tokens and contact labels persist through the send flow.
- ✅ Demo scrollbars styled with a thin rounded thumb and stable content gutter; fixed navigation and action bars remain outside the scroll area.

## Conversion fixes (2026-11-04)
- ✅ First MiniPay fixes deployed: readable small ARS rates, preserve sender context, recover exact mined calls after lost wallet responses, disable provider retries, distinguish reserved Textile funds.
- ✅ Market hardening deployed (`b7b9ae7`): dollar gas buffer, longer preview timeout, distinguish unavailable venues, and explicit separate conversions through dollars instead of drained-pool prices. Live quote API checked.
- 🟡 Phone failure reproduced on 2026-11-04: the wallet holds only 0.001664 USDT for MiniPay fees. Exact ARS→USDT call passes on a Celo fork. Fiat-sale fee checks and corrected chat two-step routing deployed (`0468c9f`), live fee guard verified.
- ✅ Founder-approved 0.10 USDT fee top-up confirmed; real MiniPay conversion confirmed: 167,368.4422 wARS → 100.878700 USDT. Buying MXN still needs outside liquidity. See STATUS.

- ✅ Telegram testing handoff: honest approval label, copy/load instructions, review before signing, 15-minute unsigned-intent recovery with fresh prices required after expiry. Discover listing still needed for direct opening.

- ✅ Demo synchronized with the working November 4 flow: 4:06 final cut, English timed script/guide audio, burned Spanish subtitles, Portuguese captions, and fresh mainnet receipt evidence. Local artifacts ready for founder review/upload.

## Next up (in order, as of 2026-11-08: deadline 2026-11-09 09:00 UTC)
- 🟡 **Real LatAm users** (T1 Impact, and the 1st-place line "with real users in Latin America"). 2026-11-08: 44 conversions from 10 wallets (/metrics); the first were the team's. Testers in AR/BR/CO convert at least once, and their receipts land on /metrics.
- ✅ **First autonomous run on mainnet** (2026-11-03): the founder's wBRL guardian re-entered 0.68 USDT → 3.696 wBRL through the guard.
- 👤 **An outside agent paying Arbolito's x402 API**, ideally in wFIAT (another team's agent).
- ✅ **Loops entry** updated 2026-11-08 with the demo video (https://youtu.be/lB6YraoRJ7g) and current numbers.
- Done 2026-11-03: x402 seller (settling), MCP/A2A/OASF, ERC-8004 reputation, peso guardian, /agent, README and ARCHITECTURE.md, internal docs untracked.

### Earlier
1. ✅ **Send to a contact** from the Mini App (2026-10-19): `POST /api/miniapp/send/prepare`. Same currency is one transfer. Cross currency pays the contact in the Uniswap swap, or forwards a Textile fill exactly. Receipts name the recipient.
2. ✅ **Receipts list** (2026-10-19): `GET /api/miniapp/receipts`, merged into the app on launch, so receipts survive a new phone or a cleared app. Incoming transfers in the feed are still to do.
3. ✅ **First real conversions through the Mini App** (2026-10-19) on the founder's phone: USDT→wARS, wARS→USDT, USDT→wBRL from the chat, and a send. Fixes from the test shipped; receipts now anchor live.
4. ✅ **Autonomy:** ArbolitoGuard v2 deployed 2026-10-19 (`0x411E…1d33`). Standing rules live 2026-10-20: monthly sends (optionally converted) and payday splits, drafted in the chat, signed in MiniPay, run by the operator through the guard. Left: a real rule run on the founder's phone.
5. ✅ **Identity:** ERC-8004 registered 2026-10-19 (agentId 9976). Self agent ID dropped (2026-10-20): it needs a passport, which the founder doesn't have.
6. ✅ **Desk v1:** rebalancer (2026-10-19), risk-officer fixes, buy side sized to the room under each cap, quoting uptime and RFQs won on /desk, P&L against the real 120 USDT capital, and [docs/DESK-STRATEGY.md](DESK-STRATEGY.md) (2026-10-20). A true win rate isn't measurable: Stitch logs only the RFQs we win.
7. 🟡 **T3 Build with buy** (chosen 2026-10-20; T2b dropped: it needs an outside counterparty paying us). "vs Western Union" on quotes and receipts, read in browsers bought through buy: built and deployed to Vercel; readings flowing since 2026-10-21 (US$ → R$: +4.35% vs Western Union). Left: real users driving the calls.
8. ✅ **QA pass** (2026-10-26): six audits double-checked by skeptics, browser sweep at 1440/390, ~55 fixes in one batch (instant signed pause, receipt verification, double-send on back, honest copy, small phones). Left: the desk's wBRL Permit2 top-up (needs the founder's go-ahead).
9. ✅ **Submission package:** public repo, README for judges, demo video (YouTube), the Loops entry (2026-11-08).

---

## T1 Stable Agents: LatAm (wFIAT agent): the main track
| Criterion (20% each) | Item | State |
|---|---|---|
| Works on mainnet with real wFIAT | Mainnet wARS/wBRL conversions with anchored, verifiable receipts (`/r/<id>`) | ✅ |
| | Every tx carries the attribution tag `celo_e054d92430a5` (enforced in code; MiniPay keeps it intact) | ✅ |
| | A real user's conversion through the MiniPay Mini App (founder, 2026-10-19; receipts anchored and verified) | ✅ |
| Real use of wFIAT + Celo stack | Router: Uniswap v3 + Textile RFQ, best execution, Textile partner key | ✅ |
| | Gas paid in stablecoins (MiniPay pays in USDT itself; our sender supports fee adapters) | ✅ |
| | ERC-8004 identity registration (agentId 9976, URI served at `/.well-known/agent-registration.json`) | ✅ |
| | Self agent ID: dropped (Self needs a passport; the founder has none). ERC-8004 covers agent identity | ➖ |
| | x402 via Celo's facilitator: Arbolito charges other agents in wARS/wBRL/wCOP/wMXN or dollars (`/api/x402/*`); first settlement 2026-11-03 (the team's test, USDT). Left: a wFIAT-paid settlement, and outside payers | ✅ 👤 |
| | Hireable by agents: MCP (`/api/mcp`), A2A (`/api/a2a`, agent card), OASF; all in the ERC-8004 file (`x402Support: true`) | ✅ |
| | ERC-8004 reputation: users rate Arbolito from a verified receipt; Arbolito rates agents it pays | ✅ |
| | Pays outside agents over x402, each rated onchain: first purchase 2026-11-03 (CeloFX #10, 0.10 USDC, rated 100; its report carries Mento's BRL rate). Recurring runner (`AGENT_BUYS`) off, the founder's call | ✅ |
| Agent autonomy and usefulness | Chat agent (DeepSeek) quotes and explains in es/pt/en, with voice notes | ✅ |
| | Guardrails: per-action and daily caps, simulate before send, never retry a paid call | ✅ |
| | "Let Arbolito act for you": ArbolitoGuard v2 live on mainnet (`0x411E…1d33`); onboarding txs from the Mini App | ✅ |
| | Standing rules: payday split, monthly sends (signed in MiniPay; runner in the bot; Telegram notice per run) | ✅ |
| | Peso guardian: keeps a dollar share of savings tilted by the desk's measured carry, rebalances both ways (fork-tested on the deployed guard). First mainnet run 2026-11-03: re-entered 0.68 USDT → 3.696 wBRL ([tx](https://celoscan.io/tx/0xed8005950e1c65d03d377bd8abec5c1899e93a0cd1e4a966b9bbaf58b6af3096)); an earlier sale into the drained Uniswap pool was refused by the guard's floor | ✅ |
| | ERC-8004 file lists MCP/A2A/OASF/x402; endpoint verified on 8004scan; URI re-announced onchain (2026-11-03) | ✅ |
| | `/agent`: what the agent charges, pays and settles, each with its tx | ✅ |
| UX a real person can use | Landing page (design implemented, 3D coins, live calculator) | ✅ |
| | Mini App home polish: agent status chip, today's dollar, icons, split bar (2026-10-20) | ✅ |
| | MiniPay Mini App: all designed screens, auto-connect, amounts in local currency | ✅ |
| | Telegram bot: cards, `/conectar` linking (code typed in Settings → Telegram); auto-deploys from main | ✅ |
| | Send to a contact (same currency or with conversion; receipts name the recipient) | ✅ |
| | Receipts list from the server (incoming-transfer feed still to do) | ✅ |
| | Wallet-ownership signature: Telegram linking and rules need the wallet's personal_sign (2026-10-20); reject is unsigned (it only cancels a quote) | ✅ |
| | Mini App chat on Vercel (DeepSeek + voice; replies in the user's language) | ✅ |
| | MiniPay Discover listing (name, URL, 512×512 icon at `/arbolito.png`) | 👤 |
| Impact for LatAm | Story and numbers: the official-to-crypto dollar gap, BRL⇄ARS without SWIFT, the "Ahorraste" receipts | ✅ |
| | Named real users (a pilot group in AR/BR), with their conversions on `/metrics` | 👤 ⬜ |

## T2a Open Corridors: Textile FX (Arbolito Desk)
| Criterion | Item | State |
|---|---|---|
| Strategy P&L (40%) | Desk live on Railway: Stitch supervised inside `desk-feed`, 24/7 | ✅ |
| | Fair value from multiple sources, inventory skew that never crosses fair, circuit breaker | ✅ |
| | Hard inventory caps (buy side off at the cap) | ✅ |
| | LLM risk officer (pause-only, every 15 min) | ✅ |
| | Rebalancer: sells inventory above the cap back to USDT (≤ $5 slices, price floor vs fair, no self-trading, gas in USDT) | ✅ |
| Volume quoted and filled (30%) | Six corridors quoting: wARS, wBRL, USDC, USA₮, wCOP, wMXN (bid-only) | ✅ |
| | Fills ledger plus the `/desk` page (119 fills, US$ 827, 227 RFQs won as of 2026-11-11) | ✅ |
| | App conversions routed through Textile, so they become RFQs the desk can win | ✅ |
| | Quoting uptime per corridor (24 h / 7 d) and RFQs won on `/desk` (win rate not observable: Stitch logs only wins) | ✅ |
| | Optional: cNGN or IDRX corridors (listed in the track) | ⬜ |
| Originality (30%) | Devaluation-aware wARS pricing, depeg guard on stables, wMXN as the only bid | ✅ |
| | Strategy write-up for judges: [docs/DESK-STRATEGY.md](DESK-STRATEGY.md) | ✅ |

## T2b Open Corridors: USA₮ with x402
| Criterion | Item | State |
|---|---|---|
| Real settlement via Celo's facilitator | x402 FX API (`apps/fx-api`, a stub today) selling quotes and conversions, paid in USA₮ | ⬜ |
| Named counterparty outside the team | Another team's agent, or a named business, paying for quotes | ⬜ 👤 |
| Repeat flow | The same payer calling repeatedly over the window | ⬜ |
| Why USA₮ | Treasury/savings dollar narrative; the `payTo` address in the submission | ⬜ |

## T3 Build with buy
| Criterion | Item | State |
|---|---|---|
| Use case | "vs Western Union" on quotes and receipts: a family sending dollars sees how many more pesos/reais/naira Arbolito delivers than Western Union (before its fee). Western Union's rate is read live in a browser bought through buy | ✅ live (first readings 2026-10-21) |
| Depth | x402 v1 client (`packages/x402`), buy payer `0x7e03…6c3c` (before 28 Oct `0xD07b…3e58`); 125 paid buy calls through 2026-12-04, each settled on Celo; the bot refreshes Western Union every 6 h; /metrics lists every reading with its payment. New (2026-12-04, needs deploy and `AGENT_BUYS=live`): one Chainstack RPC batch bought per new receipt confirms it on a node the team doesn't run, shown on the receipt | 🟡 |
| Demand | Each refresh is driven by quotes and receipts real users see; each new receipt buys one outside check, so paid calls grow with users | 🟡 (needs pilot users) |

## Infrastructure (done)
- ✅ pnpm/TS monorepo, verified mainnet config (72/72 checks), 396 unit tests, fork tests on anvil.
- ✅ ArbolitoReceipts `0x5C0b…2d34`; ProofBundle canonical JSON and keccak, anchored and verifiable in the browser.
- ✅ Vercel (`arbolito-livid.vercel.app`): landing, `/app` Mini App, `/r`, `/metrics`, `/desk`, `/minipay-check`.
- ✅ Railway: `arbolito-bot` (auto-deploys from main) and `desk-feed` (feed, Stitch, ledger, risk officer).
- ✅ Neon Postgres (migrations 0000–0004).

## Founder actions (open)
- [x] Do a real Mini App conversion on your phone (a few dollars).
- [x] Approve the ArbolitoGuard v2 deploy (deployed 2026-10-19).
- [x] Approve ERC-8004 registration and Self agent ID (ERC-8004 done).
- [x] Self agent ID: decided to skip (needs a passport).
- [x] Add `DEEPSEEK_API_KEY` and `STT_API_KEY` to Vercel (Mini App chat).
- [ ] Submit the MiniPay Discover listing.
- [ ] Find 3–10 pilot users in AR/BR (named, with consent), for T1 impact.
- [ ] Decide when to make the repo public; approve the Loops entry draft.
