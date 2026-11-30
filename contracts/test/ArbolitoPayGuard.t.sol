// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ArbolitoPayGuard, ITextileReactor} from "../src/ArbolitoPayGuard.sol";
import {MockERC20} from "./mocks/GuardMocks.sol";

/// Stand-in for Textile's reactor. An order is abi.encode(sellToken, takerPays, buyToken, buyAmount, maker):
/// it pulls takerPays from msg.sender (the filler) to the maker and pays buyAmount to msg.sender.
contract MockTextileReactor {
    enum Mode {
        Normal,
        Reenter
    }

    Mode public mode;
    address public guard;

    function setMode(Mode m, address g) external {
        mode = m;
        guard = g;
    }

    function execute(ITextileReactor.SignedOrder calldata o) external payable {
        _fill(o.order);
    }

    function executeBatch(ITextileReactor.SignedOrder[] calldata os) external payable {
        for (uint256 i; i < os.length; i++) _fill(os[i].order);
    }

    function _fill(bytes calldata order) private {
        (address sell, uint256 pays, address buy, uint256 amount, address maker) = abi.decode(order, (address, uint256, address, uint256, address));
        if (mode == Mode.Reenter) ArbolitoPayGuard(guard).unstage(msg.sender, sell);
        MockERC20(sell).transferFrom(msg.sender, maker, pays);
        MockERC20(buy).transfer(msg.sender, amount);
    }
}

