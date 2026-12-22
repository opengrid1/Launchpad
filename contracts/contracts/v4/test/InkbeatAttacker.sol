// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IAttackRouter {
    function buy(address coin, bytes calldata route, uint256 minCoinOut) external payable returns (uint256);
    function sell(address coin, uint256 amountIn, bytes calldata route, uint256 minEthOut) external returns (uint256);
}

interface IAttackCoin {
    function approve(address, uint256) external returns (bool);
    function balanceOf(address) external view returns (uint256);
}

/// @notice Test only. Tries to take a reserve's money inside one transaction: buy, then sell in pieces so
///         that every piece sets off a catch, then sell the rest. Sends back whatever ETH is left.
contract InkbeatAttacker {
    receive() external payable {}

    /// @param pieces how many pieces to sell before the rest, each `pieceBps` of the coins bought.
    function run(IAttackRouter router, address coin, uint256 pieces, uint256 pieceBps) external payable {
        uint256 got = router.buy{value: msg.value}(coin, "", 0);
        IAttackCoin(coin).approve(address(router), type(uint256).max);
        uint256 piece = (got * pieceBps) / 10_000;
        for (uint256 i; i < pieces && piece != 0; ++i) {
            if (IAttackCoin(coin).balanceOf(address(this)) <= piece) break;
            router.sell(coin, piece, "", 0);
        }
        uint256 left = IAttackCoin(coin).balanceOf(address(this));
        if (left != 0) router.sell(coin, left, "", 0);
        (bool ok,) = msg.sender.call{value: address(this).balance}("");
        require(ok, "send");
    }

    /// @notice Only the sales, for coins this contract already holds (bought in an earlier block).
    function dump(IAttackRouter router, address coin, uint256 pieces, uint256 pieceBps) external {
        uint256 got = IAttackCoin(coin).balanceOf(address(this));
        IAttackCoin(coin).approve(address(router), type(uint256).max);
        uint256 piece = (got * pieceBps) / 10_000;
        for (uint256 i; i < pieces && piece != 0; ++i) {
            if (IAttackCoin(coin).balanceOf(address(this)) <= piece) break;
            router.sell(coin, piece, "", 0);
        }
        uint256 left = IAttackCoin(coin).balanceOf(address(this));
        if (left != 0) router.sell(coin, left, "", 0);
        (bool ok,) = msg.sender.call{value: address(this).balance}("");
        require(ok, "send");
    }

    /// @notice Sell `bps` of the coins held, and nothing else.
    function sellPart(IAttackRouter router, address coin, uint256 bps) external {
        IAttackCoin(coin).approve(address(router), type(uint256).max);
        router.sell(coin, (IAttackCoin(coin).balanceOf(address(this)) * bps) / 10_000, "", 0);
        (bool ok,) = msg.sender.call{value: address(this).balance}("");
        require(ok, "send");
    }

    function buy(IAttackRouter router, address coin) external payable {
        router.buy{value: msg.value}(coin, "", 0);
    }
}
