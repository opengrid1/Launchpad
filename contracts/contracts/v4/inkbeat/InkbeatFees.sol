// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IInkbeatFeesFactory {
    struct LaunchParams {
        string name;
        string symbol;
        string metadataURI;
        address pair;
        uint16 taxBps;
    }

    function launch(LaunchParams calldata p, bytes32 salt, bytes calldata route) external payable returns (address token, bytes32 poolId);
    function listings(address coin) external view returns (address creator, address pair, uint16 taxBps, uint64 createdAt, bytes32 poolId);
    function admin() external view returns (address);
}

interface IInkbeatFeesCoin {
    function claimCreatorFees(bool asEth, uint256 minEthOut, bytes calldata route) external returns (uint256);
    function burn(uint256 amount) external;
    function balanceOf(address owner) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface IInkbeatFeesRouter {
    function buy(address coin, bytes calldata route, uint256 minCoinOut) external payable returns (uint256 coinOut);
    function factory() external view returns (address);
}

/// @title InkbeatFees
/// @notice Programmable fees for Inkbeat coins, without touching the launchpad's own contracts.
///
///         A trade fee on Inkbeat is divided by the coin and its pool hook: 75% to the coin's reserve,
///         5% to the coin's creator and 20% to the platform. This contract makes the last two programmable.
///
///         The creator's 5%. A coin launched through {launch} has this contract as its creator of record,
///         and the launcher as the owner of its fee. The owner divides the fee among up to MAX_SHARES
///         shares, each of which pays a wallet, buys the coin back and burns it, or buys Inkbeat's own
///         coin and burns it. The owner may change the division, hand the fee to someone else, or lock
///         the division for good. Anyone may call {distribute} to pay a coin's fee out as it is divided.
///
///         The platform's 20%. When the factory's fee recipient is this contract, each coin's platform fee
///         arrives here marked with the coin it came from, and {settle} divides it: a share to the partner
///         that brought the coin (a site or bot the admin has approved), a share to the flywheel, which
///         buys Inkbeat's own coin and burns it, and the rest to the treasury.
///
///         Buybacks are made by anyone calling {buyback}, a little at a time (BUYBACK_MAX at most, no
///         sooner than BUYBACK_GAP after the last), so that buying ahead of one cannot pay for its fees.
///
///         It holds only what is on its way: creator fees between a claim and their division, pots waiting
///         to be burned, and payments a recipient refused. The admin (the factory's) approves partners and
///         sets the platform's division and its treasury; it has no say over any coin's creator fee.
///         Coins paired with ETH only: a coin paired with a stock pays its platform fee in that stock,
///         which {sweep} passes on to the treasury whole.
contract InkbeatFees {
    /// @dev How a share is paid: to a wallet, into buying back and burning the coin itself, or into
    ///      buying back and burning Inkbeat's own coin.
    uint8 public constant PAY = 0;
    uint8 public constant BURN_COIN = 1;
    uint8 public constant BURN_OFFICIAL = 2;

    uint256 public constant MAX_SHARES = 10;
    uint16 internal constant BPS = 10_000;
    /// @notice The most a partner can be given of the platform's fee on its coins.
    uint16 public constant MAX_PARTNER_BPS = 5_000;
    /// @notice The most one buyback spends, and the least time between two buybacks of the same coin.
    /// @dev Small against a pool (about 2 ETH deep at launch), so that buying ahead of a buyback costs several
    ///      times more in trade fees than it gains, and under the size of buy a coin's reserve sells into.
    uint256 public constant BUYBACK_MAX = 0.003 ether;
    uint256 public constant BUYBACK_GAP = 60;
    /// @notice No buyback of a coin this soon after its launch: its trade fee starts at 99% and falls for 20 seconds.
    uint256 public constant BUYBACK_AFTER_LAUNCH = 60;
    /// @dev Gas given to a wallet being paid. A recipient that needs more, or refuses, is credited in {owed}.
    uint256 internal constant PAY_GAS = 50_000;

    struct Share {
        address to;
        uint16 bps;
        uint8 kind;
    }

    IInkbeatFeesFactory public immutable factory;
    IInkbeatFeesRouter public immutable router;
    /// @notice Inkbeat's own coin: what the flywheel and BURN_OFFICIAL shares buy and burn. It may live on an
    ///         earlier set of the launchpad's contracts, so it has its own router and factory here.
    address public immutable official;
    IInkbeatFeesRouter public immutable officialRouter;
    IInkbeatFeesFactory public immutable officialFactory;

    /// @notice Who may change a coin's division of its creator fee. Zero for a coin not launched here.
    mapping(address coin => address) public feeOwner;
    /// @notice Whether a coin's division can no longer be changed.
    mapping(address coin => bool) public locked;
    /// @notice The partner that brought a coin, named at its launch.
    mapping(address coin => address) public partnerOf;
    /// @notice An approved partner's share of the platform fee on the coins it brought. Zero if not approved.
    mapping(address partner => uint16) public partnerBps;
    /// @notice Platform fees received from a coin and not yet divided.
    mapping(address coin => uint256) public platformIn;
    /// @notice ETH waiting to buy a coin back and burn it.
    mapping(address coin => uint256) public burnPot;
    mapping(address coin => uint64) public lastBuyback;
    /// @notice Payments a recipient could not be sent. Collected with {withdraw}.
    mapping(address => uint256) public owed;
    /// @notice The flywheel's share of the platform fee left after a partner's, and where the rest goes.
    uint16 public flywheelBps;
    address public treasury;

    mapping(address coin => Share[]) internal _shares;
    /// @dev The coin whose creator fees are being claimed right now; what it sends then is not a platform fee.
    address private _claiming;
    uint256 private _entered = 1;

    event Launched(address indexed coin, address indexed owner, address indexed partner);
    event SharesSet(address indexed coin, Share[] shares);
    event SharesLocked(address indexed coin);
    event FeeOwnerSet(address indexed coin, address indexed owner);
    event Distributed(address indexed coin, uint256 amount);
    event Paid(address indexed coin, address indexed to, uint256 amount, bool sent);
    event PlatformSettled(address indexed coin, address indexed partner, uint256 toPartner, uint256 toFlywheel, uint256 toTreasury);
    event BoughtAndBurned(address indexed coin, uint256 ethSpent, uint256 coinsBurned);
    event PartnerSet(address indexed partner, uint16 bps);
    event PlatformSplitSet(uint16 flywheelBps, address treasury);
    event Swept(address indexed token, address indexed to, uint256 amount);

    error NotAdmin();
    error NotFeeOwner();
    error Locked();
    error BadShares();
    error EthPairsOnly();
    error NotLaunchedHere();
    error TooSoon();
    error NothingToDo();
    error ZeroAddress();
    error Reentered();
    error BadSetup();

    modifier lock() {
        if (_entered != 1) revert Reentered();
        _entered = 2;
        _;
        _entered = 1;
    }

    modifier onlyAdmin() {
        if (msg.sender != factory.admin()) revert NotAdmin();
        _;
    }

    constructor(IInkbeatFeesFactory factory_, IInkbeatFeesRouter router_, address official_, IInkbeatFeesRouter officialRouter_, address treasury_, uint16 flywheelBps_) {
        if (address(factory_) == address(0) || address(router_) == address(0) || official_ == address(0) || address(officialRouter_) == address(0) || treasury_ == address(0)) {
            revert ZeroAddress();
        }
        if (flywheelBps_ > BPS) revert BadShares();
        // The router must be this factory's, and the official coin must be a coin paired with ETH on the factory of
        // its own router: otherwise a pot could never be spent.
        IInkbeatFeesFactory officialFactory_ = IInkbeatFeesFactory(officialRouter_.factory());
        (, address pair,, uint64 createdAt,) = officialFactory_.listings(official_);
        if (createdAt == 0 || pair != address(0) || router_.factory() != address(factory_) || treasury_ == address(this)) revert BadSetup();
        officialRouter = officialRouter_;
        officialFactory = officialFactory_;
        factory = factory_;
        router = router_;
        official = official_;
        treasury = treasury_;
        flywheelBps = flywheelBps_;
        emit PlatformSplitSet(flywheelBps_, treasury_);
    }

    /// @dev A coin's fees arrive as plain ETH. What a coin sends while its creator fees are being claimed is
    ///      counted by {distribute}; anything else is that sender's platform fee, divided later by {settle}.
    ///      ETH from anything that is not a coin of the factory ends up with the flywheel.
    receive() external payable {
        if (msg.sender != _claiming) platformIn[msg.sender] += msg.value;
    }

    // ---------------------------------------------------------------------
    // The creator's fee
    // ---------------------------------------------------------------------

    /// @notice Launch a coin on Inkbeat with a programmed creator fee. The ETH sent is the first buy, and its
    ///         coins go to the caller, who becomes the owner of the coin's fee. `partner` is the site or bot
    ///         that brought the launch, or zero.
    function launch(IInkbeatFeesFactory.LaunchParams calldata p, bytes32 salt, Share[] calldata shares, address partner)
        external
        payable
        lock
        returns (address coin)
    {
        if (p.pair != address(0)) revert EthPairsOnly();
        _check(shares);
        // The coin's address depends on the salt. Tying the salt to the caller means nobody else can launch
        // the same coin first and so take the ownership of its fee.
        (coin,) = factory.launch{value: msg.value}(p, keccak256(abi.encode(msg.sender, salt)), "");
        feeOwner[coin] = msg.sender;
        partnerOf[coin] = partner;
        _store(coin, shares);
        emit Launched(coin, msg.sender, partner);
        // The first buy's coins came here, as the creator of record: they are the launcher's.
        uint256 bought = IInkbeatFeesCoin(coin).balanceOf(address(this));
        if (bought != 0) require(IInkbeatFeesCoin(coin).transfer(msg.sender, bought), "coin transfer");
    }

    /// @notice Change how a coin's creator fee is divided. Its fee owner only, and not once locked.
    function setShares(address coin, Share[] calldata shares) external lock {
        if (msg.sender != feeOwner[coin]) revert NotFeeOwner();
        if (locked[coin]) revert Locked();
        _check(shares);
        _store(coin, shares);
    }

    /// @notice Make a coin's division permanent. Cannot be undone.
    function lockShares(address coin) external lock {
        if (msg.sender != feeOwner[coin]) revert NotFeeOwner();
        locked[coin] = true;
        emit SharesLocked(coin);
    }

    /// @notice Hand the ownership of a coin's fee to another address.
    function setFeeOwner(address coin, address owner) external lock {
        if (msg.sender != feeOwner[coin]) revert NotFeeOwner();
        if (owner == address(0)) revert ZeroAddress();
        feeOwner[coin] = owner;
        emit FeeOwnerSet(coin, owner);
    }

    function sharesOf(address coin) external view returns (Share[] memory) {
        return _shares[coin];
    }

    /// @notice Claim a coin's creator fees and pay them out as its owner divided them. Anyone may call.
    function distribute(address coin) external lock returns (uint256 amount) {
        if (feeOwner[coin] == address(0)) revert NotLaunchedHere();
        uint256 before = address(this).balance;
        _claiming = coin;
        IInkbeatFeesCoin(coin).claimCreatorFees(true, 0, "");
        _claiming = address(0);
        amount = address(this).balance - before;
        if (amount == 0) revert NothingToDo();
        Share[] storage s = _shares[coin];
        uint256 left = amount;
        for (uint256 i; i < s.length; ++i) {
            // The last share takes what rounding left.
            uint256 part = i == s.length - 1 ? left : (amount * s[i].bps) / BPS;
            left -= part;
            if (part == 0) continue;
            if (s[i].kind == PAY) _pay(coin, s[i].to, part);
            else if (s[i].kind == BURN_COIN) burnPot[coin] += part;
            else burnPot[official] += part;
        }
        emit Distributed(coin, amount);
    }

    // ---------------------------------------------------------------------
    // The platform's fee
    // ---------------------------------------------------------------------

    /// @notice Divide the platform fee received from `coin`: the partner's share, the flywheel's, and the
    ///         treasury's. Anyone may call. What came from an address that is not a coin goes to the flywheel.
    function settle(address coin) external lock {
        uint256 amount = platformIn[coin];
        if (amount == 0) revert NothingToDo();
        platformIn[coin] = 0;
        (,,, uint64 createdAt,) = factory.listings(coin);
        // A coin of the official coin's own set counts as a coin too: it has no partner here.
        if (createdAt == 0) (,,, createdAt,) = officialFactory.listings(coin);
        if (createdAt == 0) {
            burnPot[official] += amount;
            emit PlatformSettled(coin, address(0), 0, amount, 0);
            return;
        }
        address partner = partnerOf[coin];
        uint256 toPartner = (amount * partnerBps[partner]) / BPS;
        uint256 toFlywheel = ((amount - toPartner) * flywheelBps) / BPS;
        uint256 toTreasury = amount - toPartner - toFlywheel;
        if (toPartner != 0) _pay(coin, partner, toPartner);
        if (toFlywheel != 0) burnPot[official] += toFlywheel;
        if (toTreasury != 0) _pay(coin, treasury, toTreasury);
        emit PlatformSettled(coin, partner, toPartner, toFlywheel, toTreasury);
    }

    // ---------------------------------------------------------------------
    // Buybacks
    // ---------------------------------------------------------------------

    /// @notice Spend up to BUYBACK_MAX of a coin's pot on buying the coin, and burn what was bought. Anyone
    ///         may call, no sooner than BUYBACK_GAP after that coin's last buyback.
    function buyback(address coin) external lock returns (uint256 burned) {
        uint256 pot = burnPot[coin];
        if (pot == 0) revert NothingToDo();
        if (block.timestamp < uint256(lastBuyback[coin]) + BUYBACK_GAP) revert TooSoon();
        (,,, uint64 createdAt,) = (coin == official ? officialFactory : factory).listings(coin);
        if (block.timestamp < uint256(createdAt) + BUYBACK_AFTER_LAUNCH) revert TooSoon();
        uint256 spend = pot < BUYBACK_MAX ? pot : BUYBACK_MAX;
        burnPot[coin] = pot - spend;
        lastBuyback[coin] = uint64(block.timestamp);
        (coin == official ? officialRouter : router).buy{value: spend}(coin, "", 0);
        burned = IInkbeatFeesCoin(coin).balanceOf(address(this));
        IInkbeatFeesCoin(coin).burn(burned);
        emit BoughtAndBurned(coin, spend, burned);
    }

    /// @notice Collect payments that could not be sent to the caller.
    function withdraw() external {
        withdrawFor(msg.sender);
    }

    /// @notice Send `to` the payments it could not be sent before, with all the gas it needs. Anyone may call:
    ///         a recipient that is a contract may have no way to call {withdraw} itself.
    function withdrawFor(address to) public lock {
        uint256 amount = owed[to];
        if (amount == 0) revert NothingToDo();
        owed[to] = 0;
        (bool ok,) = to.call{value: amount}("");
        require(ok, "eth transfer");
    }

    /// @notice Pass a token this contract holds on to the treasury. A coin paired with a stock pays its platform
    ///         fee in that stock, which arrives here when the platform's fee is pointed here; this contract
    ///         divides ETH only, and holds no token of its own between calls. Anyone may call.
    function sweep(address token) external lock returns (uint256 amount) {
        amount = IInkbeatFeesCoin(token).balanceOf(address(this));
        if (amount == 0) revert NothingToDo();
        (bool ok, bytes memory ret) = token.call(abi.encodeCall(IInkbeatFeesCoin.transfer, (treasury, amount)));
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "token transfer");
        emit Swept(token, treasury, amount);
    }

