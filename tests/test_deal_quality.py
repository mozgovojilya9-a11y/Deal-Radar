"""What reaches the catalogue: the AI reviewer judges a whole model family, saved listings get today's
title rules, and the waiting list keeps only listings that can still be valued. No network."""
import importlib
import io
import json
import os
import sqlite3
import sys
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


class _Bot:
    """Imports the scanner on first use: test_bot must import it first, with its temporary DB and feed paths."""
    def __getattr__(self, name):
        return getattr(importlib.import_module("bot"), name)


bot = _Bot()
IPHONE = {"key": "iphone-16", "label": "iPhone 16", "query": "iphone 16", "include_any": ["iphone 16"],
          "group_regex": "\\b(pro ?max|pro|plus|128 ?gb|256 ?gb)\\b", "search_variants": ["iphone 16 pro"],
          "group_type": "model_required", "min_price": 350}


class AiScopeTest(unittest.TestCase):
    def review_request(self, q):
        sent = {}

        def fake_urlopen(request, timeout=0):
            sent.update(json.loads(request.data))
            body = {"candidates": [{"content": {"parts": [{"text": json.dumps({"items": []})}]}}]}
            return io.BytesIO(json.dumps(body).encode())

        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": "test"}), \
                mock.patch.object(bot.urllib.request, "urlopen", fake_urlopen):
            bot.request_ai_listing_review(q, [{"id": "m1", "title": "iPhone 16 Pro Max 256GB", "description": "", "price": 800}])
        system = sent["systemInstruction"]["parts"][0]["text"]
        target = json.loads(sent["contents"][0]["parts"][0]["text"])["target"]
        return system, target

    def test_the_reviewer_is_told_every_model_the_category_covers(self):
        system, target = self.review_request(IPHONE)
        self.assertEqual(target["models"], IPHONE["group_regex"])
        self.assertEqual(target["search_variants"], ["iphone 16 pro"])
        # A family category: "iPhone 16 Pro Max is not the base iPhone 16" must not happen again.
        self.assertIn("16 Pro Max", system)
        self.assertNotIn("Enforce the requested generation, model, edition, capacity and size", system)

    def test_storage_or_model_differences_inside_the_family_stay_comparable(self):
        system, _target = self.review_request(IPHONE)
        self.assertRegex(system, r"comparable=false.*bundle")
        self.assertRegex(system, r"groups prices by model")


class AiCacheTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.executescript("""
            CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT);
            CREATE TABLE ai_reviews(id TEXT, qkey TEXT, fingerprint TEXT, same_product INTEGER NOT NULL,
                comparable INTEGER NOT NULL, is_accessory INTEGER NOT NULL, confidence REAL, variant TEXT,
                reason TEXT, checked_at INTEGER, PRIMARY KEY(id, qkey));
        """)
        rows = [("pro-max", 0, 0, 0), ("storage-variant", 1, 0, 0), ("case", 0, 0, 1), ("exact", 1, 1, 0)]
        self.db.executemany("INSERT INTO ai_reviews VALUES(?, 'iphone-16', 'fp', ?, ?, ?, 0.95, '', '', 0)", rows)

    def remaining(self):
        return sorted(row[0] for row in self.db.execute("SELECT id FROM ai_reviews"))

    def test_family_rejections_from_before_the_scope_fix_are_reviewed_again(self):
        bot.forget_family_rejections(self.db)
        # Accessories stay rejected and exact matches stay accepted; model verdicts are asked again.
        self.assertEqual(self.remaining(), ["case", "exact"])

    def test_it_happens_once(self):
        bot.forget_family_rejections(self.db)
        self.db.execute("INSERT INTO ai_reviews VALUES('later', 'iphone-16', 'fp', 0, 0, 0, 0.95, '', '', 1)")
        bot.forget_family_rejections(self.db)
        self.assertIn("later", self.remaining())