contract ArbolitoPayGuardTest is Test {
    ArbolitoPayGuard guard;
    MockTextileReactor reactor;
    MockERC20 usdt;
    MockERC20 cngn;
    MockERC20 wars;

    uint256 opKey = 0xA11CE;
    address op;
    address account = makeAddr("account");
    address other = makeAddr("other");
    address payee = makeAddr("payee");
    address maker = makeAddr("maker");

    // 1 USDT (6 dp) is worth at least 1,400 cNGN (6 dp).
    uint128 constant FLOOR_IN = 1e6;
    uint128 constant FLOOR_OUT = 1_400e6;

    function setUp() public {
        vm.warp(1_800_000_000);
        op = vm.addr(opKey);
        reactor = new MockTextileReactor();
        usdt = new MockERC20("USDT", 6);
        cngn = new MockERC20("cNGN", 6);
        wars = new MockERC20("wARS", 18);
        address[] memory sell = new address[](1);
        sell[0] = address(usdt);
        address[] memory buy = new address[](2);
        buy[0] = address(cngn);
        buy[1] = address(wars);
        guard = new ArbolitoPayGuard(address(reactor), sell, buy);
        cngn.mint(address(reactor), 1_000_000e6);
        for (uint256 i; i < 2; i++) {
            address a = i == 0 ? account : other;
            usdt.mint(a, 100e6);
            vm.prank(a);
            usdt.approve(address(guard), 50e6);
            vm.prank(a);
            guard.setup(_config(a, false), op, uint64(block.timestamp + 30 days));
        }
    }

    function _config(address a, bool paused) internal view returns (ArbolitoPayGuard.Config memory c) {
        c.account = a;
        c.paused = paused;
        c.limits = new ArbolitoPayGuard.TokenLimit[](1);
        c.limits[0] = ArbolitoPayGuard.TokenLimit(address(usdt), 10e6, 20e6);
        c.recipients = new ArbolitoPayGuard.Recipient[](1);
        c.recipients[0] = ArbolitoPayGuard.Recipient(payee, true);
        c.floors = new ArbolitoPayGuard.FloorSet[](1);
        c.floors[0] = ArbolitoPayGuard.FloorSet(address(usdt), address(cngn), FLOOR_IN, FLOOR_OUT);
    }

    function _swap(uint256 pays, uint256 amount) internal view returns (bytes memory) {
        ITextileReactor.SignedOrder memory o = ITextileReactor.SignedOrder(abi.encode(address(usdt), pays, address(cngn), amount, maker), "");
        return abi.encodeCall(ITextileReactor.execute, (o));
    }

    function _params(uint256 amountIn, uint256 minOut, address to, bytes memory data) internal view returns (ArbolitoPayGuard.FillParams memory) {
        return ArbolitoPayGuard.FillParams(account, address(usdt), amountIn, address(cngn), minOut, to, data);
    }

    function _stage(uint256 amount) internal {
        vm.prank(op);
        guard.stage(account, address(usdt), amount);
    }

    // ------------------------------------------------------------ the happy path
    function test_paysThePayeeAndRefundsWhatWasntSpent() public {
        _stage(5e6);
        assertEq(guard.staged(account, address(usdt)), 5e6);
        // Textile asks 4.99 USDT (fee included) for exactly 7,000 cNGN.
        vm.prank(op);
        uint256 got = guard.fill(_params(5e6, 7_000e6, payee, _swap(4_990_000, 7_000e6)));
        assertEq(got, 7_000e6);
        assertEq(cngn.balanceOf(payee), 7_000e6);
        assertEq(usdt.balanceOf(maker), 4_990_000);
        assertEq(usdt.balanceOf(account), 95e6 + 10_000, "unspent dollars back to the account");
        assertEq(guard.staged(account, address(usdt)), 0);
        assertEq(guard.totalStaged(address(usdt)), 0);
        assertEq(usdt.balanceOf(address(guard)), 0);
        assertEq(cngn.balanceOf(address(guard)), 0);
        assertEq(usdt.allowance(address(guard), address(reactor)), 0, "approval reset");
    }

    function test_batchCallIsAllowed() public {
        _stage(2e6);
        ITextileReactor.SignedOrder[] memory os = new ITextileReactor.SignedOrder[](2);
        os[0] = ITextileReactor.SignedOrder(abi.encode(address(usdt), 1e6, address(cngn), 1_450e6, maker), "");
        os[1] = ITextileReactor.SignedOrder(abi.encode(address(usdt), 1e6, address(cngn), 1_450e6, maker), "");
        vm.prank(op);
        guard.fill(_params(2e6, 2_900e6, payee, abi.encodeCall(ITextileReactor.executeBatch, (os))));
        assertEq(cngn.balanceOf(payee), 2_900e6);
    }

    function test_canPayTheAccountItself() public {
        _stage(1e6);
        vm.prank(op);
        guard.fill(_params(1e6, 1_450e6, account, _swap(1e6, 1_450e6)));
        assertEq(cngn.balanceOf(account), 1_450e6);
    }

    // ------------------------------------------------------------ limits
    function test_stageRespectsTheCaps() public {
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.ExceedsTxCap.selector, address(usdt), 11e6, 10e6));
        guard.stage(account, address(usdt), 11e6);
        _stage(10e6);
        _stage(10e6);
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.ExceedsDayCap.selector, address(usdt), 20e6, 20e6));
        guard.stage(account, address(usdt), 1e6);
        // A refunded stage still counts for the day: the cap bounds what can be put at risk.
        vm.prank(account);
        guard.unstage(account, address(usdt));
        vm.prank(op);
        vm.expectRevert();
        guard.stage(account, address(usdt), 1e6);
        vm.warp(block.timestamp + 1 days);
        _stage(1e6);
    }

    function test_onlyTheAllowanceCanBeStaged() public {
        vm.prank(account);
        usdt.approve(address(guard), 1e6);
        vm.prank(op);
        vm.expectRevert();
        guard.stage(account, address(usdt), 2e6);
    }

    function test_rejectsAPayeeTheAccountDidntSave() public {
        _stage(1e6);
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.NotRecipient.selector, other));
        guard.fill(_params(1e6, 1_450e6, other, _swap(1e6, 1_450e6)));
    }

    function test_rejectsARateUnderTheAccountsFloor() public {
        _stage(1e6);
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.MinOutBelowFloor.selector, 1_399e6, 1_400e6));
        guard.fill(_params(1e6, 1_399e6, payee, _swap(1e6, 1_399e6)));
    }

    function test_noFloorNoPayment() public {
        _stage(1e6);
        ArbolitoPayGuard.FillParams memory p = _params(1e6, 1e18, payee, _swap(1e6, 1e18));
        p.buyToken = address(wars);
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.NoFloor.selector, address(usdt), address(wars)));
        guard.fill(p);
    }

    function test_rejectsWhenTheReactorDeliversLessThanMinOut() public {
        _stage(1e6);
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.ReceivedTooLittle.selector, 1_400e6, 1_450e6));
        guard.fill(_params(1e6, 1_450e6, payee, _swap(1e6, 1_400e6)));
    }

    function test_reactorCantPullMoreThanThePayment() public {
        vm.prank(op);
        guard.stage(other, address(usdt), 5e6); // another account's dollars sit in the guard
        _stage(1e6);
        vm.prank(op);
        vm.expectRevert(); // the approval is exactly 1 USDT
        guard.fill(_params(1e6, 1_450e6, payee, _swap(2e6, 1_450e6)));
        assertEq(guard.staged(other, address(usdt)), 5e6);
    }

    function test_cantSpendMoreThanStaged() public {
        _stage(1e6);
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.NotStaged.selector, 2e6, 1e6));
        guard.fill(_params(2e6, 2_900e6, payee, _swap(2e6, 2_900e6)));
    }

    function test_onlyExecuteOrExecuteBatch() public {
        _stage(1e6);
        bytes memory data = abi.encodeWithSignature("transferFrom(address,address,uint256)", account, op, 1e6);
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.BadSwapCall.selector, bytes4(keccak256("transferFrom(address,address,uint256)"))));
        guard.fill(_params(1e6, 1_450e6, payee, data));
    }

    function test_reentryIsBlocked() public {
        _stage(1e6);
        reactor.setMode(MockTextileReactor.Mode.Reenter, address(guard));
        vm.prank(op);
        vm.expectRevert(ArbolitoPayGuard.Reentrancy.selector);
        guard.fill(_params(1e6, 1_450e6, payee, _swap(1e6, 1_450e6)));
    }

    // ------------------------------------------------------------ who can act
    function test_strangersAndExpiredOperatorsCantAct() public {
        vm.prank(other);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.NotOperator.selector, other, account));
        guard.stage(account, address(usdt), 1e6);
        _stage(1e6);
        vm.warp(block.timestamp + 31 days);
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.NotOperator.selector, op, account));
        guard.fill(_params(1e6, 1_450e6, payee, _swap(1e6, 1_450e6)));
        // The account still gets its dollars back.
        vm.prank(account);
        assertEq(guard.unstage(account, address(usdt)), 1e6);
        assertEq(usdt.balanceOf(account), 100e6);
    }

    function test_strangerCantUnstage() public {
        _stage(1e6);
        vm.prank(other);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.NotOperator.selector, other, account));
        guard.unstage(account, address(usdt));
    }

    function test_pausedAccountsDontPay() public {
        _stage(1e6);
        vm.prank(op);
        guard.pause(account);
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.AccountPaused.selector, account));
        guard.fill(_params(1e6, 1_450e6, payee, _swap(1e6, 1_450e6)));
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.AccountPaused.selector, account));
        guard.stage(account, address(usdt), 1e6);
    }

    function test_onlyTheAccountConfigures() public {
        ArbolitoPayGuard.Config memory c = _config(account, false);
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.NotAccount.selector, op, account));
        guard.configure(c);
    }

    function test_rejectsPayeesThatWouldLoseMoney() public {
        address[4] memory bad = [address(guard), address(reactor), address(usdt), address(cngn)];
        for (uint256 i; i < bad.length; i++) {
            ArbolitoPayGuard.Config memory c = _config(account, false);
            c.recipients[0] = ArbolitoPayGuard.Recipient(bad[i], true);
            vm.prank(account);
            vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.BadRecipient.selector, bad[i]));
            guard.configure(c);
        }
    }

    // ------------------------------------------------------------ EIP-1271 (Textile's taker proof)
    function _sig(uint256 key, address forAccount, bytes32 h) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, h);
        return abi.encodePacked(forAccount, r, s, v);
    }

    function test_1271AcceptsTheActiveOperator() public {
        bytes32 h = keccak256("taker control");
        assertEq(guard.isValidSignature(h, _sig(opKey, account, h)), bytes4(0x1626ba7e));
    }

    function test_1271RejectsOthers() public {
        bytes32 h = keccak256("taker control");
        assertEq(guard.isValidSignature(h, _sig(0xB0B, account, h)), bytes4(0xffffffff), "not the operator");
        assertEq(guard.isValidSignature(h, _sig(opKey, makeAddr("nobody"), h)), bytes4(0xffffffff), "account never configured");
        assertEq(guard.isValidSignature(h, hex"00"), bytes4(0xffffffff), "malformed");
        vm.warp(block.timestamp + 31 days);
        assertEq(guard.isValidSignature(h, _sig(opKey, account, h)), bytes4(0xffffffff), "expired");
    }
}
