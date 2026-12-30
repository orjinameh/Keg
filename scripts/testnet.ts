// pnpm deploy:testnet / pnpm verify:testnet. Uses Sepolia when RPC_URL is set.
import { addressOf } from "../packages/miners/src/crypto.ts";
import * as c from "./chain.ts";

if (!process.env.RPC_URL) throw new Error("Set RPC_URL to a Sepolia RPC endpoint (for local use run pnpm dev).");

if (process.argv[2] === "deploy") {
  console.log("Fund these with Sepolia ETH:", { deployer: addressOf(c.keyFor("deployer")), buyer: addressOf(c.keyFor("buyer")) });
  console.log("The buyer also needs Sepolia test USDC.");
  console.log("deployed", c.deploy());
} else {
  const d = c.loadDeployment();
  if (!d) throw new Error("No deployment. Run pnpm deploy:testnet first.");
  const lock = c.newLock("verify-testnet", 100_000n, 3600n);
  const { lockId, hash } = c.openLock(d, lock);
  console.log("open", hash);
  const checks = [
    ["ErrPrematureReclaim", "reclaimExpired(bytes32)", [lockId]],
    ["ErrDailyCapExceeded", c.OPEN, c.openArgs(d, c.newLock("cap", 11_000_000n, 600n))],
    ["ErrUnauthorizedGuardian", "setPaused(bool)", ["true"]],
  ] as const;
  let failed = 0;
  for (const [want, sig, args] of checks) {
    let got = "no revert";
    try { c.call(d.keg, sig, [...args], sig === "setPaused(bool)" ? "0x000000000000000000000000000000000000dEaD" : undefined); }
    catch (e) { got = c.revertName(e); }
    console.log(got === want ? "PASS" : "FAIL", want, got === want ? "" : got);
    if (got !== want) failed++;
  }
  console.log("ErrLockExpired and ErrInvalidSignature are covered by forge test and the local demo.");
  process.exit(failed ? 1 : 0);
}
