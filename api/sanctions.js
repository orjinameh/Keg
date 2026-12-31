// packages/miners/src/host/sanctions.ts
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// packages/miners/src/miners.ts
import { readFileSync, existsSync } from "node:fs";

// packages/miners/src/crypto.ts
import { createHash, createHmac, randomBytes } from "node:crypto";
var sha256 = (d) => createHash("sha256").update(d).digest("hex");
var MASK = (1n << 64n) - 1n;
var P = 2n ** 256n - 2n ** 32n - 977n;

// packages/miners/src/miners.ts
var DATA = new URL("../data/", import.meta.url);
function loadSnapshot(dir = DATA) {
  const file = new URL("sanctions.json", dir);
  const sum = new URL("sanctions.sha256", dir);
  if (!existsSync(file) || !existsSync(sum)) return [];
  const raw = readFileSync(file, "utf8");
  if (sha256(raw) !== readFileSync(sum, "utf8").trim()) throw new Error("sanctions snapshot hash mismatch");
  return JSON.parse(raw);
}

// packages/miners/src/host/fuzzy.ts
var THRESHOLD = 0.9;
var key = (s) => s.normalize("NFKD").replace(new RegExp("\\p{M}", "gu"), "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(" ");
function similarity(a, b) {
  const max = Math.max(a.length, b.length);
  if (!max) return 0;
  if (Math.abs(a.length - b.length) / max > 0.25) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[b.length] / max;
}
function contained(wanted, listed) {
  const w = wanted.split(" ");
  const l = new Set(listed.split(" "));
  return w.length >= 2 && w.every((t) => l.has(t));
}
function rank(name, list2) {
  const wanted = key(name);
  const scored = wanted ? list2.map((e) => {
    const k = key(e.name);
    return { e, s: Math.max(similarity(wanted, k), contained(wanted, k) ? THRESHOLD : 0) };
  }).filter((x) => x.s > 0) : [];
  scored.sort((a, b) => b.s - a.s || a.e.id.localeCompare(b.e.id));
  const score = scored[0]?.s ?? 0;
  return { score, matches: scored.filter((x) => x.s >= THRESHOLD).slice(0, 5).map((x) => x.e) };
}

// packages/miners/src/host/http.ts
var param = (req, name) => new URL(req.url, "http://localhost").searchParams.get(name)?.trim() ?? "";
function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
}

// packages/miners/src/host/sanctions.ts
var list;
async function handler(req, res) {
  const name = param(req, "name");
  if (!name || name.length > 200) return reply(res, 400, { error: "name is required (max 200 characters)" });
  list ??= loadSnapshot(pathToFileURL(join(process.cwd(), "packages/miners/data") + "/"));
  if (!list.length) return reply(res, 503, { error: "sanctions snapshot is not loaded" });
  const { score, matches } = rank(name, list);
  const matched = score >= THRESHOLD;
  const lists = [...new Set(list.map((e) => e.list))];
  reply(res, 200, {
    name,
    matched,
    matches,
    lists,
    match_score: Number(score.toFixed(6)),
    entries_screened: list.length,
    summary: matched ? `Potential match for "${name}": ${matches[0].name} (${matches[0].list}), score ${score.toFixed(2)}. Confirm identity before acting.` : `No match for "${name}" at ${THRESHOLD} or above across ${list.length} entries. Aliases are not covered.`
  });
}
export {
  handler as default
};
