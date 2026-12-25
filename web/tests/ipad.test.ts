import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ipadRelease } from "../lib/ipad";
import { buildIdentity, matchProduct } from "../lib/product-identity";

const fixtures = JSON.parse(readFileSync(new URL("../../ipad_fixtures.json", import.meta.url), "utf8")) as Array<{ title: string; description: string; family: string; year: number | null }>;

test("iPad generations are read exactly as the scanner reads them", () => {
  for (const { title, description, family, year } of fixtures) assert.deepEqual(ipadRelease(title, description), { family, year }, title);
});

test("one iPad generation under different names is one product, another generation is not", () => {
  const level = (offer: string, title: string, hint: string | null = null) => matchProduct(offer, buildIdentity(title, hint)).level;
  assert.equal(level("Apple iPad 10,2 (2021) 64GB WiFi", "Apple iPad 9e generatie 64GB"), "exact");
  assert.equal(level("Apple iPad 9. Generation 64GB", "Apple iPad 9e generatie 64GB"), "exact");
  assert.notEqual(level("Apple iPad 8. Generation 64GB", "Apple iPad 9e generatie 64GB"), "exact");
  assert.equal(level("Apple iPad Pro 11 2. Generation 128GB", "iPad Pro 11 inch 2020 128GB"), "exact");
  assert.notEqual(level("Apple iPad Pro 11 M4 128GB", "iPad Pro 11 inch 2020 128GB"), "exact");
  assert.notEqual(level("Apple iPad Air M3 13 128GB", "iPad Air 13 128GB", "13 128gb air rel2024"), "exact");
  assert.equal(level("Apple iPad mini 6 64GB", "iPad mini 2021 64GB"), "exact");
  // The generation comes from the scanner's hint when only the description names it.
  assert.equal(level("Apple iPad Air 13 M2 128GB", "iPad Air 13 128GB", "13 128gb air rel2024"), "exact");
});
