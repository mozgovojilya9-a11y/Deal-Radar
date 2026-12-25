import { test } from "node:test";
import assert from "node:assert/strict";
import { cardSignals, marketValueOf, modelName } from "../lib/card";
import type { Deal } from "../lib/deals";

const deal = (extra: Partial<Deal>) => ({ listing_id: "a", title: "x", price: 100, status: "good", ...extra }) as Deal;

test("warnings are never cut off by good news", () => {
  const signals = cardSignals(deal({ profit_low: -5, warning_flags: ["krasje"], best_bid: 80, market_confidence: "high",
    demand: { listed: 30, reserved: 12, share: 0.4, days: 3, level: "high" } }), 3);
  assert.deepEqual(signals.map((signal) => signal.key), ["thin", "flags", "demand"]);
});

test("older feeds without demand and worst case still give a card", () => {
  assert.deepEqual(cardSignals(deal({})), []);
});

test("an unproven market price is not shown as the market value", () => {
  assert.equal(marketValueOf(deal({ market_price: 200, price_reference_type: "marktplaats" })), null);
  assert.equal(marketValueOf(deal({ market_price: 200, price_reference_type: "market_blend" })), 200);
});

test("model names keep the brand's spelling", () => {
  assert.equal(modelName("ipad 9e generatie"), "iPad 9e generatie");
  assert.equal(modelName("samsung galaxy s24"), "Samsung Galaxy S24");
  assert.equal(modelName("sonos era 100"), "Sonos era 100");
});
