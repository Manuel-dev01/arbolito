// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ArbolitoPayGuard, ITextileReactor} from "../../src/ArbolitoPayGuard.sol";

/// ArbolitoPayGuard against Textile's deployed LimitOrderReactor on a Celo mainnet fork:
///   forge test --root contracts --match-path "test/fork/ArbolitoPayGuard.fork.t.sol" --fork-url https://forno.celo.org
/// A maker signs a LimitOrder (Permit2 witness) selling wARS for USDT, made exclusive to the guard with
/// Textile's own validation contract, exactly as a firm quote is. The guard fills it as taker with an
/// account's staged USDT and forwards the wARS to the account's payee.

interface IERC20 {
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
    function balanceOf(address) external view returns (uint256);
    function allowance(address, address) external view returns (uint256);
}

struct OrderInfo {
    address reactor;
    address swapper;
    uint256 nonce;
    uint256 deadline;
    address additionalValidationContract;
    bytes additionalValidationData;
}

struct InputToken {
    address token;
    uint256 amount;
    uint256 maxAmount;
}

struct OutputToken {
    address token;
    uint256 amount;
    address recipient;
}

struct LimitOrder {
    OrderInfo info;
    InputToken input;
    OutputToken[] outputs;
}

contract ArbolitoPayGuardForkTest is Test {
    address constant REACTOR = 0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3;
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    /// Textile's exclusivity check: data = abi.encode(address[] fillers, uint256 exclusiveUntil) (read from its bytecode).
    address constant EXCLUSIVE = 0x10B9EbA3a175Df418a35CB8329a527691EE258C5;
    address constant USDT = 0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e;
    address constant WARS = 0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D;
    address constant CNGN = 0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f;
    address constant WARS_POOL = 0x5D8ef8B839be522b9E3d60a51EDB5837CD0b2391;

    bytes constant ORDER_INFO_TYPE =
        "OrderInfo(address reactor,address swapper,uint256 nonce,uint256 deadline,address additionalValidationContract,bytes additionalValidationData)";
    bytes constant OUTPUT_TOKEN_TYPE = "OutputToken(address token,uint256 amount,address recipient)";
    bytes constant LIMIT_ORDER_TYPE = abi.encodePacked(
        "LimitOrder(OrderInfo info,address inputToken,uint256 inputAmount,OutputToken[] outputs)", ORDER_INFO_TYPE, OUTPUT_TOKEN_TYPE
    );
    string constant PERMIT2_ORDER_TYPE = string(
        abi.encodePacked(
            "LimitOrder witness)",
            "LimitOrder(OrderInfo info,address inputToken,uint256 inputAmount,OutputToken[] outputs)",
            ORDER_INFO_TYPE,
            OUTPUT_TOKEN_TYPE,
            "TokenPermissions(address token,uint256 amount)"
        )
    );

    ArbolitoPayGuard guard;
    uint256 makerKey = 0xB0B;
    address maker;
    uint256 opKey = 0xA11CE;
    address op;
    address account = makeAddr("minipay-account");
    address payee = makeAddr("payee");

    function setUp() public {
        if (block.chainid != 42220 || REACTOR.code.length == 0) vm.skip(true);
        maker = vm.addr(makerKey);
        op = vm.addr(opKey);
        address[] memory sell = new address[](1);
        sell[0] = USDT;
        address[] memory buy = new address[](2);
        buy[0] = WARS;
        buy[1] = CNGN;
        guard = new ArbolitoPayGuard(REACTOR, sell, buy);

        vm.startPrank(WARS_POOL);
        IERC20(USDT).transfer(account, 10e6);
        IERC20(WARS).transfer(maker, 20_000e18);
        vm.stopPrank();
        vm.prank(maker);
        IERC20(WARS).approve(PERMIT2, type(uint256).max);

        ArbolitoPayGuard.Config memory c;
        c.account = account;
        c.limits = new ArbolitoPayGuard.TokenLimit[](1);
        c.limits[0] = ArbolitoPayGuard.TokenLimit(USDT, 5e6, 10e6);
        c.recipients = new ArbolitoPayGuard.Recipient[](1);
        c.recipients[0] = ArbolitoPayGuard.Recipient(payee, true);
        c.floors = new ArbolitoPayGuard.FloorSet[](1);
        c.floors[0] = ArbolitoPayGuard.FloorSet(USDT, WARS, 1e6, 1_500e18); // at least 1,500 wARS per USDT
        vm.startPrank(account);
        IERC20(USDT).approve(address(guard), 10e6);
        guard.setup(c, op, uint64(block.timestamp + 30 days));
        vm.stopPrank();
    }

    function _hashOrder(LimitOrder memory o) internal pure returns (bytes32) {
        bytes32[] memory outs = new bytes32[](o.outputs.length);
        for (uint256 i; i < o.outputs.length; i++) {
            outs[i] = keccak256(abi.encode(keccak256(OUTPUT_TOKEN_TYPE), o.outputs[i].token, o.outputs[i].amount, o.outputs[i].recipient));
        }
        bytes32 info = keccak256(
            abi.encode(
                keccak256(ORDER_INFO_TYPE),
                o.info.reactor,
                o.info.swapper,
                o.info.nonce,
                o.info.deadline,
                o.info.additionalValidationContract,
                keccak256(o.info.additionalValidationData)
            )
        );
        return keccak256(abi.encode(keccak256(LIMIT_ORDER_TYPE), info, o.input.token, o.input.amount, keccak256(abi.encodePacked(outs))));
    }

    function _digest(LimitOrder memory o) internal view returns (bytes32) {
        bytes32 typehash = keccak256(
            abi.encodePacked("PermitWitnessTransferFrom(TokenPermissions permitted,address spender,uint256 nonce,uint256 deadline,", PERMIT2_ORDER_TYPE)
        );
        bytes32 structHash = keccak256(
            abi.encode(
                typehash,
                keccak256(abi.encode(keccak256("TokenPermissions(address token,uint256 amount)"), o.input.token, o.input.maxAmount)),
                REACTOR,
                o.info.nonce,
                o.info.deadline,
                _hashOrder(o)
            )
        );
        (bool ok, bytes memory ds) = PERMIT2.staticcall(abi.encodeWithSignature("DOMAIN_SEPARATOR()"));
        require(ok, "domain");
        return keccak256(abi.encodePacked("\x19\x01", abi.decode(ds, (bytes32)), structHash));
    }

    /// A firm quote as Textile signs it: the maker sells `wars` for `usdt`, fillable only by the guard.
    function _firm(uint256 usdt, uint256 wars, address filler) internal view returns (bytes memory swapData) {
        LimitOrder memory o;
        address[] memory fillers = new address[](1);
        fillers[0] = filler;
        o.info = OrderInfo(REACTOR, maker, uint256(keccak256(abi.encode("arbolito-payguard", usdt))), block.timestamp + 60, EXCLUSIVE, abi.encode(fillers, block.timestamp + 60));
        o.input = InputToken(WARS, wars, wars);
        o.outputs = new OutputToken[](1);
        o.outputs[0] = OutputToken(USDT, usdt, maker);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(makerKey, _digest(o));
        swapData = abi.encodeCall(ITextileReactor.execute, (ITextileReactor.SignedOrder(abi.encode(o), abi.encodePacked(r, s, v))));
    }

    function test_guardFillsAnExclusiveTextileOrderAndPaysThePayee() public {
        vm.prank(op);
        guard.stage(account, USDT, 2e6);
        // Staged with a little headroom over what the order asks, in case the reactor adds a fee output.
        bytes memory data = _firm(1_990_000, 3_100e18, address(guard));
        vm.prank(op);
        uint256 got = guard.fill(ArbolitoPayGuard.FillParams(account, USDT, 2e6, WARS, 3_100e18, payee, data));
        assertEq(got, 3_100e18);
        assertEq(IERC20(WARS).balanceOf(payee), 3_100e18, "payee got the exact amount");
        uint256 spent = 2e6 - (IERC20(USDT).balanceOf(account) - 8e6);
        assertGe(spent, 1_990_000, "paid the maker's ask");
        assertLe(spent, 2e6);
        assertEq(IERC20(USDT).balanceOf(address(guard)), 0, "nothing left in the guard");
        assertEq(IERC20(USDT).allowance(address(guard), REACTOR), 0);
        assertEq(guard.staged(account, USDT), 0);
    }

    function test_anOrderExclusiveToSomeoneElseFails() public {
        vm.prank(op);
        guard.stage(account, USDT, 2e6);
        bytes memory data = _firm(1_990_000, 3_100e18, makeAddr("someone-else"));
        vm.prank(op);
        vm.expectRevert();
        guard.fill(ArbolitoPayGuard.FillParams(account, USDT, 2e6, WARS, 3_100e18, payee, data));
        assertEq(guard.staged(account, USDT), 2e6, "a failed fill leaves the stage intact");
    }

    function test_theAccountsFloorStopsABadOrder() public {
        vm.prank(op);
        guard.stage(account, USDT, 2e6);
        bytes memory data = _firm(2e6, 2_000e18, address(guard)); // 1,000 wARS per USDT: under the floor
        vm.prank(op);
        vm.expectRevert(abi.encodeWithSelector(ArbolitoPayGuard.MinOutBelowFloor.selector, 2_000e18, 3_000e18));
        guard.fill(ArbolitoPayGuard.FillParams(account, USDT, 2e6, WARS, 2_000e18, payee, data));
    }
}
