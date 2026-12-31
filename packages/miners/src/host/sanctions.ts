// SANCTIONS_SCREENING_MATCH_GENERAL: OFAC snapshot with order-independent fuzzy matching.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { loadSnapshot, type Listed } from "../miners.ts";
import { rank, THRESHOLD } from "./fuzzy.ts";
import { reply, param } from "./http.ts";

let list: Listed[] | undefined;

export default async function handler(req: any, res: any) {
  const name = param(req, "name");
  if (!name || name.length > 200) return reply(res, 400, { error: "name is required (max 200 characters)" });
  list ??= loadSnapshot(pathToFileURL(join(process.cwd(), "packages/miners/data") + "/"));
  // Never answer "not matched" when there was nothing to match against.
  if (!list.length) return reply(res, 503, { error: "sanctions snapshot is not loaded" });
  const { score, matches } = rank(name, list);
  const matched = score >= THRESHOLD;
  const lists = [...new Set(list.map((e) => e.list))];
  reply(res, 200, {
    name, matched, matches, lists, match_score: Number(score.toFixed(6)), entries_screened: list.length,
    summary: matched
      ? `Potential match for "${name}": ${matches[0].name} (${matches[0].list}), score ${score.toFixed(2)}. Confirm identity before acting.`
      : `No match for "${name}" at ${THRESHOLD} or above across ${list.length} entries. Aliases are not covered.`,
  });
}
