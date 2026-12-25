// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";

/// @notice The 25 modules a coin can be launched with, one bit each. The set
///         is frozen in the launch transaction.
library Mods {
    // Protection
    uint32 internal constant ANTI_SNIPE = 1 << 0;
    uint32 internal constant ANTI_MEV = 1 << 1;
    uint32 internal constant MAX_TX = 1 << 2;
    uint32 internal constant BACKED_FLOOR = 1 << 3;
    uint32 internal constant DEEPEN_LPS = 1 << 4;
    uint32 internal constant GATED_BUY = 1 << 5;
    uint32 internal constant AGENT_ONLY = 1 << 6;
    // Tokenomics
    uint32 internal constant BUYBACK_VESTING = 1 << 7;
    uint32 internal constant AUTO_BURN = 1 << 8;
    uint32 internal constant NFT_STRATEGY = 1 << 9;
    uint32 internal constant EVOLVE = 1 << 10;
    uint32 internal constant DAO = 1 << 11;
    uint32 internal constant FEE_FORWARD = 1 << 12;
    uint32 internal constant LOAN = 1 << 13;
    // Rewards
    uint32 internal constant HOLDER_AIRDROP = 1 << 14;
    uint32 internal constant HOOK_TO_CREATOR = 1 << 15;
    uint32 internal constant CREATOR_TO_HOOK = 1 << 16;
    uint32 internal constant BOSS_RAID = 1 << 17;
    uint32 internal constant KING_OF_HILL = 1 << 18;
    uint32 internal constant ATH_BREAKER = 1 << 19;
    uint32 internal constant MEMORY = 1 << 20;
    uint32 internal constant BUILDER_CODE = 1 << 21;
    // Trading fees
    uint32 internal constant DYNAMIC_FEES = 1 << 22;
    uint32 internal constant FIXED_FEES = 1 << 23;
    uint32 internal constant VELOCITY_FEE = 1 << 24;
    /// @dev A sell below the wallet's own buy price pays extra into the pot.
    uint32 internal constant JEET_TAX = 1 << 27;
    // Launch options
    /// @dev The coin only trades on its own pool here: copycat pools cannot receive it.
    uint32 internal constant POOL_ONLY = 1 << 25;
    /// @dev Set by the factory when a coin launches on more than one pair.
    uint32 internal constant MULTI_PAIR = 1 << 26;

    /// @dev Modules that run as a separate plugin contract.
    uint32 internal constant PLUGIN_MASK = GATED_BUY | AGENT_ONLY | NFT_STRATEGY | FEE_FORWARD | BOSS_RAID
        | KING_OF_HILL | ATH_BREAKER | MEMORY | BUILDER_CODE | VELOCITY_FEE | JEET_TAX;
}

/// @notice Where a share of the hook pot goes.
library SinkKind {
    uint8 internal constant BURN = 0; // buy the coin from its own pool and burn it
    uint8 internal constant DEEPEN = 1; // mint quote back into the launch range
    uint8 internal constant FLOOR = 2; // FloorVault
    uint8 internal constant AIRDROP = 3; // HolderVault, pro-rata to the coin's holders
    uint8 internal constant CREATOR = 4; // creator escrow, or the vesting vault
    uint8 internal constant PLUGIN = 5; // a plugin's own pot
}

struct Sink {
    uint8 kind;
    uint16 bps;
    address target; // PLUGIN only
}

/// @notice Per-pool fee and guard settings, fixed at launch (Evolve may move
///         `hookTaxBps` under its own caps).
struct PoolCfg {
    address coin;
    address quote;
    address creator;
    bool coinIs0;
    uint40 launchedAt;
    uint32 modules;
    uint16 hookTaxBps; // fixed tax, dynamic minimum, or Evolve's live fee
    uint16 dynMaxBps; // dynamic maximum
    uint16 dynSigmaBps; // depth saturation, 10_000 = the whole in-range depth
    uint16 snipeBps; // opening anti-snipe tax
    uint32 snipeWindow; // seconds
    uint16 maxTxBps; // of supply
    uint24 maxTxLiftTicks; // price ticks above launch where the cap lifts for good; 0 = it never lifts
    int24 tickLower; // launch position
    int24 tickUpper;
    int24 launchTick; // price tick at launch, higher = dearer coin
    uint128 liquidity; // launch position liquidity as seeded; the live figure is read from the PoolManager
    address lpOwner; // who the PoolManager records as the launch position's owner: the factory, or the v4 position manager
    bytes32 lpSalt; // and its salt: zero for the factory's own, the NFT id for one held as a position NFT
}

