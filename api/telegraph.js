// packages/miners/src/host/x402.ts
import { randomBytes as randomBytes2 } from "node:crypto";

// packages/miners/src/crypto.ts
import { createHash, createHmac, randomBytes } from "node:crypto";
var toHex = (b) => `0x${Buffer.from(b).toString("hex")}`;
var fromHex = (h) => Buffer.from(h.replace(/^0x/, ""), "hex");
var MASK = (1n << 64n) - 1n;
var rotl = (x, n) => (x << BigInt(n) | x >> BigInt(64 - n)) & MASK;
var RC = [
  0x1n,
  0x8082n,
  0x800000000000808an,
  0x8000000080008000n,
  0x808bn,
  0x80000001n,
  0x8000000080008081n,
  0x8000000000008009n,
  0x8an,
  0x88n,
  0x80008009n,
  0x8000000an,
  0x8000808bn,
  0x800000000000008bn,
  0x8000000000008089n,
  0x8000000000008003n,
  0x8000000000008002n,
  0x8000000000000080n,
  0x800an,
  0x800000008000000an,
  0x8000000080008081n,
  0x8000000000008080n,
  0x80000001n,
  0x8000000080008008n
];
var ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
function keccak256(data) {
  const input = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  const rate = 136;
  const padded = Buffer.alloc((Math.floor(input.length / rate) + 1) * rate);
  input.copy(padded);
  padded[input.length] ^= 1;
  padded[padded.length - 1] ^= 128;
  const s = Array(25).fill(0n);
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) s[i] ^= padded.readBigUInt64LE(off + i * 8);
    for (const rc of RC) {
      const c = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
      for (let i = 0; i < 25; i++) s[i] ^= c[(i + 4) % 5] ^ rotl(c[(i + 1) % 5], 1);
      const b = Array(25).fill(0n);
      for (let x = 0; x < 5; x++)
        for (let y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROT[x + 5 * y]);
      for (let y = 0; y < 25; y += 5)
        for (let x = 0; x < 5; x++) s[x + y] = b[x + y] ^ ~b[(x + 1) % 5 + y] & MASK & b[(x + 2) % 5 + y];
      s[0] ^= rc;
    }
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) out.writeBigUInt64LE(s[i], i * 8);
  return toHex(out);
}
var P = 2n ** 256n - 2n ** 32n - 977n;
var N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
var G = [
  0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n
];
var mod = (a, m) => (a % m + m) % m;
function inv(a, m) {
  let [r0, r1, t0, t1] = [mod(a, m), m, 1n, 0n];
  while (r1) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [t0, t1] = [t1, t0 - q * t1];
  }
  return mod(t0, m);
}
function add(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a[0] === b[0] && mod(a[1] + b[1], P) === 0n) return null;
  const l = a[0] === b[0] ? mod(3n * a[0] * a[0] * inv(2n * a[1], P), P) : mod((b[1] - a[1]) * inv(b[0] - a[0], P), P);
  const x = mod(l * l - a[0] - b[0], P);
  return [x, mod(l * (a[0] - x) - a[1], P)];
}
function mul(k, p) {
  let r = null;
  for (let q = p; k > 0n; k >>= 1n, q = add(q, q)) if (k & 1n) r = add(r, q);
  return r;
}
var word = (n) => n.toString(16).padStart(64, "0");
var addressOfPoint = (p) => `0x${keccak256(fromHex(word(p[0]) + word(p[1]))).slice(26)}`;
var addressOf = (key) => addressOfPoint(mul(BigInt(key), G));
function sign(digest, key) {
  const d = BigInt(key);
  const z = BigInt(digest);
  for (let i = 0; ; i++) {
    const k = BigInt(toHex(createHmac("sha256", fromHex(key)).update(fromHex(digest)).update(String(i)).digest()));
    if (k === 0n || k >= N) continue;
    const R = mul(k, G);
    const r = mod(R[0], N);
    let s = mod(inv(k, N) * (z + r * d), N);
    if (r === 0n || s === 0n) continue;
    let v = Number(R[1] & 1n);
    if (s > N / 2n) {
      s = N - s;
      v ^= 1;
    }
    return `0x${word(r)}${word(s)}${(27 + v).toString(16)}`;
  }
}
var encodeWords = (values) => fromHex(values.map((v) => typeof v === "string" ? v.slice(2).toLowerCase().padStart(64, "0") : word(BigInt(v))).join(""));
var hashWords = (values) => keccak256(encodeWords(values));

