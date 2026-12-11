"""Discovery: whole Marktplaats sections browsed newest first from €50; listings of a configured category go there,
any other listing is valued against listings of its own model, and only models that sell often get a value.
No network: the search API is replaced by fake pages."""
import importlib
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


class _Bot:
    """Imports the scanner on first use: test_bot must import it first, with its temporary DB and feed paths."""
    def __getattr__(self, name):
        return getattr(importlib.import_module("bot"), name)


bot = _Bot()


def scanner():
    """The scanner module itself: mock.patch must replace its attributes, not the proxy's."""
    return importlib.import_module("bot")


def no_network():
    return mock.patch("urllib.request.urlopen", side_effect=AssertionError("network call"))

DISCOVERY = {
    "enabled": True, "max_requests": 8, "lookups_per_run": 2, "seed_pages": 2, "max_pages_per_section": 3,
    "lookup_days": 4, "external_per_run": 2,
    "defaults": {"min_price": 50, "min_profit_eur": 20, "min_roi": 0.25, "min_deal_profit": 20, "threshold": 0.25,
                 "min_liquidity": 8, "max_price_spread": 0.45, "counterfeit_risk": "medium",
                 "exclude_regex": ["\\bair\\s?pods?\\b(?!\\s*max)", "\\bapple\\s+watch\\b", "\\bdyson\\b"]},
    "categories": {
        "mp-phones": {"label": "Телефоны других моделей", "capacity_matters": True},
        "mp-audio": {"label": "Наушники, колонки и проекторы"},
        "mp-consoles": {"label": "Консоли и VR"},
        "mp-pc-parts": {"label": "Видеокарты и процессоры", "kind": "pc_parts"},
        "mp-lego": {"label": "LEGO", "kind": "lego"},
    },
    "sections": [
        {"key": "telecom", "l1": 820, "map": {"841": "mp-phones", "1953": "mp-phones", "1956": "mp-audio"}},
        {"key": "lego", "l1": 565, "query": "lego", "start_page": 0, "map": {"611": "mp-lego"}},
    ],
}
PS5 = {"key": "ps5", "label": "PlayStation 5", "query": "playstation 5", "include_any": ["ps5", "playstation 5"],
       "require_regex": "\\b(?:ps5|playstation\\s*5)\\b", "group_regex": "\\b(?:slim|pro|digital|disc)\\b", "min_price": 150}
HEADPHONES_SONY = {"key": "headphones-sony", "label": "Наушники Sony", "query": "sony koptelefoon", "include_any": ["sony"],
                   "group_regex": "\\b(?:wh-?1000xm[456])\\b", "group_type": "model_required", "min_price": 35}


def cfg(**extra):
    return {"postcode": "7671", "distance_km": 100, "nationwide_search": True, "market_days": 21, "max_age_hours": 720,
            "min_samples": 8, "authenticity": {"enabled": False}, "queries": [PS5, HEADPHONES_SONY],
            "discovery": json.loads(json.dumps(DISCOVERY)), **extra}


def queries():
    return {q["key"]: q for q in bot.discovery_queries(cfg())}


def key(category, title):
    identity = bot.discovery_identity(queries()[category], title)
    return identity["key"] if identity else None


def raw(item_id, title, price, category_id=841, condition="Gebruikt", paid=False, description="nette staat"):
    return {"itemId": item_id, "title": title, "description": description, "categoryId": category_id,
            "priceInfo": {"priceCents": int(price * 100), "priceType": "FIXED"},
            "priorityProduct": "DAGTOPPER" if paid else "NONE",
            "location": {"cityName": "Utrecht", "latitude": 52.09, "longitude": 5.12},
            "attributes": [{"key": "condition", "value": condition}], "vipUrl": f"/v/telefoons/{item_id}",
            "date": datetime.now(timezone.utc).isoformat(), "sellerInformation": {"sellerId": "s-" + item_id}}


