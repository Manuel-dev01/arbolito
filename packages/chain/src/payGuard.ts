/**
 * ArbolitoPayGuard (v3). Contract: contracts/src/ArbolitoPayGuard.sol.
 *
 * The guard is the Textile taker for payouts the agent makes on a payer's behalf:
 *   1. the payer's wallet sends `USDT.approve(guard, bounded)` and `setup(config, operator, expiry)`
 *   2. per payment the operator sends `stage` (dollars into the guard, within the caps), gets a firm
 *      Textile quote with taker = guard (proved with `payGuardTakerProof`), then sends `fill`
 *   3. `unstage` returns staged dollars at any time; a fill after it simply reverts (NotStaged)
 *
 * Amounts are bigint atomic units throughout.
 */
import { concat, decodeEventLog, encodeFunctionData, hashTypedData, parseAbi, type Address, type Hex, type LocalAccount, type PublicClient, type TransactionReceipt } from "viem";
import { CONTRACTS, TOKENS } from "@arbolito/config";

export const payGuardAbi = parseAbi([
  "struct TokenLimit { address token; uint128 maxPerTx; uint128 maxPerDay; }",
  "struct Recipient { address recipient; bool allowed; }",
  "struct FloorSet { address sellToken; address buyToken; uint128 amountIn; uint128 amountOut; }",
  "struct Config { address account; bool paused; TokenLimit[] limits; Recipient[] recipients; FloorSet[] floors; }",
  "struct FillParams { address account; address sellToken; uint256 amountIn; address buyToken; uint256 minOut; address recipient; bytes swapData; }",
  "constructor(address reactor, address[] sellTokens, address[] buyTokens)",
  "function setup(Config c, address operator, uint64 expiry)",
  "function configure(Config c)",
  "function setOperator(address operator, uint64 expiry)",
  "function revokeOperator()",
  "function pause(address account)",
  "function unstage(address account, address token) returns (uint256)",
  "function stage(address account, address token, uint256 amount)",
  "function fill(FillParams p) returns (uint256 received)",
  "function isValidSignature(bytes32 hash, bytes sig) view returns (bytes4)",
  "function isActiveOperator(address account, address who) view returns (bool)",
  "function operatorOf(address account) view returns (address operator, uint64 expiry, bool active)",
  "function settings(address account) view returns (bool configured, bool paused)",
  "function limits(address account, address token) view returns (uint128 maxPerTx, uint128 maxPerDay)",
  "function spentToday(address account, address token) view returns (uint256)",
  "function isRecipient(address account, address recipient) view returns (bool)",
  "function floorOf(address account, address sellToken, address buyToken) view returns (uint128 amountIn, uint128 amountOut)",
  "function floorOut(address account, address sellToken, address buyToken, uint256 amountIn) view returns (uint256)",
  "function staged(address account, address token) view returns (uint256)",
  "function totalStaged(address token) view returns (uint256)",
  "function reactor() view returns (address)",
  "function isSellToken(address token) view returns (bool)",
  "function isBuyToken(address token) view returns (bool)",
  "event Staged(address indexed account, address indexed token, address by, uint256 amount)",
  "event Unstaged(address indexed account, address indexed token, address by, uint256 amount)",
  "event Paid(address indexed account, address indexed recipient, address indexed buyToken, address sellToken, address by, uint256 spent, uint256 received, uint256 minOut, uint256 floor)",
  "event OperatorSet(address indexed account, address indexed operator, uint64 expiry)",
  "error NotOperator(address caller, address account)",
  "error NotConfigured(address account)",
  "error AccountPaused(address account)",
  "error NotRecipient(address recipient)",
  "error NoFloor(address sellToken, address buyToken)",
  "error MinOutBelowFloor(uint256 minOut, uint256 floor)",
  "error ExceedsTxCap(address token, uint256 amount, uint256 cap)",
  "error ExceedsDayCap(address token, uint256 spentToday, uint256 cap)",
  "error NotStaged(uint256 amount, uint256 staged)",
  "error ReceivedTooLittle(uint256 received, uint256 minOut)",
  "error BadSwapCall(bytes4 selector)",
]);

/** The local currencies a payout can be paid in (Textile corridors against USD₮ on Celo, plus Ripio's pesos). */
export const PAY_GUARD_BUY = ["cNGN", "wARS", "wBRL", "wCOP", "wMXN"] as const;
export type PayGuardBuy = (typeof PAY_GUARD_BUY)[number];

/** reactor, sell tokens (USD₮ only), buy tokens. */
export function payGuardConstructorArgs() {
  return [CONTRACTS.textile.limitOrderReactor as Address, [TOKENS.USDT.address as Address], PAY_GUARD_BUY.map((s) => TOKENS[s].address as Address)] as const;
}

export interface PayGuardSetup {
  account: Address;
  /** USD₮ per payment and per UTC day, 6 decimals. */
  maxPerPayment: bigint;
  maxPerDay: bigint;
  payees: Address[];
  /** At least `amountOut` of the local token for `amountIn` USD₮ (the payer's minimum rate). */
  floors: { buy: PayGuardBuy; amountIn: bigint; amountOut: bigint }[];
  operator: Address;
  /** Unix seconds. */
  expiry: bigint;
}

