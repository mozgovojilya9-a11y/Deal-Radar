"""Authenticity check: fakes sold "too cheap" never become deals or alerts without a check. No network."""
import importlib
import os
import sqlite3
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


class _Bot:
    """Imports the scanner on first use: test_bot must import it first, with its temporary DB and feed paths."""
    def __getattr__(self, name):
        return getattr(importlib.import_module("bot"), name)


bot = _Bot()

CFG = {"authenticity": {"ai_block_risk": 0.5, "seller_similar_listings": 3, "ai_max_per_run": 6}}
DYSON = {"key": "dyson", "label": "Dyson", "counterfeit_risk": "high"}
TISSOT = {"key": "watch-tissot", "label": "Часы Tissot", "counterfeit_risk": "medium"}
STEAM = {"key": "steam-deck", "label": "Steam Deck"}
CLEAN_AI = {"risk": 0.1, "verdict": "likely_genuine", "stock_photos": False, "signals": [], "ask_seller": [], "photos": 3}


def item(title, price, description="Netjes gebruikt, ophalen in Almelo.", **extra):
    return {"id": "L1", "title": title, "description": description, "text": title + " " + description,
            "price": price, "url": "https://www.marktplaats.nl/v/x/m1-x", **extra}


class AssessTest(unittest.TestCase):
    def test_cheap_dyson_is_held_for_a_check(self):
        result = bot.assess_authenticity(DYSON, item("Dyson Airwrap Compleet | MET DYSON BON", 249.95), 515, CFG, ai=CLEAN_AI)
        self.assertEqual(result["verdict"], "check")
        self.assertEqual(result["risk_level"], "high")
        self.assertIn("49%", result["reasons"][0])

    def test_dyson_near_market_passes_only_after_the_photo_check(self):
        listing = item("Dyson Airwrap Complete Long", 350)
        self.assertEqual(bot.assess_authenticity(DYSON, listing, 515, CFG)["verdict"], "check")
        self.assertEqual(bot.assess_authenticity(DYSON, listing, 515, CFG, ai=CLEAN_AI)["verdict"], "ok")

    def test_airpods_are_high_risk_in_any_category(self):
        self.assertEqual(bot.counterfeit_profile({"key": "headphones-sony"}, "Apple AirPods Pro 2 USB-C"), "high")
        self.assertEqual(bot.counterfeit_profile({"key": "apple-watch"}, "Apple Watch Series 9 45mm"), "high")
        self.assertEqual(bot.counterfeit_profile(STEAM, "Steam Deck OLED 512GB"), "low")

    def test_medium_category_uses_its_own_price_floor(self):
        self.assertEqual(bot.assess_authenticity(TISSOT, item("Tissot T-Touch Titanium", 400), 800, CFG)["verdict"], "check")
        self.assertEqual(bot.assess_authenticity(TISSOT, item("Tissot PRX 40mm", 480), 800, CFG)["verdict"], "ok")

    def test_low_risk_electronics_far_below_market_is_held(self):
        self.assertEqual(bot.assess_authenticity(STEAM, item("Steam Deck OLED 512GB", 245), 600, CFG)["verdict"], "check")
        self.assertEqual(bot.assess_authenticity(STEAM, item("Steam Deck OLED 512GB", 380), 600, CFG)["verdict"], "ok")

    def test_photo_review_with_high_risk_holds_the_deal(self):
        ai = {**CLEAN_AI, "risk": 0.7, "verdict": "likely_fake"}
        result = bot.assess_authenticity(DYSON, item("Dyson Airwrap", 360), 515, CFG, ai=ai)
        self.assertEqual(result["verdict"], "check")
        self.assertTrue(any("ИИ по фото" in reason for reason in result["reasons"]))

    def test_signals_add_up(self):
        listing = item("Dyson Airwrap", 360, "Nieuw in doos, geseald. Meerdere beschikbaar, alleen verzenden.")
        result = bot.assess_authenticity(DYSON, listing, 515, CFG, ai=CLEAN_AI)
        self.assertEqual(result["verdict"], "check")
        self.assertGreaterEqual(result["score"], 40)

    def test_new_seller_account_and_reseller_pattern(self):
        listing = item("Tissot PRX 40mm", 480)
        new_account = bot.assess_authenticity(TISSOT, listing, 800, CFG, seller={"active_years": 0, "active_since": "2 weken"},
                                              context={"seller_listings": 4})
        self.assertEqual(new_account["verdict"], "check")
        self.assertTrue(any("2 weken" in reason for reason in new_account["reasons"]))

    def test_shipping_only_counts_for_risky_categories(self):
        risky = bot.assess_authenticity(TISSOT, item("Tissot PRX", 480, delivery="Verzenden"), 800, CFG)
        safe = bot.assess_authenticity(STEAM, item("Steam Deck OLED", 380, delivery="Verzenden"), 600, CFG)
        self.assertIn("только доставка — проверить товар до оплаты нельзя", risky["reasons"])
        self.assertNotIn("только доставка — проверить товар до оплаты нельзя", safe["reasons"])


class TextTest(unittest.TestCase):
    def test_admitted_fakes_are_rejected(self):
        for text in ("Airwrap AAA kwaliteit", "Tissot mirror quality", "Michael Kors dupe", "Namaak Rolex"):
            self.assertIsNone(bot.risks({"text": text}), text)

    def test_assurance_is_not_an_admission(self):
        for text in ("Geen namaak, 100% origineel", "Geen nep! Met bon", "Not a fake"):
            self.assertIsNotNone(bot.risks({"text": text}), text)


