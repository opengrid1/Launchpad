// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Mods, SinkKind, AttachCtx, PluginCaps, IPadHook, IWETH} from "../PadTypes.sol";
import {PluginBase, IPluginBank} from "./PluginBase.sol";

/// @title NftStrategy
/// @notice A coin's share of the hook pot sweeps the floor of one listed NFT
///         collection. ETH coins only. Every NFT bought is either raffled to
///         one holder of the coin, or (Evolve coins) listed at 1.2x what it
///         cost, the whole sale buying the coin back and burning it.
///
///         Vault rules:
///           - no withdraw: ETH only leaves through a sweep, NFTs only through
///             a raffle claim or a resale;
///           - only the keeper sweeps, only through an allowlisted market, and
///             never above the floor cap it posted (valid 1 hour):
///             spent <= floorCap * NFTs bought, checked on the vault's own balance;
///           - credit is kept per coin: one coin cannot spend another's ETH;
///           - each NFT is tagged with the coin that paid for it;
///           - a resale coin lists at most 3 NFTs at once; after 7 days full,
///             anyone can send its unspent ETH to the buyback.
///
///         Raffle: the keeper posts a Merkle snapshot of the coin's holders
///         (one whole coin = one ticket; pools and contracts left out), anyone
///         has 15 minutes to check it, then anyone requests the draw; the hash
///         of a block 5 blocks later picks the winning ticket, and the winner
///         claims the NFT with its ticket range and proof.
///
///         The owner (the platform admin) lists collections and markets and
///         names the keeper. It cannot move ETH or NFTs.
contract NftStrategy is PluginBase, IERC721Receiver, ReentrancyGuard {
    uint256 public constant CAP_TTL = 1 hours;
    uint256 public constant CHALLENGE = 15 minutes;
    uint256 public constant DRAW_DELAY = 5;
    uint256 public constant MAX_LISTED = 3;
    uint256 public constant FULL_TIMEOUT = 7 days;

    address public immutable weth;
    address public immutable owner;
    address public keeper;

    mapping(address => bool) public collectionListed;
    mapping(address => bool) public marketAllowed;
    mapping(address => uint256) public floorCap;
    mapping(address => uint256) public floorCapAt;

    struct Coin {
        address collection;
        uint8 mode; // 0 raffle, 1 resale
        uint8 listed; // unsold NFTs (resale)
        uint40 fullSince;
        uint256 credit; // WETH on the bank's ledger for this coin
    }

    struct Nft {
        PoolId coin;
        bool held;
        uint256 cost;
        bytes32 root;
        uint256 totalTickets;
        uint40 challengeEnd;
        uint256 drawBlock;
    }

    mapping(PoolId => Coin) public coins;
    mapping(address collection => mapping(uint256 tokenId => Nft)) public nfts;

    error NotOwner();
    error NotKeeper();
    error BadConfig();
    error NotAllowed();
    error CapExpired();
    error OverCap();
    error OverCredit();
    error NotBought();
    error ListFull();
    error NotHeld();
    error TooEarly();
    error NoDraw();
    error NotWinner();
    error WrongPrice();
    error NotFull();

    event Swept(PoolId indexed id, address indexed collection, uint256 bought, uint256 spent);
    event SnapshotPosted(address indexed collection, uint256 indexed tokenId, bytes32 root, uint256 totalTickets);
    event DrawRequested(address indexed collection, uint256 indexed tokenId, uint256 drawBlock);
    event RaffleWon(address indexed collection, uint256 indexed tokenId, address indexed winner);
    event Resold(address indexed collection, uint256 indexed tokenId, address indexed buyer, uint256 price);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyKeeper() {
        if (msg.sender != keeper) revert NotKeeper();
        _;
    }

    constructor(IPadHook hook_, IPluginBank bank_, address weth_, address owner_) PluginBase(hook_, bank_) {
        weth = weth_;
        owner = owner_;
    }

    /// @dev ETH arrives only from unwrapping WETH and from a market's refund.
    receive() external payable {
        if (msg.sender != weth && !marketAllowed[msg.sender]) revert NotAllowed();
    }

    function caps() external pure returns (uint8) {
        return PluginCaps.SINK;
    }

    // ---------------------------------------------------------------------
    // Owner
    // ---------------------------------------------------------------------

    function setKeeper(address keeper_) external onlyOwner {
        keeper = keeper_;
    }

    function listCollection(address collection, bool listed) external onlyOwner {
        collectionListed[collection] = listed;
    }

    function setMarket(address market, bool allowed) external onlyOwner {
        marketAllowed[market] = allowed;
    }

    // ---------------------------------------------------------------------
    // Coin
    // ---------------------------------------------------------------------

    /// @param data abi.encode(address collection, uint8 mode): mode 0 raffle, 1 resale (Evolve coins)
    function onAttach(AttachCtx calldata a, bytes calldata data) external override onlyHook {
        Coin storage c = coins[a.id];
        if (c.collection != address(0)) return; // re-plugged: the collection is final
        (address collection, uint8 mode) = abi.decode(data, (address, uint8));
        if (a.quote != weth || !collectionListed[collection] || mode > 1) revert BadConfig();
        if (mode == 1 && a.modules & Mods.EVOLVE == 0) revert BadConfig();
        c.collection = collection;
        c.mode = mode;
    }

    function onFunds(PoolId id, uint256 amount) external override onlyBank {
        coins[id].credit += amount;
    }

    // ---------------------------------------------------------------------
    // Sweep (keeper)
    // ---------------------------------------------------------------------

    /// @notice The price the vault will never pay above, per NFT. Valid 1 hour.
    function setFloorCap(address collection, uint256 cap) external onlyKeeper {
        floorCap[collection] = cap;
        floorCapAt[collection] = block.timestamp;
    }

    /// @notice Buy floor NFTs for a coin through an allowlisted market.
    /// @param value ETH sent to the market; what it does not spend comes back to the coin
    /// @param tokenIds the NFTs this call must deliver to the vault
    function sweep(PoolId id, address market, bytes calldata callData, uint256 value, uint256[] calldata tokenIds)
        external
        onlyKeeper
        nonReentrant
    {
        Coin storage c = coins[id];
        address collection = c.collection;
        uint256 n = tokenIds.length;
        if (collection == address(0) || n == 0 || !marketAllowed[market]) revert NotAllowed();
        if (block.timestamp > floorCapAt[collection] + CAP_TTL) revert CapExpired();
        if (value > c.credit) revert OverCredit();
        if (c.mode == 1 && c.listed + n > MAX_LISTED) revert ListFull();

        bank.pay(weth, address(this), value);
        IWETH(weth).withdraw(value);
        uint256 before = address(this).balance;
        (bool ok,) = market.call{value: value}(callData);
        if (!ok) revert NotBought();
        uint256 spent = before - address(this).balance;
        if (spent > floorCap[collection] * n) revert OverCap();

        for (uint256 i = 0; i < n; i++) {
            Nft storage t = nfts[collection][tokenIds[i]];
            if (t.held || IERC721(collection).ownerOf(tokenIds[i]) != address(this)) revert NotBought();
            t.coin = id;
            t.held = true;
            t.cost = spent / n;
            t.root = bytes32(0);
            t.totalTickets = 0;
            t.drawBlock = 0;
        }
        c.credit -= spent;
        if (c.mode == 1) {
            c.listed += uint8(n);
            if (c.listed == MAX_LISTED) c.fullSince = uint40(block.timestamp);
        }
        // what the market did not spend goes back on the coin's ledger
        uint256 refund = value - spent;
        if (refund > 0) {
            IWETH(weth).deposit{value: refund}();
            IERC20(weth).approve(address(bank), refund);
            bank.deposit(weth, refund);
        }
        emit Swept(id, collection, n, spent);
    }

    // ---------------------------------------------------------------------
    // Raffle
    // ---------------------------------------------------------------------

    /// @notice Post the holder snapshot for one NFT. Leaves are
    ///         keccak256(bytes.concat(keccak256(abi.encode(holder, ticketStart, ticketEnd)))).
    function postSnapshot(address collection, uint256 tokenId, bytes32 root, uint256 totalTickets) external onlyKeeper {
        Nft storage t = nfts[collection][tokenId];
        if (!t.held || coins[t.coin].mode != 0) revert NotHeld();
        if (root == bytes32(0) || totalTickets == 0) revert BadConfig();
        t.root = root;
        t.totalTickets = totalTickets;
        t.challengeEnd = uint40(block.timestamp + CHALLENGE);
        t.drawBlock = 0;
        emit SnapshotPosted(collection, tokenId, root, totalTickets);
    }

    /// @notice After the challenge window, fix the block whose hash picks the winner.
    ///         If that hash was missed (256 blocks), anyone requests a new draw.
    function requestDraw(address collection, uint256 tokenId) external {
        Nft storage t = nfts[collection][tokenId];
        if (!t.held || t.root == bytes32(0)) revert NotHeld();
        if (block.timestamp < t.challengeEnd) revert TooEarly();
        if (t.drawBlock != 0 && block.number <= t.drawBlock + 256) revert TooEarly();
        t.drawBlock = block.number + DRAW_DELAY;
        emit DrawRequested(collection, tokenId, t.drawBlock);
    }

    function winningTicket(address collection, uint256 tokenId) public view returns (uint256) {
        Nft storage t = nfts[collection][tokenId];
        bytes32 h = t.drawBlock == 0 ? bytes32(0) : blockhash(t.drawBlock);
        if (h == bytes32(0)) revert NoDraw();
        return uint256(keccak256(abi.encode(h, collection, tokenId))) % t.totalTickets;
    }

    /// @notice Send the NFT to the holder whose ticket range holds the winning ticket.
    function claimRaffle(address collection, uint256 tokenId, address holder, uint256 ticketStart, uint256 ticketEnd, bytes32[] calldata proof)
        external
        nonReentrant
    {
        Nft storage t = nfts[collection][tokenId];
        if (!t.held) revert NotHeld();
        uint256 win = winningTicket(collection, tokenId);
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(holder, ticketStart, ticketEnd))));
        if (win < ticketStart || win >= ticketEnd || !MerkleProof.verifyCalldata(proof, t.root, leaf)) revert NotWinner();
        t.held = false;
        IERC721(collection).safeTransferFrom(address(this), holder, tokenId);
        emit RaffleWon(collection, tokenId, holder);
    }

    // ---------------------------------------------------------------------
    // Resale (Evolve coins)
    // ---------------------------------------------------------------------

    /// @notice 1.2x what the vault paid, rounded up. Nobody can change it.
    function resalePrice(address collection, uint256 tokenId) public view returns (uint256) {
        return (nfts[collection][tokenId].cost * 12 + 9) / 10;
    }

    /// @notice Buy a listed NFT. The whole sale buys the coin back and burns it.
    function buy(address collection, uint256 tokenId) external payable nonReentrant {
        Nft storage t = nfts[collection][tokenId];
        Coin storage c = coins[t.coin];
        if (!t.held || c.mode != 1) revert NotHeld();
        uint256 price = resalePrice(collection, tokenId);
        if (msg.value != price) revert WrongPrice();
        t.held = false;
        c.listed -= 1;
        c.fullSince = 0;
        _toBurn(t.coin, price);
        IERC721(collection).safeTransferFrom(address(this), msg.sender, tokenId);
        emit Resold(collection, tokenId, msg.sender, price);
    }

    /// @notice When a resale coin has had 3 unsold NFTs for 7 days, anyone can send
    ///         its unspent ETH to the buyback.
    function releaseToBurn(PoolId id) external nonReentrant {
        Coin storage c = coins[id];
        if (c.mode != 1 || c.listed < MAX_LISTED || block.timestamp < uint256(c.fullSince) + FULL_TIMEOUT) revert NotFull();
        uint256 amount = c.credit;
        c.credit = 0;
        bank.route(id, SinkKind.BURN, amount);
    }

    function _toBurn(PoolId id, uint256 ethAmount) private {
        IWETH(weth).deposit{value: ethAmount}();
        IERC20(weth).approve(address(bank), ethAmount);
        bank.deposit(weth, ethAmount);
        bank.route(id, SinkKind.BURN, ethAmount);
    }

    function onERC721Received(address, address, uint256, bytes calldata) external pure override returns (bytes4) {
        return IERC721Receiver.onERC721Received.selector;
    }
}
