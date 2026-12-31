import type { Listed } from "../miners.ts";

export const THRESHOLD = 0.9;
const key = (s: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(" ");

function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  if (!max) return 0;
  // Strings this different in length cannot reach the threshold.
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

// Listed names often carry middle names the caller leaves out.
function contained(wanted: string, listed: string): boolean {
  const w = wanted.split(" ");
  const l = new Set(listed.split(" "));
  return w.length >= 2 && w.every((t) => l.has(t));
}

export function rank(name: string, list: Listed[]) {
  const wanted = key(name);
  const scored = wanted ? list.map((e) => {
    const k = key(e.name);
    return { e, s: Math.max(similarity(wanted, k), contained(wanted, k) ? THRESHOLD : 0) };
  }).filter((x) => x.s > 0) : [];
  scored.sort((a, b) => b.s - a.s || a.e.id.localeCompare(b.e.id));
  const score = scored[0]?.s ?? 0;
  return { score, matches: scored.filter((x) => x.s >= THRESHOLD).slice(0, 5).map((x) => x.e) };
}
