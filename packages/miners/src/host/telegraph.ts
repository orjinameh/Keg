// Buys one answer from one of Keg's two miners over Telegraph, paid from the Anjoman account behind TELEGRAPH_API_KEY.
// The key stays on the server. Request shape as in @telegraphprotocol/telegraph-protocol-mcp 2.4.5 (key mode).
import { buyWithWallet, Unpaid } from "./x402.ts";
const API = "https://backend.telegraphprotocol.com";
const MINERS = {
  name: { slug: "keg-sanctions-screen", intent: "SANCTIONS_SCREENING_MATCH_GENERAL", max: 100 },
  url: { slug: "keg-url-guard", intent: "URL_SAFE_GENERAL", max: 500 },
};
// Visitors can only buy while the account's total ask spending is under this, so the button cannot empty it.
const CAP_USD = Number(process.env.TELEGRAPH_CAP_USD ?? 1.8);
// Paid from the account's escrow balance, which Telegraph charges later in a batch. An email account cannot use
// x402 on EVM (Telegraph answers 403), so there is no separate transaction per ask. No payment fields means escrow.
const PAY = {};
const GAP_MS = 2000;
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
  const secret = process.env.TELEGRAPH_PRIVATE_KEY?.trim();
  const wallet = secret ? (`0x${secret.replace(/^0x/, "")}` as `0x${string}`) : undefined;
  if (!key && !wallet) return json(res, 503, { error: "Telegraph buying is not set up on this server" });
  const query = new URL(req.url, "http://x").searchParams;
  const field = query.has("url") ? "url" : "name";
  const miner = MINERS[field];
  const value = String(query.get(field) ?? "").trim();
  if (!value || value.length > miner.max) return json(res, 400, { error: `${field} is required (max ${miner.max} characters)` });
  if (Date.now() - last < GAP_MS) return json(res, 429, { error: "one purchase every few seconds; try again shortly" });
  last = Date.now();
  let walletError = null;
  if (wallet) {
    try {
      const body = { intent: miner.intent, params: { [field]: value } };
      let paid = await buyWithWallet(wallet, `/engine/v1/ask/${miner.slug}`, body);
      const routed = paid.notFound;
      if (paid.notFound) paid = await buyWithWallet(wallet, "/engine/v1/ask", body);
      if (paid.notFound) throw new Unpaid("Telegraph has no miner for this");
      // Money moved even if the miner then failed, so the transaction is always reported.
      const d = paid.data;
      return json(res, 200, {
        paid_by: "x402", transaction: paid.tx, routed, miner: d.miner_name ?? null, miner_id: d.miner_id ?? null,
        cost_usd: d.cost_usd ?? null, signal_hash: d.signal_hash ?? null, answer: d.result ?? null, receipt: paid.receipt,
        ...(!paid.ok && { failed: String(d.error ?? d.reason ?? `status ${paid.status}`).slice(0, 200) }),
      });
    } catch (e) {
      // Only an unpaid attempt may be retried from escrow; anything else could pay twice.
      if (!(e instanceof Unpaid)) return json(res, 502, { error: e.message });
      walletError = e.message;
    }
  }
  if (!key) return json(res, 502, { error: walletError });
  try {
    const spent = Number((await call("/asks/summary", key)).costUsd);
    // An unreadable total stops the purchase rather than spending blind.
    if (!(spent < CAP_USD)) return json(res, 402, { error: "the demo's Telegraph budget is used up; the free check still works" });
    const ask = { intent: miner.intent, params: { [field]: value }, ...PAY };
    let data, routed = false;
    try {
      data = await call(`/engine/ask/${miner.slug}`, key, ask);
    } catch (e) {
      // A miner still under evaluation is "not found", which bills nothing. Telegraph then picks one miner.
      if (!/^Telegraph 404: miner not found/.test(e.message)) throw e;
      routed = true;
      data = await call("/engine/ask", key, { ...ask, maxBudgetUsd: 0.01 });
    }
    const r = data.result && typeof data.result === "object" ? data.result : {};
    // Only a field named as a transaction counts; other 32-byte hashes are not transactions.
    const tx = JSON.stringify([data.receipt, r.payments]).match(/"(?:transaction|tx_?hash|transaction_?hash)":"(0x[0-9a-f]{64})"/i)?.[1] ?? null;
    json(res, 200, {
      wallet_error: walletError, routed, transaction: tx, paid_by: PAY.paymentMethod ?? "escrow", receipt: data.receipt ?? null, payments: r.payments ?? null,
      miner: r.miner_name ?? null, miner_id: r.miner_id ?? null, cost_usd: r.cost_usd ?? null,
      signal_hash: r.signal_hash ?? null, answer: r.result ?? null,
    });
  } catch (e) {
    json(res, 502, { error: e.message });
  }
}
