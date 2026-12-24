// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// @dev Test-only helpers. Never deployed to a live chain.
contract MockWETH is ERC20 {
    constructor() ERC20("Wrapped Ether", "WETH") {}

    receive() external payable {
        _mint(msg.sender, msg.value);
    }

    function deposit() external payable {
        _mint(msg.sender, msg.value);
    }

    function withdraw(uint256 amount) external {
        _burn(msg.sender, amount);
        (bool ok,) = msg.sender.call{value: amount}("");
        require(ok, "eth");
    }
}

contract MockToken is ERC20 {
    uint8 private immutable _dec;

    constructor(string memory n, string memory s, uint8 d) ERC20(n, s) {
        _dec = d;
    }

    function decimals() public view override returns (uint8) {
        return _dec;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract MockFeed {
    int256 public answer;
    uint256 public updatedAt;
    uint8 public decimals;

    constructor(int256 a, uint8 d) {
        answer = a;
        decimals = d;
        updatedAt = block.timestamp;
    }

    function set(int256 a, uint256 t) external {
        answer = a;
        updatedAt = t;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, updatedAt, updatedAt, 1);
    }
}

contract MockNFT is ERC721 {
    uint256 public next = 1;

    constructor() ERC721("Mock NFT", "MNFT") {}

    function mint(address to) external returns (uint256 id) {
        id = next++;
        _mint(to, id);
    }
}

/// @dev A stand-in marketplace: sells the NFTs it holds at a fixed price.
contract MockMarket {
    MockNFT public immutable nft;
    uint256 public price;

    constructor(MockNFT nft_, uint256 price_) {
        nft = nft_;
        price = price_;
    }

    function setPrice(uint256 p) external {
        price = p;
    }

    function buy(uint256 tokenId, address to) external payable {
        require(msg.value >= price, "price");
        nft.transferFrom(address(this), to, tokenId);
        if (msg.value > price) {
            (bool ok,) = msg.sender.call{value: msg.value - price}("");
            require(ok, "refund");
        }
    }
}

/// @dev CREATE2 deployer used to place the hook at an address whose low bits
///      encode its Uniswap v4 permission flags.
contract HookDeployer {
    event Deployed(address addr);

    function deploy(bytes32 salt, bytes memory code) external returns (address addr) {
        assembly {
            addr := create2(0, add(code, 0x20), mload(code), salt)
        }
        require(addr != address(0), "create2 failed");
        emit Deployed(addr);
    }
}

/// @dev Sends two calls in one transaction, to test same-block rules.
contract Multicaller {
    function run(address[] calldata targets, bytes[] calldata data, uint256[] calldata values) external payable {
        for (uint256 i = 0; i < targets.length; i++) {
            (bool ok, bytes memory ret) = targets[i].call{value: values[i]}(data[i]);
            if (!ok) {
                assembly {
                    revert(add(ret, 0x20), mload(ret))
                }
            }
        }
    }

    receive() external payable {}
}

/// @dev A stand-in builder venue: records donations per builder code.
contract MockVenue {
    mapping(uint256 => uint256) public donatedTo;

    function donate(uint256 code) external payable {
        donatedTo[code] += msg.value;
    }
}

/// @dev A v2 / v3 style pair: all a pool-only coin looks at is token0() and token1().
contract MockPair {
    address public token0;
    address public token1;

    constructor(address t0, address t1) {
        token0 = t0;
        token1 = t1;
    }
}
