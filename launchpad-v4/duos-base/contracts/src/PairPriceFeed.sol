// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {IPairPriceSource} from "./PairPriceSources.sol";

/// @notice Pair's price feed for coins that live on other chains. One contract holds every coin's USD price; Pair's price
/// service pushes them in batches from the median of public exchange prices, whenever a coin moves past its threshold.
/// A price counts only while the service is alive: every push stamps a heartbeat, and a price is served only while that
/// heartbeat is at most `heartbeatWindow` old and the price itself at most `maxAge` old. If the service stops, every pool
/// that reads this feed stops trading within `heartbeatWindow`.
/// The owner adds coins and names the pusher; the pusher only writes prices. Neither can touch a pool or its reserve.
contract PairPriceFeed {
    struct Price {
        uint128 price; // USD, 18 decimals
        uint32 confBps; // spread of the exchange prices behind it, in basis points of the price
        uint64 updatedAt;
    }

    address public immutable owner;
    uint256 public immutable heartbeatWindow;
    uint256 public immutable maxAge;

    address public pusher;
    uint64 public heartbeat;
    Price[] internal prices;
    string[] public symbols;
    address[] public sources;

    error Unauthorized();
    error Invalid();
    error NoPrice();
    error ServiceDown();
    error StalePrice();

    event PusherSet(address pusher);
    event AssetAdded(uint256 indexed id, string symbol, address source);

    constructor(address owner_, address pusher_, uint256 heartbeatWindow_, uint256 maxAge_) {
        if (owner_ == address(0) || heartbeatWindow_ == 0 || maxAge_ < heartbeatWindow_) revert Invalid();
        owner = owner_;
        pusher = pusher_;
        heartbeatWindow = heartbeatWindow_;
        maxAge = maxAge_;
        emit PusherSet(pusher_);
    }

    function setPusher(address pusher_) external {
        if (msg.sender != owner) revert Unauthorized();
        pusher = pusher_;
        emit PusherSet(pusher_);
    }

    /// @notice Registers coins and deploys each one's price source (what a pair pool reads), in one transaction.
    function addAssets(string[] calldata symbols_) external returns (address[] memory added) {
        if (msg.sender != owner) revert Unauthorized();
        added = new address[](symbols_.length);
        for (uint256 i; i < symbols_.length; i++) {
            uint256 id = prices.length;
            if (id > type(uint16).max) revert Invalid();
            prices.push();
            symbols.push(symbols_[i]);
            address s = address(new PairFeedSource(id));
            sources.push(s);
            added[i] = s;
            emit AssetAdded(id, symbols_[i], s);
        }
    }

    function assetCount() external view returns (uint256) {
        return prices.length;
    }

    /// @notice Writes prices. Each word carries two updates of 128 bits, low half first:
    /// id (16 bits) | confBps (16 bits) | price in USD with 18 decimals (96 bits). An all-zero half is skipped.
    /// Every call stamps the heartbeat, so an empty call proves the service is alive.
    function push(uint256[] calldata words) external {
        if (msg.sender != pusher) revert Unauthorized();
        uint256 n = prices.length;
        uint64 now_ = uint64(block.timestamp);
        for (uint256 i; i < words.length; i++) {
            uint256 w = words[i];
            for (uint256 h; h < 2; h++) {
                uint256 u = h == 0 ? w & type(uint128).max : w >> 128;
                if (u == 0) continue;
                uint256 id = u & 0xffff;
                uint256 price = u >> 32;
                if (id >= n || price == 0) revert Invalid();
                prices[id] = Price(uint128(price), uint32((u >> 16) & 0xffff), now_);
            }
        }
        heartbeat = now_;
    }

    /// @notice A coin's price, its confidence band (both 18 decimals) and when it was pushed; reverts unless both the
    /// service and the price are fresh.
    function read(uint256 id) public view returns (uint256 price, uint256 conf, uint256 updatedAt) {
        if (id >= prices.length) revert Invalid();
        Price memory p = prices[id];
        if (p.price == 0) revert NoPrice();
        if (block.timestamp > uint256(heartbeat) + heartbeatWindow) revert ServiceDown();
        if (block.timestamp > uint256(p.updatedAt) + maxAge) revert StalePrice();
        return (p.price, (uint256(p.price) * p.confBps) / 10_000, p.updatedAt);
    }

    /// @notice The stored values without the freshness checks, for monitoring.
    function raw(uint256 id) external view returns (Price memory) {
        return prices[id];
    }
}

/// @notice One coin's price from the Pair price feed, in the shape every pair pool reads (IPairPriceSource).
contract PairFeedSource is IPairPriceSource {
    PairPriceFeed public immutable feed;
    uint256 public immutable id;

    constructor(uint256 id_) {
        feed = PairPriceFeed(msg.sender);
        id = id_;
    }

    function symbol() external view returns (string memory) {
        return feed.symbols(id);
    }

    function latest() external view returns (uint256, uint256, uint256) {
        return feed.read(id);
    }
}