class ModelKeyTest(unittest.TestCase):
    def test_colour_condition_and_seller_words_are_not_the_model(self):
        self.assertEqual(key("mp-phones", "Samsung Galaxy A55 5G 128GB Paars - Zo goed als nieuw"), "samsung-a55-128gb")
        self.assertEqual(key("mp-phones", "Samsung A55 128 GB zwart"), "samsung-a55-128gb")
        self.assertEqual(key("mp-phones", "iPhone 11 64GB - Zwart - batterij 89%"), "apple-iphone11-64gb")
        self.assertEqual(key("mp-phones", "Apple iPhone 16 Pro 128GB Desert Titanium – Zeer goede staat"), "apple-iphone16-pro-128gb")

    def test_storage_and_edition_separate_models(self):
        self.assertNotEqual(key("mp-phones", "Google Pixel 8 Pro 128GB"), key("mp-phones", "Google Pixel 8 Pro 256GB"))
        self.assertNotEqual(key("mp-phones", "Google Pixel 8 128GB"), key("mp-phones", "Google Pixel 8 Pro 128GB"))
        self.assertNotEqual(key("mp-phones", "Samsung Galaxy S24 FE"), key("mp-phones", "Samsung Galaxy S24"))
        self.assertEqual(key("mp-phones", "Samsung Galaxy S24+ 256GB"), "samsung-plus-s24-256gb")

    def test_model_codes_and_generations_are_written_one_way(self):
        self.assertEqual(key("mp-audio", "Sony WH-1000XM4 Noise Cancelling koptelefoon"), key("mp-audio", "Sony WH1000XM4"))
        self.assertEqual(key("mp-audio", "Fujifilm X-T30 II body"), key("mp-audio", "Fujifilm XT30 Mark II"))
        self.assertNotEqual(key("mp-audio", "Fujifilm X-T30 II"), key("mp-audio", "Fujifilm X-T30"))
        self.assertEqual(key("mp-audio", "Bose QuietComfort 45 koptelefoon"), "bose-quietcomfort45")

    def test_named_models_without_a_number(self):
        self.assertEqual(key("mp-consoles", "Nintendo Switch OLED wit + 3 games"), "nintendo-oled-switch")
        self.assertEqual(key("mp-consoles", "Nintendo Switch Lite turquoise"), "nintendo-lite-switch")
        self.assertNotEqual(key("mp-consoles", "Xbox Series X"), key("mp-consoles", "Xbox Series S"))
        self.assertEqual(key("mp-consoles", "ASUS ROG Ally X"), "asus-ally-x")

    def test_graphics_cards_and_processors_are_keyed_by_chip(self):
        self.assertEqual(key("mp-pc-parts", "MSI GeForce RTX 3080 Gaming X Trio 10GB"), "gpu-rtx3080-10gb")
        self.assertEqual(key("mp-pc-parts", "ASUS TUF RTX 3080 10 GB"), "gpu-rtx3080-10gb")
        self.assertNotEqual(key("mp-pc-parts", "RTX 3080 Ti"), key("mp-pc-parts", "RTX 3080"))
        self.assertEqual(key("mp-pc-parts", "AMD Ryzen 7 7800X3D"), "cpu-ryzen7-7800x3d")

    def test_prices_and_spacing_in_a_title_are_not_the_model(self):
        self.assertEqual(key("mp-phones", "Samsung Galaxy A55 €150 128GB"), "samsung-a55-128gb")
        self.assertEqual(key("mp-phones", "Samsung Galaxy A55  128GB  zwart"), "samsung-a55-128gb")
        self.assertEqual(key("mp-lego", "LEGO €1200 nieuw"), None)

    def test_title_without_a_model_has_no_key(self):
        self.assertIsNone(key("mp-audio", "Bose koptelefoon"))
        self.assertIsNone(key("mp-phones", "Mooie telefoon te koop"))
        self.assertIsNone(key("mp-phones", "Iphone SE"))  # which generation is unknown

    def test_lego_set_number(self):
        self.assertEqual(key("mp-lego", "Lego Harry Potter Kasteel van Zweinstein 71043"), "lego-71043")
        self.assertEqual(key("mp-lego", "LEGO Technic Porsche 911 GT3 RS (42056)—Nieuw in doos"), "lego-42056")
        self.assertEqual(key("mp-lego", "LEGO 75192 Millennium Falcon 7541 stukjes"), "lego-75192")
        self.assertEqual(key("mp-lego", "Lego 4195 Pirates Queen Anne's Revenge"), "lego-4195")
        self.assertIsNone(key("mp-lego", "LEGO Star Wars 75308 R2-D2 en 40451 Tatooine Homestead"))
        self.assertIsNone(key("mp-lego", "lego Liebherr 9800"))  # the machine's name, not a set number

    def test_lookup_phrase_is_what_sellers_write(self):
        identity = bot.discovery_identity(queries()["mp-phones"], "Samsung Galaxy A55 5G 128GB")
        self.assertEqual(identity["phrase"], "samsung a55")
        self.assertEqual(bot.discovery_identity(queries()["mp-phones"], "Apple iPhone 11 64GB")["phrase"], "iphone 11")


