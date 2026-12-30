// pnpm judge: offline checks. PASS = checked now, FAIL = broken, PENDING = evidence does not exist yet.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { checkRows, readRows } from "./evalpool.ts";

let failed = 0;
const report = (state: "PASS" | "FAIL" | "PENDING", name: string, detail = "") => {
  if (state === "FAIL") failed++;
  console.log(`${state.padEnd(8)}${name}${detail ? " - " + detail : ""}`);
};
const exec = (name: string, cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  if (r.error) return report("PENDING", name, `${cmd} is not installed`);
  report(r.status === 0 ? "PASS" : "FAIL", name, r.status === 0 ? "" : (r.stdout + r.stderr).slice(-1500));
};

exec("miners, signatures, golden vectors (TypeScript)", "node", ["--test", "test/miners.test.ts"]);
exec("escrow, invariant, golden vectors (Foundry)", "forge", ["test"]);

const rows = [...readRows("eval-pool/v1/public.jsonl"), ...readRows("eval-pool/v1/private.jsonl")];
if (!rows.length) report("PENDING", "signed eval pool", "run pnpm evalpool:build");
else {
  const errors = checkRows(rows);
  report(errors.length ? "FAIL" : "PASS", `eval pool (${rows.length} rows)`, errors.slice(0, 3).join("; "));
}

// One JSON file per real Telegraph MCP call: {"at": ISO time, "input": ..., "response": ..., "signalHash": "0x..."}
const dir = "logs/mcp";
const logs = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8"))) : [];
const days = new Set(logs.map((l) => new Date(l.at).toISOString().slice(0, 10)));
const inputs = new Set(logs.map((l) => JSON.stringify(l.input)));
report(days.size >= 2 && inputs.size >= 3 ? "PASS" : "PENDING", "Telegraph MCP logs", `${inputs.size} inputs, ${days.size} UTC dates`);
report(existsSync("deployments/11155111.json") ? "PASS" : "PENDING", "Sepolia deployment record");
report("PENDING", "Telegraph miner registration", "not done");
process.exit(failed ? 1 : 0);