/** Sent by the payer's own wallet. */
export function encodePayGuardSetup(s: PayGuardSetup): Hex {
  const usdt = TOKENS.USDT.address as Address;
  return encodeFunctionData({
    abi: payGuardAbi,
    functionName: "setup",
    args: [
      {
        account: s.account,
        paused: false,
        limits: [{ token: usdt, maxPerTx: s.maxPerPayment, maxPerDay: s.maxPerDay }],
        recipients: s.payees.map((recipient) => ({ recipient, allowed: true })),
        floors: s.floors.map((f) => ({ sellToken: usdt, buyToken: TOKENS[f.buy].address as Address, amountIn: f.amountIn, amountOut: f.amountOut })),
      },
      s.operator,
      s.expiry,
    ],
  });
}

export const encodePayGuardRevoke = (): Hex => encodeFunctionData({ abi: payGuardAbi, functionName: "revokeOperator" });
export const encodePayGuardStage = (account: Address, amount: bigint): Hex =>
  encodeFunctionData({ abi: payGuardAbi, functionName: "stage", args: [account, TOKENS.USDT.address as Address, amount] });
export const encodePayGuardUnstage = (account: Address): Hex =>
  encodeFunctionData({ abi: payGuardAbi, functionName: "unstage", args: [account, TOKENS.USDT.address as Address] });

export interface PayGuardFill {
  account: Address;
  amountIn: bigint;
  buy: Address;
  minOut: bigint;
  recipient: Address;
  swapData: Hex;
}

export const encodePayGuardFill = (f: PayGuardFill): Hex =>
  encodeFunctionData({
    abi: payGuardAbi,
    functionName: "fill",
    args: [{ account: f.account, sellToken: TOKENS.USDT.address as Address, amountIn: f.amountIn, buyToken: f.buy, minOut: f.minOut, recipient: f.recipient, swapData: f.swapData }],
  });

export interface PayGuardState {
  configured: boolean;
  paused: boolean;
  operator: Address;
  expiry: bigint;
  operatorActive: boolean;
  maxPerPayment: bigint;
  maxPerDay: bigint;
  spentToday: bigint;
  staged: bigint;
  /** The guard's allowance from the account, USD₮. */
  allowance: bigint;
  floors: Partial<Record<PayGuardBuy, { amountIn: bigint; amountOut: bigint }>>;
}

const erc20Allowance = parseAbi(["function allowance(address owner, address spender) view returns (uint256)"]);

export async function readPayGuard(client: PublicClient, guard: Address, account: Address): Promise<PayGuardState> {
  const usdt = TOKENS.USDT.address as Address;
  const call = <T>(functionName: string, args: readonly unknown[]) => client.readContract({ address: guard, abi: payGuardAbi, functionName, args } as never) as Promise<T>;
  const [settings, op, lim, spent, staged, allowance, ...floors] = await Promise.all([
    call<readonly [boolean, boolean]>("settings", [account]),
    call<readonly [Address, bigint, boolean]>("operatorOf", [account]),
    call<readonly [bigint, bigint]>("limits", [account, usdt]),
    call<bigint>("spentToday", [account, usdt]),
    call<bigint>("staged", [account, usdt]),
    client.readContract({ address: usdt, abi: erc20Allowance, functionName: "allowance", args: [account, guard] }),
    ...PAY_GUARD_BUY.map((s) => call<readonly [bigint, bigint]>("floorOf", [account, usdt, TOKENS[s].address])),
  ]);
  const f: PayGuardState["floors"] = {};
  PAY_GUARD_BUY.forEach((s, i) => {
    const [amountIn, amountOut] = floors[i]!;
    if (amountOut > 0n) f[s] = { amountIn, amountOut };
  });
  return {
    configured: settings[0],
    paused: settings[1],
    operator: op[0],
    expiry: op[1],
    operatorActive: op[2],
    maxPerPayment: lim[0],
    maxPerDay: lim[1],
    spentToday: spent,
    staged,
    allowance,
    floors: f,
  };
}

export const readPayGuardIsRecipient = (client: PublicClient, guard: Address, account: Address, who: Address) =>
  client.readContract({ address: guard, abi: payGuardAbi, functionName: "isRecipient", args: [account, who] });

/** The Paid event of a fill, or null. */
export function paidInReceipt(receipt: Pick<TransactionReceipt, "logs">, guard: Address) {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== guard.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: payGuardAbi, data: log.data, topics: log.topics });
      if (ev.eventName === "Paid") return ev.args;
    } catch {
      /* another event */
    }
  }
  return null;
}

const TAKER_CONTROL = {
  TakerControl: [
    { name: "taker", type: "address" },
    { name: "chainId", type: "uint256" },
    { name: "nonce", type: "bytes32" },
    { name: "issuedAt", type: "uint256" },
  ],
} as const;

/**
 * Textile's TakerControl for taker = the guard, signed by the account's operator. The guard checks
 * it through EIP-1271: the signature is abi.encodePacked(account, r, s, v).
 */
export async function payGuardTakerProof(operator: LocalAccount, guard: Address, account: Address, chainId: number, nonce: Hex, issuedAt: number) {
  const typed = {
    domain: { name: "Textile Taker Control", version: "1", chainId },
    types: TAKER_CONTROL,
    primaryType: "TakerControl" as const,
    message: { taker: guard, chainId: BigInt(chainId), nonce, issuedAt: BigInt(issuedAt) },
  };
  const ecdsa = await operator.signTypedData(typed);
  return { nonce, issuedAt, signature: concat([account, ecdsa]), hash: hashTypedData(typed) };
}
