// Buys one answer from Keg's sanctions miner over Telegraph, paid from the Anjoman account behind TELEGRAPH_API_KEY.
// The key stays on the server. Request shape as in @telegraphprotocol/telegraph-protocol-mcp 2.4.5 (key mode).
const API = "https://backend.telegraphprotocol.com";
const MINER = "keg-sanctions-screen";
const INTENT = "SANCTIONS_SCREENING_MATCH_GENERAL";
// Visitors can only spend down to this balance, so the button cannot empty the account.
const RESERVE_USD = Number(process.env.TELEGRAPH_RESERVE_USD ?? 1);
const GAP_MS = 5000;
let last = 0;

async function call(path, key, body) {
  const res = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${key}`, accept: "application/json", ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(body ? 45_000 : 8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Telegraph ${res.status}: ${String([data.message, data.error].find(Boolean) ?? "request refused").slice(0, 300)}`);
  return data;
}

const json = (res, status, body) => {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
};

export default async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "use POST" });
  // Only this site's own page may spend, not a form or script on another site.
  if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") return json(res, 403, { error: "only this site can buy answers" });
  const key = process.env.TELEGRAPH_API_KEY;
  if (!key) return json(res, 503, { error: "Telegraph buying is not set up on this server" });
  const name = String(new URL(req.url, "http://x").searchParams.get("name") ?? "").trim();
  if (!name || name.length > 100) return json(res, 400, { error: "name is required (max 100 characters)" });
  if (Date.now() - last < GAP_MS) return json(res, 429, { error: "one purchase every few seconds; try again shortly" });
  last = Date.now();
  try {
    const balance = Number((await call("/engine/escrow/balance", key)).effectiveBalance);
    // An unreadable balance stops the purchase rather than spending blind.
    if (!(balance > RESERVE_USD)) return json(res, 402, { error: "the demo's Telegraph budget is used up; the free check still works" });
    const data = await call(`/engine/ask/${MINER}`, key, { intent: INTENT, params: { name } });
    const r = data.result && typeof data.result === "object" ? data.result : {};
    json(res, 200, {
      miner: r.miner_name ?? null, miner_id: r.miner_id ?? null, cost_usd: r.cost_usd ?? null,
      signal_hash: r.signal_hash ?? null, answer: r.result ?? null,
    });
  } catch (e) {
    json(res, 502, { error: e.message });
  }
}
