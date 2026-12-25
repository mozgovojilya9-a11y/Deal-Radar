import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MIN_SELLER_DAYS, checkSellers, parseSellerPage, sellerAgeDays, tenureLabel } from "../lib/seller";

test("three months is the same limit in the scanner and the app", () => {
  const config = JSON.parse(readFileSync(new URL("../../config.json", import.meta.url), "utf8"));
  assert.equal(config.authenticity.min_seller_age_days, MIN_SELLER_DAYS);
});

test("Marktplaats wording becomes days", () => {
  for (const [text, days] of [["10 jaar", 3650], ["3 maanden", 90], ["2 maanden", 60], ["3 weken", 21], ["1 dag", 1], ["Vandaag", 0]] as const) assert.equal(sellerAgeDays(text), days);
  assert.equal(sellerAgeDays(""), null);
});

test("tenure reads naturally in Russian", () => {
  assert.equal(tenureLabel(3650), "10 лет");
  assert.equal(tenureLabel(365), "1 год");
  assert.equal(tenureLabel(90), "3 месяца");
  assert.equal(tenureLabel(21), "3 недели");
  assert.equal(tenureLabel(1), "1 день");
});

test("a listing page tells tenure and availability", () => {
  assert.deepEqual(parseSellerPage('{"seller":{"id":5,"activeSinceDiff":"7 maanden"}}'), { status: "live", days: 210 });
  assert.equal(parseSellerPage('{"isReserved":true}').status, "gone");
  assert.equal(parseSellerPage("<html></html>").days, null);
});

test("a limited or removed page is never a confirmed seller", async () => {
  const answer = (status: number, body = "") => (async () => new Response(body, { status })) as unknown as typeof fetch;
  assert.equal((await checkSellers(["https://a"], Date.now() + 5000, answer(403))).size, 0);
  assert.equal((await checkSellers(["https://a"], Date.now() + 5000, answer(404))).get("https://a")?.status, "gone");
});