class DiscoveryRulesTest(unittest.TestCase):
    def rejection(self, category, title, category_id=None, description="nette staat"):
        item = bot.parse_listing(raw("m100", title, 120, category_id or 841, description=description))
        return bot.primary_rejection(queries()[category], item, cfg())

    def test_lego_fakes_parts_and_lots_are_not_sets(self):
        self.assertIsNotNone(self.rejection("mp-lego", "Lepin 05132 Millennium Falcon"))
        self.assertIsNotNone(self.rejection("mp-lego", "Mould King 19008 Technic kraan"))
        self.assertIsNotNone(self.rejection("mp-lego", "Verlichting set voor Lego 75192"))
        self.assertIsNotNone(self.rejection("mp-lego", "Lego 75192 incompleet"))
        self.assertIsNotNone(self.rejection("mp-lego", "Lego 75192 zonder minifiguren"))
        self.assertIsNotNone(self.rejection("mp-lego", "2 kilo LEGO stenen"))
        self.assertIsNone(self.rejection("mp-lego", "LEGO 75192 Millennium Falcon compleet met instructies en minifiguren"))

    def test_accessories_are_not_the_device(self):
        self.assertEqual(self.rejection("mp-phones", "Hoesje Samsung A55"), "accessory")
        self.assertIsNone(self.rejection("mp-phones", "Samsung A55 met hoesje"))
        self.assertIsNone(self.rejection("mp-phones", "iPhone 11 128GB accu 89%"))
        self.assertIsNone(self.rejection("mp-consoles", "PlayStation VR2 headset"))
        self.assertIsNone(self.rejection("mp-phones", "iPhone 11 in paars hoesje"))
        self.assertEqual(self.rejection("mp-phones", "DJI Mavic 3 accu"), "accessory")
        self.assertEqual(self.rejection("mp-consoles", "Nintendo Switch 2 Joy-Con paar"), "accessory")

    def test_often_faked_products_stay_out(self):
        self.assertIsNotNone(self.rejection("mp-audio", "Airpods pro 2"))
        self.assertIsNotNone(self.rejection("mp-audio", "Apple Watch Series 3"))
        self.assertIsNone(self.rejection("mp-audio", "AirPods Max zilver"))

    def test_marktplaats_category_decides_the_discovery_category(self):
        section = DISCOVERY["sections"][0]
        self.assertEqual(bot.discovery_category_for(section, {"categoryId": 1956}), "mp-audio")
        self.assertEqual(bot.discovery_category_for(section, {"categoryId": 841}), "mp-phones")
        self.assertIsNone(bot.discovery_category_for(section, {"categoryId": 1959}))  # parts and accessories

    def test_configured_category_takes_its_listings_first(self):
        config = cfg()
        ps5 = bot.parse_listing(raw("m1", "PS5 Slim Digital 1TB", 300, 2954))
        self.assertEqual((bot.curated_home(config["queries"], ps5, config) or {}).get("key"), "ps5")
        xm4 = bot.parse_listing(raw("m2", "Sony WH-1000XM4", 150, 37))
        self.assertEqual((bot.curated_home(config["queries"], xm4, config) or {}).get("key"), "headphones-sony")
        # Matches "sony", but the headphones category cannot tell its model: discovery values it.
        camera = bot.parse_listing(raw("m3", "Sony A7 IV body", 1400, 487))
        self.assertIsNone(bot.curated_home(config["queries"], camera, config))
        switch = bot.parse_listing(raw("m4", "Nintendo Switch OLED", 220, 2943))
        self.assertIsNone(bot.curated_home(config["queries"], switch, config))
        # A category that knows the model keeps it even when its own rules reject it: no way around them.
        cheap = bot.parse_listing(raw("m5", "PS5 Slim Digital", 60, 2954))
        self.assertEqual((bot.curated_home(config["queries"], cheap, config) or {}).get("key"), "ps5")


