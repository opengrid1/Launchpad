// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice A USD price with 18 decimals, its confidence band (18 decimals, 0 when the oracle gives none) and when it was
/// published. Implementations revert when the price is older than their own maximum age.
interface IPairPriceSource {
    function latest() external view returns (uint256 price, uint256 conf, uint256 updatedAt);
}

interface IChainlinkFeed {
    function decimals() external view returns (uint8);
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80);
}

/// @notice Chainlink Data Feed (push model: the network updates it on deviation or heartbeat).
contract ChainlinkPriceSource is IPairPriceSource {
    IChainlinkFeed public immutable feed;
    uint256 public immutable maxAge;
    uint256 private immutable scale;

    error StalePrice();
    error Invalid();

    constructor(IChainlinkFeed feed_, uint256 maxAge_) {
        uint8 d = feed_.decimals();
        if (d > 18 || maxAge_ == 0) revert Invalid();
        feed = feed_;
        maxAge = maxAge_;
        scale = 10 ** (18 - d);
    }

    function latest() external view returns (uint256, uint256, uint256) {
        (, int256 answer,, uint256 updatedAt,) = feed.latestRoundData();
        if (answer <= 0 || updatedAt == 0 || updatedAt > block.timestamp || block.timestamp - updatedAt > maxAge) {
            revert StalePrice();
        }
        return (uint256(answer) * scale, 0, updatedAt);
    }
}

interface IPythLike {
    struct Price {
        int64 price;
        uint64 conf;
        int32 expo;
        uint256 publishTime;
    }

    function getPriceUnsafe(bytes32 id) external view returns (Price memory);
}

/// @notice Pyth price feed (pull model: a price bot posts signed updates to the Pyth contract; this reads the stored one).
contract PythPriceSource is IPairPriceSource {
    IPythLike public immutable pyth;
    bytes32 public immutable id;
    uint256 public immutable maxAge;

    error StalePrice();
    error Invalid();

    constructor(IPythLike pyth_, bytes32 id_, uint256 maxAge_) {
        if (address(pyth_).code.length == 0 || id_ == bytes32(0) || maxAge_ == 0) revert Invalid();
        pyth = pyth_;
        id = id_;
        maxAge = maxAge_;
    }

    function latest() external view returns (uint256 price, uint256 conf, uint256 updatedAt) {
        IPythLike.Price memory p = pyth.getPriceUnsafe(id);
        if (p.price <= 0 || p.publishTime > block.timestamp || block.timestamp - p.publishTime > maxAge) revert StalePrice();
        price = uint256(uint64(p.price));
        conf = p.conf;
        if (p.expo >= 0) {
            uint256 s = 10 ** (18 + uint256(uint32(p.expo)));
            price *= s;
            conf *= s;
        } else {
            uint256 ne = uint256(uint32(-p.expo));
            if (ne <= 18) {
                uint256 s = 10 ** (18 - ne);
                price *= s;
                conf *= s;
            } else {
                uint256 s = 10 ** (ne - 18);
                price /= s;
                conf /= s;
            }
        }
        if (price == 0) revert Invalid();
        updatedAt = p.publishTime;
    }
}
