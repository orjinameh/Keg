// Usage: node scripts/descriptors.ts https://your-project.vercel.app
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const base = process.argv[2]?.replace(/\/+$/, "");
if (!base?.startsWith("https://")) throw new Error("pass your https deployment URL");

const miners = [
  {
    file: "keg-url-safe.yaml", id: 914571, slug: "keg-url-guard", name: "Keg URL Guard", path: "/api/url-safe",
    intent: "URL_SAFE_GENERAL", param: "url", example: "paystack-verify.com", label: "verdict",
    about: "Is this URL safe: checked against OpenPhish, CERT Polska, URLhaus and Cloudflare security DNS, then for imitations of Nigerian payment brands. detections counts the sources flagging it. Returns Safe, Suspicious, Malicious or Unknown. No language model.",
    out: `    url: { type: string }
    verdict: { type: string, enum: [Safe, Suspicious, Malicious, Unknown] }
    detections: { type: integer }
    summary: { type: string }`,
  },
  {
    file: "keg-sanctions.yaml", id: 914572, slug: "keg-sanctions-screen", name: "Keg Sanctions Screen", path: "/api/sanctions",
    intent: "SANCTIONS_SCREENING_MATCH_GENERAL", param: "name", example: "Vladimir Putin", label: "matched",
    about: "Screens a person or entity name against a hash-checked OFAC snapshot with order-independent fuzzy matching. Primary names only. No language model.",
    out: `    name: { type: string }
    matched: { type: boolean }
    matches: { type: array }
    lists: { type: array }
    match_score: { type: number }
    summary: { type: string }`,
  },
];

for (const m of miners) {
  const yaml = `version: "1"
kind: miner
id: ${m.id}
slug: ${m.slug}
protocol: generic
name: ${m.name}
description: ${JSON.stringify(m.about)}
base_url: ${base}
docs:
  website: ${base}
  repository: https://github.com/orjinameh/Keg
auth:
  type: none
rate_limit_per_sec: 5
cache_ttl_sec: 60
circuit_threshold: 5
circuit_cooldown_seconds: 30
endpoints:
  - path: ${m.path}
    external_path: ${m.path}
    method: GET
    description: ${JSON.stringify(m.about)}
    intents: [${m.intent}]
    params:
      query:
        required:
          - name: ${m.param}
            type: string
            intents: ["*"]
            description: The ${m.param === "url" ? "URL or domain to check" : "person or entity name to screen"}.
            example: ${JSON.stringify(m.example)}
input_schema:
  type: object
  required: [${m.param}]
  properties:
    ${m.param}: { type: string }
output_schema:
  type: object
  properties:
${m.out}
semantics:
  signal_mapping:
    label_field: ${m.label}
    reason_field: summary
  supported_intents:
    - ${m.intent}
intent_mapping:
  ${m.intent}:
    endpoint: ${m.path}
    input:
      ${m.param}:
        from: ${m.param}
    output:
${[...m.out.matchAll(/^ {4}(\w+):/gm)].map((f) => `      ${f[1]}:\n        path: ${f[1]}`).join("\n")}
`;
  writeFileSync(new URL(`../public/${m.file}`, import.meta.url), yaml);
  console.log(`${base}/${m.file}\n  0x${createHash("sha256").update(yaml).digest("hex")}`);
}