class LiquidityTest(unittest.TestCase):
    def estimate(self, prices, eu_value=None):
        q = queries()["mp-phones"]
        comps = [{"price": price, "bucket": "used", "condition": "Gebruikt", "url": f"https://www.marktplaats.nl/v/{i}",
                  "title": "Samsung A55", "city": "Utrecht"} for i, price in enumerate(prices)]
        eu = {"value": eu_value, "count": 6, "domains": 2, "confidence": "high", "spread": 0.2} if eu_value else None
        return bot.market_estimate(q, 120.0, "used", comps, eu, {"price": None, "sources": 0}, dict(bot.DEFAULT_CONDITION_FACTORS), cfg())

    def test_model_listed_less_than_eight_times_in_three_weeks_is_not_valued(self):
        self.assertIsNone(self.estimate([240, 250, 245, 255, 250, 248, 252])["method"])
        self.assertEqual(self.estimate([240, 250, 245, 255, 250, 248, 252, 246])["method"], "nl")

    def test_prices_abroad_do_not_make_a_rare_model_liquid(self):
        self.assertIsNone(self.estimate([240, 250, 245], eu_value=260)["value"])


class SectionPagingTest(unittest.TestCase):
    def fetch(self, pages_by_offset, marks, **settings):
        config = cfg()
        config["discovery"].update(settings)
        config["discovery"]["sections"] = [DISCOVERY["sections"][0]]
        calls = []

        def fake_page(params):
            calls.append(params)
            return pages_by_offset.get(params["offset"], []), None

        with no_network(), mock.patch.object(scanner(), "_search_page", side_effect=fake_page):
            state = bot.fetch_sections(config, marks)
        return state["telecom"], calls

    def full_page(self, start):
        return [raw(f"m{start - n}", "Samsung Galaxy A55 128GB", 150) for n in range(30)]

    def test_paging_stops_at_the_previous_runs_newest_listing(self):
        state, calls = self.fetch({30: self.full_page(2100), 60: self.full_page(2070), 90: self.full_page(2040)}, {"telecom": 2050})
        self.assertEqual([call["offset"] for call in calls], [30, 60])  # page 0 holds only paid ads
        self.assertEqual(state["newest"], 2100)
        self.assertTrue(state["caught_up"])
        self.assertEqual(calls[0]["l1CategoryId"], 820)
        self.assertEqual(calls[0]["attributeRanges[]"], "PriceCents:5000:null")
        self.assertEqual(calls[0]["sortBy"], "SORT_INDEX")

    def test_old_paid_ads_on_a_page_do_not_end_the_paging(self):
        first = self.full_page(2100)[:26] + [raw(f"m{n}", "Dagtopper", 300, paid=True) for n in (5, 6, 7, 8)]
        state, calls = self.fetch({30: first, 60: self.full_page(2070), 90: self.full_page(2040)}, {"telecom": 2050})
        self.assertEqual(len(calls), 2)
        self.assertEqual(state["newest"], 2100)

    def test_first_run_reads_only_the_seed_pages(self):
        state, calls = self.fetch({30: self.full_page(2100), 60: self.full_page(2070), 90: self.full_page(2040)}, {})
        self.assertEqual(len(calls), 2)
        self.assertFalse(state["caught_up"])
        self.assertEqual(len(state["rows"]), 60)

    def test_lookups_keep_their_share_of_the_requests(self):
        pages = {offset: self.full_page(5000 - offset) for offset in range(30, 400, 30)}
        _state, calls = self.fetch(pages, {"telecom": 1}, max_requests=4, lookups_per_run=2, max_pages_per_section=9)
        self.assertEqual(len(calls), 2)


