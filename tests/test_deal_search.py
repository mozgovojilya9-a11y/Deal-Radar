"""Deal zones, seller tenure, the listing page, structured attributes and profit floors of cheap items."""
import json
import os
import sys
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tests"))
import bot  # noqa: E402
import test_lifecycle  # noqa: E402

with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as handle:
    CONFIG = json.load(handle)
QUERIES = {q["key"]: q for q in CONFIG["queries"]}
DAY = 86400


def page(since="5 jaar", description="Werkt perfect.", bids=(), minimum=None, seller_id=77):
    return '<div data-collapsable="description">' + description + '</div>' + ('<script>{"seller":{"id":%d,"name":"Jan","activeSinceDiff":"%s",'
            '"activeYears":%d,"sellerType":"CONSUMER"},"bidsInfo":%s,"stats":{"favoritedCount":3,"viewCount":120}}</script>') % (
        seller_id, since, int(since.split()[0]) if "jaar" in since else 0,
        json.dumps({"isBiddingEnabled": True, "currentMinimumBid": minimum, "bids": [{"value": value} for value in bids]}))


class TenureTest(unittest.TestCase):
    def test_marktplaats_wording_becomes_days(self):
        for text, days in (("10 jaar", 3650), ("1 jaar", 365), ("7 maanden", 210), ("3 maanden", 90), ("2 maanden", 60),
                           ("3 weken", 21), ("1 week", 7), ("2 dagen", 2), ("1 dag", 1), ("5 uur", 0), ("Vandaag", 0)):
            self.assertEqual(bot.seller_age_days(text), days, text)
        self.assertIsNone(bot.seller_age_days(""))
        self.assertIsNone(bot.seller_age_days("onbekend"))

    def test_config_asks_for_three_months(self):
        self.assertGreaterEqual(CONFIG["authenticity"]["min_seller_age_days"], 90)


class ListingPageTest(unittest.TestCase):
    def test_page_facts(self):
        facts = bot.parse_listing_page(page(description="Mooi toestel.<br />Batterijconditie: 78%<br>Barst &amp; kras", bids=(15000, 27500), minimum=18000))
        self.assertEqual(facts["status"], "live")
        self.assertEqual(facts["best_bid"], 275.0)
        self.assertEqual(facts["min_bid"], 180.0)
        self.assertEqual((facts["bids"], facts["views"], facts["favorites"]), (2, 120, 3))
        self.assertIn("Barst & kras", facts["description"])
        self.assertEqual(facts["seller"]["active_since"], "5 jaar")

    def test_whole_description_replaces_the_cut_one(self):
        item = {"title": "iPhone 14", "description": "Mooi", "text": "iPhone 14 Mooi", "battery": None}
        full = bot.with_page_facts(item, {"description": "Mooi toestel, batterijconditie 78%, start niet meer op"})
        self.assertEqual(full["battery"], 78)
        self.assertIsNone(bot.risks(full))
        self.assertIs(bot.with_page_facts(item, None), item)


