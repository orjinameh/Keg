// Calls the Telegraph MCP server over stdio and saves each successful real call to logs/mcp/.
//   node scripts/mcp.ts                      list tools and the telegraph_ask schema (free)
//   node scripts/mcp.ts ask "your question"  paid call, logged
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

if (!process.env.TELEGRAPH_API_KEY && !process.env.TELEGRAPH_PRIVATE_KEY) throw new Error("Set TELEGRAPH_API_KEY or TELEGRAPH_PRIVATE_KEY.");
const [command, question] = process.argv.slice(2);
const [bin, ...binArgs] = (process.env.MCP_CMD ?? "npx -y @telegraphprotocol/telegraph-protocol-mcp@latest").split(" ");
const server = spawn(bin, binArgs, { stdio: ["pipe", "pipe", "inherit"], env: { TELEGRAPH_MAX_ASK_USD: "0.3", ...process.env } });

const waiting = new Map<number, (message: any) => void>();
createInterface({ input: server.stdout! }).on("line", (line) => {
  try { const m = JSON.parse(line); waiting.get(m.id)?.(m); } catch { /* not a protocol message */ }
});
server.on("exit", (code) => { if (waiting.size) { console.error(`MCP server exited (${code})`); process.exit(1); } });

const write = (message: object) => server.stdin!.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
let nextId = 0;
function request(method: string, params: object): Promise<any> {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${method} timed out`)), 180_000);
    waiting.set(id, (m) => {
      clearTimeout(timer);
      waiting.delete(id);
      m.error ? reject(new Error(m.error.message)) : resolve(m.result);
    });
    write({ id, method, params });
  });
}

try {
  await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "keg", version: "1.0.0" } });
  write({ method: "notifications/initialized" });
  const { tools } = await request("tools/list", {});
  const ask = tools.find((t: any) => t.name === "telegraph_ask");
  if (!ask) throw new Error("telegraph_ask is not offered by this server");

  if (command !== "ask") {
    console.log(tools.map((t: any) => t.name).join("\n"));
    console.log(JSON.stringify(ask.inputSchema, null, 2));
  } else {
    if (!question) throw new Error('usage: node scripts/mcp.ts ask "your question"');
    // Use whatever name the live schema gives its required text field.
    const fields = Object.entries<any>(ask.inputSchema.properties ?? {});
    const field = "question";
    if (!field) throw new Error("no required text field; run without arguments and send me the schema");
    const input = { [field]: question };
    const response = await request("tools/call", { name: "telegraph_ask", arguments: input });
    console.log(response.content?.map((c: any) => c.text ?? "").join("\n"));
    if (response.isError) throw new Error("the call failed, nothing was logged");
    let signalHash = null; try { signalHash = JSON.parse(response.content[0].text).signal_hash ?? null; } catch {}
    mkdirSync("logs/mcp", { recursive: true });
    const at = new Date().toISOString();
    const file = `logs/mcp/${at.replace(/[:.]/g, "-")}.json`;
    writeFileSync(file, JSON.stringify({ at, input, response, signalHash }, null, 2) + "\n");
    console.log(`saved ${file} (signal hash: ${signalHash ?? "none found in response"})`);
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  waiting.clear();
  server.kill();
  process.exit();
}
