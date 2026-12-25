"""Market value from the new price, Marktplaats listings in the same condition and used prices abroad;
the Marktplaats search (30 per page, newest and cheapest passes, accessory categories). No network."""
import importlib
import io
import json
import os
import sqlite3
import sys
import unittest
import urllib.parse
from datetime import datetime, timezone
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


class _Bot:
    """Imports the scanner on first use: test_bot must import it first, with its temporary DB and feed paths."""
    def __getattr__(self, name):
        return getattr(importlib.import_module("bot"), name)


bot = _Bot()
Q = {"key": "iphone-16", "label": "iPhone 16", "new_resale_factor": 0.62}
CFG = {"profitability": {"new_resale_factor": 0.62}}
FACTORS = {"new": 1.12, "like_new": 1.03, "used": 0.9, "refurbished": 0.98}
NO_EU = {"value": None}
NO_NEW = {"price": None}


def comps(*rows):
    return [{"price": price, "bucket": bucket, "condition": bucket, "url": f"https://www.marktplaats.nl/v/x/m{i}", "title": "iPhone 16", "city": "Utrecht"}
            for i, (price, bucket) in enumerate(rows)]


class ConditionTest(unittest.TestCase):
    def test_marktplaats_conditions(self):
        self.assertEqual(bot.condition_bucket("Nieuw"), "new")
        self.assertEqual(bot.condition_bucket("Zo goed als nieuw"), "like_new")
        self.assertEqual(bot.condition_bucket("Gebruikt"), "used")
        self.assertEqual(bot.condition_bucket("Refurbished"), "refurbished")
        self.assertEqual(bot.condition_bucket("Niet werkend"), "broken")
        self.assertIsNone(bot.condition_bucket(None))


class EstimateTest(unittest.TestCase):
    def estimate(self, bucket, rows, eu=NO_EU, new=NO_NEW, price=300):
        return bot.market_estimate(Q, price, bucket, comps(*rows), eu, new, FACTORS, CFG)

    def test_same_condition_listings_set_the_value(self):
        rows = [(500, "like_new")] * 3 + [(520, "like_new")] * 3 + [(380, "used")] * 6
        result = self.estimate("like_new", rows)
        self.assertEqual(result["method"], "nl")
        self.assertEqual(result["nl"]["basis"], "same")
        self.assertEqual(result["value"], 510)
        self.assertEqual(result["nl"]["count"], 6)
        self.assertEqual(result["nl"]["cheaper_than"], 1.0)  # €300 is below every like-new listing

    def test_few_same_condition_listings_use_all_with_the_condition_factor(self):
        rows = [(400, "used")] * 4 + [(420, "like_new")] * 3
        result = self.estimate("new", rows)
        self.assertEqual(result["nl"]["basis"], "all")
        self.assertAlmostEqual(result["value"], 400 * 1.12, places=1)

    def test_agreeing_markets_are_combined_and_confident(self):
        rows = [(500, "like_new")] * 8
        result = self.estimate("like_new", rows, eu={"value": 470, "count": 8, "domains": 3, "confidence": "high"})
        self.assertEqual(result["method"], "nl+eu")
        self.assertTrue(result["agree"])
        self.assertTrue(470 * 1.03 < result["value"] < 500)
        self.assertEqual(result["confidence"], "high")

    def test_disagreeing_markets_count_the_lower_one(self):
        rows = [(700, "like_new")] * 8
        result = self.estimate("like_new", rows, eu={"value": 400, "count": 8, "domains": 3, "confidence": "high"})
        self.assertFalse(result["agree"])
        self.assertAlmostEqual(result["value"], 400 * 1.03, places=1)
        self.assertEqual(result["confidence"], "medium")

    def test_used_value_never_exceeds_the_new_price(self):
        rows = [(600, "used")] * 8
        result = self.estimate("used", rows, new={"price": 569, "sources": 3})
        self.assertTrue(result["capped"])
        self.assertAlmostEqual(result["value"], 569 * 0.78, places=1)

    def test_only_a_new_price_gives_a_retail_estimate_per_condition(self):
        used = self.estimate("used", [], new={"price": 500, "sources": 2})
        like_new = self.estimate("like_new", [], new={"price": 500, "sources": 2})
        self.assertEqual(used["method"], "new")
        self.assertEqual(used["confidence"], "retail")
        self.assertAlmostEqual(used["value"], 500 * 0.62, places=1)
        self.assertGreater(like_new["value"], used["value"])

    def test_many_consistent_marktplaats_listings_with_a_new_price_are_high_confidence(self):
        rows = [(480 + i * 4, "like_new") for i in range(12)]
        alone = self.estimate("like_new", rows)
        anchored = self.estimate("like_new", rows, new={"price": 700, "sources": 2})
        self.assertEqual(alone["confidence"], "medium")
        self.assertEqual(anchored["confidence"], "high")

    def test_examples_are_the_closest_to_the_typical_price(self):
        rows = [(300, "like_new"), (480, "like_new"), (500, "like_new"), (510, "like_new"), (520, "like_new"), (900, "like_new")]
        result = self.estimate("like_new", rows)
        self.assertEqual([example["price"] for example in result["nl"]["examples"]][:2], [500, 510])

    def test_typos_and_lots_do_not_move_the_value(self):
        rows = [(500, "used")] * 6 + [(5, "used"), (5000, "used")]
        self.assertEqual(self.estimate("used", rows)["value"], 500)

    def test_nothing_known_gives_no_value(self):
        result = self.estimate("used", [(500, "used")] * 2)
        self.assertIsNone(result["value"])
        self.assertEqual(result["confidence"], "none")

    def test_reason_names_every_anchor(self):
        rows = [(500, "like_new")] * 6
        result = self.estimate("like_new", rows, eu={"value": 480, "count": 7, "domains": 2, "confidence": "high"}, new={"price": 699, "sources": 3})
        reason = bot.market_reason(result)
        self.assertIn("«как новый» на Marktplaats обычно €500 (6 объявл.)", reason)
        self.assertIn("б/у в Европе €480 (7)", reason)
        self.assertIn("новый в магазинах €699", reason)


