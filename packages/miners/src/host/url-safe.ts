// URL_SAFE_GENERAL: two published threat feeds, a security DNS filter, and Keg's fintech lookalike rules.
import { phishingScan, sharedHost } from "../miners.ts";
import { reply, param } from "./http.ts";

const FEEDS = [
  { name: "OpenPhish", url: "https://openphish.com/feed.txt" },
  { name: "CERT Polska", url: "https://hole.cert.pl/domains/v2/domains.txt" },
];
const DNS_SOURCE = "Cloudflare security DNS";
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

async function dns(server: string, host: string) {
  const res = await fetch(`https://${server}/dns-query?name=${encodeURIComponent(host)}&type=A`, {
    headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`${server} HTTP ${res.status}`);
  return (await res.json()) as { Status: number; Answer?: { data: string }[] };
}

export default async function handler(req: any, res: any) {
  const url = param(req, "url");
  if (!url) return reply(res, 400, { error: "url is required" });
  const scan = phishingScan({ url });
  if (scan.status === "invalid") return reply(res, 400, { error: scan.reason });

  const host = hostOf(url);
  const parents = host.split(".").map((_, i, a) => a.slice(i).join(".")).filter((h) => h.includes("."));
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  const [results, plain, filtered] = await Promise.all([
    Promise.allSettled(FEEDS.map(feed)),
    isIp ? null : dns("cloudflare-dns.com", host).catch(() => null),
    isIp ? null : dns("security.cloudflare-dns.com", host).catch(() => null),
  ]);
  const checked: string[] = [];
  const flagged: string[] = [];
  results.forEach((r, i) => {
    if (r.status !== "fulfilled") return;
    checked.push(FEEDS[i].name);
    if (r.value.urls.has(norm(url)) || parents.some((h) => r.value.hosts.has(h))) flagged.push(FEEDS[i].name);
  });
  // With no feed read, "0 detections" would be untrue, so fail instead.
  if (!checked.length) return reply(res, 503, { error: "no phishing feed could be read" });
  // The filtering resolver answers 0.0.0.0 for names it blocks as malware or phishing.
  if (filtered) {
    checked.push(DNS_SOURCE);
    if (filtered.Answer?.some((x) => x.data === "0.0.0.0")) flagged.push(DNS_SOURCE);
  }
  const resolves = isIp || Boolean(plain?.Answer?.length);

  const shared = sharedHost(host);
  let verdict = "Unknown";
  let why = plain ? `${host} does not resolve, so there is nothing to judge.` : "DNS could not be checked.";
  if (flagged.length) {
    verdict = "Malicious";
    why = `${flagged.length} of ${checked.length} sources flag it: ${flagged.join(", ")}.`;
  } else if (scan.status === "suspicious") {
    verdict = "Suspicious";
    why = `It appears to imitate ${scan.imitates} (${scan.reason}), though none of ${checked.length} sources lists it.`;
  } else if (shared?.word) {
    verdict = "Suspicious";
    why = `It uses the money-related name "${shared.word}" on ${shared.platform}, where anyone can publish. None of ${checked.length} sources lists it yet.`;
  } else if (shared) {
    why = `Anyone can publish on ${shared.platform}. None of ${checked.length} sources lists it, but that is not enough to call it safe.`;
  } else if (scan.status === "official" || resolves) {
    verdict = "Safe";
    why = `0 of ${checked.length} sources flag it (${checked.join(", ")}). A new threat may not be listed yet.`;
  }
  reply(res, 200, {
    url, verdict, detections: flagged.length, summary: `${verdict}: ${why}`,
    sources_checked: checked, flagged_by: flagged, checked_at: new Date().toISOString(),
  });
}
