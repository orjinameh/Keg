// Thin wrappers around Foundry's cast/forge. Every value shown in the UI comes from these real calls.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { addressOf, keccak256, newKey, sign, toHex, type Hex } from "../packages/miners/src/crypto.ts";
import { domainSeparator, lockIdOf, openDigest, receiptDigest, type Lock, type Receipt } from "../packages/miners/src/eip712.ts";

export const SEPOLIA_USDC = "0xcc194e1a843B658526D0D5C431f670028582Ae17" as Hex; // from the project brief; verify on Etherscan
export const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8545";
export const ERRORS = ["ErrDailyCapExceeded", "ErrPrematureReclaim", "ErrLockExpired", "ErrInvalidSignature", "ErrUnauthorizedGuardian",
  "ErrPaused", "ErrLockExists", "ErrLockClosed", "ErrBadParams", "ErrScoreTooLow", "ErrQueryMismatch", "ErrTransferFailed"];

const run = (bin: string, args: string[]) => execFileSync(bin, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
export const rpc = (method: string, ...params: string[]) => run("cast", ["rpc", "--rpc-url", RPC, method, ...params]);
export const chainId = () => BigInt(run("cast", ["chain-id", "--rpc-url", RPC]));

export function keyFor(name: "deployer" | "buyer" | "attestor"): Hex {
  const env = process.env[`${name.toUpperCase()}_KEY`];
  if (env) return env as Hex;
  mkdirSync(".keys", { recursive: true });
  const file = `.keys/${name}.key`;
  if (!existsSync(file)) writeFileSync(file, newKey(), { mode: 0o600 });
  return readFileSync(file, "utf8").trim() as Hex;
}

export function revertName(e: unknown): string {
  const text = String((e as { stderr?: string }).stderr ?? (e as Error).message);
  return ERRORS.find((n) => text.includes(n) || text.includes(keccak256(`${n}()`).slice(0, 10))) ?? text.split("\n").slice(0, 3).join(" ");
}

export function send(to: Hex, signature: string, args: string[], key = keyFor("deployer")): string {
  const out = JSON.parse(run("cast", ["send", "--json", "--rpc-url", RPC, "--private-key", key, to, signature, ...args]));
  if (out.status !== "0x1") throw new Error(`transaction reverted: ${out.transactionHash}`);
  return out.transactionHash;
}
export const call = (to: Hex, signature: string, args: string[] = [], from?: Hex) =>
  run("cast", ["call", "--rpc-url", RPC, ...(from ? ["--from", from] : []), to, signature, ...args]);

function create(contract: string, args: string[]): Hex {
  const out = run("forge", ["create", "--broadcast", "--json", "--rpc-url", RPC, "--private-key", keyFor("deployer"), contract,
    ...(args.length ? ["--constructor-args", ...args] : [])]);
  return JSON.parse(out.slice(out.indexOf("{"))).deployedTo;
}

export interface Deployment { chainId: string; keg: Hex; usdc: Hex }
const file = (id: bigint | string) => `deployments/${id}.json`;

export function deploy(): Deployment {
  const id = chainId();
  if (id !== 31337n && id !== 11155111n) throw new Error(`refusing to use chain ${id}; only Anvil and Sepolia`);
  const local = id === 31337n;
  if (local) for (const n of ["deployer", "buyer"] as const) rpc("anvil_setBalance", addressOf(keyFor(n)), "0x3635C9ADC5DEA00000");
  const usdc = local ? create("contracts/test/MockUSDC.sol:MockUSDC", []) : SEPOLIA_USDC;
  const keg = create("contracts/src/KegEscrow.sol:KegEscrow", [usdc, addressOf(keyFor("deployer")), addressOf(keyFor("attestor")), "10000000"]);
  if (local) send(usdc, "mint(address,uint256)", [addressOf(keyFor("buyer")), "1000000000"]);
  send(usdc, "approve(address,uint256)", [keg, "100000000"], keyFor("buyer"));
  mkdirSync("deployments", { recursive: true });
  const d = { chainId: String(id), keg, usdc };
  writeFileSync(file(id), JSON.stringify(d, null, 2));
  return d;
}
export const loadDeployment = (): Deployment | null => {
  const id = chainId();
  return existsSync(file(id)) ? JSON.parse(readFileSync(file(id), "utf8")) : null;
};

export interface Proof { action: string; hash: string; lockId: Hex; chainId: string; at: string }
export function record(d: Deployment, action: string, hash: string, lockId: Hex) {
  mkdirSync("proofs", { recursive: true });
  appendFileSync(`proofs/${d.chainId}.jsonl`, JSON.stringify({ action, hash, lockId, chainId: d.chainId, at: new Date().toISOString() }) + "\n");
}
export const proofs = (id: string): Proof[] =>
  existsSync(`proofs/${id}.jsonl`) ? readFileSync(`proofs/${id}.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];

const domain = (d: Deployment) => domainSeparator(BigInt(d.chainId), d.keg);
const lockArg = (l: Lock) => `(${l.buyer},${l.miner},${l.amount},${l.ttlSec},${l.minPassBps},${l.queryHash},${l.salt})`;
const receiptArg = (r: Receipt) => `(${r.lockId},${r.queryHash},${r.responseHash},${r.telegraphSignalHash},${r.scoreBps})`;
export const OPEN = "open((address,address,uint128,uint64,uint16,bytes32,bytes32),bytes)";
export const SETTLE = "settle((bytes32,bytes32,bytes32,bytes32,uint16),bytes)";

export function newLock(query: string, amount: bigint, ttlSec: bigint): Lock {
  return { buyer: addressOf(keyFor("buyer")), miner: addressOf(keyFor("deployer")), amount, ttlSec, minPassBps: 8000,
    queryHash: keccak256(query), salt: keccak256(`${Date.now()}-${toHex(Buffer.from(newKey().slice(2), "hex"))}`) };
}
export const openArgs = (d: Deployment, l: Lock) => [lockArg(l), sign(openDigest(domain(d), l), keyFor("buyer"))];
export function openLock(d: Deployment, l: Lock) {
  const hash = send(d.keg, OPEN, openArgs(d, l));
  record(d, "open", hash, lockIdOf(l));
  return { hash, lockId: lockIdOf(l) };
}
export function settleArgs(d: Deployment, r: Receipt, signer = keyFor("attestor")) {
  return [receiptArg(r), sign(receiptDigest(domain(d), r), signer)];
}