class SavedListingRulesTest(unittest.TestCase):
    CFG = {"nationwide_search": True}
    JBL = {"key": "speaker-jbl", "query": "jbl speaker", "include_any": ["jbl"], "min_price": 40}

    def saved(self, title, price=250.0, **extra):
        return {"listing_id": "m1", "title": title, "description": "", "price": price, "price_type": "FIXED", **extra}

    def test_rentals_wanted_ads_and_resellers_leave_the_catalogue(self):
        self.assertTrue(bot.cached_listing_rejected(self.JBL, self.saved("Te huur JBL Partybox 1000", 100.0), self.CFG))
        self.assertTrue(bot.cached_listing_rejected(IPHONE, self.saved("Gezoct/ ik ben opzoek iphone 16/17/18 pro of pro max", 1100.0), self.CFG))
        self.assertTrue(bot.cached_listing_rejected(IPHONE, self.saved("iphone 16  zwrat    256gb 57  stuks", 684.99), self.CFG))
        self.assertFalse(bot.cached_listing_rejected(self.JBL, self.saved("JBL Partybox 310"), self.CFG))

    def test_business_ads_are_not_private_offers(self):
        # Marktplaats' paid business ads (Admarkt, ids "a…"): Catawiki auctions, shops at retail, rentals.
        shop = {"id": "a1531828481", "title": "Fire Emblem Fortunes Weave - Nintendo Switch 2", "price": 139.99, "ptype": "FIXED"}
        self.assertEqual(bot.primary_rejection(self.JBL | {"include_any": ["switch"]}, shop, self.CFG), "commercial")
        self.assertTrue(bot.cached_listing_rejected(self.JBL, self.saved("JBL PartyBox 310", listing_id="a1535267223"), self.CFG))
        self.assertIsNone(bot.primary_rejection(self.JBL, {"id": "m2475", "title": "JBL Partybox 310", "price": 250.0, "ptype": "FIXED"}, self.CFG))

    def test_a_saved_auction_is_a_bid(self):
        item = bot.cached_listing_item(self.saved("Tissot - Chemin Des Tourelles Powermatic 80 - Zonder minimumprijs", 90.0))
        self.assertEqual(item["ptype"], "MIN_BID")
        self.assertEqual(bot.cached_listing_item(self.saved("Tissot PRX"))["ptype"], "FIXED")

    def test_looking_for_a_new_owner_is_still_a_sale(self):
        self.assertFalse(bot.WANTED_RE.search("iPhone 16 Pro zoekt een nieuwe eigenaar"))
        self.assertTrue(bot.WANTED_RE.search("Op zoek naar iPhone 16 Pro"))


class WaitingListTest(unittest.TestCase):
    NOW = datetime(2026, 12, 11, tzinfo=timezone.utc)

    def deal(self, days_since_seen, **fields):
        return {"status": "candidate", "market_value": None, "model_group": "pro-max-256gb",
                "last_seen_at": (self.NOW - timedelta(days=days_since_seen)).isoformat(), **fields}

    def keep(self, deal):
        return bot.keep_waiting_listing(deal, self.NOW.timestamp())

    def test_unvalued_listings_wait_three_days(self):
        self.assertTrue(self.keep(self.deal(1)))
        self.assertFalse(self.keep(self.deal(4)))

    def test_a_listing_without_a_model_can_never_be_valued(self):
        self.assertFalse(self.keep(self.deal(0.1, model_group="unknown")))
        self.assertTrue(self.keep(self.deal(0.1, model_group="all")))  # categories without models

    def test_valued_listings_wait_a_week(self):
        self.assertTrue(self.keep(self.deal(5, market_value=500.0)))
        self.assertFalse(self.keep(self.deal(8, market_value=500.0)))

    def test_deals_stay_while_they_are_for_sale(self):
        self.assertTrue(self.keep(self.deal(20, status="good", market_value=500.0)))

    def test_old_feed_entries_without_last_seen_use_their_first_sighting(self):
        old = self.deal(0, first_detected_at=(self.NOW - timedelta(days=10)).isoformat())
        del old["last_seen_at"]
        self.assertFalse(self.keep(old))


class RelistedTest(unittest.TestCase):
    def test_the_same_item_posted_twice_by_one_seller_shows_once(self):
        first = {"listing_id": "m2475721913", "seller_id": "44313863", "title": "iPhone 15 Pro 128GB | In uitstekende staat", "price": 300.0}
        again = {**first, "listing_id": "m2475560765"}
        other_seller = {**first, "listing_id": "m1", "seller_id": "1"}
        other_price = {**first, "listing_id": "m2", "price": 320.0}
        unknown_seller = {**first, "listing_id": "m3", "seller_id": None}
        kept = bot.drop_relisted_duplicates([first, again, other_seller, other_price, unknown_seller])
        self.assertEqual([deal["listing_id"] for deal in kept], ["m2475721913", "m1", "m2", "m3"])


if __name__ == "__main__":
    unittest.main()
