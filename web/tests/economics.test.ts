import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRICE_TIERS, PROFITABILITY, profitFloors, resaleEconomics } from "../lib/economics";

test("web profitability constants match the scanner config", () => {
  const config = JSON.parse(readFileSync(new URL("../../config.json", import.meta.url), "utf8"));
  for (const [key, value] of Object.entries(PROFITABILITY)) assert.equal(config.profitability[key], value, key);
  assert.deepEqual(config.profitability.price_tiers, PRICE_TIERS);
});

test("profit after negotiation, fee and fixed costs equals the scanner formula", () => {
  // Scanner: 295 * 0.95 = 280.25; *(1-0.04)*(1-0.02) - 10 - 150 = 103.66
  const result = resaleEconomics(150, 295);
  assert.equal(result.expectedResale, 280.25);
  assert.equal(result.profit, 103.66);
  assert.equal(Math.round(result.roi * 100), 69);
});

test("cheap items need fewer euros and a higher return", () => {
  assert.deepEqual(profitFloors(30), { minProfit: 12, minRoi: 0.4 });
  assert.deepEqual(profitFloors(900), { minProfit: 50, minRoi: 0.2 });
});
