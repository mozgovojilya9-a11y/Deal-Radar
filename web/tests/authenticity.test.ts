import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET } from "../app/api/deals/route";
import { authChecklist, needsAuthCheck, type Authenticity } from "../lib/authenticity";

const now = new Date().toISOString();
const held: Authenticity = {
  verdict: "check", risk_level: "high", score: 40, price_ratio: 0.49, seller: null, ai: null,
  reasons: ["Цена — 49% от рынка. В этой категории много подделок: дешевле 65% рынка обычно продают паль"],
};
const deal = (id: string, extra: Record<string, unknown> = {}) => ({
  listing_id: id, title: "Dyson Airwrap " + id, description: "", price: 250, market_price: 515, market_value: 515, discount: 0.51,
  category_key: "dyson", category_label: "Dyson", listing_url: "https://www.marktplaats.nl/v/" + id, detected_at: now, posted_at: now,
  active: true, status: "good", estimated_profit: 150, profit_roi: 0.6, latitude: 52.37, longitude: 4.9, model_group: "airwrap", ...extra,
});
const feed = { valuationVersion: 2, updatedAt: now, scannedAt: now, deals: [
  deal("real", { authenticity: { ...held, verdict: "ok", reasons: [] } }),
  deal("maybe-fake", { status: "candidate", authenticity: held }),
  deal("no-profit", { status: "candidate", estimated_profit: null }),
] };
globalThis.fetch = (async () => new Response(JSON.stringify(feed), { status: 200 })) as typeof fetch;

test("a possible fake is listed for an authenticity check, a priced candidate without profit is not", async () => {
  const body = await (await GET(new NextRequest("http://localhost/api/deals"))).json();
  const ids = body.deals.map((d: { listing_id: string }) => d.listing_id);
  assert.ok(ids.includes("real"));
  assert.ok(ids.includes("maybe-fake"));
  assert.ok(!ids.includes("no-profit"));
  const fake = body.deals.find((d: { listing_id: string }) => d.listing_id === "maybe-fake");
  assert.equal(fake.authenticity.verdict, "check"); // the card keeps the reasons
});

test("only a candidate with verdict check is held", () => {
  assert.equal(needsAuthCheck({ status: "candidate", authenticity: held }), true);
  assert.equal(needsAuthCheck({ status: "good", authenticity: { ...held, verdict: "ok" } }), false);
  assert.equal(needsAuthCheck({ status: "candidate", authenticity: null }), false);
});

test("checklists for often-faked products, none for ordinary electronics", () => {
  const airpods = authChecklist({ category_key: "headphones-sony", title: "Apple AirPods Pro 2", authenticity: null });
  assert.ok(airpods.some((line) => line.includes("checkcoverage.apple.com")));
  assert.ok(authChecklist({ category_key: "dyson", title: "Dyson Airwrap", authenticity: null }).some((line) => line.includes("Серийный номер")));
  assert.ok(authChecklist({ category_key: "apple-watch", title: "Apple Watch Series 9", authenticity: null }).length > 2);
  assert.deepEqual(authChecklist({ category_key: "steam-deck", title: "Steam Deck OLED", authenticity: null }), []);
  // A low-risk listing held for its price still gets the general advice.
  assert.ok(authChecklist({ category_key: "steam-deck", title: "Steam Deck OLED", authenticity: { ...held, risk_level: "low" } }).length > 0);
});
