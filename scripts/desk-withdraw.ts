/**
 * Move the desk's inventory back to the founder's own wallet (winding the desk down).
 *   pnpm desk:withdraw 0xAbc…                 shows the plan (no transaction)
 *   pnpm desk:withdraw 0xAbc… --fork <rpc>    rehearse on an anvil fork
 *   pnpm desk:withdraw 0xAbc… --live [--yes]  Celo mainnet
 *   --only USDT,USAT                          just these tokens
 * Sends each token whole, except 1 USDT kept for gas. Only to the founder's address in
 * packages/config/src/team.ts. Refuses a live run while the desk is still quoting (the feed's /state):
 * a signed quote the wallet can't cover would fail on the person who took it. Every send goes through
 * sendGuarded (caps, simulation, ERC-8021 suffix), nothing is retried, the first failure stops the
 * run, and a re-run sends only what is still there.
 */
import { appendFileSync } from "node:fs";
import { encodeFunctionData, erc20Abi, formatUnits, getAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { TEAM_WALLETS, TOKENS, loadEnv, txUrl } from "@arbolito/config";
import { FileLedger, MemoryLedger, formatUsd, makePublicClient, makeWalletClient, sendGuarded } from "@arbolito/chain";
import { confirm, flagValue, forkUrl, hasFlag, positional, runMain } from "./lib/cli";

const SYMS = ["USDT", "USAT", "wARS", "wBRL", "wCOP", "wMXN"] as const;
type Sym = (typeof SYMS)[number];
const KEEP_USDT = 1_000_000n;
/** Below this an asset is dust and stays. */
const DUST_MICROS = 100_000n;

interface Feed {
  stitch?: { running?: boolean };
  corridors: { pair: string; decisions: { action: string; fiatPerUsd?: number }[] }[];
}

runMain(async () => {
  const [dest] = positional();
  if (!dest || getAddress(dest) !== getAddress(TEAM_WALLETS.founderMiniPay)) throw new Error("usage: pnpm desk:withdraw <the founder's wallet> [--fork <rpc> | --live [--yes]] [--only USDT,USAT]");
  const to = getAddress(dest);
  const fork = forkUrl();
  const live = hasFlag("live");
  if (fork && live) throw new Error("Pass either --live or --fork, not both");
  const env = loadEnv();
  if (!env.DESK_PRIVATE_KEY) throw new Error("DESK_PRIVATE_KEY is not set");
  const desk = privateKeyToAccount(env.DESK_PRIVATE_KEY as Hex);
  const opts = fork ? { rpcUrl: fork, pollingInterval: 200 } : {};
  const publicClient = makePublicClient(opts);
  const bal = (s: Sym, a: Address) => publicClient.readContract({ address: TOKENS[s].address as Address, abi: erc20Abi, functionName: "balanceOf", args: [a] });

  const res = await fetch(`${env.DESK_FEED_PUBLIC_URL.replace(/\/$/, "")}/state`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`desk feed /state answered ${res.status}: can't tell whether the desk is still quoting`);
  const feed = (await res.json()) as Feed;
  const usdMicros = (s: Sym, amount: bigint): bigint => {
    if (s === "USDT" || s === "USAT") return amount;
    const per = feed.corridors.find((c) => c.pair === `${s.toLowerCase()}-usdt`)?.decisions.findLast((d) => d.action === "publish" && d.fiatPerUsd)?.fiatPerUsd;
    if (!per) throw new Error(`no desk price for ${s}: can't value the send`);
    return BigInt(Math.round((Number(formatUnits(amount, TOKENS[s].decimals)) / per) * 1e6));
  };

  const only = flagValue("only")?.split(",").map((s) => s.trim().toLowerCase());
  const sends: { sym: Sym; amount: bigint; usd: bigint }[] = [];
  for (const sym of SYMS) {
    if (only && !only.includes(sym.toLowerCase())) continue;
    const held = await bal(sym, desk.address);
    const amount = sym === "USDT" ? (held > KEEP_USDT ? held - KEEP_USDT : 0n) : held;
    if (amount === 0n) continue;
    const usd = usdMicros(sym, amount);
    if (usd >= DUST_MICROS) sends.push({ sym, amount, usd });
  }
  console.log(`${fork ? `anvil fork ${fork}` : "Celo mainnet"}: desk ${desk.address} → founder ${to}`);
  for (const s of sends) console.log(`  ${formatUnits(s.amount, TOKENS[s.sym].decimals)} ${s.sym} ≈ ${formatUsd(s.usd)}`);
  console.log(`  total ≈ ${formatUsd(sends.reduce((a, s) => a + s.usd, 0n))}; desk ${feed.stitch ? "STILL QUOTING" : "not quoting"}`);
  if (!fork && !live) return console.log("\nPlan only. Re-run with --fork <rpc> to rehearse, or --live once approved.");
  if (live && feed.stitch) throw new Error("the desk is still quoting: switch Stitch off on desk-feed first");
  if (live && !(await confirm(`Send all of the above to ${to} on Celo mainnet?`))) return console.log("Cancelled.");

  const walletClient = makeWalletClient(desk, opts);
  const ledger = fork ? new MemoryLedger() : new FileLedger();
  for (const s of sends) {
    const human = formatUnits(s.amount, TOKENS[s.sym].decimals);
    const before = await bal(s.sym, to);
    const r = await sendGuarded({
      mode: fork ? "fork" : "live",
      live,
      publicClient,
      walletClient,
      to: TOKENS[s.sym].address as Address,
      data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, s.amount] }),
      usdMicros: s.usd,
      purpose: `desk → founder withdrawal ${human} ${s.sym}`,
      ...(fork ? {} : { feeCurrency: "USDT" }),
      ledger,
    });
    console.log(`sent ${human} ${s.sym}: ${fork ? r.hash : txUrl(r.hash)}`);
    if (fork) console.log(`  received ${formatUnits((await bal(s.sym, to)) - before, TOKENS[s.sym].decimals)} ${s.sym}`);
    if (live) appendFileSync("docs/TREASURY.md", `| ${new Date().toISOString().slice(0, 16).replace("T", " ")} | desk → founder withdrawal | ${to} | ${human} ${s.sym} | [tx](${txUrl(r.hash)}) |\n`);
  }
});