    // ---------------------------------------------------------------------
    // Admin: partners and the platform's own division
    // ---------------------------------------------------------------------

    /// @notice Approve a partner, or change or end its share of the platform fee on the coins it brings.
    function setPartner(address partner, uint16 bps) external onlyAdmin {
        if (partner == address(0)) revert ZeroAddress();
        if (bps > MAX_PARTNER_BPS) revert BadShares();
        partnerBps[partner] = bps;
        emit PartnerSet(partner, bps);
    }

    /// @notice Set the flywheel's share of the platform fee (after a partner's), and the treasury for the rest.
    function setPlatformSplit(uint16 flywheelBps_, address treasury_) external onlyAdmin {
        if (treasury_ == address(0)) revert ZeroAddress();
        if (flywheelBps_ > BPS || treasury_ == address(this)) revert BadShares();
        flywheelBps = flywheelBps_;
        treasury = treasury_;
        emit PlatformSplitSet(flywheelBps_, treasury_);
    }

    // ---------------------------------------------------------------------

    function _check(Share[] calldata shares) internal view {
        if (shares.length == 0 || shares.length > MAX_SHARES) revert BadShares();
        uint256 total;
        for (uint256 i; i < shares.length; ++i) {
            if (shares[i].bps == 0 || shares[i].kind > BURN_OFFICIAL) revert BadShares();
            if (shares[i].kind == PAY && (shares[i].to == address(0) || shares[i].to == address(this))) revert BadShares();
            total += shares[i].bps;
        }
        if (total != BPS) revert BadShares();
    }

    function _store(address coin, Share[] calldata shares) internal {
        delete _shares[coin];
        for (uint256 i; i < shares.length; ++i) _shares[coin].push(shares[i]);
        emit SharesSet(coin, shares);
    }

    /// @dev Send `amount` to `to`. A recipient that cannot take it is credited instead, so that one bad
    ///      recipient never holds up the others.
    function _pay(address coin, address to, uint256 amount) internal {
        (bool ok,) = to.call{value: amount, gas: PAY_GAS}("");
        if (!ok) owed[to] += amount;
        emit Paid(coin, to, amount, ok);
    }
}
