// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.26;

// FloorFactory: the factory of a token launchpad on BNB Chain where every token trades in its own
// PancakeSwap Infinity pool above a floor price that only moves up. One contract makes the token,
// makes and holds its pool, keeps the fee book and carries the platform admin's functions.
// The floor design is Floory's (MIT, on Uniswap v4), on PancakeSwap Infinity's Vault and
// CLPoolManager. What differs from Floory:
//   - one flat trade fee of 3% for every token, PancakeSwap's protocol fee included; what reaches
//     this contract is split in thirds: floor, platform, creator
//   - every token is a CAS20 token (BEP-702), created with no admin: nobody can mint, pause,
//     block or seize it, ever. The launchpad holds no standing allowance; sells use approve or permit
//   - the creator's buy in the launch transaction is capped at 3% of the supply
//   - a platform admin with the functions of the Dokex factory that apply to a one-pair launchpad:
//     pause/resume launches, setFeeRecipient, setLpLock for new launches, and `collect`, which
//     withdraws a token's liquidity
//
// `collect` can take the native currency behind a floor. A token's floor holds only for as long
// as the admin leaves its liquidity in the pool.
//
// PancakeSwap charges its own protocol fee on top of the pool fee (0.4% a trade at the time of
// writing) and can pause swaps on its pool manager. Neither is in this contract's control.

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {IVault} from "infinity-core/src/interfaces/IVault.sol";
import {ILockCallback} from "infinity-core/src/interfaces/ILockCallback.sol";
import {IHooks} from "infinity-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "infinity-core/src/interfaces/IPoolManager.sol";
import {ICLPoolManager} from "infinity-core/src/pool-cl/interfaces/ICLPoolManager.sol";
import {PoolKey} from "infinity-core/src/types/PoolKey.sol";
import {PoolId} from "infinity-core/src/types/PoolId.sol";
import {Currency} from "infinity-core/src/types/Currency.sol";
import {BalanceDelta} from "infinity-core/src/types/BalanceDelta.sol";
import {TickMath} from "infinity-core/src/pool-cl/libraries/TickMath.sol";
import {SqrtPriceMath} from "infinity-core/src/pool-cl/libraries/SqrtPriceMath.sol";
import {FullMath} from "infinity-core/src/pool-cl/libraries/FullMath.sol";
import {ICAS20, ICAS20Factory, CAS20AssetCreateParams} from "./interfaces/ICAS20.sol";

