// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @notice Receipt-or-timeout escrow. Funds are held by this contract, never by the buyer's EOA,
/// so neither side can withdraw them by moving balances or changing a delegation.
contract KegEscrow {
    struct Lock { address buyer; address miner; uint128 amount; uint64 ttlSec; uint16 minPassBps; bytes32 queryHash; bytes32 salt; }
    struct Receipt { bytes32 lockId; bytes32 queryHash; bytes32 responseHash; bytes32 telegraphSignalHash; uint16 scoreBps; }
    struct Held { address buyer; address miner; uint128 amount; uint64 deadline; uint16 minPassBps; bytes32 queryHash; bool open; }

    bytes32 public constant OPEN_TYPEHASH = keccak256("OpenLock(address buyer,address miner,uint128 amount,uint64 ttlSec,uint16 minPassBps,bytes32 queryHash,bytes32 salt)");
    bytes32 public constant RECEIPT_TYPEHASH = keccak256("SettleReceipt(bytes32 lockId,bytes32 queryHash,bytes32 responseHash,bytes32 telegraphSignalHash,uint16 scoreBps)");

    IERC20 public immutable usdc;
    address public immutable guardian;
    address public immutable verifierAttestor;
    uint256 public immutable dailyCap;
    bool public paused;
    uint256 public totalInflow;
    uint256 public totalOutflow;
    uint256 public totalLocked;
    mapping(bytes32 => Held) public locks;
    mapping(address => mapping(uint256 => uint256)) public spentOnDay;

    error ErrDailyCapExceeded();
    error ErrPrematureReclaim();
    error ErrLockExpired();
    error ErrInvalidSignature();
    error ErrUnauthorizedGuardian();
    error ErrPaused();
    error ErrLockExists();
    error ErrLockClosed();
    error ErrBadParams();
    error ErrScoreTooLow();
    error ErrQueryMismatch();
    error ErrTransferFailed();

    event LockOpened(bytes32 indexed lockId, address indexed buyer, address indexed miner, uint256 amount, uint256 deadline);
    event Settled(bytes32 indexed lockId, bytes32 indexed telegraphSignalHash, bytes32 responseHash, uint16 scoreBps);
    event Reclaimed(bytes32 indexed lockId, uint256 amount);

    constructor(IERC20 _usdc, address _guardian, address _attestor, uint256 _dailyCap) {
        if (address(_usdc) == address(0) || _guardian == address(0) || _attestor == address(0)) revert ErrBadParams();
        usdc = _usdc;
        guardian = _guardian;
        verifierAttestor = _attestor;
        dailyCap = _dailyCap;
    }

    function domainSeparator() public view returns (bytes32) {
        return keccak256(abi.encode(
            keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256("KegEscrow"), keccak256("1"), block.chainid, address(this)));
    }

    function lockIdOf(Lock calldata l) public pure returns (bytes32) {
        return keccak256(abi.encode(OPEN_TYPEHASH, l.buyer, l.miner, l.amount, l.ttlSec, l.minPassBps, l.queryHash, l.salt));
    }

    function openDigest(Lock calldata l) public view returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), lockIdOf(l)));
    }

    function receiptDigest(Receipt calldata r) public view returns (bytes32) {
        bytes32 h = keccak256(abi.encode(RECEIPT_TYPEHASH, r.lockId, r.queryHash, r.responseHash, r.telegraphSignalHash, r.scoreBps));
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), h));
    }

    /// @notice Anyone may relay; the buyer's signature covers every term.
    function open(Lock calldata l, bytes calldata buyerSig) external returns (bytes32 lockId) {
        if (paused) revert ErrPaused();
        if (l.miner == address(0) || l.amount == 0 || l.ttlSec == 0 || l.ttlSec > 7 days || l.minPassBps > 10_000) revert ErrBadParams();
        if (_recover(openDigest(l), buyerSig) != l.buyer) revert ErrInvalidSignature();
        lockId = lockIdOf(l);
        if (locks[lockId].buyer != address(0)) revert ErrLockExists();
        uint256 day = block.timestamp / 1 days;
        uint256 spent = spentOnDay[l.buyer][day] + l.amount;
        if (spent > dailyCap) revert ErrDailyCapExceeded();
        spentOnDay[l.buyer][day] = spent;
        uint64 deadline = uint64(block.timestamp) + l.ttlSec;
        locks[lockId] = Held(l.buyer, l.miner, l.amount, deadline, l.minPassBps, l.queryHash, true);
        totalInflow += l.amount;
        totalLocked += l.amount;
        emit LockOpened(lockId, l.buyer, l.miner, l.amount, deadline);
        _call(abi.encodeCall(IERC20.transferFrom, (l.buyer, address(this), l.amount)));
    }

    function settle(Receipt calldata r, bytes calldata attestorSig) external {
        Held storage h = locks[r.lockId];
        if (!h.open) revert ErrLockClosed();
        if (block.timestamp > h.deadline) revert ErrLockExpired();
        if (_recover(receiptDigest(r), attestorSig) != verifierAttestor) revert ErrInvalidSignature();
        if (r.queryHash != h.queryHash) revert ErrQueryMismatch();
        if (r.scoreBps < h.minPassBps) revert ErrScoreTooLow();
        _release(h, h.miner);
        emit Settled(r.lockId, r.telegraphSignalHash, r.responseHash, r.scoreBps);
    }

    function reclaimExpired(bytes32 lockId) external {
        Held storage h = locks[lockId];
        if (!h.open) revert ErrLockClosed();
        if (block.timestamp <= h.deadline) revert ErrPrematureReclaim();
        uint256 amount = h.amount;
        _release(h, h.buyer);
        emit Reclaimed(lockId, amount);
    }

    /// @notice Pausing stops new locks only. Settlement and refunds always stay available.
    function setPaused(bool value) external {
        if (msg.sender != guardian) revert ErrUnauthorizedGuardian();
        paused = value;
    }

    function accounting() external view returns (uint256 inflow, uint256 outflow, uint256 locked, uint256 balance) {
        return (totalInflow, totalOutflow, totalLocked, usdc.balanceOf(address(this)));
    }

    function _release(Held storage h, address to) private {
        uint256 amount = h.amount;
        h.open = false;
        totalLocked -= amount;
        totalOutflow += amount;
        _call(abi.encodeCall(IERC20.transfer, (to, amount)));
    }

    function _call(bytes memory data) private {
        (bool ok, bytes memory ret) = address(usdc).call(data);
        if (!ok || address(usdc).code.length == 0 || (ret.length != 0 && !abi.decode(ret, (bool)))) revert ErrTransferFailed();
    }

    function _recover(bytes32 digest, bytes calldata sig) private pure returns (address who) {
        if (sig.length != 65) revert ErrInvalidSignature();
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) revert ErrInvalidSignature();
        who = ecrecover(digest, uint8(sig[64]), r, s);
        if (who == address(0)) revert ErrInvalidSignature();
    }
}
