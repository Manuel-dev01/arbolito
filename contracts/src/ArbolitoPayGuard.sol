// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {FullMath} from "./lib/UniswapV3Math.sol";

interface IERC20Balance {
    function balanceOf(address) external view returns (uint256);
}

/// UniswapX reactor surface (Textile's LimitOrderReactor). Only these two entry points may be called.
interface ITextileReactor {
    struct SignedOrder {
        bytes order;
        bytes sig;
    }

    function execute(SignedOrder calldata order) external payable;
    function executeBatch(SignedOrder[] calldata orders) external payable;
}

/// @title ArbolitoPayGuard (v3): Textile FX payouts the agent makes for a MiniPay wallet
/// @notice Lets Arbolito pay a wallet's saved contacts in their own currency, converting on Textile FX,
///         without asking the wallet to sign each payment. The wallet (`account`) sets every limit itself.
///
///         Textile's firm quotes are taker-exclusive onchain: only the quote's taker can be the
///         reactor's msg.sender, and Textile checks that the taker holds the sell token when it quotes.
///         So this contract is the taker:
///           1. `stage`: the operator moves up to the account's per-payment cap of dollars (USDT) from
///              the account into the guard, inside the account's daily cap. They stay the account's.
///           2. The operator asks Textile for a firm quote with taker = this guard, proving control with
///              an EIP-1271 signature (`isValidSignature`).
///           3. `fill`: the guard approves the reactor for exactly the staged amount, calls the reactor
///              with Textile's swap calldata, resets the approval, checks every balance delta, and
///              forwards the local currency to the payee. Unspent dollars go back to the account.
///         `unstage` returns staged dollars to the account at any time; the account itself can always
///         call it, even after its operator expired.
///
///         Onboarding, sent by the account's own wallet (gas in stablecoins on MiniPay):
///           1. `sellToken.approve(guard, bounded)`: the hard ceiling on what the guard can ever pull.
///           2. `setup(config, operator, expiry)`: caps, payees, a minimum rate per currency, and the
///              operator with its expiry. Only the account can configure, unpause or extend.
///
///         One shared instance. Ownerless, immutable, non-upgradeable.
///
/// @dev What a compromised operator key can and can't do, for each account that named it:
///      It CAN:
///        - stage that account's dollars into the guard, within its per-payment and per-day caps;
///        - pay one of that account's saved payees (or the account) a local currency at no less than
///          the account's own minimum rate for that pair, within the same caps;
///        - pause the account, or return its staged dollars (griefing only).
///      It CAN'T:
///        - pay anyone else: the recipient must be the account or a payee the account saved;
///        - get a worse rate than the account's floor: `minOut` must meet it and the guard checks it
///          received at least `minOut`;
///        - spend more than staged: the reactor is approved for exactly that, the approval goes back
///          to 0 and the sell-token delta is checked; other accounts' staged dollars are never touched
///          (the guard's sell balance must cover every account's staged total after each fill);
///        - call anything but the pinned reactor's `execute` or `executeBatch`;
///        - change configuration, unpause, or set or extend the operator role;
///        - exceed the ERC-20 allowance the account gave the guard.
///      EIP-1271: `isValidSignature` accepts a signature from an account's active operator, so that
///      operator can prove control of the guard to Textile. Such a signature can move nothing: the
///      guard never gives an ERC-20 allowance to anyone except the reactor, for exactly the staged
///      amount, inside `fill` (nonReentrant).
///      Not covered: the account key itself.
contract ArbolitoPayGuard {
    // ---------------------------------------------------------------- types
    struct TokenLimit {
        address token; // a sell token
        uint128 maxPerTx;
        uint128 maxPerDay;
    }

    struct Recipient {
        address recipient;
        bool allowed;
    }

    /// @dev Paying `amountIn` of sellToken must deliver at least `amountOut` of buyToken. amountOut 0 clears.
    struct FloorSet {
        address sellToken;
        address buyToken;
        uint128 amountIn;
        uint128 amountOut;
    }

    /// @dev `account` must be msg.sender. `paused` is always written; the arrays are deltas.
    struct Config {
        address account;
        bool paused;
        TokenLimit[] limits;
        Recipient[] recipients;
        FloorSet[] floors;
    }

    struct FillParams {
        address account;
        address sellToken;
        /// Staged dollars this payment may spend (Textile's takerPays, fee included).
        uint256 amountIn;
        address buyToken;
        /// What the payee must receive at least (exactly the firm quote's buyAmount).
        uint256 minOut;
        address recipient;
        /// Textile's `transactions.swap.data`: a call to the reactor's execute or executeBatch.
        bytes swapData;
    }

    struct Limit {
        uint128 maxPerTx;
        uint128 maxPerDay;
    }

    struct Spend {
        uint64 day;
        uint192 spent;
    }

    struct Operator {
        address operator;
        uint64 expiry;
    }

    struct Floor {
        uint128 amountIn;
        uint128 amountOut;
    }

    struct Settings {
        bool configured;
        bool paused;
    }

    // ---------------------------------------------------------------- immutables
    address public immutable reactor;

    /// @notice Immutable after construction.
    mapping(address token => bool) public isSellToken;
    mapping(address token => bool) public isBuyToken;

    // ---------------------------------------------------------------- state
    mapping(address account => Settings) private _settings;
    mapping(address account => Operator) private _operators;
    mapping(address account => mapping(address token => Limit)) private _limits;
    mapping(address account => mapping(address token => Spend)) private _spends;
    mapping(address account => mapping(address recipient => bool)) public isRecipient;
    mapping(address account => mapping(address sellToken => mapping(address buyToken => Floor))) private _floors;
    /// @notice Dollars staged for one account and not yet spent or returned.
    mapping(address account => mapping(address token => uint256)) public staged;
    /// @notice Sum of `staged` over every account, per token.
    mapping(address token => uint256) public totalStaged;

    bytes4 private constant MAGIC_1271 = 0x1626ba7e;
    uint256 private constant HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;

    // ---------------------------------------------------------------- events
    event OperatorSet(address indexed account, address indexed operator, uint64 expiry);
    event OperatorRevoked(address indexed account, address indexed operator);
    event Configured(address indexed account, bool paused);
    event TokenLimitSet(address indexed account, address indexed token, uint128 maxPerTx, uint128 maxPerDay);
    event RecipientSet(address indexed account, address indexed recipient, bool allowed);
    event FloorUpdated(address indexed account, address indexed sellToken, address indexed buyToken, uint128 amountIn, uint128 amountOut);
    event Paused(address indexed account, address indexed by);
    event Staged(address indexed account, address indexed token, address by, uint256 amount);
    event Unstaged(address indexed account, address indexed token, address by, uint256 amount);
    event Paid(
        address indexed account,
        address indexed recipient,
        address indexed buyToken,
        address sellToken,
        address by,
        uint256 spent,
        uint256 received,
        uint256 minOut,
        uint256 floor
    );

    // ---------------------------------------------------------------- errors
    error ZeroAddress();
    error NotAccount(address caller, address account);
    error NotOperator(address caller, address account);
    error BadOperator(address operator);
    error BadExpiry(uint64 expiry);
    error NotConfigured(address account);
    error AccountPaused(address account);
    error TokenNotAllowed(address token);
    error BadRecipient(address recipient);
    error NotRecipient(address recipient);
    error BadFloor();
    error NoFloor(address sellToken, address buyToken);
    error MinOutBelowFloor(uint256 minOut, uint256 floor);
    error ExceedsTxCap(address token, uint256 amount, uint256 cap);
    error ExceedsDayCap(address token, uint256 spentToday, uint256 cap);
    error ZeroAmount();
    error NotStaged(uint256 amount, uint256 staged);
    error BadSwapCall(bytes4 selector);
    error ReceivedTooLittle(uint256 received, uint256 minOut);
    error UnexpectedBalance(address token);
    error TransferFailed(address token);
    error Reentrancy();

    // ---------------------------------------------------------------- construction
    constructor(address reactor_, address[] memory sellTokens, address[] memory buyTokens) {
        if (reactor_ == address(0) || reactor_.code.length == 0) revert ZeroAddress();
        reactor = reactor_;
        for (uint256 i; i < sellTokens.length; i++) {
            if (sellTokens[i] == address(0)) revert ZeroAddress();
            isSellToken[sellTokens[i]] = true;
        }
        for (uint256 i; i < buyTokens.length; i++) {
            if (buyTokens[i] == address(0) || isSellToken[buyTokens[i]]) revert TokenNotAllowed(buyTokens[i]);
            isBuyToken[buyTokens[i]] = true;
        }
    }

    /// @dev Transient-storage lock (EIP-1153, live on Celo).
    modifier nonReentrant() {
        bool locked;
        assembly ("memory-safe") {
            locked := tload(0)
        }
        if (locked) revert Reentrancy();
        assembly ("memory-safe") {
            tstore(0, 1)
        }
        _;
        assembly ("memory-safe") {
            tstore(0, 0)
        }
    }

    modifier onlyOperator(address account) {
        if (!isActiveOperator(account, msg.sender)) revert NotOperator(msg.sender, account);
        _;
    }

    // ================================================================ account only
    /// @notice Configure msg.sender and name its operator in one transaction.
    function setup(Config calldata c, address operator, uint64 expiry) external {
        _configure(c);
        _setOperator(operator, expiry);
    }

    function configure(Config calldata c) external {
        _configure(c);
    }

    function setOperator(address operator, uint64 expiry) external {
        _setOperator(operator, expiry);
    }

    /// @notice Idempotent, so an emergency revoke never fails.
    function revokeOperator() external {
        address prev = _operators[msg.sender].operator;
        delete _operators[msg.sender];
        emit OperatorRevoked(msg.sender, prev);
    }

    // ================================================================ account or operator
    function pause(address account) external {
        if (msg.sender != account && !isActiveOperator(account, msg.sender)) revert NotOperator(msg.sender, account);
        _settings[account].paused = true;
        emit Paused(account, msg.sender);
    }

    /// @notice Return every staged `token` to `account`. The account can always call it.
    function unstage(address account, address token) external nonReentrant returns (uint256 amount) {
        if (msg.sender != account && !isActiveOperator(account, msg.sender)) revert NotOperator(msg.sender, account);
        amount = staged[account][token];
        if (amount == 0) return 0;
        staged[account][token] = 0;
        totalStaged[token] -= amount;
        _transfer(token, account, amount);
        emit Unstaged(account, token, msg.sender, amount);
    }

    // ================================================================ operator
    /// @notice Move `amount` of `token` from the account into the guard, ready for one Textile fill.
    function stage(address account, address token, uint256 amount) external nonReentrant onlyOperator(account) {
        _checkActive(account);
        if (!isSellToken[token]) revert TokenNotAllowed(token);
        _checkCaps(account, token, amount);
        _record(account, token, amount);
        staged[account][token] += amount;
        totalStaged[token] += amount;
        uint256 before = IERC20Balance(token).balanceOf(address(this));
        _transferFrom(token, account, address(this), amount);
        if (IERC20Balance(token).balanceOf(address(this)) != before + amount) revert UnexpectedBalance(token);
        emit Staged(account, token, msg.sender, amount);
    }

    /// @notice Fill one Textile firm quote (taker = this guard) with staged dollars and pay the result.
    function fill(FillParams calldata p) external nonReentrant onlyOperator(p.account) returns (uint256 received) {
        uint256 floor = _checkFill(p);
        uint256 spent;
        (spent, received) = _swap(p);
        _transfer(p.buyToken, p.recipient, received);
        if (p.amountIn > spent) _transfer(p.sellToken, p.account, p.amountIn - spent);
        emit Paid(p.account, p.recipient, p.buyToken, p.sellToken, msg.sender, spent, received, p.minOut, floor);
    }

    /// @dev Every check before the reactor is called; takes the payment's dollars off the account's stage.
    function _checkFill(FillParams calldata p) private returns (uint256 floor) {
        _checkActive(p.account);
        if (!isSellToken[p.sellToken]) revert TokenNotAllowed(p.sellToken);
        if (!isBuyToken[p.buyToken]) revert TokenNotAllowed(p.buyToken);
        if (p.recipient != p.account && !isRecipient[p.account][p.recipient]) revert NotRecipient(p.recipient);
        if (p.amountIn == 0 || p.minOut == 0) revert ZeroAmount();
        uint256 have = staged[p.account][p.sellToken];
        if (p.amountIn > have) revert NotStaged(p.amountIn, have);
        floor = floorOut(p.account, p.sellToken, p.buyToken, p.amountIn);
        if (p.minOut < floor) revert MinOutBelowFloor(p.minOut, floor);
        if (p.swapData.length < 4) revert BadSwapCall(bytes4(0));
        bytes4 sel = bytes4(p.swapData[:4]);
        if (sel != ITextileReactor.execute.selector && sel != ITextileReactor.executeBatch.selector) revert BadSwapCall(sel);
        staged[p.account][p.sellToken] = have - p.amountIn;
        totalStaged[p.sellToken] -= p.amountIn;
    }

    /// @dev Approve exactly amountIn, call the reactor, reset the approval, then check the deltas:
    ///      no more than amountIn spent, every other account's stage still covered, at least minOut in.
    function _swap(FillParams calldata p) private returns (uint256 spent, uint256 received) {
        uint256 sellBefore = IERC20Balance(p.sellToken).balanceOf(address(this));
        uint256 buyBefore = IERC20Balance(p.buyToken).balanceOf(address(this));
        _approve(p.sellToken, reactor, p.amountIn);
        (bool ok, bytes memory ret) = reactor.call(p.swapData);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 0x20), mload(ret))
            }
        }
        _approve(p.sellToken, reactor, 0);
        uint256 sellAfter = IERC20Balance(p.sellToken).balanceOf(address(this));
        if (sellAfter > sellBefore || sellBefore - sellAfter > p.amountIn) revert UnexpectedBalance(p.sellToken);
        spent = sellBefore - sellAfter;
        if (sellAfter < totalStaged[p.sellToken] + (p.amountIn - spent)) revert UnexpectedBalance(p.sellToken);
        uint256 buyAfter = IERC20Balance(p.buyToken).balanceOf(address(this));
        if (buyAfter < buyBefore) revert UnexpectedBalance(p.buyToken);
        received = buyAfter - buyBefore;
        if (received < p.minOut) revert ReceivedTooLittle(received, p.minOut);
    }

    // ================================================================ EIP-1271
    /// @notice Valid when `sig` is abi.encodePacked(account, r, s, v) and (r, s, v) is the active
    ///         operator of a configured `account` signing `hash`. Used to prove control to Textile.
    function isValidSignature(bytes32 hash, bytes calldata sig) external view returns (bytes4) {
        if (sig.length != 85) return 0xffffffff;
        address account = address(bytes20(sig[0:20]));
        bytes32 r = bytes32(sig[20:52]);
        bytes32 s = bytes32(sig[52:84]);
        uint8 v = uint8(sig[84]);
        if (uint256(s) > HALF_N || (v != 27 && v != 28)) return 0xffffffff;
        address signer = ecrecover(hash, v, r, s);
        if (signer == address(0) || !_settings[account].configured || !isActiveOperator(account, signer)) return 0xffffffff;
        return MAGIC_1271;
    }

    // ================================================================ views
    function isActiveOperator(address account, address who) public view returns (bool) {
        Operator memory o = _operators[account];
        return who != address(0) && o.operator == who && block.timestamp < o.expiry;
    }

    function operatorOf(address account) external view returns (address operator, uint64 expiry, bool active) {
        Operator memory o = _operators[account];
        return (o.operator, o.expiry, o.operator != address(0) && block.timestamp < o.expiry);
    }

    function settings(address account) external view returns (bool configured, bool paused) {
        Settings memory s = _settings[account];
        return (s.configured, s.paused);
    }

    function limits(address account, address token) external view returns (uint128 maxPerTx, uint128 maxPerDay) {
        Limit memory l = _limits[account][token];
        return (l.maxPerTx, l.maxPerDay);
    }

    function spentToday(address account, address token) public view returns (uint256) {
        Spend memory sp = _spends[account][token];
        return sp.day == block.timestamp / 1 days ? sp.spent : 0;
    }

    function floorOf(address account, address sellToken, address buyToken) external view returns (uint128 amountIn, uint128 amountOut) {
        Floor memory f = _floors[account][sellToken][buyToken];
        return (f.amountIn, f.amountOut);
    }

    /// @notice The least `amountIn` of sellToken must deliver to this account's payees. Reverts with no floor.
    function floorOut(address account, address sellToken, address buyToken, uint256 amountIn) public view returns (uint256) {
        Floor memory f = _floors[account][sellToken][buyToken];
        if (f.amountOut == 0) revert NoFloor(sellToken, buyToken);
        uint256 out = FullMath.mulDiv(amountIn, f.amountOut, f.amountIn);
        return mulmod(amountIn, f.amountOut, f.amountIn) > 0 ? out + 1 : out;
    }

    // ================================================================ internals
    function _setOperator(address operator, uint64 expiry) private {
        if (operator == address(0) || operator == address(this) || operator == msg.sender) revert BadOperator(operator);
        if (expiry <= block.timestamp) revert BadExpiry(expiry);
        _operators[msg.sender] = Operator(operator, expiry);
        emit OperatorSet(msg.sender, operator, expiry);
    }

    function _configure(Config calldata c) private {
        address account = msg.sender;
        if (c.account != account) revert NotAccount(account, c.account);
        _settings[account] = Settings({configured: true, paused: c.paused});
        for (uint256 i; i < c.limits.length; i++) {
            TokenLimit calldata l = c.limits[i];
            if (!isSellToken[l.token]) revert TokenNotAllowed(l.token);
            _limits[account][l.token] = Limit(l.maxPerTx, l.maxPerDay);
            emit TokenLimitSet(account, l.token, l.maxPerTx, l.maxPerDay);
        }
        for (uint256 i; i < c.recipients.length; i++) {
            address to = c.recipients[i].recipient;
            // Funds sent to the guard, the reactor or a token contract are lost or sweepable.
            if (to == address(0) || to == address(this) || to == reactor || to == account || isSellToken[to] || isBuyToken[to]) {
                revert BadRecipient(to);
            }
            isRecipient[account][to] = c.recipients[i].allowed;
            emit RecipientSet(account, to, c.recipients[i].allowed);
        }
        for (uint256 i; i < c.floors.length; i++) {
            FloorSet calldata f = c.floors[i];
            if (!isSellToken[f.sellToken]) revert TokenNotAllowed(f.sellToken);
            if (!isBuyToken[f.buyToken]) revert TokenNotAllowed(f.buyToken);
            if (f.amountOut != 0 && f.amountIn == 0) revert BadFloor();
            _floors[account][f.sellToken][f.buyToken] = Floor(f.amountIn, f.amountOut);
            emit FloorUpdated(account, f.sellToken, f.buyToken, f.amountIn, f.amountOut);
        }
        emit Configured(account, c.paused);
    }

    function _checkActive(address account) private view {
        Settings memory s = _settings[account];
        if (!s.configured) revert NotConfigured(account);
        if (s.paused) revert AccountPaused(account);
    }

    function _checkCaps(address account, address token, uint256 amount) private view {
        if (amount == 0) revert ZeroAmount();
        Limit memory l = _limits[account][token];
        if (amount > l.maxPerTx) revert ExceedsTxCap(token, amount, l.maxPerTx);
        uint256 today = spentToday(account, token);
        if (today + amount > l.maxPerDay) revert ExceedsDayCap(token, today, l.maxPerDay);
    }

    function _record(address account, address token, uint256 amount) private {
        uint64 day = uint64(block.timestamp / 1 days);
        Spend storage sp = _spends[account][token];
        // amount <= maxPerTx (uint128) and spent <= maxPerDay (uint128): uint192 cannot truncate.
        if (sp.day != day) {
            sp.day = day;
            // forge-lint: disable-next-line(unsafe-typecast)
            sp.spent = uint192(amount);
        } else {
            // forge-lint: disable-next-line(unsafe-typecast)
            sp.spent += uint192(amount);
        }
    }

    function _transfer(address token, address to, uint256 amount) private {
        _call(token, abi.encodeWithSignature("transfer(address,uint256)", to, amount));
    }

    function _transferFrom(address token, address from, address to, uint256 amount) private {
        _call(token, abi.encodeWithSignature("transferFrom(address,address,uint256)", from, to, amount));
    }

    function _approve(address token, address spender, uint256 amount) private {
        _call(token, abi.encodeWithSignature("approve(address,uint256)", spender, amount));
    }

    function _call(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || token.code.length == 0 || (ret.length != 0 && (ret.length < 32 || abi.decode(ret, (uint256)) != 1))) {
            revert TransferFailed(token);
        }
    }
}