class ComparablesTest(unittest.TestCase):
    def test_plain_units_count_bundles_and_broken_ones_do_not(self):
        db = sqlite3.connect(":memory:")
        db.execute("CREATE TABLE listings(id TEXT, qkey TEXT, grp TEXT, title TEXT, price REAL, item_condition TEXT, price_type TEXT, "
                   "reserved INTEGER, last_seen INTEGER, url TEXT, city TEXT, biased INTEGER DEFAULT 0)")
        rows = [
            ("a", "PlayStation 5 Digital Edition", 700, "Zo goed als nieuw", "FIXED", 0),
            ("b", "PS5 Digital - bieden", 650, "Zo goed als nieuw", "MIN_BID", 0),          # the seller's minimum counts
            ("c", "PS5 Digital + 2 controllers", 850, "Zo goed als nieuw", "FIXED", 0),     # bundle
            ("d", "PS5 Digital met 2 controllers en 5 games", 900, "Gebruikt", "FIXED", 0),  # bundle
            ("e", "PS5 Digital", 300, "Niet werkend", "FIXED", 0),                           # broken
            ("f", "PS5 Digital", 690, "Zo goed als nieuw", "FIXED", 1),                      # reserved
            ("g", "PS5 Digital", 10, "Gebruikt", "SEE_DESCRIPTION", 0),                      # no real price
        ]
        db.executemany("INSERT INTO listings VALUES(?,?,?,?,?,?,?,?,?,?,?,0)",
                       [(i, "ps5", "digital", title, price, cond, ptype, res, 100, "https://www.marktplaats.nl/v/x/" + i, "Utrecht")
                        for i, title, price, cond, ptype, res in rows])
        comps = bot.nl_comparables(db, "ps5", "digital", "x", 0)
        self.assertEqual(sorted(comp["price"] for comp in comps), [650, 700])
        self.assertEqual({comp["bucket"] for comp in comps}, {"like_new"})
        self.assertEqual(bot.nl_comparables(db, "ps5", "all", "x", 0), [])  # no model groups: never compared