class WordingTest(unittest.TestCase):
    def test_damage_is_found_and_denials_are_not(self):
        reject = lambda text: bot.risks({"text": text}) is None
        for text in ("iPhone 13 met barst in scherm", "heeft waterschade", "telefoon start niet op", "geen krassen maar wel een barst",
                     "MacBook, spatiebalk plakt"):
            self.assertTrue(reject(text), text)
        for text in ("geen krassen, deuken of barsten", "zonder barst", "kras- en schadevrij", "geen schade", "knoppen werken perfect"):
            self.assertFalse(reject(text), text)

    def test_real_listings_of_25_december(self):
        reject = lambda title, text="": bot.risks({"title": title, "text": title + " " + text}) is None
        for title, text in (("Iphone 16 Pro Max 256GB", "Heeft helaas schade, camera's werken niet"),
                            ("iPhone 12 Pro", "Schade aan zowel het voor- als achterglas. Verder werkt alles"),
                            ("Iphone 14 pro 512GB", "Streep in scherm en achter kant stuk"), ("Iphone 14", "Er zit een klein scheurtje aan de rand"),
                            ("Sony A7IV", "LCD heeft een kleine drukvlek"), ("Roze iPhone 15 plus icloud !!", "Zo te koop"), ("Dyson V15", "werkt goed, maar hapert af en toe"),
                            ("Sony FE 70-200mm f/4", "Lens heeft paar kleine krasjes")):
            self.assertTrue(reject(title, text), title)
        for title, text in (("iPhone 12", "voor- en achterkant zijn volledig onbeschadigd, onbeschadigde screenprotector"),
                            ("iPhone 16 Pro", "krasvrij en als nieuw, nieuw scherm"), ("iPhone 15 iCloud vrij", ""),
                            ("PS5 Slim", "zonder schade of krassen, werkt perfect"), ("LEGO 21333", "doos is licht beschadigd, set compleet"),
                            ("iPhone 14", "hoesje beschermt tegen beschadigingen"), ("iPhone 13", "niet verantwoordelijk voor schade tijdens verzending"),
                            ("Sony FE 50mm", "geen krassen of schimmel"), ("iPhone 14", "Het glas is schade en krasvrij, verder schade vrij"),
                            ("iPhone 15", "Scherm is netjes en vrij van krassen of beschadigingen"),
                            ("iPhone 15", "zonder zichtbare gebruikssporen of beschadigingen"), ("JBL Flip 6", "2 beschikbaar, 40 per stuk"), ("iPhone 13", "geen barsten, scheuren of strepen")):
            self.assertFalse(reject(title, text), title + text)

    def test_a_pro_controller_is_no_ps5_pro(self):
        q = QUERIES["ps5"]
        self.assertFalse(bot.title_matches_query(q, "Playstation 5 met pro controller"))
        self.assertEqual(bot.model_group_for(q, "PS5 slim met pro controller", ""), "slim")
        self.assertTrue(bot.title_matches_query(q, "PlayStation 5 Pro 2TB + pro controller"))
        self.assertEqual(bot.model_group_for(q, "PlayStation 5 Pro 2TB", ""), "pro")

    def test_ipad_needs_its_generation(self):
        import re
        rx = QUERIES["ipad"]["generation_regex"]
        for text in ("iPad Air M2", "iPad 10e generatie", "iPad mini 6", "iPad 9th gen", "iPad Pro 2021", "iPad gen 7"):
            self.assertTrue(re.search(rx, text, re.I), text)
        for text in ("Apple iPad Mini Spacegrijs 64GB", "iPad Pro 11 inch"):
            self.assertFalse(re.search(rx, text, re.I), text)

    def test_sealed_far_below_the_shop_price_is_checked(self):
        item = {"title": "iPhone 17 Pro Max 1TB", "price": 900, "text": "nog volledig verzegeld in de doos", "new_price": 1741}
        self.assertEqual(bot.assess_authenticity({"key": "iphone-17"}, item, 1220, {})["verdict"], "check")
        self.assertEqual(bot.assess_authenticity({"key": "iphone-17"}, {**item, "price": 1150}, 1500, {})["verdict"], "ok")

    def test_payment_first_is_a_warning(self):
        for text in ("afhalen is mogelijk na vooruitbetaling", "vooraf betalen", "aanbetaling gewenst"):
            self.assertTrue(bot.PREPAY_RE.search(text), text)
        self.assertFalse(bot.PREPAY_RE.search("geen vooruitbetaling"))
        verdict = bot.assess_authenticity({"key": "x"}, {"title": "iPhone", "price": 80, "text": "iPhone alleen na vooruitbetaling"}, 100, {})
        self.assertEqual(verdict["verdict"], "check")


