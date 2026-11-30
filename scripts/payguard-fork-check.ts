/**
 * pnpm payguard:fork-check <anvil rpc> <guard>
 * On an anvil fork only: a test wallet sets up ArbolitoPayGuard (approve + setup, as the Mini App
 * prepares them), the operator stages its dollars and signs Textile's TakerControl for taker = the
 * guard, and the guard's EIP-1271 check is read back. Then the wallet takes its dollars back.
 * Moves nothing real: it refuses to run against anything but a local fork.
 */
import { createTestClient, encodeFunctionData, http, parseAbi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";
import { TOKENS, loadEnv } from "@arbolito/config";
import { encodePayGuardSetup, encodePayGuardStage, encodePayGuardUnstage, makePublicClient, payGuardAbi, payGuardTakerProof, readPayGuard } from "@arbolito/chain";
import { takerControlNonce } from "@arbolito/router";
import { runMain } from "./lib/cli";

runMain(async () => {
  const [rpc, guardArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!rpc || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(rpc) || !guardArg) throw new Error("usage: payguard:fork-check http://127.0.0.1:<port> <guard> (a local anvil fork only)");
  const guard = guardArg as Address;
  const env = loadEnv();
  const operator = privateKeyToAccount(env.ARBOLITO_OPERATOR_PRIVATE_KEY as Hex);
  const pub = makePublicClient({ rpcUrl: rpc, pollingInterval: 200 });
  const test = createTestClient({ chain: celo, mode: "anvil", transport: http(rpc) });
  const usdt = TOKENS.USDT.address as Address;
  const payer = "0x00000000000000000000000000000000000a4b01" as Address;
  const payee = "0x00000000000000000000000000000000000a4b02" as Address;
  const pool = "0x5D8ef8B839be522b9E3d60a51EDB5837CD0b2391" as Address; // wARS/USDT pool: a USDT holder on the fork
  const erc20 = parseAbi(["function transfer(address,uint256) returns (bool)", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);

  const send = async (from: Address, to: Address, data: Hex) => {
    await test.impersonateAccount({ address: from });
    await test.setBalance({ address: from, value: 10n ** 18n });
    const hash = await test.request({ method: "eth_sendTransaction", params: [{ from, to, data }] } as never) as Hex;
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`fork tx to ${to} reverted`);
    return r;
  };

  await send(pool, usdt, encodeFunctionData({ abi: erc20, functionName: "transfer", args: [payer, 5_000_000n] }));
  await send(payer, usdt, encodeFunctionData({ abi: erc20, functionName: "approve", args: [guard, 5_000_000n] }));
  const expiry = BigInt(Math.floor(Date.now() / 1000) + 30 * 86_400);
  await send(payer, guard, encodePayGuardSetup({ account: payer, maxPerPayment: 2_000_000n, maxPerDay: 4_000_000n, payees: [payee], floors: [{ buy: "cNGN", amountIn: 1_000_000n, amountOut: 1_400_000_000n }], operator: operator.address, expiry }));
  const state = await readPayGuard(pub, guard, payer);
  console.log(`setup: configured ${state.configured}, operator active ${state.operatorActive}, per payment ${state.maxPerPayment}, per day ${state.maxPerDay}, cNGN floor ${state.floors.cNGN?.amountOut}`);

  await test.setBalance({ address: operator.address, value: 10n ** 18n });
  await send(operator.address, guard, encodePayGuardStage(payer, 1_200_000n));
  console.log(`staged: ${(await readPayGuard(pub, guard, payer)).staged} (guard holds ${await pub.readContract({ address: usdt, abi: erc20, functionName: "balanceOf", args: [guard] })})`);

  const proof = await payGuardTakerProof(operator, guard, payer, 42220, takerControlNonce(), Date.now());
  const magic = await pub.readContract({ address: guard, abi: payGuardAbi, functionName: "isValidSignature", args: [proof.hash, proof.signature] });
  console.log(`EIP-1271 for the taker proof: ${magic} (${magic === "0x1626ba7e" ? "valid" : "INVALID"}); signature ${(proof.signature.length - 2) / 2} bytes`);
  const forged = await payGuardTakerProof(privateKeyToAccount(`0x${"11".repeat(32)}`), guard, payer, 42220, takerControlNonce(), Date.now());
  const bad = await pub.readContract({ address: guard, abi: payGuardAbi, functionName: "isValidSignature", args: [forged.hash, forged.signature] });
  console.log(`EIP-1271 for a stranger's proof: ${bad} (${bad === "0xffffffff" ? "rejected" : "ACCEPTED"})`);

  await send(payer, guard, encodePayGuardUnstage(payer));
  console.log(`unstaged by the payer: staged ${(await readPayGuard(pub, guard, payer)).staged}, payer USDT ${await pub.readContract({ address: usdt, abi: erc20, functionName: "balanceOf", args: [payer] })}`);
});