class LearnFactorsTest(unittest.TestCase):
    def test_factors_are_learned_from_enough_models(self):
        db = sqlite3.connect(":memory:")
        db.execute("CREATE TABLE listings(id TEXT, qkey TEXT, grp TEXT, price REAL, item_condition TEXT, price_type TEXT, reserved INTEGER, last_seen INTEGER, biased INTEGER DEFAULT 0)")
        rows = []
        for model in range(6):
            for i in range(5):
                rows.append((f"{model}n{i}", "q", f"g{model}", 120, "Nieuw", "FIXED", 0, 100))
                rows.append((f"{model}u{i}", "q", f"g{model}", 80, "Gebruikt", "FIXED", 0, 100))
        db.executemany("INSERT INTO listings VALUES(?,?,?,?,?,?,?,?,0)", rows)
        factors = bot.learn_condition_factors(db, 0)
        self.assertGreater(factors["new"], 1.1)
        self.assertLess(factors["used"], 0.9)
        self.assertEqual(factors["like_new"], bot.DEFAULT_CONDITION_FACTORS["like_new"])  # too few like-new listings


def page(count, start=0, category=1953, label="Mobiele telefoons | Apple iPhone", dominant=True, parent=820):
    listings = [{"itemId": f"m{start + i}", "title": f"iPhone 16 128GB {start + i}", "categoryId": category,
                 "priceInfo": {"priceCents": 50000, "priceType": "FIXED"}, "date": "Vandaag", "location": {}}
                for i in range(count)]
    facets = [{"key": "RelevantCategories", "categories": [
        {"id": parent, "label": "Telecommunicatie", "parentId": None},
        {"id": category, "label": label, "parentId": parent, "dominant": dominant},
        {"id": 829, "label": "Mobiele telefoons | Hoesjes en Frontjes | Apple iPhone", "parentId": parent}]}]
    return {"listings": listings, "facets": facets}


