import { encodeAbiParameters, keccak256, parseAbi, type Address, type Hex } from "viem";

// Where the site reads from and writes to: the FloorFactory contract on X Layer and the
// Uniswap v4 PoolManager it trades through.
export const CHAIN_ID = 196;
export const ADDR = {
  pad: "0x89f2631cAff309e6c753780f9FB3b5CfA0782800",
  // Uniswap v4 keeps every pool's tokens in the PoolManager itself
  vault: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
  manager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
  bnbUsd: "0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE", // OKB / USD price feed, 8 decimals
} as const satisfies Record<string, Address>;

export const EXPLORER = "https://www.oklink.com/x-layer";
/** The chain's public RPCs, then this site's own way to them for a visitor whose address they refuse. */
export const RPCS = ["https://rpc.xlayer.tech", "https://xlayerrpc.okx.com", "https://xlayer.drpc.org", "/api/rpc"];
/** Event history a stretch at a time, kept at the edge (api/logs.js): X Layer's RPCs answer 100 blocks a request. */
export const LOGS_API = "/api/logs";

/** The block FloorFactory was deployed in; nothing happened on it before this. */
export const DEPLOY_BLOCK = 79840720n;
export const SUPPLY = 10n ** 27n;
export const SEED = 10n ** 12n; // the small amount every launch sends to start the floor
export const LP_FEE = 30000; // the pool fee, 3%, in hundredths of a basis point
export const SPACING = 60;
export const STEP_TICKS = 2220; // one floor step, 25%
export const MIN_TICK = -887220;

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
  "function uri() view returns (string)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function nonces(address) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
]);

export const managerAbi = parseAbi([
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
]);

export const feedAbi = parseAbi(["function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)"]);

/** The id Uniswap v4 gives a token's pool: the hash of its five-field pool key. */
export function poolIdOf(token: Address): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      ["0x0000000000000000000000000000000000000000", token, LP_FEE, SPACING, ADDR.pad],
    ),
  );
}
