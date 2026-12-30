// Local demo API. Holds testnet keys and relays transactions. Binds to 127.0.0.1 only.
import { createServer } from "node:http";
import { keccak256, newKey, addressOf, type Hex } from "../packages/miners/src/crypto.ts";
import { verifyNuban } from "../packages/miners/src/miners.ts";
import * as c from "./chain.ts";
import type { Lock } from "../packages/miners/src/eip712.ts";

let last: { lock: Lock; lockId: Hex; account: string; institution: string } | null = null;
const need = () => c.loadDeployment() ?? (() => { throw new Error("no deployment; run pnpm deploy:testnet or pnpm dev"); })();

/** Runs a real eth_call that must revert, and reports the contract's custom error. */
function expectRevert(to: Hex, signature: string, args: string[]) {
  try { c.call(to, signature, args); } catch (e) { return { blocked: true, error: c.revertName(e) }; }
  return { blocked: false, error: "the call did not revert" };
}

const actions: Record<string, (b: any) => unknown> = {
  status() {
    const d = need();
    const [inflow, outflow, locked, balance] = c.call(d.keg, "accounting()(uint256,uint256,uint256,uint256)").split("\n").map((v) => v.split(" ")[0]);
    return { ...d, buyer: addressOf(c.keyFor("buyer")), inflow, outflow, locked, balance, proofs: c.proofs(d.chainId) };
  },
  open(b) {
    const d = need();
    const amount = BigInt(Math.round(Number(b.usdc) * 1e6));
    const ttl = BigInt(Math.trunc(Number(b.ttlSec)));
    const account = String(b.account), institution = String(b.institution);
    const lock = c.newLock(JSON.stringify({ account, institution }), amount, ttl);
    const out = c.openLock(d, lock);
    last = { lock, lockId: out.lockId, account, institution };
    return out;
  },
  settle() {
    const d = need();
    if (!last) throw new Error("open a lock first");
    const result = verifyNuban(last);
    const passed = result.status === "checksum_match" || result.status === "checksum_mismatch"; // a correct "no" is still a valid answer
    // Not a Telegraph signal: local demo settlements carry the zero hash.
    const receipt = { lockId: last.lockId, queryHash: last.lock.queryHash, responseHash: keccak256(JSON.stringify(result)),
      telegraphSignalHash: `0x${"0".repeat(64)}` as Hex, scoreBps: passed ? 10_000 : 0 };
    const hash = c.send(d.keg, c.SETTLE, c.settleArgs(d, receipt));
    c.record(d, "settle", hash, last.lockId);
    return { hash, result };
  },
  reclaim() {
    const d = need();
    if (!last) throw new Error("open a lock first");
    const hash = c.send(d.keg, "reclaimExpired(bytes32)", [last.lockId]);
    c.record(d, "reclaim", hash, last.lockId);
    return { hash };
  },
  attack(b) {
    const d = need();
    if (b.kind === "cap") return expectRevert(d.keg, c.OPEN, c.openArgs(d, c.newLock("cap", 11_000_000n, 600n)));
    const lock = c.newLock(`attack-${b.kind}`, 100_000n, b.kind === "expired" ? 2n : 600n);
    if (b.kind === "expired" && d.chainId !== "31337") return { blocked: false, error: "needs time travel: run this one on local Anvil" };
    const { lockId } = c.openLock(d, lock);
    if (b.kind === "premature") return expectRevert(d.keg, "reclaimExpired(bytes32)", [lockId]);
    const receipt = { lockId, queryHash: lock.queryHash, responseHash: keccak256("r"), telegraphSignalHash: keccak256("s"), scoreBps: 10_000 };
    if (b.kind === "badsig") return expectRevert(d.keg, c.SETTLE, c.settleArgs(d, receipt, newKey()));
    if (b.kind === "expired") {
      c.rpc("evm_increaseTime", "5");
      c.rpc("evm_mine");
      return expectRevert(d.keg, c.SETTLE, c.settleArgs(d, receipt));
    }
    throw new Error("unknown attack");
  },
};

createServer(async (req, res) => {
  const send = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const action = actions[(req.url ?? "").replace("/api/", "")];
  if (!action) return send(404, { error: "not found" });
  // A JSON content type forces a CORS preflight, which blocks cross-site form posts.
  if (req.method !== "POST" || req.headers["content-type"] !== "application/json") return send(405, { error: "POST JSON only" });
  try {
    let raw = "";
    for await (const chunk of req) { raw += chunk; if (raw.length > 4_000) return send(413, { error: "too large" }); }
    send(200, action(JSON.parse(raw || "{}")));
  } catch (e) {
    send(400, { error: c.revertName(e) });
  }
}).listen(8788, "127.0.0.1", () => console.log("sponsor API on :8788"));