class SearchTest(unittest.TestCase):
    def run_search(self, responses, q=None, pages=3):
        calls = []

        def fake_urlopen(request, timeout=0):
            calls.append(dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(request.full_url).query)))
            return io.BytesIO(json.dumps(responses.pop(0) if responses else {"listings": []}).encode())

        bot.MARKTPLAATS_BLOCKED.clear()
        with mock.patch.object(bot.urllib.request, "urlopen", fake_urlopen), mock.patch.object(bot.MARKTPLAATS_LIMITER, "wait", lambda: None):
            rows = bot.fetch_query({"nationwide_search": True, "search": {"cheapest_pages": 1}}, q or {"key": "iphone-16", "query": "iphone 16", "min_price": 350}, pages)
        return rows, calls

    def test_pages_of_30_are_followed_and_both_passes_run(self):
        # newest page, cheapest page, then the older newest pages while they are younger than the last run
        rows, calls = self.run_search([page(30), page(30, 100), page(30, 30), page(10, 60)])
        self.assertEqual(len(rows), 100)
        self.assertEqual([call["sortBy"] for call in calls], ["SORT_INDEX", "PRICE", "SORT_INDEX", "SORT_INDEX"])
        self.assertEqual([int(call["offset"]) for call in calls], [0, 0, 30, 60])

    def test_minimum_price_and_main_category_are_sent(self):
        _rows, calls = self.run_search([page(30), page(5, 30), page(5, 40)])
        self.assertEqual(calls[0]["attributeRanges[]"], "PriceCents:35000:null")
        self.assertNotIn("l1CategoryId", calls[0])
        self.assertEqual(calls[1]["l1CategoryId"], "820")  # learned from the first page
        self.assertNotIn("postcode", calls[0])  # the whole country

    def test_older_listings_stop_the_newest_pass(self):
        old = page(30, 30)
        for listing in old["listings"]:
            listing["date"] = "3 nov 26"  # Marktplaats' own format
        _rows, calls = self.run_search([page(30), page(30, 200), old, page(30, 60)], pages=5)
        self.assertEqual([call["sortBy"] for call in calls], ["SORT_INDEX", "PRICE", "SORT_INDEX"])

    def test_listings_carry_their_category_and_accessories_are_rejected(self):
        responses = [page(3), page(2, 10, category=829, label="Mobiele telefoons | Hoesjes en Frontjes | Apple iPhone", dominant=False)]
        rows, _calls = self.run_search(responses)
        parsed = [bot.parse_listing(row) for row in rows]
        q = {"key": "iphone-16", "query": "iphone 16", "include_any": ["iphone 16"], "min_price": 350}
        cfg = {"nationwide_search": True}
        self.assertEqual([bot.primary_rejection(q, item, cfg) for item in parsed], [None, None, None, "accessory", "accessory"])

    def test_extra_wordings_get_one_newest_page_and_at_most_three(self):
        q = {"key": "rayban", "query": "ray-ban meta", "min_price": 40,
             "search_variants": ["ray-ban meta", "RW4012", "meta wayfarer", "wayfarer gen 2", "rayban meta", "ray ban meta"]}
        responses = [page(30, i * 100) for i in range(20)]
        _rows, calls = self.run_search(responses, q=q, pages=1)
        self.assertEqual([call["query"] for call in calls], ["ray-ban meta", "ray-ban meta", "RW4012", "meta wayfarer", "wayfarer gen 2"])
        self.assertEqual([call["sortBy"] for call in calls], ["SORT_INDEX", "PRICE", "SORT_INDEX", "SORT_INDEX", "SORT_INDEX"])

    def test_a_refusal_stops_the_search_and_keeps_what_arrived(self):
        refused = bot.urllib.error.HTTPError("https://www.marktplaats.nl/lrp/api/search", 403, "Forbidden", {}, None)
        answers = [page(30), refused]
        calls = []

        def fake_urlopen(request, timeout=0):
            calls.append(request.full_url)
            answer = answers.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return io.BytesIO(json.dumps(answer).encode())

        bot.MARKTPLAATS_BLOCKED.clear()
        bot.MARKTPLAATS_REFUSAL["waited"] = True  # the one pause of this run was already used
        with mock.patch.object(bot.urllib.request, "urlopen", fake_urlopen), mock.patch.object(bot.MARKTPLAATS_LIMITER, "wait", lambda: None):
            rows = bot.fetch_query({"nationwide_search": True}, {"key": "iphone-16", "query": "iphone 16", "min_price": 350}, 3)
            self.assertEqual(len(rows), 30)
            self.assertTrue(bot.MARKTPLAATS_BLOCKED.is_set())
            # The next category makes no request at all while Marktplaats refuses.
            with self.assertRaises(bot.MarktplaatsRefused):
                bot.fetch_query({"nationwide_search": True}, {"key": "ps5", "query": "playstation 5", "min_price": 150}, 3)
        self.assertEqual(len(calls), 2)
        bot.MARKTPLAATS_BLOCKED.clear()

    def test_the_allowance_keeps_the_newest_and_cheapest_pages(self):
        q = {"key": "rayban", "query": "ray-ban meta", "min_price": 40, "search_variants": ["ray-ban meta", "RW4012", "meta wayfarer"]}
        calls = []

        def fake_urlopen(request, timeout=0):
            calls.append(dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(request.full_url).query)))
            return io.BytesIO(json.dumps(page(30, len(calls) * 100)).encode())

        bot.MARKTPLAATS_BLOCKED.clear()
        with mock.patch.object(bot.urllib.request, "urlopen", fake_urlopen), mock.patch.object(bot.MARKTPLAATS_LIMITER, "wait", lambda: None):
            bot.fetch_query({"nationwide_search": True, "_request_allowance": {"rayban": 2}}, q, 5)
        self.assertEqual([(call["query"], call["sortBy"]) for call in calls], [("ray-ban meta", "SORT_INDEX"), ("ray-ban meta", "PRICE")])

    def test_the_per_minute_limit_waits_a_minute_once(self):
        limit = bot.urllib.error.HTTPError("https://www.marktplaats.nl/lrp/api/search", 403, "Forbidden", {}, None)
        answers = [page(30), limit, page(10, 50)]
        pauses = []

        def fake_urlopen(request, timeout=0):
            answer = answers.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return io.BytesIO(json.dumps(answer).encode())

        bot.MARKTPLAATS_BLOCKED.clear()
        bot.MARKTPLAATS_REFUSAL["waited"] = False
        with mock.patch.object(bot.urllib.request, "urlopen", fake_urlopen), mock.patch.object(bot.MARKTPLAATS_LIMITER, "wait", lambda: None), \
                mock.patch.object(bot.time, "sleep", pauses.append):
            rows = bot.fetch_query({"nationwide_search": True}, {"key": "iphone-16", "query": "iphone 16", "min_price": 350}, 1)
        self.assertEqual(len(rows), 40)
        self.assertEqual(pauses, [60.0])
        self.assertFalse(bot.MARKTPLAATS_BLOCKED.is_set())

    def test_too_many_requests_waits_once_and_continues(self):
        slow_down = bot.urllib.error.HTTPError("https://www.marktplaats.nl/lrp/api/search", 429, "Too Many Requests", {"Retry-After": "5"}, None)
        answers = [slow_down, page(10)]
        pauses = []

        def fake_urlopen(request, timeout=0):
            answer = answers.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return io.BytesIO(json.dumps(answer).encode())

        bot.MARKTPLAATS_BLOCKED.clear()
        bot.MARKTPLAATS_REFUSAL["waited"] = False
        with mock.patch.object(bot.urllib.request, "urlopen", fake_urlopen), mock.patch.object(bot.MARKTPLAATS_LIMITER, "wait", lambda: None), \
                mock.patch.object(bot.time, "sleep", pauses.append):
            rows = bot.fetch_query({"nationwide_search": True, "search": {"cheapest_pages": 0}}, {"key": "iphone-16", "query": "iphone 16"}, 1)
        self.assertEqual(len(rows), 10)
        self.assertEqual(pauses, [5.0])
        self.assertFalse(bot.MARKTPLAATS_BLOCKED.is_set())

    def test_rentals_are_not_for_sale_and_auctions_are_bids(self):
        q = {"key": "speaker-jbl", "query": "jbl", "include_any": ["jbl", "tissot"], "min_price": 40}
        rental = bot.parse_listing({"itemId": "r1", "title": "Te huur JBL Partybox 1000", "priceInfo": {"priceCents": 10000, "priceType": "FIXED"}})
        self.assertEqual(bot.primary_rejection(q, rental, {"nationwide_search": True}), "title")
        for title in ("Tissot - PRS 516 - Zonder minimumprijs", "Veiling - JBL Charge 5", "Diesel Chronograph - Zonder Minimumprijs"):
            auction = bot.parse_listing({"itemId": "a1", "title": title, "priceInfo": {"priceCents": 8000, "priceType": "FIXED"}})
            self.assertEqual(auction["ptype"], "AUCTION", title)
            self.assertEqual(bot.primary_rejection(q, auction, {"nationwide_search": True}), "price_type")
        plain = bot.parse_listing({"itemId": "p1", "title": "JBL Charge 5 zo goed als nieuw", "priceInfo": {"priceCents": 8000, "priceType": "FIXED"}})
        self.assertEqual(plain["ptype"], "FIXED")

    def test_wanted_ads_are_not_offers(self):
        q = {"key": "ps5", "query": "playstation 5", "include_any": ["playstation 5"], "min_price": 100}
        item = bot.parse_listing({"itemId": "w1", "title": "GEZOCHT Sony PlayStation 5 Digital", "priceInfo": {"priceCents": 25000, "priceType": "FIXED"}})
        self.assertEqual(bot.primary_rejection(q, item, {"nationwide_search": True}), "title")


if __name__ == "__main__":
    unittest.main()
