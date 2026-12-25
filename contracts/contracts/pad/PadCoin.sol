// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IHolderTracker, IPadVenue} from "./PadTypes.sol";

/// @notice What every launched coin is: a fixed 1B supply minted once to the
///         factory, no owner, no mint, no blacklist. Holders can burn.
abstract contract PadCoinBase is ERC20 {
    uint256 public constant SUPPLY = 1_000_000_000 ether;

    address public immutable factory;
    string public metadataURI;

    struct Init {
        string name;
        string symbol;
        string uri;
        address factory;
        address bank;
        address tracker;
        address poolManager;
        address hook;
        bool poolOnly;
    }

    constructor(Init memory i) ERC20(i.name, i.symbol) {
        factory = i.factory;
        metadataURI = i.uri;
        _mint(i.factory, SUPPLY);
    }

    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }
}

/// @title PadCoin
/// @notice The coin most launches get: a plain ERC-20 and nothing else. A
///         transfer runs no code outside this contract and nobody can change
///         how it behaves. Coins launched with holder rewards or pool only
///         need more, and are a PadCoinPlus instead.
contract PadCoin is PadCoinBase {
    constructor(Init memory i) PadCoinBase(i) {}

    /// @notice Always false: this coin can trade anywhere.
    function poolOnlyActive() external pure returns (bool) {
        return false;
    }
}

/// @title PadCoinPlus
/// @notice A coin launched with holder rewards, pool only, or both.
///
///         Holder rewards: every transfer reports to the tracker so rewards
///         follow live balances.
///
///         Pool only (fixed at launch): the coin trades on its own pool here
///         and nowhere else, so every trade pays the coin's fees.
///           - Transfers between wallets are never restricted.
///           - It cannot be sent to a pair or pool contract that lists it
///             (anything answering token0() / token1() with this coin).
///           - It only enters or leaves the Uniswap v4 PoolManager for a
///             trade on its own pool: the hook counts what each trade moves
///             and the coin checks every transfer against that count, so a v4
///             pool on another hook cannot be seeded or traded with the token.
///         Limits: a coin cannot see balances kept as claims inside the
///         PoolManager, nor a wrapper someone builds around it. Those never
///         touch a normal wallet or router, but they are outside this rule.
///         The platform admin can switch the protection off once, through the
///         factory, if it ever breaks something. It can never be switched
///         back on.
contract PadCoinPlus is PadCoinBase {
    address public immutable bank;
    /// @notice HolderVault, or zero when the coin has no holder rewards.
    address public immutable tracker;
    address public immutable poolManager;
    address public immutable hook;
    /// @notice True when the coin was launched pool only.
    bool public immutable poolOnly;
    /// @notice True once the platform admin switched the pool-only rule off, for good.
    bool public venueOff;

    error PoolOnly();
    error NotFactory();

    event PoolOnlyDisabled();

    constructor(Init memory i) PadCoinBase(i) {
        bank = i.bank;
        tracker = i.tracker;
        poolManager = i.poolManager;
        hook = i.hook;
        poolOnly = i.poolOnly;
    }

    /// @notice True while the coin only trades on its own pool.
    function poolOnlyActive() public view returns (bool) {
        return poolOnly && !venueOff;
    }

    function disablePoolOnly() external {
        if (msg.sender != factory) revert NotFactory();
        venueOff = true;
        emit PoolOnlyDisabled();
    }

    function _update(address from, address to, uint256 value) internal override {
        if (poolOnly && !venueOff && from != address(0) && to != address(0)) _checkVenue(from, to, value);
        super._update(from, to, value);
        if (tracker != address(0)) IHolderTracker(tracker).sync(from, to, value);
    }

    function _checkVenue(address from, address to, uint256 value) private {
        if (to == poolManager) {
            // the factory seeds the launch; anyone else pays in what a sell on the coin's pool owes
            if (from != factory) IPadVenue(hook).venueIn(value);
        } else if (from == poolManager) {
            // the bank takes its own buybacks and the factory takes liquidity it removes; anyone else takes
            // out what a buy on the coin's pool is owed
            if (to != bank && to != factory) IPadVenue(hook).venueOut(value);
        } else if (to.code.length != 0 && _listsThisCoin(to)) {
            revert PoolOnly();
        }
    }

    /// @dev A v2 / v3 style pair: it answers token0() and token1(), and one of them is this coin.
    function _listsThisCoin(address a) private view returns (bool) {
        (bool ok0, bytes memory r0) = a.staticcall{gas: 30_000}(abi.encodeWithSelector(0x0dfe1681));
        if (!ok0 || r0.length != 32) return false;
        (bool ok1, bytes memory r1) = a.staticcall{gas: 30_000}(abi.encodeWithSelector(0xd21220a7));
        if (!ok1 || r1.length != 32) return false;
        address self = address(this);
        return address(uint160(uint256(bytes32(r0)))) == self || address(uint160(uint256(bytes32(r1)))) == self;
    }
}

/// @notice Deploys coins for the factory, so the factory does not carry the
///         coins' creation code.
contract PadCoinDeployer {
    address public factory;
    address public immutable deployer;

    constructor() {
        deployer = msg.sender;
    }

    function init(address factory_) external {
        require(msg.sender == deployer && factory == address(0) && factory_ != address(0), "init");
        factory = factory_;
    }

    /// @dev A launch with neither holder rewards nor pool only gets the plain coin.
    function deploy(PadCoinBase.Init calldata i) external returns (address) {
        require(msg.sender == factory && i.factory == msg.sender, "not factory");
        return i.tracker == address(0) && !i.poolOnly ? address(new PadCoin(i)) : address(new PadCoinPlus(i));
    }
}
