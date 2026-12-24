// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IPadCoin} from "./PadTypes.sol";

interface IBankLedger {
    function pay(address asset, address to, uint256 amount) external;
    function deposit(address asset, uint256 amount) external;
}

/// @title FloorVault
/// @notice Backed Floor and Loan.
///
///         Floor: the coin's share of the hook pot lands here in the quote
///         asset. floor = backing / live supply. Redeeming burns coins and pays
///         their pro-rata share, so the floor per coin never goes down: fees
///         and burns only raise it.
///
///         Loan: a holder locks coins and borrows their floor value for 7 to 90
///         days. The one-off fee (1% to 7%) stays in the vault and lifts the
///         floor. A loan not repaid in time is settled by burning its coins.
///
///         No owner, no admin, no withdraw.
contract FloorVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MIN_DAYS = 7;
    uint256 public constant MAX_DAYS = 90;
    uint256 public constant MIN_FEE_BPS = 100;
    uint256 public constant MAX_FEE_BPS = 700;

    IBankLedger public immutable bank;
    address public immutable deployer;
    address public factory;

    struct Floor {
        address quote;
        bool active;
        bool loans;
        uint256 cash; // quote on the bank's ledger for this coin
        uint256 lent; // quote out on loans, still backing the floor
    }

    struct LoanPos {
        address borrower;
        address coin;
        uint256 collateral;
        uint256 principal;
        uint40 due;
    }

    mapping(address coin => Floor) public floors;
    mapping(uint256 => LoanPos) public loans;
    uint256 public nextLoanId = 1;

    error NotBank();
    error NotFactory();
    error NotActive();
    error LoansOff();
    error BadTerm();
    error NotEnoughCash();
    error NotDue();
    error NoLoan();

    event Funded(address indexed coin, uint256 amount, uint256 floorPriceX18);
    event Redeemed(address indexed coin, address indexed holder, uint256 coins, uint256 quoteOut);
    event Borrowed(uint256 indexed loanId, address indexed coin, address indexed borrower, uint256 collateral, uint256 principal, uint256 fee, uint40 due);
    event Repaid(uint256 indexed loanId);
    event Seized(uint256 indexed loanId, uint256 collateralBurned);

    constructor(IBankLedger bank_) {
        bank = bank_;
        deployer = msg.sender;
    }

    function init(address factory_) external {
        require(msg.sender == deployer && factory == address(0) && factory_ != address(0), "init");
        factory = factory_;
    }

    function register(address coin, address quote, bool loansOn) external {
        if (msg.sender != factory) revert NotFactory();
        floors[coin] = Floor({quote: quote, active: true, loans: loansOn, cash: 0, lent: 0});
    }

    function fund(address coin, uint256 amount) external {
        if (msg.sender != address(bank)) revert NotBank();
        Floor storage f = floors[coin];
        f.cash += amount;
        emit Funded(coin, amount, floorPriceX18(coin));
    }

    /// @notice Quote backing one whole coin, scaled by 1e18.
    function floorPriceX18(address coin) public view returns (uint256) {
        Floor storage f = floors[coin];
        uint256 supply = IPadCoin(coin).totalSupply();
        if (supply == 0) return 0;
        return ((f.cash + f.lent) * 1e18) / supply;
    }

    /// @notice What `amount` coins are worth at the floor.
    function floorValue(address coin, uint256 amount) public view returns (uint256) {
        Floor storage f = floors[coin];
        uint256 supply = IPadCoin(coin).totalSupply();
        if (supply == 0) return 0;
        return (amount * (f.cash + f.lent)) / supply;
    }

    /// @notice Burn coins for their share of the backing. Approve the vault first.
    function redeem(address coin, uint256 amount) external nonReentrant returns (uint256 quoteOut) {
        Floor storage f = floors[coin];
        if (!f.active) revert NotActive();
        quoteOut = floorValue(coin, amount);
        if (quoteOut > f.cash) revert NotEnoughCash();
        IERC20(coin).safeTransferFrom(msg.sender, address(this), amount);
        IPadCoin(coin).burn(amount);
        f.cash -= quoteOut;
        bank.pay(f.quote, msg.sender, quoteOut);
        emit Redeemed(coin, msg.sender, amount, quoteOut);
    }

    /// @notice The one-off fee for a loan of `termDays`: 1% at 7 days, 7% at 90.
    function loanFeeBps(uint256 termDays) public pure returns (uint256) {
        if (termDays < MIN_DAYS || termDays > MAX_DAYS) revert BadTerm();
        return MIN_FEE_BPS + ((termDays - MIN_DAYS) * (MAX_FEE_BPS - MIN_FEE_BPS)) / (MAX_DAYS - MIN_DAYS);
    }

    /// @notice Lock coins and borrow their floor value. Approve the vault first.
    function borrow(address coin, uint256 amount, uint256 termDays) external nonReentrant returns (uint256 loanId, uint256 quoteOut) {
        Floor storage f = floors[coin];
        if (!f.active || !f.loans) revert LoansOff();
        uint256 principal = floorValue(coin, amount);
        uint256 fee = (principal * loanFeeBps(termDays)) / 10_000;
        quoteOut = principal - fee;
        if (quoteOut == 0) revert BadTerm();
        if (quoteOut > f.cash) revert NotEnoughCash();
        IERC20(coin).safeTransferFrom(msg.sender, address(this), amount);
        // the fee never leaves: cash drops by what is paid out, the loan counts in full
        f.cash -= quoteOut;
        f.lent += principal;
        loanId = nextLoanId++;
        uint40 due = uint40(block.timestamp + termDays * 1 days);
        loans[loanId] = LoanPos({borrower: msg.sender, coin: coin, collateral: amount, principal: principal, due: due});
        bank.pay(f.quote, msg.sender, quoteOut);
        emit Borrowed(loanId, coin, msg.sender, amount, principal, fee, due);
    }

    /// @notice Pay the loan back and get the coins. Approve the vault for the quote first.
    function repay(uint256 loanId) external nonReentrant {
        LoanPos memory l = loans[loanId];
        if (l.borrower == address(0)) revert NoLoan();
        delete loans[loanId];
        Floor storage f = floors[l.coin];
        IERC20(f.quote).safeTransferFrom(msg.sender, address(this), l.principal);
        IERC20(f.quote).forceApprove(address(bank), l.principal);
        bank.deposit(f.quote, l.principal);
        f.cash += l.principal;
        f.lent -= l.principal;
        IERC20(l.coin).safeTransfer(l.borrower, l.collateral);
        emit Repaid(loanId);
    }

    /// @notice Settle an expired loan: its coins burn, the floor keeps their backing.
    function seize(uint256 loanId) external nonReentrant {
        LoanPos memory l = loans[loanId];
        if (l.borrower == address(0)) revert NoLoan();
        if (block.timestamp <= l.due) revert NotDue();
        delete loans[loanId];
        floors[l.coin].lent -= l.principal;
        IPadCoin(l.coin).burn(l.collateral);
        emit Seized(loanId, l.collateral);
    }
}
