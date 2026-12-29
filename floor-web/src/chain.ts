import { createPublicClient, fallback, http, parseAbi, type Address } from "viem";
import { bsc } from "viem/chains";

/** The Floorlab deployment on BNB Chain (floor-contracts/deployments/bnb-mainnet.json). */
export const DEP = {
  chainId: 56,
  floorlab: "0xce306993FfF926F21BE29c0C0CB3A8440B5cadc3" as Address,
  vault: "0x238a358808379702088667322f80aC48bAd5e6c4" as Address,
  manager: "0xa0FfB9c1CE1Fe56963B0321B32E7A0302114058b" as Address,
  cas20Factory: "0xCA5f000000000000000000000000000000000000" as Address,
  admin: "0x5DdDEa56774f01fc9d207BBD7B7633596a2f4A0b" as Address,
  explorer: "https://bscscan.com",
};

export const CHAIN = bsc;

/** Reads go to public BNB Chain nodes; the client batches them into one multicall. */
export const pc = createPublicClient({
  chain: bsc,
  transport: fallback([http("https://bsc-dataseed.binance.org"), http("https://bsc-rpc.publicnode.com"), http("https://bsc-dataseed1.defibit.io")]),
  batch: { multicall: true },
});

export const floorlabAbi = parseAbi([
  "struct Pool { address creator; uint48 createdAt; uint16 rung; uint48 synced; uint48 markAt; uint160 mark; int24 vaultTick; uint128 vaultL; uint128 wallL; uint128 curveL; uint64 unlockAt; uint256 vault; uint256 idle; uint256 feeTokens; uint256 creatorFunds; }",
  "function admin() view returns (address)",
  "function feeRecipient() view returns (address)",
  "function launchesPaused() view returns (bool)",
  "function lpLock() view returns (uint32)",
  "function fees() view returns (uint256)",
  "function count() view returns (uint256)",
  "function tokens(uint256) view returns (address)",
  "function startTick() view returns (int24)",
  "function LP_FEE() view returns (uint24)",
  "function state(address token) view returns (Pool p, uint160 sqrtPrice)",
  "function pause()",
  "function resume()",
  "function setFeeRecipient(address recipient)",
  "function setLpLock(uint32 lockSeconds)",
  "function collect(address token, uint16 liquidityBps, address recipient) returns (uint256 tokenAmount, uint256 pairAmount)",
  "function claimFees()",
  "function sync(address token)",
  "error Unknown()",
  "error Slippage()",
  "error Expired()",
  "error Zero()",
  "error TransferFailed()",
  "error NotCreator()",
  "error TooMuch()",
  "error NotAllowed()",
  "error BadSetup()",
  "error NotProtocolAdmin()",
  "error InvalidParams()",
  "error LaunchesPaused()",
  "error LiquidityLocked()",
]);

export const tokenAbi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function contractURI() view returns (string)",
]);

export const explorer = {
  address: (a: string) => `${DEP.explorer}/address/${a}`,
  tx: (h: string) => `${DEP.explorer}/tx/${h}`,
};