class AttributesTest(unittest.TestCase):
    def raw(self, title, **attributes):
        return {"itemId": "m1", "title": title, "priceInfo": {"priceCents": 30000, "priceType": "MIN_BID"},
                "extendedAttributes": [{"key": key.replace("_", " "), "value": value} for key, value in attributes.items()]}

    def test_storage_from_the_form_completes_the_model(self):
        q = QUERIES["iphone-15"]
        self.assertEqual(bot.item_group(q, bot.parse_listing(self.raw("iPhone 15 Pro", storage="128 GB"))), "128gb-pro")
        # The title wins when both name a storage.
        self.assertEqual(bot.item_group(q, bot.parse_listing(self.raw("iPhone 15 Pro 256GB", storage="128 GB"))), "256gb-pro")

    def test_battery_and_simlock(self):
        item = bot.parse_listing(self.raw("iPhone 15", battery_health="78 %", simlock="Met simlock"))
        self.assertEqual(item["battery"], 78)
        self.assertIsNone(bot.risks(item))
        self.assertEqual(bot.wear_cost(QUERIES["iphone-15"], item)[0], 55)
        self.assertEqual(bot.wear_cost(QUERIES["iphone-15"], {"battery": 90})[0], 0)
        self.assertEqual(bot.wear_cost(QUERIES["ps5"], item)[0], 0)

    def test_one_name_per_model(self):
        self.assertEqual(bot.normalize_group("2470mm-f/4"), bot.normalize_group("2470mm-f4"))
        self.assertEqual(bot.normalize_group("2470mm-f/2.8-gm-gmaster"), "2470mm-f2.8-gm")
        self.assertEqual(bot.normalize_group("1000gb-t7"), "1tb-t7")
        self.assertEqual(bot.normalize_group("console-slim"), "slim")
        self.assertEqual(bot.normalize_group("console"), "console")


class CheapItemsTest(unittest.TestCase):
    def test_cheap_items_need_less_euro_and_more_return(self):
        rules, q = CONFIG["profitability"], {"min_profit_eur": 55, "min_roi": 0.2}
        self.assertEqual(bot.profit_floors(q, 30, rules), (12.0, 0.4, 12.0))
        self.assertEqual(bot.profit_floors(q, 150, rules), (28.0, 0.28, 28.0))
        self.assertEqual(bot.profit_floors(q, 900, rules), (55.0, 0.2, 50.0))
        cheap = bot.calculate_resale_economics(q, 30, 75, 8, "market_blend", cfg=CONFIG)
        self.assertTrue(cheap["profitable"])
        self.assertIn(bot.deal_status(q, cheap, "medium", 0.6), ("good",))
        self.assertGreater(cheap["max_offer_price"], 30)

    def test_wear_lowers_the_profit(self):
        fresh = bot.calculate_resale_economics({}, 200, 400, 8, "market_blend", cfg=CONFIG)
        worn = bot.calculate_resale_economics({}, 200, 400, 8, "market_blend", cfg=CONFIG, wear=55)
        self.assertAlmostEqual(fresh["estimated_profit"] - worn["estimated_profit"], 55)


class ValueTest(unittest.TestCase):
    NONE = {"value": None}

    def comps(self, prices, **extra):
        return [{"price": float(price), "bucket": "used", "condition": "Gebruikt", "url": "https://x", "title": "t", "city": "", **extra} for price in prices]

    def estimate(self, comps, **extra):
        return bot.market_estimate({}, 100, "used", comps, self.NONE, {"price": None}, {}, CONFIG, **extra)

    def test_bargain_searches_do_not_lower_the_typical_price(self):
        fair, hunted = self.comps([200] * 6), self.comps([110] * 20, biased=1)
        self.assertEqual(self.estimate(fair + hunted)["value"], 200)

    def test_reserved_prices_pull_the_value_down_never_up(self):
        base = self.comps([200] * 8)
        self.assertLess(self.estimate(base, sold=self.comps([190] * 5))["value"], 200 + 1e-6)
        self.assertEqual(self.estimate(base, sold=self.comps([400] * 5))["value"], 200)

    def test_relatives_of_a_rare_variant_give_a_cautious_value(self):
        estimate = self.estimate(self.comps([300]), family=self.comps([250, 260, 270, 280, 290, 300]))
        self.assertEqual(estimate["nl"]["basis"], "family")
        self.assertLess(estimate["value"], 280)
        self.assertNotEqual(estimate["confidence"], "high")


