// pnpm evalpool:build  -> 80 public + 40 private rows, truth computed by the miners, EIP-191 signed by your key.
// The private split is gitignored. Keep EVALPOOL_KEY and the seed out of the repo.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { addressOf, eip191, newKey, recover, sha256, sign, type Hex } from "../packages/miners/src/crypto.ts";
import { OFFICIAL_DOMAINS, nubanCheckDigit, phishingScan, verifyNuban, COMMERCIAL_BANKS, auditSla } from "../packages/miners/src/miners.ts";

export interface Row { id: string; intent: string; label_kind: "preference_pair"; prompt: string; truth: string; chosen: string; rejected: string; signer: Hex; source_signature: Hex }
const payload = (r: Omit<Row, "source_signature">) => JSON.stringify([r.id, r.intent, r.label_kind, r.prompt, r.truth, r.chosen, r.rejected, r.signer]);
export const verifyRow = (r: Row) => !!r.truth && recover(eip191(payload(r)), r.source_signature).toLowerCase() === r.signer.toLowerCase();

export function makeRows(split: string, count: number, seed: string, key: Hex): Row[] {
  const signer = addressOf(key);
  const num = (i: number, tag: string) => parseInt(sha256(`${seed}:${split}:${i}:${tag}`).slice(0, 12), 16);
  return Array.from({ length: count }, (_, i) => {
    let intent: string, prompt: string, truth: string, wrong: string;
    if (i % 3 === 0) {
      const codes = Object.keys(COMMERCIAL_BANKS);
      const code = codes[num(i, "bank") % codes.length];
      const serial = String(num(i, "serial") % 1e9).padStart(9, "0");
      const good = nubanCheckDigit(code, serial);
      const digit = num(i, "flip") % 2 ? good : (good + 1 + (num(i, "off") % 9)) % 10;
      const ok = verifyNuban({ account: serial + digit, institution: code }).status === "checksum_match";
      intent = "PAYMENT_METHOD_VERIFY";
      prompt = `Does NUBAN ${serial}${digit} pass the CBN check digit for bank code ${code}?`;
      truth = ok ? "Yes, the check digit matches." : `No, the expected check digit is ${good}.`;
      wrong = ok ? "No, the check digit does not match." : "Yes, the check digit matches.";
    } else if (i % 3 === 1) {
      const domain = OFFICIAL_DOMAINS[num(i, "domain") % OFFICIAL_DOMAINS.length];
      const [brand, ...tld] = domain.split(".");
      const variants = [domain, `${brand}-verify-${num(i, "n") % 1000}.com`, `secure.${brand}.${brand}-login${num(i, "n") % 1000}.net`, `pay.${domain}`];
      const host = variants[num(i, "variant") % variants.length];
      const bad = phishingScan({ url: host }).status === "suspicious";
      intent = "FRAUD_RISK";
      prompt = `Is the host ${host} (ref ${num(i, "ref") % 1e6}) an imitation of an African payment brand? Official domain: ${brand}.${tld.join(".")}`;
      truth = bad ? "Yes, it imitates the brand on a different domain." : "No, it is on the official domain.";
      wrong = bad ? "No, it is on the official domain." : "Yes, it imitates the brand on a different domain.";
    } else {
      const terms = { maxSpreadBps: 100 + (num(i, "cap") % 100), maxSettlementSec: 3600, minPayout: 1000 };
      const observed = { spreadBps: 50 + (num(i, "spread") % 250), initiatedAt: 0, settledAt: 1800 + (num(i, "time") % 4000), payout: 990 + (num(i, "pay") % 30), asOf: 9000 };
      const res = auditSla({ terms, observed });
      intent = "CONTRACT_OBLIGATION_AUDIT";
      prompt = `Terms: spread <= ${terms.maxSpreadBps} bps, settle <= ${terms.maxSettlementSec}s, payout >= ${terms.minPayout}. Observed: spread ${observed.spreadBps} bps, settled after ${observed.settledAt}s, payout ${observed.payout}. Was the SLA met?`;
      truth = res.status === "met" ? "Met, no breaches." : `Breach: ${res.breaches.join(", ")}.`;
      wrong = res.status === "met" ? "Breach: settlement_window." : "Met, no breaches.";
    }
    const base = { id: `keg-${split}-${String(i).padStart(3, "0")}`, intent, label_kind: "preference_pair" as const, prompt, truth, chosen: truth, rejected: wrong, signer };
    return { ...base, source_signature: sign(eip191(payload(base)), key) };
  });
}

export function checkRows(rows: Row[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const k = r.prompt.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(k)) errors.push(`duplicate or leaked prompt: ${r.id}`);
    seen.add(k);
    if (r.chosen === r.rejected) errors.push(`chosen equals rejected: ${r.id}`);
    if (!verifyRow(r)) errors.push(`bad signature or missing truth: ${r.id}`);
  }
  return errors;
}

export const readRows = (f: string): Row[] => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);

if (process.argv[1]?.endsWith("evalpool.ts")) {
  mkdirSync(".keys", { recursive: true });
  const secret = (file: string, make: () => string) => {
    if (!existsSync(file)) writeFileSync(file, make(), { mode: 0o600 });
    return readFileSync(file, "utf8").trim();
  };
  const key = (process.env.EVALPOOL_KEY ?? secret(".keys/evalpool.key", newKey)) as Hex;
  const seed = secret(".keys/evalpool.seed", () => randomBytes(32).toString("hex"));
  const pub = makeRows("public", 80, "keg-public-v1", key);
  const priv = makeRows("private", 40, seed, key);
  const errors = checkRows([...pub, ...priv]);
  if (errors.length) throw new Error(errors.join("\n"));
  mkdirSync("eval-pool/v1", { recursive: true });
  for (const [name, rows] of [["public", pub], ["private", priv]] as const)
    writeFileSync(`eval-pool/v1/${name}.jsonl`, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  console.log(`wrote 80 public + 40 private rows, signer ${addressOf(key)}`);
}