// packages/miners/src/host/x402.ts
var NODE = "https://devnode.telegraphprotocol.com";
var RPC = "https://ethereum-sepolia-rpc.publicnode.com";
var NETWORK = "eip155:11155111";
var MAX_PRICE = 50000n;
var RESERVE = BigInt(Math.round(Number(process.env.TELEGRAPH_WALLET_RESERVE ?? 0) * 1e6));
var TRANSFER_TYPE = "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)";
var decode = (header) => header ? JSON.parse(Buffer.from(header, "base64").toString("utf8")) : null;
function transferDigest(req, auth) {
  const domain = hashWords([
    keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
    keccak256(req.extra.name),
    keccak256(req.extra.version),
    11155111n,
    req.asset
  ]);
  const struct = hashWords([
    keccak256(TRANSFER_TYPE),
    auth.from,
    auth.to,
    BigInt(auth.value),
    BigInt(auth.validAfter),
    BigInt(auth.validBefore),
    auth.nonce
  ]);
  return keccak256(fromHex("1901" + domain.slice(2) + struct.slice(2)));
}
async function usdcBalance(token, owner) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(8e3),
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "eth_call",
      params: [{ to: token, data: "0x70a08231" + owner.slice(2).toLowerCase().padStart(64, "0") }, "latest"]
    })
  });
  return BigInt((await res.json()).result);
}
var Unpaid = class extends Error {
};
async function buyWithWallet(key, path, body) {
  const send = (headers = {}) => fetch(NODE + path, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45e3)
  });
  let header, from;
  try {
    const quote = await send();
    const text = await quote.json().catch(() => ({}));
    if (quote.status === 404) return { notFound: true };
    if (quote.status !== 402) throw new Error(`expected a price, got ${quote.status}`);
    const required = decode(quote.headers.get("payment-required")) ?? text;
    const req = required.accepts?.find((a) => a.scheme === "exact" && a.network === NETWORK);
    if (!req) throw new Error("no Sepolia x402 price offered");
    const amount = BigInt(req.amount);
    if (amount > MAX_PRICE) throw new Error("price is above the demo limit");
    from = addressOf(key);
    if (await usdcBalance(req.asset, from) - amount < RESERVE) throw new Error("the demo wallet is low on test USDC");
    const now = Math.floor(Date.now() / 1e3);
    const authorization = {
      from,
      to: req.payTo,
      value: String(amount),
      validAfter: String(now - 600),
      validBefore: String(now + (req.maxTimeoutSeconds ?? 60)),
      nonce: toHex(randomBytes2(32))
    };
    const signature = sign(transferDigest(req, authorization), key);
    header = Buffer.from(JSON.stringify({
      x402Version: required.x402Version ?? 2,
      resource: required.resource,
      accepted: req,
      payload: { signature, authorization },
      extensions: required.extensions
    })).toString("base64");
  } catch (e) {
    throw new Unpaid(e.message);
  }
  const res = await send({ "PAYMENT-SIGNATURE": header });
  const data = await res.json().catch(() => ({}));
  const receipt = decode(res.headers.get("payment-response"));
  if (res.status === 402) throw new Unpaid(String(data.reason ?? data.error ?? "payment refused").slice(0, 200));
  const tx = /^0x[0-9a-f]{64}$/i.test(receipt?.transaction ?? "") ? receipt.transaction : null;
  return { notFound: false, ok: res.ok, status: res.status, data, receipt, tx, from };
}

// packages/miners/src/host/telegraph.ts
var API = "https://backend.telegraphprotocol.com";
var MINERS = {
  name: { slug: "keg-sanctions-screen", intent: "SANCTIONS_SCREENING_MATCH_GENERAL", max: 100 },
  url: { slug: "keg-url-guard", intent: "URL_SAFE_GENERAL", max: 500 }
};
var CAP_USD = Number(process.env.TELEGRAPH_CAP_USD ?? 1.8);
var PAY = {};
var GAP_MS = 2e3;
var last = 0;
async function call(path, key, body) {
  const res = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${key}`, accept: "application/json", ...body && { "content-type": "application/json" } },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(body ? 45e3 : 8e3)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Telegraph ${res.status}: ${String([data.message, data.error].find(Boolean) ?? "request refused").slice(0, 300)}`);
  return data;
}
var json = (res, status, body) => {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
};
async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "use POST" });
  if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") return json(res, 403, { error: "only this site can buy answers" });
  const key = process.env.TELEGRAPH_API_KEY;
  const secret = process.env.TELEGRAPH_PRIVATE_KEY?.trim();
  const wallet = secret ? `0x${secret.replace(/^0x/, "")}` : void 0;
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
      const d = paid.data;
      return json(res, 200, {
        paid_by: "x402",
        transaction: paid.tx,
        routed,
        miner: d.miner_name ?? null,
        miner_id: d.miner_id ?? null,
        cost_usd: d.cost_usd ?? null,
        signal_hash: d.signal_hash ?? null,
        answer: d.result ?? null,
        receipt: paid.receipt,
        ...!paid.ok && { failed: String(d.error ?? d.reason ?? `status ${paid.status}`).slice(0, 200) }
      });
    } catch (e) {
      if (!(e instanceof Unpaid)) return json(res, 502, { error: e.message });
      walletError = e.message;
    }
  }
  if (!key) return json(res, 502, { error: walletError });
  try {
    const spent = Number((await call("/asks/summary", key)).costUsd);
    if (!(spent < CAP_USD)) return json(res, 402, { error: "the demo's Telegraph budget is used up; the free check still works" });
    const ask = { intent: miner.intent, params: { [field]: value }, ...PAY };
    let data, routed = false;
    try {
      data = await call(`/engine/ask/${miner.slug}`, key, ask);
    } catch (e) {
      if (!/^Telegraph 404: miner not found/.test(e.message)) throw e;
      routed = true;
      data = await call("/engine/ask", key, { ...ask, maxBudgetUsd: 0.01 });
    }
    const r = data.result && typeof data.result === "object" ? data.result : {};
    const tx = JSON.stringify([data.receipt, r.payments]).match(/"(?:transaction|tx_?hash|transaction_?hash)":"(0x[0-9a-f]{64})"/i)?.[1] ?? null;
    json(res, 200, {
      wallet_error: walletError,
      routed,
      transaction: tx,
      paid_by: PAY.paymentMethod ?? "escrow",
      receipt: data.receipt ?? null,
      payments: r.payments ?? null,
      miner: r.miner_name ?? null,
      miner_id: r.miner_id ?? null,
      cost_usd: r.cost_usd ?? null,
      signal_hash: r.signal_hash ?? null,
      answer: r.result ?? null
    });
  } catch (e) {
    json(res, 502, { error: e.message });
  }
}
export {
  handler as default
};
