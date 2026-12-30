import { createServer } from "node:http";
import * as m from "./miners.ts";

const snapshot = m.loadSnapshot();
const routes: Record<string, (b: any) => unknown> = {
  "/nuban": m.verifyNuban,
  "/ramp-spread": async (b) =>
    m.rampSpread(b.quotes ? b : { pair: b.pair, quotes: [await m.lunoQuote(b.pair)], asOf: Math.floor(Date.now() / 1000), maxAgeSec: b.maxAgeSec ?? 60 }),
  "/phishing": m.phishingScan,
  "/sanctions": (b) => m.screen(b, snapshot),
  "/sla": m.auditSla,
  "/health": m.gatewayHealth,
};

createServer(async (req, res) => {
  const send = (code: number, body: unknown) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.method === "GET" && req.url === "/") return send(200, { miners: Object.keys(routes) });
  const handler = routes[req.url ?? ""];
  if (req.method !== "POST" || !handler) return send(404, { error: "not found" });
  try {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 64_000) return send(413, { error: "body too large" });
    }
    send(200, await handler(JSON.parse(raw)));
  } catch (e) {
    send(400, { error: (e as Error).message });
  }
}).listen(Number(process.env.PORT ?? 8787), () => console.log("miners on :" + (process.env.PORT ?? 8787)));
