#!/usr/bin/env bash
# Builds one standalone public repo per miner from this checkout and pushes it.
set -euo pipefail
unset GIT_ASKPASS
ROOT=$(cd "$(dirname "$0")/.." && pwd)
NAME=$(git -C "$ROOT" config user.name)
EMAIL=$(git -C "$ROOT" config user.email)
OUT=$(mktemp -d)

license() {
cat <<L
MIT License

Copyright (c) 2027 Orjinameh

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
L
}

publish() { # repo handler yaml
  local d="$OUT/$1"
  mkdir -p "$d/api" "$d/public" "$d/packages/miners/src/host"
  cp "$ROOT/api/$2.js" "$d/api/"
  cp "$ROOT/packages/miners/src/"{miners,crypto}.ts "$d/packages/miners/src/"
  cp "$ROOT/packages/miners/src/host/"{"$2",http}.ts "$d/packages/miners/src/host/"
  cp "$ROOT/public/$3" "$d/public/"
  echo '{ "type": "module" }' > "$d/package.json"
  license > "$d/LICENSE"
}
push() {
  local d="$OUT/$1"
  git -C "$d" init -q -b main
  git -C "$d" add -A
  git -C "$d" -c user.name="$NAME" -c user.email="$EMAIL" commit -q -m "Add $1 Telegraph miner"
  git -C "$d" -c credential.helper= -c 'credential.helper=cache --timeout=86400' \
    push -f "https://orjinameh@github.com/orjinameh/$1.git" main
}

publish keg-url-guard url-safe keg-url-safe.yaml
cp "$ROOT/packages/miners/src/host/page.ts" "$OUT/keg-url-guard/packages/miners/src/host/"
cat > "$OUT/keg-url-guard/vercel.json" <<V
{ "framework": null, "installCommand": "", "buildCommand": "", "outputDirectory": "public", "functions": { "api/url-safe.js": { "maxDuration": 30 } } }
V
cat > "$OUT/keg-url-guard/README.md" <<'R'
# Keg URL Guard

Telegraph miner for `URL_SAFE_GENERAL`. Deterministic, no language model.

## Use it

    curl "https://keg-telegraph.vercel.app/api/url-safe?url=paystack-verify.com"

Returns `url`, `verdict` (Safe, Suspicious, Malicious, Unknown), `detections` (number of sources flagging it), `summary`, `sources_checked`, `flagged_by`, `checked_at`.

Descriptor: https://keg-telegraph.vercel.app/keg-url-safe.yaml

## How a verdict is reached

The miner also follows redirects, reads the page's HTML without running scripts, reads its own script files for places data is sent (Telegram bots, Discord webhooks, outside forms), and looks up the domain's registration age. A page asking for a wallet recovery phrase, a branded password form on an unofficial address, or a domain under 30 days old is **Suspicious**. The `checks` field reports each step.

1. Listed by OpenPhish, CERT Polska or Cloudflare security DNS: **Malicious**.
2. Not listed, but imitates a Nigerian payment or crypto brand in its list: **Suspicious**.
3. Not listed, on free hosting such as vercel.app, with a money-related name: **Suspicious**.
4. Any other unlisted site on free hosting: **Unknown**, because anyone can publish there.
5. On an official brand domain, or resolves and is not listed: **Safe**.
6. Does not resolve, or DNS could not be checked: **Unknown**.

Errors: 400 for a missing or malformed URL, 503 if no phishing feed can be read.

## Limits

`Safe` means no checked source flags it, not that it is guaranteed harmless. New threats may not be listed yet. Page scripts never run, so content drawn by scripts is not seen. The brand list is small. Source data belongs to its publishers and is used under their terms.

## Serving

Hosted on Vercel's free tier using free public sources. Floor price 0.01 USDC. MIT licence.
R
push keg-url-guard

publish keg-sanctions-screen sanctions keg-sanctions.yaml
cp "$ROOT/packages/miners/src/host/fuzzy.ts" "$OUT/keg-sanctions-screen/packages/miners/src/host/"
cp -r "$ROOT/packages/miners/data" "$OUT/keg-sanctions-screen/packages/miners/"
cat > "$OUT/keg-sanctions-screen/vercel.json" <<V
{ "framework": null, "installCommand": "", "buildCommand": "", "outputDirectory": "public", "functions": { "api/sanctions.js": { "includeFiles": "packages/miners/data/**", "maxDuration": 30 } } }
V
cat > "$OUT/keg-sanctions-screen/README.md" <<'R'
# Keg Sanctions Screen

Telegraph miner for `SANCTIONS_SCREENING_MATCH_GENERAL` (registration 7906). Deterministic, no language model.

## Use it

    curl "https://keg-telegraph.vercel.app/api/sanctions?name=Vladimir%20Putin"

Returns `name`, `matched`, `matches`, `lists`, `match_score`, `entries_screened`, `summary`.

Descriptor: https://keg-telegraph.vercel.app/keg-sanctions.yaml

## Matching

Names are normalised (accents, case, word order) and compared by edit distance, threshold 0.9. A query of two or more words that all appear in a listed name also matches. The data file is checked against its SHA-256 before use.

Errors: 400 for a missing or over-long name, 503 if the snapshot is not loaded. It never answers "not matched" without data.

## Limits

A snapshot of the US OFAC SDN list, not a live feed. Primary names only: no aliases, and no UN, EU or UK lists. A match is a lead to confirm, not proof of identity.

## Serving

Hosted on Vercel's free tier. Floor price 0.01 USDC. MIT licence. OFAC data is published by the US Treasury.
R
push keg-sanctions-screen
echo "Done: https://github.com/orjinameh/keg-url-guard and https://github.com/orjinameh/keg-sanctions-screen"
