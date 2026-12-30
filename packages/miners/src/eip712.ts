import { fromHex, hashWords, keccak256, type Hex } from "./crypto.ts";

export interface Lock {
  buyer: Hex; miner: Hex; amount: bigint; ttlSec: bigint; minPassBps: number; queryHash: Hex; salt: Hex;
}
export interface Receipt {
  lockId: Hex; queryHash: Hex; responseHash: Hex; telegraphSignalHash: Hex; scoreBps: number;
}

const id = (s: string) => keccak256(s);
export const OPEN_TYPE = "OpenLock(address buyer,address miner,uint128 amount,uint64 ttlSec,uint16 minPassBps,bytes32 queryHash,bytes32 salt)";
export const RECEIPT_TYPE = "SettleReceipt(bytes32 lockId,bytes32 queryHash,bytes32 responseHash,bytes32 telegraphSignalHash,uint16 scoreBps)";

export const domainSeparator = (chainId: bigint, contract: Hex): Hex =>
  hashWords([id("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
    id("KegEscrow"), id("1"), chainId, contract]);

const typed = (domain: Hex, struct: Hex): Hex => keccak256(fromHex("1901" + domain.slice(2) + struct.slice(2)));

export const lockStructHash = (l: Lock): Hex =>
  hashWords([id(OPEN_TYPE), l.buyer, l.miner, l.amount, l.ttlSec, l.minPassBps, l.queryHash, l.salt]);
export const openDigest = (domain: Hex, l: Lock): Hex => typed(domain, lockStructHash(l));
/** The contract uses the signed struct hash as the lockId. */
export const lockIdOf = lockStructHash;
export const receiptDigest = (domain: Hex, r: Receipt): Hex =>
  typed(domain, hashWords([id(RECEIPT_TYPE), r.lockId, r.queryHash, r.responseHash, r.telegraphSignalHash, r.scoreBps]));
