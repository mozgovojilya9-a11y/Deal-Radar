import { test } from "node:test";
import assert from "node:assert/strict";
import { bccPartnerDomain, computeValuation, NEW_PRICE_CAP, parseBcc, type MarketOffer, type SegmentStats } from "../lib/market-research";

const offer = (price: number, segment: MarketOffer["segment"], domain: string, official = false) => ({
  id: 0, title: "Steam Deck OLED 512GB", price, url: "https://" + domain + "/p/" + price, domain, method: "text", official,
  availability: "in_stock", segment, match: "exact", matchReason: "",
}) as MarketOffer;
const stats = (offers: MarketOffer[]): SegmentStats => {
  const prices = offers.map((item) => item.price).sort((a, b) => a - b);
  return { count: prices.length, min: prices[0] ?? null, p25: prices[0] ?? null, median: prices.length ? prices[Math.floor((prices.length - 1) / 2)] : null,
    max: prices[prices.length - 1] ?? null, domains: [...new Set(offers.map((item) => item.domain))], official: offers.find((item) => item.official) || null };
};
const valuation = (used: number[], fresh: MarketOffer[]) => {
  const usedOffers = used.map((price, index) => offer(price, "used", index % 2 ? "kleinanzeigen.de" : "subito.it"));
  return computeValuation([...usedOffers, ...fresh], { used: stats(usedOffers), new: stats(fresh), refurbished: stats([]) }, "2026-12-05T00:00:00Z");
};

test("a used value above the new shop price is capped by the new price", () => {
  const result = valuation([560, 580, 600, 600, 620, 640], [offer(569, "new", "coolblue.nl"), offer(579, "new", "bcc.nl")]);
  assert.equal(result.marketValue, Math.round(569 * NEW_PRICE_CAP * 100) / 100);
  assert.ok(result.conservativeValue! <= result.marketValue!);
  assert.match(result.reason, /ограничена/);
});

test("one shop offer is not enough to cap, the brand's own shop is", () => {
  assert.equal(valuation([560, 580, 600, 600, 620, 640], [offer(569, "new", "coolblue.nl")]).marketValue, 600);
  assert.equal(valuation([560, 580, 600, 600, 620, 640], [offer(569, "new", "steampowered.com", true)]).marketValue, Math.round(569 * NEW_PRICE_CAP * 100) / 100);
});

test("a few offers that disagree more than twofold are not one market", () => {
  // DJI Mic Mini 2: one set on its own at €160, two kits with an Osmo Action at €500+.
  const mixed = valuation([160, 500, 520], []);
  assert.equal(mixed.marketValue, null);
  assert.equal(mixed.confidence, "low");
  assert.match(mixed.reason, /разн/);
  assert.equal(valuation([300, 320, 500], []).marketValue, 320);
  // Six or more offers have their own spread check.
  assert.equal(valuation([160, 480, 500, 500, 510, 520], []).marketValue, 500);
});

test("a normal used value below the new price is unchanged", () => {
  assert.equal(valuation([380, 400, 410, 420, 430, 450], [offer(569, "new", "coolblue.nl"), offer(579, "new", "bcc.nl")]).marketValue, 415);
});

test("BCC result cards give the price and the full name from the product link", () => {
  const card = (name: string, price: string, slug: string) => `<span class="seo-link" data-link="x" data-click="search_results"
        data-partner="Shop.nl">
        ${name}
    </span><div><span class="text-lg font-bold text-bcc_blue-900">€${price}</span></div>
    <a href="/product/${slug}" class="seo-link">Bekijk</a>`;
  const rows = parseBcc(card("Valve Steam Deck OLED 512GB - Handheld...", "569,-", "valve-steam-deck-oled-512gb-handheld-console")
    + card("Dyson Airwrap i.d. Multi-styler", "549,00", "dyson-airwrap-id-multi-styler"));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].offer.price, 569);
  assert.equal(rows[0].offer.domain, "shop.nl");
  assert.equal(rows[0].offer.url, "https://www.bcc.nl/product/valve-steam-deck-oled-512gb-handheld-console");
  assert.match(rows[0].title, /handheld console/);
  assert.equal(rows[1].offer.price, 549);
});

test("BCC partner names become the shop's own domain", () => {
  assert.equal(bccPartnerDomain("Bol.com"), "bol.com");
  assert.equal(bccPartnerDomain("MediaMarkt"), "mediamarkt.nl");
  assert.equal(bccPartnerDomain("Amazon.nl"), "amazon.nl");
  assert.equal(bccPartnerDomain("Dectdirect.nl"), "dectdirect.nl");
  assert.equal(bccPartnerDomain(""), "bcc.nl");
});