contract FloorFactory is ILockCallback, IHooks, ReentrancyGuard {
    uint256 constant SUPPLY = 1e27;
    uint256 constant CURVE = SUPPLY * 3 / 10;
    /// @notice The pool's fee in hundredths of a basis point, the same for every token and never
    ///         changeable. A third each goes to the floor, the platform and the creator.
    ///         With PancakeSwap's 0.4% protocol fee on top, a trade pays 3.00% in total.
    uint24 public constant LP_FEE = 26104;
    /// @notice The most the creator can buy inside the launch transaction.
    uint256 constant FIRST_BUY_CAP = SUPPLY * 3 / 100;
    uint32 constant MAX_LP_LOCK = 365 days;
    uint256 constant WINDOW = 300;
    uint256 constant AUTO_PAY = 0.1 ether;
    uint256 constant SEED = 1e12;
    int24 constant SPACING = 60;
    int24 constant RUNG = 2220;
    int24 constant TOP = 6960;
    int24 constant MIN_TICK = -887220;
    uint16 constant RUNGS = 64;
    /// @dev Hooks this contract registers: beforeInitialize (bit 0) and beforeAddLiquidity (bit 2).
    uint16 constant HOOK_BITMAP = (1 << 0) | (1 << 2);
    /// @dev Pool parameters: the hook bitmap in the low 16 bits, the tick spacing in the next 24.
    bytes32 constant PARAMETERS = bytes32(uint256(HOOK_BITMAP) | (uint256(uint24(SPACING)) << 16));
    uint256 constant DUST = 1e6;
    uint160 constant S_MIN = 4306310044;

    struct Pool {
        address creator; uint48 createdAt; uint16 rung;
        uint48 synced; uint48 markAt; uint160 mark;
        int24 vaultTick; uint128 vaultL; uint128 wallL;
        uint128 curveL; uint64 unlockAt;
        uint256 vault;
        uint256 idle;
        uint256 feeTokens;
        uint256 creatorFunds;
    }

    IVault public immutable vault;
    /// @notice BNB Chain's CAS20Factory, the only way to create a CAS20 token.
    ICAS20Factory public immutable factory;
    ICLPoolManager public immutable manager;
    /// @notice The protocol admin. Fixed at deployment; there is no way to hand it over.
    address public immutable admin;
    int24 public immutable startTick;
    uint128 immutable curveL;
    address public feeRecipient;
    bool public launchesPaused;
    /// @notice Seconds a new token's liquidity stays out of reach of `collect`.
    uint32 public lpLock;
    uint256 public fees;
    mapping(address => Pool) internal pools;
    address[] public tokens;

    event Created(address indexed token, address indexed creator, bytes32 indexed id, string name, string symbol, string uri, uint256 fee);
    event Trade(address indexed token, address indexed user, bool isBuy, uint256 eth, uint256 amount, uint160 sqrtPrice);
    event FloorRaised(address indexed token, uint256 rung, uint160 sqrtPrice);
    event Supported(address indexed token, address indexed by, uint256 eth, uint256 amount, uint160 sqrtPrice);
    event Synced(address indexed token, uint256 platform, uint256 creator, uint160 sqrtPrice);
    event CreatorWithdrawn(address indexed token, address indexed to, uint256 eth);
    event FeesPaid(uint256 eth);
    event Collected(address indexed token, uint128 liquidityRemoved, uint256 tokenAmount, uint256 pairAmount, address indexed recipient);
    event FeeRecipientSet(address indexed recipient);
    event LaunchesPausedSet(bool paused);
    event LpLockSet(uint32 lockSeconds);

    error Unknown(); error Slippage(); error Expired(); error Zero(); error TransferFailed();
    error NotCreator(); error TooMuch(); error NotAllowed(); error BadSetup();
    error NotProtocolAdmin(); error InvalidParams(); error LaunchesPaused(); error LiquidityLocked();

    modifier onlyProtocolAdmin() {
        _onlyProtocolAdmin();
        _;
    }
    function _onlyProtocolAdmin() internal view { if (msg.sender != admin) revert NotProtocolAdmin(); }

    constructor(IVault vault_, ICLPoolManager manager_, ICAS20Factory factory_, int24 start, address recipient, address admin_) {
        if (address(vault_) == address(0) || address(manager_) == address(0) || address(factory_) == address(0) || recipient == address(0) || admin_ == address(0)) revert BadSetup();
        if (start % SPACING != 0 || start < int24(uint24(RUNGS)) * RUNG || start > 600000) revert BadSetup();
        if (TickMath.getSqrtRatioAtTick(MIN_TICK) != S_MIN) revert BadSetup();
        vault = vault_; manager = manager_; factory = factory_; startTick = start; feeRecipient = recipient; admin = admin_;
        curveL = uint128(FullMath.mulDiv(CURVE, 1 << 96, TickMath.getSqrtRatioAtTick(start) - S_MIN));
    }
    receive() external payable { if (msg.sender != address(vault)) revert NotAllowed(); }

    // The hook side. PancakeSwap skips a hook's callbacks when the hook itself is the caller, so
    // these two only ever run for someone else, and refuse: nobody but this contract may open a
    // pool with this hook or add liquidity to one.
    function getHooksRegistrationBitmap() external pure returns (uint16) { return HOOK_BITMAP; }
    function beforeInitialize(address, PoolKey calldata, uint160) external pure returns (bytes4) { revert NotAllowed(); }
    function beforeAddLiquidity(address, PoolKey calldata, ICLPoolManager.ModifyLiquidityParams calldata, bytes calldata) external pure returns (bytes4) { revert NotAllowed(); }

    // ---------------------------------------------------------------------------------------
    // Launching and trading
    // ---------------------------------------------------------------------------------------

    function create(string calldata n, string calldata s, string calldata uri, uint256 minOut) external payable nonReentrant returns (address token) {
        if (launchesPaused) revert LaunchesPaused();
        if (bytes(n).length == 0 || bytes(s).length == 0 || msg.value < SEED) revert Zero();
        token = _newToken(n, s, uri);
        Pool storage p = pools[token];
        uint160 s0 = TickMath.getSqrtRatioAtTick(startTick);
        p.creator = msg.sender; p.curveL = curveL; p.unlockAt = uint64(block.timestamp + lpLock);
        p.createdAt = p.markAt = p.synced = uint48(block.timestamp); p.mark = s0; p.vault = SUPPLY; p.idle = SEED;
        tokens.push(token);
        PoolKey memory k = _key(token);
        emit Created(token, msg.sender, PoolId.unwrap(k.toId()), n, s, uri, LP_FEE);
        manager.initialize(k, s0);
        uint256 out = abi.decode(vault.lock(abi.encode(0, token, address(0), msg.value - SEED, true)), (uint256));
        if (out < minOut) revert Slippage();
        if (out > FIRST_BUY_CAP) revert TooMuch();
        if (out > 0) ICAS20(token).transfer(msg.sender, out);
    }

    /// @dev Creates the token as an admin-less CAS20 Asset. The three setup calls run once, with
    ///      this contract's authority, inside the creation: mint the whole supply here, cap the
    ///      supply at that amount, and set the metadata link. With no admin, none of it can change.
    function _newToken(string calldata n, string calldata s, string calldata uri) internal returns (address) {
        bytes[] memory calls = new bytes[](3);
        calls[0] = abi.encodeCall(ICAS20.mint, (address(this), SUPPLY));
        calls[1] = abi.encodeCall(ICAS20.updateSupplyCap, (SUPPLY));
        calls[2] = abi.encodeCall(ICAS20.updateContractURI, (uri));
        return factory.createCAS20(ICAS20Factory.Variant.ASSET, bytes32(tokens.length), abi.encode(CAS20AssetCreateParams(1, n, s, address(0), 18)), calls);
    }

    function buy(address token, uint256 minOut, uint256 deadline) external payable nonReentrant returns (uint256 out) {
        if (block.timestamp > deadline) revert Expired();
        if (msg.value == 0) revert Zero();
        _pool(token);
        out = abi.decode(vault.lock(abi.encode(1, token, msg.sender, msg.value, true)), (uint256));
        if (out == 0 || out < minOut) revert Slippage();
        _autoPay();
    }

    /// @notice Sell `amount` of `token`. The seller must have approved this contract for it.
    function sell(address token, uint256 amount, uint256 minOut, uint256 deadline) external nonReentrant returns (uint256 out) {
        out = _sell(token, amount, minOut, deadline);
    }

    /// @notice Sell with a signature in place of a separate approve transaction.
    function sellWithPermit(address token, uint256 amount, uint256 minOut, uint256 deadline, uint8 v, bytes32 r, bytes32 s) external nonReentrant returns (uint256 out) {
        _pool(token);
        // A permit that was already used (front-run) leaves the allowance in place, so a failure here is not fatal.
        try IERC20Permit(token).permit(msg.sender, address(this), amount, deadline, v, r, s) {} catch {}
        out = _sell(token, amount, minOut, deadline);
    }

    function _sell(address token, uint256 amount, uint256 minOut, uint256 deadline) internal returns (uint256 out) {
        if (block.timestamp > deadline) revert Expired();
        if (amount == 0) revert Zero();
        _pool(token);
        out = abi.decode(vault.lock(abi.encode(1, token, msg.sender, amount, false)), (uint256));
        if (out < minOut) revert Slippage();
        _autoPay();
    }

    function sync(address token) external nonReentrant { _pool(token); vault.lock(abi.encode(2, token, address(0), 0, true)); _autoPay(); }

    /// @notice The creator spends fees they have earned to buy the token back. What is bought
    ///         goes into the reserve, out of circulation.
    function supportFromTreasury(address token, uint256 amount, uint256 minTokens) external nonReentrant returns (uint256 got) {
        _spend(token, amount);
        got = abi.decode(vault.lock(abi.encode(3, token, msg.sender, amount, false)), (uint256));
        if (got < minTokens) revert Slippage();
        _autoPay();
    }
    function withdrawTreasury(address token, uint256 amount, address to) external nonReentrant {
        if (to == address(0)) revert Zero();
        _spend(token, amount); emit CreatorWithdrawn(token, to, amount); _send(to, amount);
    }
    function claimFees() external nonReentrant { uint256 f = fees; fees = 0; emit FeesPaid(f); _send(feeRecipient, f); }

    // ---------------------------------------------------------------------------------------
    // Protocol admin
    // ---------------------------------------------------------------------------------------

    /// @notice Stop new launches. Tokens that already exist keep trading.
    function pause() external onlyProtocolAdmin { launchesPaused = true; emit LaunchesPausedSet(true); }
    function resume() external onlyProtocolAdmin { launchesPaused = false; emit LaunchesPausedSet(false); }

    /// @notice Change where the platform's share of the fees is paid.
    function setFeeRecipient(address recipient) external onlyProtocolAdmin {
        if (recipient == address(0)) revert InvalidParams();
        feeRecipient = recipient; emit FeeRecipientSet(recipient);
    }

    /// @notice Set how long the liquidity of tokens launched from now on is out of reach of `collect`.
    function setLpLock(uint32 lockSeconds) external onlyProtocolAdmin {
        if (lockSeconds > MAX_LP_LOCK) revert InvalidParams();
        lpLock = lockSeconds; emit LpLockSet(lockSeconds);
    }

    /// @notice Withdraw `liquidityBps` of a token's liquidity to `recipient`: that share of the
    ///         price curve, of the tokens held back for higher prices, and of the native currency
    ///         behind the floor. What is taken no longer backs the floor.
    function collect(address token, uint16 liquidityBps, address recipient) external onlyProtocolAdmin nonReentrant returns (uint256 tokenAmount, uint256 pairAmount) {
        if (liquidityBps == 0 || liquidityBps > 10_000 || recipient == address(0)) revert InvalidParams();
        Pool storage p = _pool(token);
        if (block.timestamp < p.unlockAt) revert LiquidityLocked();
        uint256 idle0 = p.idle; uint256 vault0 = p.vault;
        uint256 removed = abi.decode(vault.lock(abi.encode(4, token, recipient, uint256(liquidityBps), true)), (uint256));
        // What the removed positions returned, plus the same share of what was sitting outside a position.
        pairAmount = p.idle - idle0 + idle0 * liquidityBps / 10_000;
        tokenAmount = p.vault - vault0 + vault0 * liquidityBps / 10_000;
        if (pairAmount == 0 && tokenAmount == 0) revert InvalidParams();
        p.idle -= pairAmount; p.vault -= tokenAmount;
        emit Collected(token, uint128(removed), tokenAmount, pairAmount, recipient);
        if (tokenAmount > 0) ICAS20(token).transfer(recipient, tokenAmount);
        if (pairAmount > 0) _send(recipient, pairAmount);
    }

    // ---------------------------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------------------------

    function count() external view returns (uint256) { return tokens.length; }
    function state(address token) external view returns (Pool memory p, uint160 sqrtPrice) { p = pools[token]; if (p.creator != address(0)) (sqrtPrice,,,) = manager.getSlot0(_key(token).toId()); }
    function lpUnlockAt(address token) external view returns (uint64) { return pools[token].unlockAt; }

    // ---------------------------------------------------------------------------------------
    // Pool work, all inside the Vault's lock
    // ---------------------------------------------------------------------------------------

    function lockAcquired(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(vault)) revert NotAllowed();
        (uint256 op, address token, address user, uint256 a, bool isBuy) = abi.decode(data, (uint256, address, address, uint256, bool));
        Pool storage p = pools[token]; PoolKey memory k = _key(token); uint256 out; uint160 s;
        if (op == 0) {
            _curve(k, p, startTick, int256(uint256(curveL)));
            _placeWall(k, p, startTick); _placeVault(k, p, startTick, startTick, uint256(curveL) * 4);
            if (a > 0) { (, out, s) = _swap(k, true, a, TickMath.MIN_SQRT_RATIO + 1); emit Trade(token, p.creator, true, a, out, s); }
        } else if (op == 1) {
            uint256 used; (used, out, s) = _swap(k, isBuy, a, isBuy ? TickMath.MIN_SQRT_RATIO + 1 : TickMath.MAX_SQRT_RATIO - 1);
            if (used != a) revert TooMuch();
            if (isBuy) vault.take(k.currency1, user, out);
            else { vault.sync(k.currency1); ICAS20(token).transferFrom(user, address(vault), a); vault.settle(); vault.take(k.currency0, user, out); }
            emit Trade(token, user, isBuy, isBuy ? a : out, isBuy ? out : a, s);
            if (block.timestamp >= p.synced + WINDOW) _sync(k, p, token);
        } else if (op == 2) {
            _sync(k, p, token);
        } else if (op == 3) {
            (, out, s) = _swap(k, true, a, TickMath.MIN_SQRT_RATIO + 1);
            p.vault += out; emit Supported(token, user, a, out, s);
            _sync(k, p, token);
        } else {
            // collect: remove the same share of each of the three positions
            int24 f = _floor(p.rung);
            uint128 c = uint128(uint256(p.curveL) * a / 10_000);
            uint128 w = uint128(uint256(p.wallL) * a / 10_000);
            uint128 v = uint128(uint256(p.vaultL) * a / 10_000);
            if (c > 0) { _curve(k, p, f, -int256(uint256(c))); p.curveL -= c; }
            if (w > 0) { _wall(k, p, f, -int256(uint256(w))); p.wallL -= w; }
            if (v > 0) { _vault(k, p, -int256(uint256(v))); p.vaultL -= v; }
            out = uint256(c) + w + v;
        }
        _resolve(k);
        return abi.encode(out);
    }

    function _sync(PoolKey memory k, Pool storage p, address token) internal {
        p.synced = uint48(block.timestamp);
        (uint160 s, int24 t,,) = manager.getSlot0(k.toId());
        int24 f = _floor(p.rung);
        bool due = block.timestamp >= p.markAt + WINDOW; bool calm = due && s <= uint256(p.mark) * 105 / 100;
        uint256 f0 = fees; uint256 c0 = p.creatorFunds;
        uint256 most = p.vaultL;
        if (p.curveL > 0) _curve(k, p, f, 0);
        if (p.wallL > 0 && _wall(k, p, f, 0)) p.mark = TickMath.getSqrtRatioAtTick(f);
        if (p.vaultL > 0) _vault(k, p, 0);
        uint160 lim = uint160(uint256(s) * 102 / 100); { uint160 b = TickMath.getSqrtRatioAtTick(f); if (lim > b) lim = b; }
        if (calm && p.curveL > 0 && p.feeTokens > 1e18 && lim > s) { uint256 used; uint256 e; (used, e, s) = _swap(k, false, p.feeTokens, lim); p.feeTokens -= used; _split(p, e, false); t = TickMath.getTickAtSqrtRatio(s); }
        if (p.feeTokens > 1e18 && p.wallL > 0 && s >= TickMath.getSqrtRatioAtTick(f)) _redeem(k, p, f, s);
        if (due) {
            uint160 worst = s > p.mark ? s : p.mark; uint16 r = p.rung + 1;
            if (r < RUNGS && p.curveL > 0 && worst <= TickMath.getSqrtRatioAtTick(_floor(r) - 2 * RUNG) && _funded(p, r, s)) {
                if (p.vaultL > 0 && t < p.vaultTick) { _vault(k, p, -int256(uint256(p.vaultL))); p.vaultL = 0; }
                if (p.wallL > 0) { _wall(k, p, f, -int256(uint256(p.wallL))); p.wallL = 0; }
                _curve(k, p, f, -int256(uint256(p.curveL)));
                f = _floor(r); p.rung = r; _curve(k, p, f, int256(uint256(p.curveL)));
                emit FloorRaised(token, r, s);
            }
            p.mark = s; p.markAt = uint48(block.timestamp);
        } else if (s > p.mark) p.mark = s;
        if (s <= TickMath.getSqrtRatioAtTick(f)) { _placeWall(k, p, f); _placeVault(k, p, t, p.vaultTick + (calm ? 2 * SPACING : int24(0)), most); }
        emit Synced(token, fees - f0, p.creatorFunds - c0, s);
    }

    function _redeem(PoolKey memory k, Pool storage p, int24 f, uint160 s) internal {
        uint160 b = TickMath.getSqrtRatioAtTick(f + SPACING); if (s >= b) return;
        uint256 l = FullMath.mulDiv(p.feeTokens, 1 << 96, b - s); if (l > p.wallL) l = p.wallL;
        uint256 q = SqrtPriceMath.getAmount1Delta(s, b, uint128(l), true); if (q > p.feeTokens) q = p.feeTokens;
        uint256 e = SqrtPriceMath.getAmount0Delta(s, b, uint128(l), false); if (e < 2) return;
        _wall(k, p, f, -int256(l)); p.wallL -= uint128(l); p.idle -= e; p.feeTokens -= q; p.vault += q; _split(p, e, false);
    }

    /// @dev True when the native currency in the pool can buy back every token in circulation at rung `r`.
    function _funded(Pool storage p, uint16 r, uint160 s) internal view returns (bool) {
        uint128 cl = p.curveL;
        int24 f = _floor(r); uint160 a = TickMath.getSqrtRatioAtTick(f); uint160 b = TickMath.getSqrtRatioAtTick(f + SPACING);
        int24 g = _floor(p.rung); uint160 c = TickMath.getSqrtRatioAtTick(g); uint256 have = p.idle;
        if (p.wallL > 0) have += SqrtPriceMath.getAmount0Delta(c, TickMath.getSqrtRatioAtTick(g + SPACING), p.wallL, false);
        uint160 from = a > s ? a : s; if (from < c) have += SqrtPriceMath.getAmount0Delta(from, c, cl, false);
        uint256 out = SUPPLY - p.vault - SqrtPriceMath.getAmount1Delta(S_MIN, s, cl, false);
        if (p.vaultL > 0) {
            uint160 v = TickMath.getSqrtRatioAtTick(p.vaultTick);
            if (s < v) have += SqrtPriceMath.getAmount0Delta(s, v, p.vaultL, false);
            out -= SqrtPriceMath.getAmount1Delta(S_MIN, s < v ? s : v, p.vaultL, false);
        }
        uint256 d = s < a ? SqrtPriceMath.getAmount1Delta(s, a, cl, false) : 0;
        if (out <= d) return have >= DUST;
        uint256 need = FullMath.mulDivRoundingUp(out - d, 1 << 96, a); need = FullMath.mulDivRoundingUp(need, 1 << 96, b);
        return have >= need + need / 1e6 + DUST;
    }

    function _placeWall(PoolKey memory k, Pool storage p, int24 f) internal {
        uint160 a = TickMath.getSqrtRatioAtTick(f); uint160 b = TickMath.getSqrtRatioAtTick(f + SPACING);
        uint256 l = FullMath.mulDiv(FullMath.mulDiv(p.idle, a, 1 << 96), b, b - a);
        if (l == 0) return;
        p.wallL += uint128(l); _wall(k, p, f, int256(l));
    }

    function _placeVault(PoolKey memory k, Pool storage p, int24 t, int24 cap, uint256 most) internal {
        if (p.vaultL > 0 && t < p.vaultTick) return;
        uint16 j = p.rung + 1 < RUNGS ? p.rung + 1 : RUNGS - 1;
        int24 hi = _floor(j) - TOP; int24 c = t / SPACING; if (t < 0 && t % SPACING != 0) --c; c *= SPACING; if (c < hi) hi = c; if (cap < hi) hi = cap;
        if (p.vaultL > 0) { if (hi == p.vaultTick) return; _vault(k, p, -int256(uint256(p.vaultL))); p.vaultL = 0; }
        if (hi <= MIN_TICK || p.vault < 1e6) return;
        uint256 l = FullMath.mulDiv(p.vault - 1000, 1 << 96, TickMath.getSqrtRatioAtTick(hi) - S_MIN); if (l > most) l = most;
        if (l == 0) return;
        p.vaultTick = hi; p.vaultL = uint128(l); _vault(k, p, int256(l));
    }

    function _pool(address t) internal view returns (Pool storage p) { p = pools[t]; if (p.creator == address(0)) revert Unknown(); }
    function _key(address t) internal view returns (PoolKey memory) {
        return PoolKey(Currency.wrap(address(0)), Currency.wrap(t), IHooks(address(this)), IPoolManager(address(manager)), LP_FEE, PARAMETERS);
    }
    function _floor(uint16 r) internal view returns (int24) { return startTick - int24(uint24(r)) * RUNG; }
    function _curve(PoolKey memory k, Pool storage p, int24 f, int256 l) internal { _mod(k, p, MIN_TICK, f, l, 0); }
    function _vault(PoolKey memory k, Pool storage p, int256 l) internal { _mod(k, p, MIN_TICK, p.vaultTick, l, 1); }
    function _wall(PoolKey memory k, Pool storage p, int24 f, int256 l) internal returns (bool) { return _mod(k, p, f, f + SPACING, l, 2); }

    function _mod(PoolKey memory k, Pool storage p, int24 lo, int24 hi, int256 l, uint256 salt) internal returns (bool taxed) {
        (BalanceDelta d, BalanceDelta c) = manager.modifyLiquidity(k, ICLPoolManager.ModifyLiquidityParams(lo, hi, l, bytes32(salt)), "");
        uint256 e = uint256(uint128(c.amount0())); uint256 q = uint256(uint128(c.amount1()));
        int256 x = int256(d.amount0()) - int256(e); int256 y = int256(d.amount1()) - int256(q);
        p.idle = x < 0 ? p.idle - uint256(-x) : p.idle + uint256(x); p.vault = y < 0 ? p.vault - uint256(-y) : p.vault + uint256(y);
        taxed = e + q > 0; _split(p, e, true);
        // Fees paid in the token: the floor's third goes back to the reserve, the rest is sold later.
        if (q > 0) { uint256 v = q / 3; p.vault += v; p.feeTokens += q - v; }
    }

    function _swap(PoolKey memory k, bool isBuy, uint256 a, uint160 lim) internal returns (uint256 used, uint256 out, uint160 s) {
        if (a > uint256(uint128(type(int128).max))) revert TooMuch();
        BalanceDelta d = manager.swap(k, ICLPoolManager.SwapParams(isBuy, -int256(a), lim), "");
        (int128 i, int128 o) = isBuy ? (d.amount0(), d.amount1()) : (d.amount1(), d.amount0());
        used = uint256(uint128(-i)); out = uint256(uint128(o)); (s,,,) = manager.getSlot0(k.toId());
    }

    /// @dev Split fees held in the native currency. `withFloor` is true for fees straight from the
    ///      pool (thirds: platform, floor, creator); false for the proceeds of sold fee tokens,
    ///      whose floor third was already returned to the reserve (halves: platform, creator).
    function _split(Pool storage p, uint256 e, bool withFloor) internal {
        if (e == 0) return;
        uint256 a = e / (withFloor ? 3 : 2);
        uint256 b = withFloor ? a : 0;
        fees += a; p.idle += b; p.creatorFunds += e - a - b;
    }

    function _resolve(PoolKey memory k) internal {
        int256 e = vault.currencyDelta(address(this), k.currency0); int256 q = vault.currencyDelta(address(this), k.currency1);
        if (e < 0) vault.settle{value: uint256(-e)}();
        if (q < 0) { vault.sync(k.currency1); ICAS20(Currency.unwrap(k.currency1)).transfer(address(vault), uint256(-q)); vault.settle(); }
        if (e > 0) vault.take(k.currency0, address(this), uint256(e));
        if (q > 0) vault.take(k.currency1, address(this), uint256(q));
    }

    function _spend(address token, uint256 amount) internal {
        Pool storage p = _pool(token);
        if (msg.sender != p.creator) revert NotCreator();
        if (amount == 0) revert Zero();
        if (amount > p.creatorFunds) revert TooMuch();
        p.creatorFunds -= amount;
    }
    function _autoPay() internal {
        uint256 f = fees; if (f < AUTO_PAY) return;
        fees = 0; (bool ok,) = feeRecipient.call{value: f, gas: 50_000}("");
        if (ok) emit FeesPaid(f); else fees = f;
    }
    function _send(address to, uint256 a) internal { (bool ok,) = to.call{value: a}(""); if (!ok) revert TransferFailed(); }
}
