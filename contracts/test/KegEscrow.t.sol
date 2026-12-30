// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {KegEscrow, IERC20} from "../src/KegEscrow.sol";
import {MockUSDC} from "./MockUSDC.sol";

interface Vm {
    function addr(uint256 key) external returns (address);
    function sign(uint256 key, bytes32 digest) external returns (uint8 v, bytes32 r, bytes32 s);
    function warp(uint256 t) external;
    function prank(address who) external;
    function expectRevert(bytes4 selector) external;
}

abstract contract Base {
    Vm internal constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 internal constant BUYER_KEY = 0xB0B;
    uint256 internal constant ATTESTOR_KEY = 0xA77;
    address internal constant MINER = address(0x1111);
    address internal constant GUARDIAN = address(0x2222);
    MockUSDC internal usdc;
    KegEscrow internal keg;
    address internal buyer;

    function _deploy() internal {
        usdc = new MockUSDC();
        buyer = vm.addr(BUYER_KEY);
        keg = new KegEscrow(IERC20(address(usdc)), GUARDIAN, vm.addr(ATTESTOR_KEY), 10e6);
        usdc.mint(buyer, 1_000e6);
        vm.prank(buyer);
        usdc.approve(address(keg), type(uint256).max);
    }

    function _sig(uint256 key, bytes32 digest) internal returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _lock(uint128 amount, bytes32 salt) internal view returns (KegEscrow.Lock memory) {
        return KegEscrow.Lock(buyer, MINER, amount, 600, 8000, keccak256("query"), salt);
    }

    function _open(uint128 amount, bytes32 salt) internal returns (bytes32) {
        KegEscrow.Lock memory l = _lock(amount, salt);
        return keg.open(l, _sig(BUYER_KEY, keg.openDigest(l)));
    }

    function _receipt(bytes32 id, uint16 score) internal pure returns (KegEscrow.Receipt memory) {
        return KegEscrow.Receipt(id, keccak256("query"), keccak256("response"), keccak256("signal"), score);
    }
}

contract KegEscrowTest is Base {
    function setUp() public { _deploy(); }

    function test_SettlePaysMiner() public {
        bytes32 id = _open(2e6, "a");
        KegEscrow.Receipt memory r = _receipt(id, 9000);
        keg.settle(r, _sig(ATTESTOR_KEY, keg.receiptDigest(r)));
        require(usdc.balanceOf(MINER) == 2e6, "miner unpaid");
        require(keg.totalLocked() == 0, "still locked");
    }

    function test_ReclaimRefundsBuyer() public {
        bytes32 id = _open(2e6, "a");
        vm.warp(block.timestamp + 601);
        keg.reclaimExpired(id);
        require(usdc.balanceOf(buyer) == 1_000e6, "not refunded");
    }

    function test_DailyCap() public {
        KegEscrow.Lock memory l = _lock(11e6, "a");
        bytes memory sig = _sig(BUYER_KEY, keg.openDigest(l));
        vm.expectRevert(KegEscrow.ErrDailyCapExceeded.selector);
        keg.open(l, sig);
    }

    function test_PrematureReclaim() public {
        bytes32 id = _open(1e6, "a");
        vm.expectRevert(KegEscrow.ErrPrematureReclaim.selector);
        keg.reclaimExpired(id);
    }

    function test_LateReceipt() public {
        bytes32 id = _open(1e6, "a");
        KegEscrow.Receipt memory r = _receipt(id, 9000);
        bytes memory sig = _sig(ATTESTOR_KEY, keg.receiptDigest(r));
        vm.warp(block.timestamp + 601);
        vm.expectRevert(KegEscrow.ErrLockExpired.selector);
        keg.settle(r, sig);
    }

    function test_ForgedReceipt() public {
        bytes32 id = _open(1e6, "a");
        KegEscrow.Receipt memory r = _receipt(id, 9000);
        bytes memory sig = _sig(0xBAD, keg.receiptDigest(r));
        vm.expectRevert(KegEscrow.ErrInvalidSignature.selector);
        keg.settle(r, sig);
    }

    function test_LowScore() public {
        bytes32 id = _open(1e6, "a");
        KegEscrow.Receipt memory r = _receipt(id, 7999);
        bytes memory sig = _sig(ATTESTOR_KEY, keg.receiptDigest(r));
        vm.expectRevert(KegEscrow.ErrScoreTooLow.selector);
        keg.settle(r, sig);
    }

    function test_OnlyGuardianPauses() public {
        vm.expectRevert(KegEscrow.ErrUnauthorizedGuardian.selector);
        keg.setPaused(true);
    }
}

contract Handler is Base {
    bytes32[] internal ids;

    constructor() { _deploy(); }

    function escrow() external view returns (KegEscrow) { return keg; }
    function token() external view returns (MockUSDC) { return usdc; }

    function open(uint128 amount) external {
        ids.push(_open(uint128(1 + (amount % 1e6)), bytes32(ids.length)));
        if (ids.length % 8 == 0) vm.warp(block.timestamp + 1 days);
    }

    function settle(uint256 i) external {
        if (ids.length == 0) return;
        KegEscrow.Receipt memory r = _receipt(ids[i % ids.length], 10_000);
        try keg.settle(r, _sig(ATTESTOR_KEY, keg.receiptDigest(r))) {} catch {}
    }

    function reclaim(uint256 i) external {
        if (ids.length == 0) return;
        vm.warp(block.timestamp + 601);
        try keg.reclaimExpired(ids[i % ids.length]) {} catch {}
    }
}

contract KegInvariantTest {
    Handler internal handler;

    function setUp() public { handler = new Handler(); }

    function targetContracts() public view returns (address[] memory t) {
        t = new address[](1);
        t[0] = address(handler);
    }

    function invariant_StrictBalanceConservation() public view {
        KegEscrow keg = handler.escrow();
        uint256 balance = handler.token().balanceOf(address(keg));
        require(keg.totalInflow() == keg.totalOutflow() + balance, "flow mismatch");
        require(keg.totalLocked() == balance, "locked mismatch");
    }
}
