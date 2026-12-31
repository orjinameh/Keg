// URL_SAFE_GENERAL: two published phishing feeds plus Keg's Nigerian fintech lookalike rules.
import { phishingScan } from "../miners.ts";
import { reply, param } from "./http.ts";

const FEEDS = [
  { name: "OpenPhish", url: "https://openphish.com/feed.txt" },
  { name: "CERT Polska", url: "https://hole.cert.pl/domains/v2/domains.txt" },
];
const TTL_MS = 10 * 60_000;
const cache = new Map<string, { at: number; urls: Set<string>; hosts: Set<string> }>();

const norm = (u: string) => u.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/\/+$/, "");
const hostOf = (u: string) => norm(u).split(/[/?#]/)[0].split("@").pop()!.replace(/:\d+$/, "").replace(/\.$/, "");

async function feed(f: (typeof FEEDS)[number]) {
  const hit = cache.get(f.name);
  if (hit && Date.now() - hit.at < TTL_MS) return hit;
  const res = await fetch(f.url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${f.name} HTTP ${res.status}`);
  const entry = { at: Date.now(), urls: new Set<string>(), hosts: new Set<string>() };
  for (const line of (await res.text()).split("\n")) {
    const v = line.trim();
    if (!v || v.startsWith("#")) continue;
    // A full URL flags only that URL. A bare domain flags the host and its subdomains.
    if (v.includes("/")) entry.urls.add(norm(v));
    else entry.hosts.add(v.toLowerCase());
  }
  if (!entry.urls.size && !entry.hosts.size) throw new Error(`${f.name} returned an empty list`);
  cache.set(f.name, entry);
  return entry;
}

export default async function handler(req: any, res: any) {
  const url = param(req, "url");
  if (!url) return reply(res, 400, { error: "url is required" });
  const scan = phishingScan({ url });
  if (scan.status === "invalid") return reply(res, 400, { error: scan.reason });

  const host = hostOf(url);
  const parents = host.split(".").map((_, i, a) => a.slice(i).join(".")).filter((h) => h.includes("."));
  const results = await Promise.allSettled(FEEDS.map(feed));
  const checked: string[] = [];
  const flagged: string[] = [];
  results.forEach((r, i) => {
    if (r.status !== "fulfilled") return;
    checked.push(FEEDS[i].name);
    if (r.value.urls.has(norm(url)) || parents.some((h) => r.value.hosts.has(h))) flagged.push(FEEDS[i].name);
  });
  // With no feed read, "0 detections" would be untrue, so fail instead.
  if (!checked.length) return reply(res, 503, { error: "no phishing feed could be read" });

  let verdict = "Unknown";
  let why = "It is on none of the feeds checked and imitates no brand in the list. That does not prove it is safe.";
  if (flagged.length) {
    verdict = "Malicious";
    why = `Listed by ${flagged.join(" and ")}.`;
  } else if (scan.status === "suspicious") {
    verdict = "Suspicious";
    why = `It appears to imitate ${scan.imitates} (${scan.reason}), though no feed lists it.`;
  } else if (scan.status === "official") {
    verdict = "Safe";
    why = `It is on the official domain ${scan.matches} and no feed lists it.`;
  }
  reply(res, 200, {
    url, verdict, detections: flagged.length, summary: `${verdict}: ${why}`,
    sources_checked: checked, flagged_by: flagged, checked_at: new Date().toISOString(),
  });
}
