import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addressOf, keccak256, newKey, recover, sign } from "../packages/miners/src/crypto.ts";
import { auditSla, nubanCheckDigit, phishingScan, rampSpread, screen, sharedHost, verifyNuban } from "../packages/miners/src/miners.ts";
import { destinations, inspect, isPublic, scripts, visit } from "../packages/miners/src/host/page.ts";
import { build } from "../scripts/vectors.ts";
import { checkRows, makeRows } from "../scripts/evalpool.ts";

test("keccak256 and secp256k1 match known values", () => {
  assert.equal(keccak256(""), "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  assert.equal(addressOf(`0x${"0".repeat(63)}1`), "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf");
  for (let i = 0; i < 4; i++) {
    const k = newKey(), d = keccak256("m" + i);
    assert.equal(recover(d, sign(d, k)), addressOf(k));
  }
});

test("NUBAN matches the CBN revised-standard worked examples", () => {
  assert.equal(nubanCheckDigit("011", "000001457"), 9);
  assert.equal(nubanCheckDigit("50547", "000021457"), 9);
  assert.equal(verifyNuban({ account: "0000014579", institution: "011" }).status, "checksum_match");
  assert.equal(verifyNuban({ account: "0000014578", institution: "011" }).status, "checksum_mismatch");
  assert.equal(verifyNuban({ account: "123" }).status, "invalid");
});

test("phishing", () => {
  const s = (url: string) => phishingScan({ url }).status;
  assert.equal(s("https://dashboard.paystack.com/login"), "official");
  assert.equal(s("paystack-verify.com"), "suspicious");
  assert.equal(s("https://paystack.com@evil-flutterwave.net"), "suspicious");
  assert.equal(s("f1utterwave.com"), "suspicious");
  assert.equal(s("example.org"), "no_match");
  for (const h of ["opay.vercel.app", "opay-bonus.com", "opaylogin.net", "0pay.ng", "kuda-verify.com"]) assert.equal(s(h), "suspicious", h);
  assert.equal(s("https://www.opayweb.com/about-us"), "official");
  for (const h of ["opaque.com", "copay.org", "topayments.com"]) assert.equal(s(h), "no_match", h);
});

test("free hosting is never vouched for", () => {
  for (const h of ["pi.vercel.app", "pinet.vercel.app", "safeexchange.vercel.app"]) assert.ok(sharedHost(h)?.word, h);
  assert.equal(sharedHost("my-portfolio.vercel.app")?.word, undefined);
  assert.equal(sharedHost("spiral.netlify.app")?.word, undefined);
  for (const h of ["google.com", "vercel.app", "notvercel.app"]) assert.equal(sharedHost(h), null, h);
});

test("page reading flags phrase requests and never visits private addresses", async () => {
  assert.equal(inspect('<h1>Unlock</h1><textarea placeholder="Enter your 24-word passphrase"></textarea>').asksForSecret, true);
  assert.equal(inspect('<input type="search"><p>Never share your seed phrase.</p>').asksForSecret, false);
  assert.deepEqual(inspect('<p>OPay login</p><input type="password">'), { asksForSecret: false, asksForPassword: true, brand: "OPay" });
  for (const ip of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "192.168.1.1", "::1", "::ffff:127.0.0.1"]) assert.equal(isPublic(ip), false, ip);
  assert.equal(isPublic("1.1.1.1"), true);
  const hop = async () => ({ status: 302, location: "http://169.254.169.254/", body: "" });
  await assert.rejects(visit("example.com", hop), /not allowed/);
});

test("page reading finds where data is sent", async () => {
  const base = new URL("https://site.example/");
  const html = '<script src="/app.js"></script><script src="https://cdn.example/x.js"></script>';
  const code = await scripts(html, base, async (u) => ({ status: 200, body: `fetch("https://api.telegram.org/bot1:x/sendMessage") // ${u.pathname}` }));
  assert.equal(destinations(html, code, base).bot, "a Telegram bot");
  assert.equal(destinations('<form action="https://drop.example/p"><input type="password">', "", base).outside, "drop.example");
  assert.deepEqual(destinations('<form action="/login">', "", base), { bot: null, outside: null });
});

test("ramp spread drops stale and crossed quotes", () => {
  const r = rampSpread({ pair: "USDTZAR", asOf: 100, maxAgeSec: 30, quotes: [
    { source: "a", bid: 99, ask: 101, timestamp: 90 }, { source: "old", bid: 1, ask: 2, timestamp: 1 }, { source: "crossed", bid: 5, ask: 4, timestamp: 99 } ] });
  assert.equal(r.status, "ok");
  assert.equal(r.spreadBps, 200);
  assert.equal(r.discarded, 2);
});

test("sanctions screening never reports clear without a list", () => {
  assert.equal(screen({ name: "Test Person" }, []).status, "unavailable");
  const list = [{ id: "1", name: "Fixture Testperson", dob: "1970", list: "test fixture" }];
  assert.equal(screen({ name: "testperson, FIXTURE" }, list).status, "potential_match");
  assert.equal(screen({ name: "Fixture Testperson", birthYear: 1999 }, list).status, "name_match_dob_mismatch");
});

test("SLA", () => {
  const terms = { maxSpreadBps: 100, maxSettlementSec: 60, minPayout: 10 };
  assert.equal(auditSla({ terms, observed: { spreadBps: 101, initiatedAt: 0, settledAt: null, payout: 0, asOf: 61 } }).status, "breach");
});

test("golden vectors are unchanged", () => {
  const saved = JSON.parse(readFileSync("test-vectors/keg-golden.json", "utf8"));
  assert.deepEqual(saved.cases, JSON.parse(JSON.stringify(build())));
});

test("eval pool generator: unique, signed, tamper-evident", () => {
  const rows = makeRows("public", 80, "keg-public-v1", newKey());
  assert.deepEqual(checkRows(rows), []);
  assert.equal(checkRows([{ ...rows[0], truth: "changed" }]).length, 1);
});