class DiscoveryRunTest(unittest.TestCase):
    """A whole run: browse a section, route a PS5 to its category, value a liquid phone, leave a rare one out."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.patches = [
            mock.patch.multiple(scanner(), DB_PATH=os.path.join(self.tmp, "state.db"), FEED_PATH=os.path.join(self.tmp, "data", "deals.json")),
            mock.patch.object(scanner().time, "sleep", lambda *_: None),
            mock.patch.object(scanner(), "run_external_research", lambda requests, cfg: []),
            mock.patch.object(scanner(), "revalue_for_listings", lambda *_: {}),
            mock.patch.object(scanner(), "fetch_query", return_value=[]),
            no_network(),
            # No AI review or search plans: the run must not depend on a key in the developer's environment.
            mock.patch.dict(os.environ, {"GEMINI_API_KEY": "", "OLLAMA_HOST": "", "TAVILY_API_KEY": ""}),
        ]
        for patch in self.patches:
            patch.start()
        self.now = int(datetime.now(timezone.utc).timestamp())
        db = bot.open_db()
        # Ten Samsung Galaxy A55 128GB listings at about €250 seen this week: a liquid model.
        for n in range(10):
            db.execute("INSERT INTO listings(id, qkey, grp, title, price, first_seen, last_seen, url, item_condition, price_type) "
                       "VALUES(?,?,?,?,?,?,?,?,?,?)", (f"c{n}", "mp-phones", "samsung-a55-128gb", "Samsung Galaxy A55 128GB",
                                                       245 + n, self.now - 86400, self.now - 3600,
                                                       f"https://www.marktplaats.nl/v/c{n}", "Gebruikt", "FIXED"))
        db.commit()
        db.close()

    def tearDown(self):
        for patch in reversed(self.patches):
            patch.stop()

    def run_scan(self, section_page, lookup_rows):
        config = cfg()
        config["discovery"]["sections"] = [DISCOVERY["sections"][0]]
        searched = []

        def fake_page(params):
            searched.append(params)
            if params.get("query"):
                return lookup_rows.get(params["query"], []), None
            return (section_page if params["offset"] == 30 else []), None

        db = bot.open_db()
        try:
            with mock.patch.object(scanner(), "_search_page", side_effect=fake_page):
                self.assertTrue(bot.run_once(config, db))
            marks = dict(db.execute("SELECT k, v FROM meta WHERE k LIKE 'discovery_mark:%'").fetchall())
        finally:
            db.close()
        return {deal["listing_id"]: deal for deal in bot.load_feed()["deals"]}, searched, marks

    def test_cheap_listing_of_a_liquid_model_is_a_deal(self):
        rare = [raw(f"r{n}", "Samsung Galaxy A56 128GB", 260 + n * 5) for n in range(9)]
        rows = [raw("m5001", "Samsung Galaxy A55 5G 128GB - zo goed als nieuw", 150),
                raw("m5000", "Samsung Galaxy A36 128GB", 90),
                raw("m4999", "PS5 Slim Digital 1TB", 320, 2954),
                raw("m4998", "Samsung Galaxy A56 128GB zwart", 140),
                raw("m4997", "Samsung Galaxy A55 128GB", 80)]
        feed, searched, marks = self.run_scan(rows, {"samsung a56": rare})
        deal = feed["m5001"]
        self.assertEqual(deal["category_key"], "mp-phones")
        self.assertEqual(deal["model_group"], "samsung-a55-128gb")
        self.assertIn(deal["status"], ("good", "strong"))
        self.assertGreaterEqual(deal["estimated_profit"], 20)
        # A model nobody else sells cannot be valued, so it does not wait in the catalogue either.
        self.assertNotIn("m5000", feed)
        # One search for a model seen for the first time brings its current listings: valued in the same run.
        self.assertIn("samsung a56", [call.get("query") for call in searched])
        self.assertIn(feed.get("m4998", {}).get("status"), ("good", "strong"))
        # A third of the model's price is a part, a broken unit or a scam, not a deal.
        self.assertNotIn("m4997", feed)
        self.assertEqual(marks.get("discovery_mark:telecom"), "5001")

    def test_listing_of_a_configured_category_is_evaluated_there(self):
        feed, _searched, _marks = self.run_scan([raw("m4999", "PS5 Slim Digital 1TB", 320, 2954)], {})
        db = sqlite3.connect(os.path.join(self.tmp, "state.db"))
        try:
            row = db.execute("SELECT qkey FROM listings WHERE id='m4999'").fetchone()
        finally:
            db.close()
        self.assertEqual(row[0], "ps5")


if __name__ == "__main__":
    unittest.main()