class ContextTest(unittest.TestCase):
    def test_seller_counts_and_copied_text(self):
        copied = "Te koop een originele Dyson Airwrap complete set inclusief alle opzetstukken en de originele opbergdoos in perfecte staat"
        candidates = {
            "a": ({"seller_id": "1", "description": copied}, "g", []),
            "b": ({"seller_id": "2", "description": copied}, "g", []),
            "c": ({"seller_id": "1", "description": "kort"}, "g", []),
            "d": ({"seller_id": "3", "description": "Eigen tekst van een andere verkoper over zijn eigen Dyson Airwrap die hij weinig gebruikte thuis"}, "g", []),
        }
        context = bot.authenticity_context(candidates)
        self.assertEqual(context["a"]["seller_listings"], 2)
        self.assertTrue(context["a"]["copied_text"])
        self.assertFalse(context["d"]["copied_text"])

    def test_seller_profile_from_listing_page(self):
        html = ('..."seller":{"id":13145997,"name":"Sam","activeSinceDiff":"3 maanden","activeYears":0,"sellerType":"CONSUMER"},'
                '"gallery":{"imageUrls":["\\u002F\\u002Fimages.marktplaats.com\\u002Fapi\\u002Fv1\\u002Fx\\u002Fimages\\u002Fab?rule=ecg_mp_eps$_#.jpg"]}')
        seller, images = bot.parse_seller_profile(html)
        self.assertEqual(seller, {"id": "13145997", "active_years": 0, "active_since": "3 maanden", "seller_type": "CONSUMER"})
        self.assertEqual(images, ["https://images.marktplaats.com/api/v1/x/images/ab?rule=ecg_mp_eps$_86.jpg"])

    def test_ai_answer_is_clamped(self):
        result = bot.normalize_ai_authenticity({"risk": 3, "verdict": "fake!", "stock_photos": True, "signals": ["a"] * 9, "ask_seller": []}, 2)
        self.assertEqual(result["risk"], 1.0)
        self.assertEqual(result["verdict"], "uncertain")
        self.assertEqual(len(result["signals"]), 5)
        self.assertIsNone(bot.normalize_ai_authenticity({"risk": "?"}, 1))


class CacheTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("CREATE TABLE authenticity_checks(id TEXT PRIMARY KEY, price REAL, checked_at INTEGER NOT NULL, seller_json TEXT, ai_json TEXT)")
        self.db.execute("CREATE TABLE listing_pages(id TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, page_json TEXT NOT NULL)")

    def test_checks_once_per_price_and_respects_the_budget(self):
        listing = item("Dyson Airwrap", 360)
        budget = {"left": 1}
        with mock.patch("bot.fetch_listing_profile", return_value=({"active_years": 5}, ["https://images.marktplaats.com/a"])) as page, \
                mock.patch("bot.request_ai_authenticity_review", return_value=CLEAN_AI) as review:
            first = bot.check_authenticity(self.db, DYSON, listing, 515, CFG, 1_000_000, budget)
            second = bot.check_authenticity(self.db, DYSON, listing, 515, CFG, 1_000_100, budget)
        self.assertEqual(page.call_count, 1)
        self.assertEqual(review.call_count, 1)
        self.assertEqual(first["verdict"], "ok")
        self.assertEqual(second["ai"], CLEAN_AI)

    def test_without_budget_a_high_risk_deal_waits_for_the_check(self):
        with mock.patch("bot.fetch_listing_profile") as page:
            result = bot.check_authenticity(self.db, DYSON, item("Dyson Airwrap", 360), 515, CFG, 1_000_000, {"left": 0})
        page.assert_not_called()
        self.assertEqual(result["verdict"], "check")

    def test_low_risk_deal_needs_no_network(self):
        with mock.patch("bot.fetch_listing_profile") as page:
            result = bot.check_authenticity(self.db, STEAM, item("Steam Deck OLED", 400), 600, CFG, 1_000_000, {"left": 5})
        page.assert_not_called()
        self.assertEqual(result["verdict"], "ok")


if __name__ == "__main__":
    unittest.main()


class GroundingBudgetTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT)")

    def test_per_run_and_per_day_limits(self):
        settings = {"grounding_per_run": 2, "grounding_per_day": 3, "tavily_per_run": 1, "tavily_per_day": 20}
        day = 1_800_000_000
        self.assertEqual(bot.search_allowance(self.db, settings, day, "grounding"), 2)
        bot.use_search(self.db, "grounding", 2, day)
        self.assertEqual(bot.search_allowance(self.db, settings, day + 600, "grounding"), 1)
        bot.use_search(self.db, "grounding", 1, day + 600)
        self.assertEqual(bot.search_allowance(self.db, settings, day + 1200, "grounding"), 0)
        self.assertEqual(bot.search_allowance(self.db, settings, day + 1200, "tavily"), 1)  # separate counters
        self.assertEqual(bot.search_allowance(self.db, settings, day + 86400, "grounding"), 2)  # a new day

    def test_off_without_limits(self):
        self.assertEqual(bot.search_allowance(self.db, {}, 1_800_000_000, "tavily"), 0)
