// Pays one Telegraph ask from a testnet wallet with x402: an EIP-3009 transfer the node settles on Sepolia,
// so every purchase has its own transaction. Protocol as used by @telegraphprotocol/telegraph-protocol-mcp.
import { randomBytes } from "node:crypto";
import { addressOf, fromHex, hashWords, keccak256, sign, toHex, type Hex } from "../crypto.ts";

const NODE = "https://devnode.telegraphprotocol.com";
const RPC = "https://ethereum-sepolia-rpc.publicnode.com";
const NETWORK = "eip155:11155111"; // Sepolia only: this never signs for a chain with real money
const MAX_PRICE = 50_000n; // 0.05 USDC per ask
const RESERVE = BigInt(Math.round(Number(process.env.TELEGRAPH_WALLET_RESERVE ?? 0) * 1e6));
export const TRANSFER_TYPE = "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)";

const decode = (header: string | null) => (header ? JSON.parse(Buffer.from(header, "base64").toString("utf8")) : null);

export function transferDigest(req: any, auth: Record<string, string>): Hex {
  const domain = hashWords([
    keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
    keccak256(req.extra.name), keccak256(req.extra.version), 11155111n, req.asset as Hex,
  ]);
  const struct = hashWords([keccak256(TRANSFER_TYPE), auth.from as Hex, auth.to as Hex,
    BigInt(auth.value), BigInt(auth.validAfter), BigInt(auth.validBefore), auth.nonce as Hex]);
  return keccak256(fromHex("1901" + domain.slice(2) + struct.slice(2)));
}

async function usdcBalance(token: string, owner: string): Promise<bigint> {
  const res = await fetch(RPC, {
    method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call",
      params: [{ to: token, data: "0x70a08231" + owner.slice(2).toLowerCase().padStart(64, "0") }, "latest"] }),
  });
  return BigInt(((await res.json()) as any).result);
}

/** `paid: false` on a thrown error means nothing was charged, so another way of paying is safe. */
export class Unpaid extends Error {}

export async function buyWithWallet(key: Hex, path: string, body: unknown) {
  const send = (headers = {}) => fetch(NODE + path, {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json", ...headers },
    body: JSON.stringify(body), signal: AbortSignal.timeout(45_000),
  });
  let header: string, from: Hex;
  try {
    const quote = await send();
    const text: any = await quote.json().catch(() => ({}));
    if (quote.status === 404) return { notFound: true as const };
    if (quote.status !== 402) throw new Error(`expected a price, got ${quote.status}`);
    const required = decode(quote.headers.get("payment-required")) ?? text;
    const req = required.accepts?.find((a: any) => a.scheme === "exact" && a.network === NETWORK);
    if (!req) throw new Error("no Sepolia x402 price offered");
    const amount = BigInt(req.amount);
    if (amount > MAX_PRICE) throw new Error("price is above the demo limit");
    from = addressOf(key);
    if ((await usdcBalance(req.asset, from)) - amount < RESERVE) throw new Error("the demo wallet is low on test USDC");
    const now = Math.floor(Date.now() / 1000);
    const authorization = {
      from, to: req.payTo, value: String(amount), validAfter: String(now - 600),
      validBefore: String(now + (req.maxTimeoutSeconds ?? 60)), nonce: toHex(randomBytes(32)),
    };
    const signature = sign(transferDigest(req, authorization), key);
    header = Buffer.from(JSON.stringify({
      x402Version: required.x402Version ?? 2, resource: required.resource, accepted: req,
      payload: { signature, authorization }, extensions: required.extensions,
    })).toString("base64");
  } catch (e) {
    throw new Unpaid((e as Error).message);
  }
  const res = await send({ "PAYMENT-SIGNATURE": header });
  const data: any = await res.json().catch(() => ({}));
  const receipt = decode(res.headers.get("payment-response"));
  if (res.status === 402) throw new Unpaid(String(data.reason ?? data.error ?? "payment refused").slice(0, 200));
  const tx: string | null = /^0x[0-9a-f]{64}$/i.test(receipt?.transaction ?? "") ? receipt.transaction : null;
  return { notFound: false as const, ok: res.ok, status: res.status, data, receipt, tx, from };
}
