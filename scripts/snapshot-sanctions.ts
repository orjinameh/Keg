// Downloads the official OFAC SDN list and pins it with SHA-256. UN and UK lists are not included yet.
import { mkdirSync, writeFileSync } from "node:fs";
import { sha256 } from "../packages/miners/src/crypto.ts";
import type { Listed } from "../packages/miners/src/miners.ts";

const URL_SDN = "https://www.treasury.gov/ofac/downloads/sdn.csv";
const res = await fetch(URL_SDN, { signal: AbortSignal.timeout(60_000) });
if (!res.ok) throw new Error(`OFAC download failed: HTTP ${res.status}`);
const csv = await res.text();

const cells = (line: string) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)].map((m) => m[1].replace(/^"|"$/g, "").replace(/""/g, '"'));
const list: Listed[] = [];
for (const line of csv.split(/\r?\n/)) {
  const c = cells(line);
  if (c.length < 12 || !/^\d+$/.test(c[0])) continue;
  const [last, first] = c[1].split(", ");
  list.push({ id: c[0], name: first ? `${first} ${last}` : c[1], dob: c[11].match(/DOB ([^;]+)/)?.[1], list: "OFAC SDN" });
}
if (list.length < 1000) throw new Error(`parsed only ${list.length} entries; refusing to save`);
const raw = JSON.stringify(list);
mkdirSync("packages/miners/data", { recursive: true });
writeFileSync("packages/miners/data/sanctions.json", raw);
writeFileSync("packages/miners/data/sanctions.sha256", sha256(raw) + "\n");
writeFileSync("packages/miners/data/sanctions.meta.json", JSON.stringify({ source: URL_SDN, fetchedAt: new Date().toISOString(), sourceSha256: sha256(csv), entries: list.length }, null, 2));
console.log(`saved ${list.length} entries`);
