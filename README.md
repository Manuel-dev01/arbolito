# Arbolito

**Built during this hackathon (build start 20 Nov 2026):** the list is in [Built during this hackathon](#built-during-this-hackathon-since-20-november-2026). New: ArbolitoPayGuard (a new contract that lets the agent pay people on Textile FX itself, within limits the payer sets onchain; it paid its first paydays on 5, 6 and 7 Dec, in naira and pesos), payouts drafted from the chat, naira support, batch payouts, payout statements, exact local amounts, scheduled payroll, monthly sends on Textile with a receipt for every run, wallets outside MiniPay, the official naira rate, self-trade protection, and edition-2 attribution and metrics. [Review the changes from `9f753b7` (15 Nov, the last commit before) to `main`](https://github.com/Manuel-dev01/arbolito/compare/9f753b7...main). Built before, in edition 1: the Mini App, Telegram bot, single sends, anchored receipts, ArbolitoGuard rules, x402 and the maker desk.

**Pay people in their own money.** You hold dollars and owe people in Nigeria, Argentina or Brazil. Arbolito is an AI money-changer on Celo: it gets the price, changes the dollars, and each person receives naira, pesos or reais, with a receipt both sides can check. An *arbolito* is the street money-changer of Buenos Aires. This one lives inside MiniPay and on Telegram:
- It changes and sends **dollars, Argentine pesos, Brazilian reais, Colombian and Mexican pesos and, since edition 2, Nigerian naira** (USDT, wARS, wBRL, wCOP, wMXN, cNGN) at the best route it can find.
- It **pays one person or twenty** from one review, and prepares the batch again every payday.
- It proves every conversion with a **receipt anchored onchain**.
- With the user's permission, it **acts on its own**: it splits a payday into pesos, pays rent every month, and guards peso savings against devaluation, all within limits the user signs.
- **Other agents hire it** over MCP, A2A and x402 and pay it in wARS, wBRL, wCOP, wMXN or dollars. It **pays other agents** for what it uses and rates them onchain (ERC-8004).

Next to it runs **Arbolito Desk**, a market maker that quotes six currency corridors on Textile FX.

Entered in **Celo · Agents Open for Business**, Stablecoin Corridors (Textile FX): start at [Edition 2](#built-during-this-hackathon-since-20-november-2026). It extends the project that won **1st place, Open Corridors: Textile FX** in the previous edition, Agents on Open Rails. Everything below runs on **Celo mainnet** with real money. Transactions prepared for users and sent by the agent carry the ERC-8021 code **`celo_0acfe36b6ea3`** (edition 2) and `celo_e054d92430a5` (edition 1).

| | Link |
|---|---|
| Demo video | [Edition 2 on YouTube](https://youtu.be/K3FQAqvzhw8) (2:17): the chat, pay several people, *Pay for me*, the agent's paydays and their receipts, the outside check, the metrics. Edition 1: [4-minute walkthrough](https://youtu.be/lB6YraoRJ7g) |
| Website | [arbolito-livid.vercel.app](https://arbolito-livid.vercel.app) |
| Mini App | Built for MiniPay (Discover listing pending), and it also connects MetaMask, Rabby or any Celo wallet in a browser. Open `https://arbolito-livid.vercel.app/app` in MiniPay or in your wallet's browser, or try the demo at [`/app?mock=1`](https://arbolito-livid.vercel.app/app?mock=1) |
| Telegram | [@arbolitoo_bot](https://t.me/arbolitoo_bot) (open to everyone) |
| The agent | [/agent](https://arbolito-livid.vercel.app/agent): what it charges, pays and settles, each row a Celo transaction |
| Public metrics | [/metrics](https://arbolito-livid.vercel.app/metrics): [edition 2](https://arbolito-livid.vercel.app/metrics#edition-2), then all conversions, receipts and volume, each linked to its transactions |
| Arbolito Desk | [/desk](https://arbolito-livid.vercel.app/desk): live quotes, fills, inventory, P&L and uptime |
| Agent identity | ERC-8004 **agentId 9976** ([registration](https://arbolito-livid.vercel.app/.well-known/agent-registration.json), [8004scan](https://8004scan.io/agents/celo/9976)) |
| For agents | MCP `https://arbolito-livid.vercel.app/api/mcp` · A2A [agent card](https://arbolito-livid.vercel.app/.well-known/agent-card.json) · x402 `GET /api/x402/quote`, `GET /api/x402/rates` |

## Contents
- [Built during this hackathon (since 20 November 2026)](#built-during-this-hackathon-since-20-november-2026)
- [Try it in 5 minutes](#try-it-in-5-minutes)
- [Where each track is answered (edition 1)](#where-each-track-is-answered-edition-1)
- [The problem](#the-problem)
- [What Arbolito does (Stable Agents: LatAm)](#what-arbolito-does-stable-agents-latam)
- [Charges, pays and settles in local stablecoins](#charges-pays-and-settles-in-local-stablecoins)
- [Hire Arbolito (for agents)](#hire-arbolito-for-agents)
- [vs Western Union (Build with buy)](#vs-western-union-build-with-buy)
- [Arbolito Desk (Open Corridors: Textile FX)](#arbolito-desk-open-corridors-textile-fx)
- [Onchain, verifiable](#onchain-verifiable)
- [How it's built](#how-its-built)
- [Repo map](#repo-map)
- [Run it locally](#run-it-locally)
- [More docs](#more-docs)

## Built during this hackathon (since 20 November 2026)

**The job.** Someone holding dollars pays several people abroad every week or month. Today they pick a rate, trust a middleman, and check with each person that the right amount arrived. With Arbolito they review one list, confirm in their own wallet, and everyone gets a receipt.

**How a payment works.**
```
payer's USDT ─► Textile firm quote (RFQ taker) ─► fill in the payer's wallet ─► exact amount forwarded to the payee
                                                        └─► receipt anchored on Celo, naming the payee
```
Naira always goes through Textile FX, its only market. A payment to a person takes Textile whenever it is within 0.10% of the best route; otherwise the better of Textile and Uniswap. The server never holds funds.

**Or the agent pays it itself** ("pay for me", through ArbolitoPayGuard):
```
payer's USDT ─► stage (into ArbolitoPayGuard, within the payer's caps) ─► Textile firm quote, taker = the guard
             ─► fill: the guard pays the payee, returns any unspent dollars ─► receipt anchored on Celo
```

### What is new
The last commit before edition 2 was [`9f753b7`](https://github.com/Manuel-dev01/arbolito/commit/9f753b7) (15 November). [Every change since](https://github.com/Manuel-dev01/arbolito/compare/9f753b7...main):

| New | Commits | What it does |
|---|---|---|
| **Nigerian naira** | [`ec521c3`](https://github.com/Manuel-dev01/arbolito/commit/ec521c3) | Hold, convert and send cNGN in the Mini App, on Telegram and in the chat |
| **Pay several people** | [`8fa2570`](https://github.com/Manuel-dev01/arbolito/commit/8fa2570), [`d776d72`](https://github.com/Manuel-dev01/arbolito/commit/d776d72) | One review; then each payee has their own fresh quote, fill and receipt. One approval per currency. A payment whose price falls over 0.5% is held, unsigned |
| **Payout statement** | [`8fa2570`](https://github.com/Manuel-dev01/arbolito/commit/8fa2570) | `/payouts/<id>`: a shareable page (print it or save it as PDF) built only from anchored receipts. Names stay in the link's fragment, never on the server |
| **Exact local amounts** | [`ea559fb`](https://github.com/Manuel-dev01/arbolito/commit/ea559fb) | "₦75,000 must arrive": Textile is asked for the output, and the firm quote must match it exactly. Naira and Colombian pesos |
| **Scheduled payroll** | [`8369753`](https://github.com/Manuel-dev01/arbolito/commit/8369753), [`d048f62`](https://github.com/Manuel-dev01/arbolito/commit/d048f62), [`70ebb5b`](https://github.com/Manuel-dev01/arbolito/commit/70ebb5b) | "Every Friday, pay these people". The agent prices the list on the day, holds it if the price is past the payer's limit, and tells them on Telegram. The payer confirms |
| **Official naira rate** | [`2bd534a`](https://github.com/Manuel-dev01/arbolito/commit/2bd534a) | The Central Bank of Nigeria's rate on quotes and receipts, only on its own date and the next day |
| **Self-trade guard** | [`50319bd`](https://github.com/Manuel-dev01/arbolito/commit/50319bd) | Our own wallets never take a fill from our own desk |
| **The agent pays on its own** | [`e418dac`](https://github.com/Manuel-dev01/arbolito/commit/e418dac), [`8151bdc`](https://github.com/Manuel-dev01/arbolito/commit/8151bdc), [`8d9f8cf`](https://github.com/Manuel-dev01/arbolito/commit/8d9f8cf), [`b79ca22`](https://github.com/Manuel-dev01/arbolito/commit/b79ca22), [`903ce43`](https://github.com/Manuel-dev01/arbolito/commit/903ce43); fixes from the first live paydays: [`e2e59e2`](https://github.com/Manuel-dev01/arbolito/commit/e2e59e2), [`d4bbe6d`](https://github.com/Manuel-dev01/arbolito/commit/d4bbe6d), [`64d880c`](https://github.com/Manuel-dev01/arbolito/commit/64d880c) | ArbolitoPayGuard, a new contract: the guard is the Textile FX taker, so the agent can fill a firm quote and pay the payee without the payer signing each payment. The payer sets every limit onchain first (per payment, per day, saved payees, a minimum rate per currency). First agent payouts on mainnet: 5, 6 and 7 Dec 2026. See [What the agent does on its own](#what-the-agent-does-on-its-own) |
| **The chat builds the payout** | [`fed4199`](https://github.com/Manuel-dev01/arbolito/commit/fed4199) | "Pay Ada ₦5,000 and Chinedu 10 dollars" becomes a payout card with each price and route; *Review payments* opens the batch with the amounts filled in |
| **Any wallet, not only MiniPay** | [`4e75b3e`](https://github.com/Manuel-dev01/arbolito/commit/4e75b3e) | Outside MiniPay, the app lists the browser's wallets (MetaMask, Rabby…) and connects with a button. It moves the wallet to Celo and refuses smart-contract accounts, because Textile verifies the taker's own signature. Network fees are paid in CELO. Pay several people, paydays and *Pay for me* work the same |
| **Payments prefer Textile** | [`cc89b1e`](https://github.com/Manuel-dev01/arbolito/commit/cc89b1e) | A payment to a person takes Textile FX when it is within 0.10% of the best route |
| **Monthly sends on Textile, with receipts** | [`4e9da21`](https://github.com/Manuel-dev01/arbolito/commit/4e9da21) | A monthly send the agent runs pays on Textile FX through ArbolitoPayGuard when *Pay for me* covers that contact, and on Uniswap through ArbolitoGuard otherwise. Every rule run now writes a receipt naming who was paid, checked against the guard's own onchain events |
| **Counting a payer once paid by us** | [`edition2.ts`](apps/web/src/lib/edition2.ts) | A wallet the team once sent tokens to doesn't count as a payer when it spends those tokens, and does when it spends its own (a friend paid in wARS who later sends his own USD₮). Per token, one hop; payees the team ever paid never count |
| **Edition-2 tag and metrics** | [`470c09a`](https://github.com/Manuel-dev01/arbolito/commit/470c09a), [`81cf3c6`](https://github.com/Manuel-dev01/arbolito/commit/81cf3c6) | Both codes on user and agent transactions; a view that counts only tagged Textile taker conversions in the track's corridors |

From edition 1: the Mini App and Telegram bot, single sends, anchored receipts, ArbolitoGuard rules, x402 and the desk. The desk is a Textile **maker**, so nothing it does is part of this entry.

### What the agent does on its own
| Decision | Where |
|---|---|
| Picks the venue for each payee (Textile or Uniswap), takes a firm quote bound to the payer (or to the guard), and works out exact amounts | [`apps/web/src/lib/miniapp/server/quote.ts`](apps/web/src/lib/miniapp/server/quote.ts), [`prepare.ts`](apps/web/src/lib/miniapp/server/prepare.ts) |
| Re-prices every payment before it goes out and holds it if the payee would get more than 0.5% less | [`apps/web/src/lib/miniapp/client/payout.ts`](apps/web/src/lib/miniapp/client/payout.ts), [`apps/agent/src/agent-payouts.ts`](apps/agent/src/agent-payouts.ts) |
| On a payday: wakes up, prices everyone, compares with the last payday, decides *ready* or *held*, and tells the payer why | [`packages/rules/src/payroll.ts`](packages/rules/src/payroll.ts), [`apps/agent/src/payroll.ts`](apps/agent/src/payroll.ts) |
| With "pay for me": pays a ready payday itself on Textile FX, one person at a time, and sends the payer the receipts | [`apps/agent/src/agent-payouts.ts`](apps/agent/src/agent-payouts.ts), [`contracts/src/ArbolitoPayGuard.sol`](contracts/src/ArbolitoPayGuard.sol) |
| Reads a sentence ("pay Ada ₦5,000 and Chinedu 10 dollars") into a payout to saved contacts | [`apps/web/src/lib/miniapp/server/chat.ts`](apps/web/src/lib/miniapp/server/chat.ts) |

**Why the guard is the taker.** Textile's firm quotes are exclusive to their taker onchain (the maker's order names it as the only filler), and Textile checks that the taker holds the dollars when it quotes. A quote for the payer's wallet can only be filled by that wallet. So ArbolitoPayGuard is the taker. It holds the payer's dollars only for the minute a payment takes: `stage` moves them in, within the payer's caps; Textile quotes for the guard, which proves control with EIP-1271; `fill` approves the reactor for exactly that amount, checks every balance delta and the payer's minimum rate, and pays the payee. `unstage` returns staged dollars at any time, and the payer can always call it.

**What a stolen operator key could do:** pay the payer's own saved payees, at no less than the payer's minimum rate, within the payer's caps, until the permission expires. It could not pay anyone else, change a limit, or touch another payer's dollars. Network fees for these transactions come from the agent's operator wallet, never from the payer or the payees.

**Status:** live on Celo mainnet since 30 Nov 2026 at [`0xd22D0B2DAb46f7936FC2893f4C86039524b44Df4`](https://celoscan.io/address/0xd22D0B2DAb46f7936FC2893f4C86039524b44Df4) ([deploy tx](https://celoscan.io/tx/0xa6b0439e8705fb70ed08de3518f785801ba9327493eca0c620f3f59d83daabee)). The agent has paid three paydays on its own, each one a Textile FX firm quote with the guard as taker:

| Date | Payday | Fill | Receipt |
|---|---|---|---|
| Sat 5 Dec 2026 | US$ 4 → ₦5,811.86, to Dami (Akure, Nigeria) | [`0x2604…cbaf`](https://celoscan.io/tx/0x2604f854827e930da659a9f67a02bd7415d9d0d8d35f4e4374ffd1041067cbaf) | [verified receipt](https://arbolito-livid.vercel.app/r/3d8dfe03-d272-416d-9d7c-821a74a2e20e) |
| Sun 6 Dec 2026 | Isaiah's (Akure, Nigeria) payday: US$ 3.50 → ₦5,102.41 | [`0xe285…945a`](https://celoscan.io/tx/0xe285fb5ba90139f176f08fac2a327d564621088b39fca5c856987d466b44945a) | [verified receipt](https://arbolito-livid.vercel.app/r/c14392a8-24a9-45c5-b812-78f9ccb672db) |
| Mon 7 Dec 2026 | US$ 2 → ARS 3,540.35 (wARS), to Joseph (Akure, Nigeria) | [`0x1e6e…69ce`](https://celoscan.io/tx/0x1e6e3be1d9eff074247196d3a3d3ccbe4fe6077bd0ea102931a45d05e47f69ce) | [verified receipt](https://arbolito-livid.vercel.app/r/e8e83e33-86d5-47fa-a475-480217fdef00) |

Neither payer signed the payment. The agent priced the payday, found it within the limits the payer had signed onchain, and paid; each receipt was then confirmed by a node we don't run (Chainstack, bought through buy).

**How it was tested:** 20 unit tests, including hostile reactors, reentry, and over-cap and under-floor attempts ([`contracts/test/ArbolitoPayGuard.t.sol`](contracts/test/ArbolitoPayGuard.t.sol)). A fork test fills a maker order made exclusive to the guard with Textile's own exclusivity contract, through Textile's deployed reactor on a Celo mainnet fork, and pays the reactor's protocol fee ([`contracts/test/fork/ArbolitoPayGuard.fork.t.sol`](contracts/test/fork/ArbolitoPayGuard.fork.t.sol)). `pnpm payguard:fork-check` sets up a payer on an anvil fork and checks that the taker proof the agent signs passes the guard's EIP-1271.

### Against the track's requirements
| Requirement | Where it stands |
|---|---|
| A tagged Textile FX conversion on mainnet, in the product flow | ✅ 1 USDT → 1,448.567082 cNGN: [fill](https://celoscan.io/tx/0x7e6906f1959bf93cc98127bc9a84f9c7acb952e34da28759ee4bf2996ffedd9c), [verified receipt](https://arbolito-livid.vercel.app/r/b49c8dd4-d4bc-4f52-aca5-a888ae1237a2) |
| Local stablecoins paid to people outside the team | ✅ Payouts in naira and pesos since 4 Dec: a batch of ₦1,448.90 and ARS 1,743.39 from one review, an exact ₦7,000, and the agent's three paydays above. Every counted one is on [/metrics](https://arbolito-livid.vercel.app/metrics#edition-2) with its transaction |
| ERC-8004 identity | ✅ [agentId 9976](https://8004scan.io/agents/celo/9976), owned by the agent wallet `0x7e03…6c3c` |
| Named user | ✅ Isaiah, Dami and Joseph, in Akure, Nigeria. Isaiah pays a payee in naira every week and turned on *Pay for me*; the agent paid that payday on 6 Dec. Dami is paid in naira (the agent paid Dami on 5 Dec) and also changes dollars to naira directly. Joseph is paid US$ 2 a week in Argentine pesos (wARS); the agent paid the first one on 7 Dec |
| Track numbers (6 Dec) | 9 tagged Textile conversions, 4 independent payers, 3 of them repeat payers, 6 people paid in local currency, US$ 23.90 in volume ([/metrics#edition-2](https://arbolito-livid.vercel.app/metrics#edition-2), live) |

### How to verify it
1. **The fill is real.** Open the [receipt](https://arbolito-livid.vercel.app/r/b49c8dd4-d4bc-4f52-aca5-a888ae1237a2): your browser recomputes its hash, checks the anchor, and checks what Textile's contract delivered.
2. **The tag.** On that receipt's execution transaction, *Input Data* ends with `celo_0acfe36b6ea3,celo_e054d92430a5`. With Celo's library: `verifyTx` from `@celo/attribution-tags` returns both codes.
3. **A payday the agent paid.** Open [Isaiah's receipt](https://arbolito-livid.vercel.app/r/c14392a8-24a9-45c5-b812-78f9ccb672db): the fill's taker is ArbolitoPayGuard, not the payer, and *See details* shows the outside check (the Chainstack call and its buy payment on Celo).
4. **The counts.** [/metrics#edition-2](https://arbolito-livid.vercel.app/metrics#edition-2) links every conversion it counts to its transaction.
5. **A batch, without a wallet.** [Open the demo](https://arbolito-livid.vercel.app/app?mock=1&lang=en) → Send → Pay several people. Type two amounts, review, and pay. Then *Repeat this payout on a schedule* and turn on *Pay for me* to see the limits the payer sets. Or, in Chat, type *pay Ada ₦5,000 and Chinedu 10 dollars*.
6. **A payday.** The demo with one [ready](https://arbolito-livid.vercel.app/app?mock=1&lang=en&state=home-payday) and one [held](https://arbolito-livid.vercel.app/app?mock=1&lang=en&state=home-payday-held). The decision is [`packages/rules/src/payroll.ts`](packages/rules/src/payroll.ts); the runner is [`apps/agent/src/payroll.ts`](apps/agent/src/payroll.ts).
7. **A live exact quote** (free, moves nothing):
   ```bash
   curl -s -X POST https://arbolito-livid.vercel.app/api/miniapp/quote -H 'content-type: application/json' \
     -d '{"from":"USDT","to":"cNGN","amountOut":"5000","lang":"en"}'
   ```
8. **The tests.** `pnpm test` runs offline. It covers the batch (cancel, revert, crash mid-payment, price moves), exact amounts, the payroll runner, agent payouts (held, skipped, a fill that pays someone else, an unconfirmed fill), the guard contract and the edition-2 counts. `pnpm contracts:test:fork` runs the guard against Textile's reactor on a fork.

### Good to know
- MiniPay asks for each confirmation: up to 3 for the first payee in a currency, then 2 each. A schedule itself takes one signature and no fee.
- A payment whose outcome is unknown is never retried on its own; a payday leaves out anyone who was, or may have been, paid.
- A schedule stores wallets and amounts, so the agent can price them. It stores no names, and the API never gives the list back.
- "Pay for me" takes two confirmations up front (a bounded approval and the guard's setup), then none per payday. The agent also caps each payment itself (US$ 5 while this is new).
- Textile holds a firm quote's amount against its taker for about a minute, and every *Pay for me* payday has the same taker (the guard). So the agent pays those paydays at least 75 seconds apart.
- Known limit: if the guard refuses a payment after `stage`, that amount still counts against the payer's day cap until 00:00 UTC, because `unstage` returns the dollars but not the cap. Fixing it needs a new guard contract, planned after the hackathon.

## Try it in 5 minutes
1. **The app, without a wallet.** Open [`/app?mock=1`](https://arbolito-livid.vercel.app/app?mock=1) on a phone-sized window.
   - Change US$ 100 to pesos: you see the best route, the official rate and Western Union side by side.
   - Confirm it, then open the receipt.
   - Demo mode moves no money.
2. **The real thing.** In MiniPay, open `https://arbolito-livid.vercel.app/app` (it connects by itself). In a browser with MetaMask or Rabby, open the same link and press *Connect* (network fees are paid in CELO). Or message [@arbolitoo_bot](https://t.me/arbolitoo_bot) *"cuántos pesos me dan por 10 dólares"*.
3. **A real receipt.** Open any receipt from [/metrics](https://arbolito-livid.vercel.app/metrics#receipts). The page recomputes its hash in your browser and checks it against Celo: anchored, executed, and delivered exactly what it says. Expect a green "Verified".
4. **The attribution tag.** On that receipt, open the execution transaction on Celoscan → *Input Data*. The calldata ends with the ERC-8021 suffix: `celo_0acfe36b6ea3,celo_e054d92430a5` since 23 November 2026, `celo_e054d92430a5` before.
5. **The agent.** Open [/agent](https://arbolito-livid.vercel.app/agent): x402 sales, payments to buy and other agents (with their ERC-8004 ratings), and automatic rule runs, each with its transaction.
6. **Hire it from your own agent.**
   - In Claude Code: `claude mcp add --transport http arbolito https://arbolito-livid.vercel.app/api/mcp`, then ask for `get_rates_summary` (free) or `get_quote` (it returns the x402 payment terms).
   - Or with curl: `curl -i https://arbolito-livid.vercel.app/api/x402/rates` returns a `402` whose `PAYMENT-REQUIRED` header lists the price in wARS, wBRL, wCOP, wMXN, USDT, USDC and USA₮.
7. **The desk.** [/desk](https://arbolito-livid.vercel.app/desk) shows quotes, fills from outside takers, inventory and P&L. [8004scan](https://8004scan.io/agents/celo/9976) shows the identity.

## Where each track is answered (edition 1)
| Track | Criterion | Evidence |
|---|---|---|
| **Stable Agents: LatAm** | Works on mainnet with real wFIAT | wARS/wBRL/wCOP/wMXN conversions with anchored receipts ([/metrics](https://arbolito-livid.vercel.app/metrics)); every tx tagged |
| | Real use of wFIAT and the Celo stack | x402 through Celo's facilitator, priced in wFIAT ([Charges](#charges-pays-and-settles-in-local-stablecoins)); ERC-8004 identity, reputation from users and toward other agents; gas paid in USDT (MiniPay and fee adapters) |
| | Agent autonomy and usefulness | Rules through ArbolitoGuard: monthly sends, payday splits, the [peso guardian](#what-arbolito-does-stable-agents-latam); decision logic in [ARCHITECTURE § 4.3](docs/ARCHITECTURE.md#43-automatic-rules-and-the-peso-guardian) |
| | UX a real person can use | MiniPay Mini App and Telegram in es/pt/en, voice notes, amounts in the user's currency; [try it](#try-it-in-5-minutes) |
| | Impact for LatAm | [The problem](#the-problem); savings vs official and Western Union on every receipt |
| **Open Corridors: Textile FX** | Strategy, P&L, originality | [docs/DESK-STRATEGY.md](docs/DESK-STRATEGY.md), [docs/TEXTILE-WRITEUP.md](docs/TEXTILE-WRITEUP.md), [/desk](https://arbolito-livid.vercel.app/desk); maker wallet in [Onchain](#onchain-verifiable) |
| **Build with buy** | Paid calls from the tagged wallet, for a named need | [vs Western Union](#vs-western-union-build-with-buy); every reading and its payment on [/metrics](https://arbolito-livid.vercel.app/metrics#buy) and [/agent](https://arbolito-livid.vercel.app/agent#pays) |

The official criteria we built against: [docs/08-judging-criteria.md](docs/08-judging-criteria.md). What's done and what's left: [docs/SCOPE.md](docs/SCOPE.md).

## The problem
Across Latin America, moving money usually means going through the dollar first, with fees at every step:
- **Argentina:** the official dollar and the dollar people actually trade at differ by several percent, and the peso's value moves week to week.
- **Brazil to Argentina:** sending reais to family means two currency changes and a bank in the middle.

Ripio's local stablecoins on Celo (wARS, wBRL, wCOP, wMXN) make that a token swap. But a person in MiniPay still has to:
- know where the best price is
- check they weren't overcharged
- remember to do it every month
- decide how much of their savings to keep in dollars

## What Arbolito does (Stable Agents: LatAm)
- **Change money in a chat or with a tap.**
  - Type or say *"pasá 100 dólares a pesos"* (or use the Change button).
  - Arbolito quotes the best route across **Textile RFQ firm quotes and Uniswap v3**, shows how it compares with the official rate and Western Union, and you confirm in MiniPay.
  - The receipt says what you paid, what you got and what you saved.
- **Send to a contact.** In the same currency, or converted on the way: you pay dollars, Mamá receives pesos.
- **Receipts anyone can verify.**
  - Every conversion produces a ProofBundle (route, quotes, transactions).
  - Its hash is anchored on our [ArbolitoReceipts](https://celoscan.io/address/0x5C0b1208D81e0a44DEd74C7e01C54e8ee6b62d34) contract.
  - The public receipt page (`/r/<id>`) recomputes the hash in your browser and checks it against the chain.
  - From a verified receipt, the user can **rate Arbolito onchain** (ERC-8004 reputation), with that receipt as the evidence.
- **Let Arbolito act for you** (opt-in):
  - **Setup:** the user gives Arbolito a bounded permission through **[ArbolitoGuard](https://celoscan.io/address/0x411E44dB70476F74C3560F5cCFdbc8c63f231d33)**. It's an ownerless contract that enforces per-operation and daily limits, a list of allowed contacts, and a minimum price taken from the pool's 10-minute average price (TWAP).
  - **Rules:** the user creates them in the chat and turns each on by **signing its text in MiniPay**:
    - *"send US$ 50 to Mamá in pesos every month on the 1st"*
    - *"when my pay arrives, put 30% in pesos"*
    - **the peso guardian:** *"keep half my savings in dollars, more if the peso falls"*. The agent keeps the chosen share of the user's pesos (or reais) and dollars in dollars, tilted by the currency's **measured one-week trend** from Arbolito Desk: about +2 points per 0.3% a month of devaluation, up to 20 points either way. It rebalances both ways when the share drifts past a band, at most once a day each way, and stands down when price sources disagree.
  - **Running them:** Arbolito's operator carries the rules out within those limits and tells the user on Telegram what it did and why.
- **Built for MiniPay.**
  - It connects automatically, shows amounts in the user's currency, and gas is paid in USDT.
  - It speaks Spanish, Portuguese and English, and takes voice notes.
  - The Telegram bot does the same; money only moves after a MiniPay confirmation.

## Charges, pays and settles in local stablecoins
| | What | How it's paid | Where to see it |
|---|---|---|---|
| **Charges** | Other agents buy Arbolito's best-route quotes (US$ 0.01) and its LatAm FX reference bundle (US$ 0.005) | x402 v2 through **Celo's facilitator**, payable in **wARS, wBRL, wCOP, wMXN** (Permit2, gasless approval) or USDT, USDC, USA₮. `payTo` is the agent wallet [`0x7e03…6c3c`](https://celoscan.io/address/0x7e0316b2533F6dF2E651295A9B11481BB8346c3c) | [/agent#charges](https://arbolito-livid.vercel.app/agent#charges) |
| **Pays** | buy's rented browser to read Western Union. Outside Celo agents it uses: first, RemitRoute's Mento FX route (agent #9308), rated on ERC-8004 after each call | x402 from the same agent wallet; capped, quoted before paying, never retried | [/agent#pays](https://arbolito-livid.vercel.app/agent#pays) |
| **Settles** | Users' conversions and sends, and the automatic runs it makes for them through ArbolitoGuard (monthly sends, payday splits, the peso guardian) | Uniswap v3 and Textile, signed by the user or by the guard within the user's limits | [/agent#settles](https://arbolito-livid.vercel.app/agent#settles), [/metrics](https://arbolito-livid.vercel.app/metrics) |

## Hire Arbolito (for agents)

### Public agent endpoints

Base URL: `https://arbolito-livid.vercel.app`. Discovery files are public and require no wallet or payment.

| Path | Purpose |
|---|---|
| [`/.well-known/agent-card.json`](https://arbolito-livid.vercel.app/.well-known/agent-card.json) | A2A agent card |
| [`/.well-known/agent.json`](https://arbolito-livid.vercel.app/.well-known/agent.json) | Older A2A discovery alias |
| [`/.well-known/agent-registration.json`](https://arbolito-livid.vercel.app/.well-known/agent-registration.json) | ERC-8004 registration and service links |
| [`/.well-known/oasf.json`](https://arbolito-livid.vercel.app/.well-known/oasf.json) | OASF capability record |
| [`/agent`](https://arbolito-livid.vercel.app/agent) | Public activity and transaction evidence |
| [`/api/mcp`](https://arbolito-livid.vercel.app/api/mcp) | MCP streamable HTTP (POST protocol requests) |
| [`/api/a2a`](https://arbolito-livid.vercel.app/api/a2a) | A2A JSON-RPC (POST `message/send`) |
| [`/api/x402/quote`](https://arbolito-livid.vercel.app/api/x402/quote) | GET route quotes; an unpaid valid request returns 402 payment terms |
| [`/api/x402/rates`](https://arbolito-livid.vercel.app/api/x402/rates) | GET FX references; an unpaid request returns 402 payment terms |

**Crawler 403 troubleshooting:** a successful browser request does not rule out an edge challenge for a crawler. In Vercel → project → Firewall, inspect the 27 Nov 2026 logs for the exact discovery path, request time, source IP and user agent. Check the matching rule and action, particularly Bot Protection, the AI bots ruleset and Attack Challenge Mode. These can challenge or deny non-browser traffic before it reaches the route ([Vercel Bot Management](https://vercel.com/docs/bot-management), [Firewall observability](https://vercel.com/docs/vercel-firewall/firewall-observability)). Check custom rules and Deployment Protection too. A firewall cause is a hypothesis until the matching log confirms it; any production setting change needs the founder's approval.

- **MCP** (streamable HTTP, protocol 2025-06-18) at `https://arbolito-livid.vercel.app/api/mcp`:
  - Free tools: `get_rates_summary`, `desk_state`, `verify_receipt`.
  - Paid tools: `get_quote` and `get_rates` speak x402 over MCP. Call without `payment` to get the requirements; call again with a v2 `PAYMENT-SIGNATURE` value to pay and get the result.
- **A2A** (0.3.0) at `/api/a2a` (`message/send`), card at [`/.well-known/agent-card.json`](https://arbolito-livid.vercel.app/.well-known/agent-card.json):
  - Skills: `rates_summary`, `quote`, `rates`, `verify_receipt`, `desk_state`.
  - `chat` (free text) needs the caller's wallet in `metadata.account`.
- **x402 v2** directly:
  ```bash
  curl -i "https://arbolito-livid.vercel.app/api/x402/quote?from=USDT&to=wARS&amount=100"
  # 402 Payment Required; PAYMENT-REQUIRED lists 7 tokens on eip155:42220, payTo 0x7e03…6c3c,
  # extensions: builder-code (celo_0acfe36b6ea3), eip2612GasSponsoring
  ```
  Pay with any x402 v2 client (exact scheme, Celo mainnet). Bad parameters are refused with a 400 before any payment is asked; a failed handler cancels the payment. `pnpm x402:check <url> <token>` signs a payment with a throwaway key and asks the facilitator to verify it, without settling.
- **OASF** record at [`/.well-known/oasf.json`](https://arbolito-livid.vercel.app/.well-known/oasf.json). All of the above are listed in the [ERC-8004 registration](https://arbolito-livid.vercel.app/.well-known/agent-registration.json).

## vs Western Union (Build with buy)
- **The question every family sending money asks:** "is this better than Western Union?" Arbolito answers it on each dollar → peso/real quote and receipt.
- **How:** every 6 hours, Arbolito rents a browser through [buy](https://usebuy.ai) and reads Western Union's own currency converter. It pays over x402, in USDT, from the agent wallet [`0x7e03…6c3c`](https://celoscan.io/address/0x7e0316b2533F6dF2E651295A9B11481BB8346c3c) ([`0xD07b…3e58`](https://celoscan.io/address/0xD07b5BD9C86eFB042af3343a9e4dae646f1f3e58) before 2026-10-28).
- **Example (2026-11-02):** a US$ 1 → wBRL conversion delivered R$ 5.45, **4.40% more reais** than Western Union's rate before its fee.
- **Proof:** Western Union's rate is stored as a reference in each receipt, citing the buy payment that read it. [/metrics](https://arbolito-livid.vercel.app/metrics#buy) lists every reading with its Celo transaction.

## Arbolito Desk (Open Corridors: Textile FX)
- **Corridors:** a Textile maker quoting **wARS, wBRL, wCOP, wMXN, USDC and USA₮ against USDT**.
- **Engine:** Textile's own filler (Stitch) signs the quotes. Arbolito supplies the price it quotes from:
  - a multi-source fair value
  - devaluation-aware, carry-adjusted inventory targets
  - an inventory skew that never crosses fair
  - buy caps that shrink as sources disagree, and a circuit breaker
  - hard inventory caps
  - a rebalancer that pays its gas in USDT
  - an LLM risk officer that can only pause
- **The same measured carry drives the peso guardian** for users: the desk's treasury logic, applied to a family's savings.
- **Full reasoning, results and how to verify:** [docs/DESK-STRATEGY.md](docs/DESK-STRATEGY.md) and [docs/TEXTILE-WRITEUP.md](docs/TEXTILE-WRITEUP.md).

## Onchain, verifiable
| What | Where |
|---|---|
| Attribution codes (ERC-8021) | `celo_0acfe36b6ea3` (edition 2) with `celo_e054d92430a5` (edition 1) on user and agent transactions; the desk carries edition 1's |
| ArbolitoReceipts (receipt anchors) | [`0x5C0b1208D81e0a44DEd74C7e01C54e8ee6b62d34`](https://celoscan.io/address/0x5C0b1208D81e0a44DEd74C7e01C54e8ee6b62d34) |
| ArbolitoGuard v2 (bounded autonomy) | [`0x411E44dB70476F74C3560F5cCFdbc8c63f231d33`](https://celoscan.io/address/0x411E44dB70476F74C3560F5cCFdbc8c63f231d33) |
| ERC-8004 identity | agentId **9976** on the Identity Registry `0x8004A169…a432` ([tx](https://celoscan.io/tx/0xbb465125ec0aa57324ab3ee39887755504222813a8341c45486abf9a95d5ce89)) |
| ERC-8004 reputation | Reputation Registry v2.0.0 [`0x8004BAa1…9b63`](https://celoscan.io/address/0x8004BAa17C55a88189AE136b182e5fdA19dE9b63): users rate Arbolito; Arbolito rates the agents it pays |
| Agent wallet: ERC-8004 owner, x402 `payTo`, buy and agent payer | [`0x7e0316b2533F6dF2E651295A9B11481BB8346c3c`](https://celoscan.io/address/0x7e0316b2533F6dF2E651295A9B11481BB8346c3c) |
| Desk maker wallet | [`0xBCB8B7dcEB8B39457Ef6D5dC95520A562b13EdbE`](https://celoscan.io/address/0xBCB8B7dcEB8B39457Ef6D5dC95520A562b13EdbE) |
| Rules operator | [`0xeA7135ec38D6C289D781D22059eCf6007c6f36b4`](https://celoscan.io/address/0xeA7135ec38D6C289D781D22059eCf6007c6f36b4) |
| buy payer before 2026-10-28 | [`0xD07b5BD9C86eFB042af3343a9e4dae646f1f3e58`](https://celoscan.io/address/0xD07b5BD9C86eFB042af3343a9e4dae646f1f3e58) |

Every address and endpoint we rely on is checked against the chain: [docs/04-reference.md](docs/04-reference.md), and `pnpm verify:addresses`.

## How it's built
```
MiniPay Mini App ─┐                  ┌─ Uniswap v3 (quotes, swaps)
Telegram bot ─────┼─► router ────────┼─ Textile RFQ (firm quotes, partner key)
Chat (DeepSeek) ──┘   best route     └─ dolarapi, ER-API, ECB, Textile, Western Union via buy (references)
                        │
                        ├─► ProofBundle ──► ArbolitoReceipts (anchor) ──► /r/<id> (verify in browser)
                        └─► ArbolitoGuard ◄── rules runner: sends, splits, peso guardian (every 15 min)
Payroll runner (no key) ─► prices each payday ─► Telegram and the app's home; the payer confirms

Other agents ─► MCP / A2A / x402 (/api/x402/*) ─► Celo facilitator ─► agent wallet (payTo)
Agent wallet ─► buy (Western Union) and outside agents over x402 ─► ERC-8004 rating
Arbolito Desk: price feed ─► Stitch (Textile filler) ◄─► Textile RFQ; ledger → /desk; carry → peso guardian
```
- **Monorepo:** pnpm, TypeScript (strict), viem, Next.js 16 on Vercel, Postgres (Neon), Foundry contracts, Vitest.
- **Services:**
  - The web app (Mini App, its API, public pages, x402, MCP, A2A) runs on Vercel.
  - The Telegram bot runs on Railway. It also runs the rules, the payroll schedules, the Western Union reads and the agent purchases.
  - The desk feed runs on Railway too.
- **Money safety:**
  - The user's own MiniPay wallet signs every conversion and send. The chat agent has no tool that moves money.
  - Automatic runs go only through ArbolitoGuard, inside the limits the user set onchain.
  - Every transaction Arbolito sends is **simulated first**, **tagged**, and **capped** in code.
  - Nothing that may have moved money is retried blindly. Every paid call is quoted first, for free.
  - Every new money path is rehearsed on an **anvil fork of Celo mainnet** first. That covers the guard, the rules runner and the peso guardian, run against the deployed contract.
- **Tests:** about 735 TypeScript unit tests and 125 Solidity tests (`pnpm test`, offline), plus database tests and fork tests against real mainnet state.
- **The full design:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). It covers components, wallets and keys, every money flow as a sequence diagram, the ProofBundle, the safety model, the data model and testing.

## Repo map
| Path | What |
|---|---|
| `apps/web` | Website, MiniPay Mini App (`/app`), receipts (`/r`), payout statements (`/payouts`), `/agent`, `/metrics`, `/desk`, the Mini App's API, the x402 API, MCP and A2A |
| `apps/agent` | Telegram bot, the rules runner, the payroll runner, the Western Union runner, agent purchases |
| `apps/desk` | Arbolito Desk: price feed, Stitch supervisor, risk officer, rebalancer, ledger |
| `packages/router` | Uniswap v3 and Textile RFQ adapters, the route planner, the executor |
| `packages/proof` | ProofBundle schema, canonical hashing, anchoring, verification |
| `packages/rules` | Standing rules (send, split, guardian) and payroll schedules: types, signed text, schedule, decisions, the runner |
| `packages/x402` | x402 v1 client (pays buy), v2 client (pays other agents), the seller (Arbolito's paid API) |
| `packages/competitors` | Reading Western Union in a browser rented through buy |
| `packages/chain` | Clients, the guarded sender (caps, attribution, simulation), guard encoders, ERC-8004 reputation |
| `packages/llm`, `packages/db`, `packages/config` | Chat agent and tools, Postgres schema, verified config |
| `contracts/` | ArbolitoReceipts, ArbolitoGuard (Foundry) |

## Run it locally

`pnpm test` runs Solidity unit tests and TypeScript unit tests offline, with no `.env` or RPC required. `pnpm test:unit` (or a bare `vitest run`) runs only the TypeScript unit tests. Install dependencies and Solidity 0.8.28 once before going offline. Fork tests are opt-in (`pnpm contracts:test:fork`, `pnpm test:fork`) and need a Celo RPC; database tests (`pnpm test:db`) need a test database.
Needs Node 22+, pnpm and [Foundry](https://getfoundry.sh). forge-std is vendored, so a plain `git clone` is enough (no submodules).

```bash
pnpm install
pnpm test                 # Foundry tests + unit tests; offline, no .env needed
cp .env.example .env      # fill in what you need; every variable is documented there
pnpm quote wBRL wARS 200  # live quote from mainnet (read-only)
pnpm --filter @arbolito/web dev   # then open http://localhost:3000/app?mock=1
```

`VET402_API_KEY` is optional. When it is set, `payRequest` and `payV2` ask vet402 about the URL before signing. Only a BLOCK decision skips that payment. No key, no answer, or any other decision leaves the payment unchanged.
`VET402_BASE_URL` is optional. It sets the API base for those checks. The default is `https://vet402.com/api/v1`.

Other test sets need outside services:
- `pnpm test:db` needs `DATABASE_URL` (Postgres).
- `pnpm test:fork` needs `anvil` and a Celo RPC. It forks mainnet locally, and nothing is sent.
- `pnpm test:all` runs everything.

## More docs
| File | What's in it |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it's built: components, wallets, every money flow, safety, data, tests |
| [docs/SCOPE.md](docs/SCOPE.md) | What's done and what's left, edition 2 first |
| [docs/STATUS.md](docs/STATUS.md) | The build log, newest first |
| [docs/DESK-STRATEGY.md](docs/DESK-STRATEGY.md) | The desk's strategy, results and how to verify them |
| [docs/TEXTILE-WRITEUP.md](docs/TEXTILE-WRITEUP.md) | The desk write-up for Textile |
| [docs/04-reference.md](docs/04-reference.md) | Verified addresses, pools, endpoints and gotchas |
| [docs/08-judging-criteria.md](docs/08-judging-criteria.md) | Edition 1's official judging criteria |
