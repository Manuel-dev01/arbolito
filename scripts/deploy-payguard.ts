/**
 * pnpm deploy:payguard [--live | --fork <rpc>] [--fee-usdt] [--yes]
 * Deploys ArbolitoPayGuard (contracts/src/ArbolitoPayGuard.sol) from OPS_PRIVATE_KEY. Ownerless and
 * immutable: its constructor pins Textile's LimitOrderReactor, USD₮ as the only sell token, and the
 * local currencies a payout can pay (payGuardConstructorArgs).
 *
 * - no flag:  the plan and a gas estimate (no transaction)
 * - --fork:   the same deploy on an anvil fork (rehearsal), then an EIP-1271 check of the taker proof
 * - --live:   Celo mainnet (founder go-ahead first); attribution appended
 * - --fee-usdt: pay the gas in USD₮ (Celo fee abstraction) instead of CELO
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { encodeDeployData, formatEther, formatGwei, getAddress, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { addressUrl, findRepoRoot, loadEnv, txUrl } from "@arbolito/config";
import { FORK_ATTRIBUTION_CODE, feeCurrencyFor, makePublicClient, makeWalletClient, payGuardAbi, payGuardConstructorArgs, sendGuarded, withAttribution } from "@arbolito/chain";
import { confirm, forkUrl, hasFlag, opsAccount, runMain } from "./lib/cli";

function bytecode(): Hex {
  const path = join(findRepoRoot(), "contracts", "out", "ArbolitoPayGuard.sol", "ArbolitoPayGuard.json");
  return (JSON.parse(readFileSync(path, "utf8")) as { bytecode: { object: Hex } }).bytecode.object;
}

runMain(async () => {
  const fork = forkUrl();
  const live = hasFlag("live");
  if (fork && live) throw new Error("Pass either --live or --fork, not both");
  const env = loadEnv();
  if (!env.ARBOLITO_OPERATOR_PRIVATE_KEY) throw new Error("ARBOLITO_OPERATOR_PRIVATE_KEY is missing: the pay guard uses the same operator as ArbolitoGuard");
  const operator = privateKeyToAccount(env.ARBOLITO_OPERATOR_PRIVATE_KEY as Hex).address;
  const account = opsAccount();
  const clientOpts = fork ? { rpcUrl: fork, pollingInterval: 200 } : {};
  const publicClient = makePublicClient(clientOpts);
  const args = payGuardConstructorArgs();
  const data = encodeDeployData({ abi: payGuardAbi, bytecode: bytecode(), args });

  const feeUsdt = hasFlag("fee-usdt");
  if (feeUsdt && fork) throw new Error("anvil can't simulate fee-currency transactions: rehearse with CELO on the fork");
  const feeCurrency = feeUsdt ? feeCurrencyFor("USDT") : undefined;
  const [celo, gas, gasPrice, block, tip] = await Promise.all([
    publicClient.getBalance({ address: account.address }),
    publicClient.estimateGas({ account, data: withAttribution(data, env.ATTRIBUTION_CODE ?? FORK_ATTRIBUTION_CODE), ...(feeCurrency ? { feeCurrency } : {}) } as never),
    publicClient.getGasPrice(),
    publicClient.getBlock(),
    publicClient.estimateMaxPriorityFeePerGas(),
  ]);
  const fees = { maxFeePerGas: ((block.baseFeePerGas ?? gasPrice) * 5n) / 4n + tip, maxPriorityFeePerGas: tip };
  console.log(`Deploy ArbolitoPayGuard to ${fork ? `anvil fork ${fork}` : "Celo mainnet"}
  from         ${account.address} (CELO ${formatEther(celo)})
  gas estimate ${gas} at ${formatGwei(gasPrice)} gwei ≈ ${formatEther(gas * gasPrice)} CELO (worst case ${formatEther(gas * fees.maxFeePerGas)})${feeUsdt ? ", paid in USD₮" : ""}
  reactor      ${args[0]}
  sell         ${args[1].join(", ")}
  buy          ${args[2].join(", ")}
  operator     ${operator} (named later by each payer, never by the deployer)
  attribution  ${env.ATTRIBUTION_CODE ?? (fork ? `${FORK_ATTRIBUTION_CODE} (fork placeholder)` : "(missing: live send will refuse)")}
  value moved  $0`);
  if (!feeUsdt && celo < gas * fees.maxFeePerGas) console.log(`\nNot enough CELO for the worst case: needs ${formatEther(gas * fees.maxFeePerGas - celo)} more.`);
  if (!fork && !live) return console.log("\nDry run only. Re-run with --fork <rpc> to rehearse, or --live after the go-ahead.");
  if (!(await confirm(`\n${fork ? "This deploys on the anvil fork." : "This sends a real Celo mainnet transaction."}`, "deploy"))) return console.log("Aborted. Nothing was sent.");

  const { hash, receipt } = await sendGuarded({
    mode: fork ? "fork" : "live",
    live: !fork,
    publicClient,
    walletClient: makeWalletClient(account, clientOpts),
    data,
    usdMicros: 0n,
    purpose: "deploy ArbolitoPayGuard",
    ...(feeUsdt ? { feeCurrency: "USDT" as const } : { fees }),
  });
  const guard = getAddress(receipt.contractAddress!);
  console.log(`\nDeployed: ${fork ? guard : addressUrl(guard)}\ntx: ${fork ? hash : txUrl(hash)} (block ${receipt.blockNumber}, gas used ${receipt.gasUsed})`);
  let reactor: string | undefined;
  for (let i = 0; i < 10 && !reactor; i++) {
    reactor = await publicClient.readContract({ address: guard, abi: payGuardAbi, functionName: "reactor" }).catch(() => undefined);
    if (!reactor) await new Promise((r) => setTimeout(r, 2_000));
  }
  const tokens = await Promise.all([
    ...args[1].map((t) => publicClient.readContract({ address: guard, abi: payGuardAbi, functionName: "isSellToken", args: [t] })),
    ...args[2].map((t) => publicClient.readContract({ address: guard, abi: payGuardAbi, functionName: "isBuyToken", args: [t] })),
  ]);
  console.log(`check: reactor ${reactor === args[0] ? "ok" : "MISMATCH"}, tokens ${tokens.every(Boolean) ? "ok" : "MISMATCH"}`);
  if (!fork) console.log(`Next: PAY_GUARD_ADDRESS=${guard} in .env, on Vercel and on arbolito-bot; record it in docs/04-reference.md.`);
});