/// @notice What a plugin is told when it is attached to a pool.
struct AttachCtx {
    PoolId id;
    address coin;
    address quote;
    address creator;
    uint32 modules;
    uint16 hookTaxBps;
    int24 launchTick;
}

/// @notice A swap as a plugin sees it. Ticks are price ticks: higher always
///         means a dearer coin, whichever side of the pool the coin sits on.
struct SwapCtx {
    PoolId id;
    address coin;
    address quote;
    address trader; // the buyer the router names in hookData, else tx.origin
    address origin; // tx.origin, the wallet that signed
    bool isBuy;
    bool exactIn;
    bool exempt; // the creator's dev buy inside the launch transaction
    int24 tickBefore;
    uint256 amountSpecified; // absolute value
}

struct AfterCtx {
    int24 tickAfter;
    uint256 poolQuote; // quote that entered (buy) or left (sell) the pool
    uint256 coinAmount; // coins that left (buy) or entered (sell) the pool
    uint256 grossQuote; // quote the fee is charged on
    uint16 taxBps; // hook tax charged on this swap, without surcharges
}

library PluginCaps {
    uint8 internal constant BEFORE = 1; // guard and/or surcharge before the swap
    uint8 internal constant AFTER = 2; // sees the result, may refine its surcharge
    uint8 internal constant SINK = 4; // can receive a share of the hook pot
}

interface IPadPlugin {
    function caps() external view returns (uint8);
    function onAttach(AttachCtx calldata a, bytes calldata data) external;
    /// @return surchargeBps extra fee asked on this swap (lower bound)
    function beforeSwap(SwapCtx calldata c) external returns (uint16 surchargeBps);
    /// @return surchargeBps the refined surcharge, used when the fee is taken after the swap
    function afterSwap(SwapCtx calldata c, AfterCtx calldata a) external returns (uint16 surchargeBps);
    function onFunds(PoolId id, uint256 amount) external;
}

interface IPadHook {
    function poolCfg(PoolId id) external view returns (PoolCfg memory);
    function isPlugin(PoolId id, address plugin) external view returns (bool);
    function configure(PoolKey calldata key, PoolCfg calldata cfg, address[] calldata plugins, bytes[] calldata data) external;
    function setHookTax(PoolId id, uint16 bps) external;
    function plug(PoolId id, address plugin, bytes calldata data) external;
    function unplug(PoolId id, address plugin) external;
    function setHalted(address plugin, bool halted) external;
    function evolve() external view returns (address);
    function factory() external view returns (address);
}

interface IPadBank {
    function register(PoolKey calldata key, PoolCfg calldata cfg, Sink[] calldata sinks) external;
    function onFees(PoolId id, uint256 baseFee, uint256 potFee, uint160 sqrtPriceX96) external;
    function setSinks(PoolId id, Sink[] calldata sinks) external;
    function sinksOf(PoolId id) external view returns (Sink[] memory);
    function route(PoolId id, uint8 kind, uint256 amount) external;
    function deepened(PoolId id) external view returns (uint256);
    function poolOf(address coin) external view returns (PoolId);
    function poolsOf(address coin) external view returns (PoolId[] memory);
    function platformFeesOf(address coin) external view returns (uint256);
    function pushPlatformFees(address[] calldata coins, address recipient) external;
}

interface IPadFactory {
    function quoteUsd8(address quote) external view returns (uint256);
    function feeRecipient() external view returns (address);
    function admin() external view returns (address);
    function poolKeyOf(address coin) external view returns (PoolKey memory);
    function poolKeyFor(address coin, address quote) external view returns (PoolKey memory);
}

/// @notice What a pool-only coin asks the hook before it moves in or out of the PoolManager.
interface IPadVenue {
    function venueIn(uint256 amount) external;
    function venueOut(uint256 amount) external;
}

interface IPadCoin {
    function burn(uint256 amount) external;
    function totalSupply() external view returns (uint256);
    function balanceOf(address a) external view returns (uint256);
}

interface IHolderTracker {
    function sync(address from, address to, uint256 amount) external;
}

interface IAgentPass {
    function isAgent(address wallet) external view returns (bool);
}

interface IWETH {
    function deposit() external payable;
    function withdraw(uint256) external;
}
