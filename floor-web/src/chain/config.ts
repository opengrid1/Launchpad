import { encodeAbiParameters, keccak256, parseAbi, type Address, type Hex } from "viem";

// Where the site reads from and writes to: the Floorlab contract on BNB Chain and the
// PancakeSwap Infinity contracts it trades through.
export const CHAIN_ID = 56;
export const ADDR = {
  pad: "0xce306993FfF926F21BE29c0C0CB3A8440B5cadc3",
  vault: "0x238a358808379702088667322f80aC48bAd5e6c4",
  manager: "0xa0FfB9c1CE1Fe56963B0321B32E7A0302114058b",
  bnbUsd: "0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE", // Chainlink BNB / USD
} as const satisfies Record<string, Address>;

export const EXPLORER = "https://bscscan.com";
export const RPCS = ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.binance.org", "https://bsc-dataseed1.defibit.io"];

/** The block Floorlab was deployed in; nothing happened on it before this. */
export const DEPLOY_BLOCK = 142208259n;
export const SUPPLY = 10n ** 27n;
export const SEED = 10n ** 12n; // the small amount every launch sends to start the floor
export const LP_FEE = 26104; // hundredths of a basis point
export const SPACING = 60;
export const STEP_TICKS = 2220; // one floor step, 25%
export const MIN_TICK = -887220;
export const HOOK_PARAMETERS = ("0x" + ((BigInt(SPACING) << 16n) | 5n).toString(16).padStart(64, "0")) as Hex;

export const padAbi = parseAbi([
  "struct Pool { address creator; uint48 createdAt; uint16 rung; uint48 synced; uint48 markAt; uint160 mark; int24 vaultTick; uint128 vaultL; uint128 wallL; uint128 curveL; uint64 unlockAt; uint256 vault; uint256 idle; uint256 feeTokens; uint256 creatorFunds; }",
  "function state(address token) view returns (Pool p, uint160 sqrtPrice)",
  "function count() view returns (uint256)",
  "function tokens(uint256) view returns (address)",
  "function fees() view returns (uint256)",
  "function startTick() view returns (int24)",
  "function admin() view returns (address)",
  "function launchesPaused() view returns (bool)",
  "function create(string n, string s, string uri, uint256 minOut) payable returns (address token)",
  "function buy(address token, uint256 minOut, uint256 deadline) payable returns (uint256 out)",
  "function sell(address token, uint256 amount, uint256 minOut, uint256 deadline) returns (uint256 out)",
  "function sellWithPermit(address token, uint256 amount, uint256 minOut, uint256 deadline, uint8 v, bytes32 r, bytes32 s) returns (uint256 out)",
  "function sync(address token)",
  "function withdrawTreasury(address token, uint256 amount, address to)",
  "function feeRecipient() view returns (address)",
  "function lpLock() view returns (uint32)",
  "function claimFees()",
  "function pause()",
  "function resume()",
  "function setFeeRecipient(address recipient)",
  "function setLpLock(uint32 lockSeconds)",
  "function collect(address token, uint16 liquidityBps, address recipient) returns (uint256 tokenAmount, uint256 pairAmount)",
  "event Created(address indexed token, address indexed creator, bytes32 indexed id, string name, string symbol, string uri, uint256 fee)",
  "event FloorRaised(address indexed token, uint256 rung, uint160 sqrtPrice)",
  "error Unknown()", "error Slippage()", "error Expired()", "error Zero()", "error TransferFailed()", "error NotCreator()", "error TooMuch()",
  "error NotAllowed()", "error LaunchesPaused()", "error NotProtocolAdmin()", "error InvalidParams()", "error LiquidityLocked()",
]);

export const tokenAbi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function contractURI() view returns (string)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function nonces(address) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
]);

export const managerAbi = parseAbi([
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee, uint16 protocolFee)",
]);

export const feedAbi = parseAbi(["function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)"]);

/** The id PancakeSwap gives a token's pool: the hash of its six-field pool key. */
export function poolIdOf(token: Address): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "uint24" }, { type: "bytes32" }],
      ["0x0000000000000000000000000000000000000000", token, ADDR.pad, ADDR.manager, LP_FEE, HOOK_PARAMETERS],
    ),
  );
}
