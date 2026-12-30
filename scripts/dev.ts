// pnpm dev: Anvil (unless RPC_URL is set) + deploy + miners + sponsor API + web.
import { spawn, type ChildProcess } from "node:child_process";
import * as c from "./chain.ts";

const children: ChildProcess[] = [];
const start = (cmd: string, args: string[]) => {
  const p = spawn(cmd, args, { stdio: "inherit" });
  p.on("error", (e) => { console.error(`${cmd}: ${e.message}`); stop(1); });
  children.push(p);
};
const stop = (code = 0) => { children.forEach((p) => p.kill()); process.exit(code); };
process.on("SIGINT", () => stop());

if (!process.env.RPC_URL) {
  start("anvil", ["--silent"]);
  for (let i = 0; ; i++) {
    try { c.chainId(); break; } catch (e) { if (i > 50) throw e; await new Promise((r) => setTimeout(r, 200)); }
  }
  console.log("deployed", c.deploy());
} else if (!c.loadDeployment()) {
  console.log("No deployment for this chain yet. Run: pnpm deploy:testnet");
}
start("node", ["packages/miners/src/server.ts"]);
start("node", ["scripts/sponsor.ts"]);
start("pnpm", ["exec", "vite", "apps/web", "--config", "apps/web/vite.config.ts"]);
