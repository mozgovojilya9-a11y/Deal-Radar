import { test } from "node:test";
import assert from "node:assert/strict";
import { pricePosition, profitAt, profitSteps } from "../lib/detail";

test("profit steps reproduce the scanner's profit for a real feed deal", () => {
  // Canon EOS R50: asking €300, expected resale €522.50; scanner profit with a 2% selling fee €181.57.
  const steps = profitSteps(300, 522.5);
  assert.deepEqual(steps.rows.map((row) => [row.key, row.amount]), [
    ["resale", 522.5], ["negotiation", -20.9], ["fees", -10.03], ["fixed", -10], ["asking", -300],
  ]);
  assert.equal(steps.netSale, 481.57);
  assert.equal(steps.profit, 181.57);
  assert.equal(steps.roi, 0.6052);
});

test("profit at another purchase price uses the same net sale", () => {
  assert.deepEqual(profitAt(270, 522.5), { profit: 211.57, roi: 0.7836 });
  assert.deepEqual(profitAt(481.57, 522.5), { profit: 0, roi: 0 });
  assert.equal(profitAt(500, 522.5).profit, -18.43);
  assert.equal(profitAt(0, 522.5).roi, null);
});

test("price position among used offers", () => {
  const offers = [550, 550, 550, 630, 730, 800, 900].map((price) => ({ price, condition: "used" }));
  const position = pricePosition(300, [...offers, { price: 917, condition: "new" }, { price: null, condition: "used" }]);
  assert.ok(position);
  assert.equal(position.count, 7);
  assert.equal(position.min, 550);
  assert.equal(position.max, 900);
  assert.equal(position.median, 630);
  assert.equal(position.cheaperThan, 7);
  // The listing is below the whole range: the axis starts at its price.
  assert.equal(position.axisMin, 300);
  assert.equal(position.at(300), 0);
  assert.equal(position.at(900), 1);
});

test("price inside the range is placed proportionally", () => {
  const position = pricePosition(600, [500, 600, 700, 800].map((price) => ({ price, condition: "used" })));
  assert.ok(position);
  assert.equal(position.cheaperThan, 2);
  assert.equal(position.at(600), 1 / 3);
});

test("too few used offers give no position", () => {
  assert.equal(pricePosition(100, [{ price: 200, condition: "used" }, { price: 210, condition: "used" }, { price: 900, condition: "new" }]), null);
});