class ZoneTest(unittest.TestCase):
    def test_search_words_of_a_model(self):
        for key, group, term in (("iphone-15", "128gb-promax", "iphone 15 pro max"), ("iphone-13", "128gb", "iphone 13"),
                                 ("lens-sony-fe", "2470mm-f2.8-gm", "sony 24-70mm"), ("lens-sony-fe", "70200mm-f4", "sony 70-200mm"),
                                 ("headphones-sony", "wh1000xm4", "sony wh-1000xm4"), ("camera-canon", "eosr8", "canon eos r8"),
                                 ("vr-meta-quest", "128gb-quest3s", "meta quest 3s"), ("apple-watch", "49mm-cellular-gps-ultra2", "apple watch ultra 2")):
            self.assertEqual(bot.zone_term(QUERIES[key], group), term)
        self.assertIsNone(bot.zone_term(QUERIES["drones"], "unknown"))
        self.assertIsNone(bot.zone_term(QUERIES["watch-diesel"], "dz4318"))


class ScanTest(test_lifecycle.LifecycleTests):
    """Whole runs with the seller check on. The inherited tests run again with it off."""
    CFG = {**test_lifecycle.CFG, "authenticity": {"enabled": True, "ai_review": False, "min_seller_age_days": 90, "pages_per_run": 20}}

    def run_with_page(self, html, rows=None):
        self.external.set(used=[400] * 6)
        facts = bot.parse_listing_page(html) if html else None
        with mock.patch.object(bot, "fetch_listing_page", return_value=facts):
            self.scan(rows or [test_lifecycle.listing("deal", 200)], cfg=self.CFG)
        return self.feed(), bot.load_feed()["scannerStats"]

    def test_seller_with_years_is_a_deal(self):
        feed, _stats = self.run_with_page(page("5 jaar"))
        self.assertIn(feed["deal"]["status"], ("strong", "good"))
        self.assertGreaterEqual(feed["deal"]["seller"]["days"], 1825)

    def test_three_months_is_enough_two_is_not(self):
        self.assertIn(self.run_with_page(page("3 maanden"))[0]["deal"]["status"], ("strong", "good"))

    def test_young_account_never_reaches_the_catalogue(self):
        for since in ("1 dag", "3 weken", "2 maanden"):
            feed, stats = self.run_with_page(page(since))
            self.assertNotIn("deal", feed, since)
            self.assertEqual(stats["rejectedNewSeller"], 1)

    def test_young_account_is_removed_from_the_waiting_list_too(self):
        with mock.patch.object(bot, "fetch_listing_page", return_value=bot.parse_listing_page(page("1 dag"))):
            self.scan([test_lifecycle.listing("waiting", 300)], cfg=self.CFG)
        self.assertNotIn("waiting", self.feed())

    def test_unknown_tenure_is_not_a_deal_yet(self):
        feed, stats = self.run_with_page(None)
        self.assertEqual(feed["deal"]["status"], "candidate")
        self.assertIn("Стаж продавца", feed["deal"]["evaluation_reason"])
        self.assertEqual(stats["sellerUnknown"], 1)

    def test_defect_named_only_on_the_page(self):
        self.assertNotIn("deal", self.run_with_page(page(description="Heel mooi. " * 30 + "Let op: scherm heeft een barst"))[0])

    def test_a_higher_bid_is_the_price_to_beat(self):
        rows = [test_lifecycle.listing("deal", 200, price_type="MIN_BID")]
        self.assertNotIn("deal", self.run_with_page(page(bids=(37000,)), rows)[0])

    def test_reserved_listing_is_kept_as_sale_evidence(self):
        self.external.set(used=[400] * 6)
        self.scan([test_lifecycle.listing("gone", 380, reserved=True)])
        db = bot.open_db()
        try:
            self.assertEqual(db.execute("SELECT price, reserved FROM listings WHERE id='gone'").fetchone(), (380.0, 1))
        finally:
            db.close()
        self.assertNotIn("gone", self.feed())


if __name__ == "__main__":
    unittest.main()
