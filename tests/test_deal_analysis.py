"""Demand, worst case, completeness, iPad generations and the order of the price-band searches."""
import json
import os
import sqlite3
import sys
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import bot  # noqa: E402

with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as handle:
    CONFIG = json.load(handle)
QUERIES = {q["key"]: q for q in CONFIG["queries"]}
DAY = 86400
NOW = 1_798_000_000


def memory_db():
    with mock.patch.object(bot, "DB_PATH", ":memory:"):
        return bot.open_db()


def add(db, listing_id, group, reserved=0, days=5, sold_after=None, qkey="k", price=100, condition="Gebruikt", title="x"):
    first = NOW - days * DAY
    db.execute("INSERT INTO listings(id,qkey,grp,title,price,first_seen,last_seen,posted,reserved,item_condition) VALUES(?,?,?,?,?,?,?,?,?,?)",
               (listing_id, qkey, group, title, price, first, NOW, bot.datetime.fromtimestamp(first, bot.timezone.utc).isoformat(), reserved, condition))
    if reserved and sold_after is not None:
        bot.record_status_change(db, listing_id, "reserved", "", first + int(sold_after * DAY))


class CompletenessTest(unittest.TestCase):
    def test_incomplete_or_faulty_listings_seen_in_the_feed(self):
        for text in ("Dji avata 2. verkoop ik alleen de drone en alles wat op de foto te zien is", "DJI Avata 2 Fly More, Zonder Goggles",
                     "Dji mavic air (drone only)", "klein brukje onder aan links", "Waarschijnlijk intern een slang verstopt",
                     "iPad Pro 12 9 m2 | krom", "Face ID storing", "heeft een reparatie nodig"):
            self.assertIsNone(bot.risks({"text": text}), text)
        for text in ("geen breuk of barst in het glas", "zonder storingen", "niet verstopt", "DJI Avata 2 met goggles en controller", "zonder doos"):
            self.assertIsNotNone(bot.risks({"text": text}), text)

    def test_lego_without_figures_or_half_built_is_not_a_complete_set(self):
        for title, text in (("lego star wars jabba's sail barge, zonder mini figs, 75397", ""), ("Lego 75397", "compleet met spare maar muv de figuurtjes dus"),
                            ("Lego Millennium Falcon 75192", "is voor 3/4 gebouwd en gedeeltelijk uit elkaar gevallen"), ("Lego 76391", "Let op: de minifiguren ontbreken")):
            self.assertEqual(bot.lego_rejection(title, text), "accessory", title + text)
        for text in ("Compleet met alle minifiguren", "De set is 1 keer in elkaar gezet. Het boekje ontbreekt helaas.", "Inclusief alle 8 minifiguren"):
            self.assertIsNone(bot.lego_rejection("Lego 10274 Ecto-1", text), text)
        self.assertIn("могут не хватать деталей", bot.risks({"text": "Zou kunnen dat er een blokje ontbreekt"}))

    def test_start_of_bidding_is_flagged(self):
        for text in ("Bieden vanaf €150", "biedingen vanaf 150", "Bod v.a. 100"):
            self.assertIn(bot.START_BID_FLAG, bot.risks({"text": text}), text)
        self.assertNotIn(bot.START_BID_FLAG, bot.risks({"text": "Bieden mag, vraagprijs 150"}))


class ModelNameTest(unittest.TestCase):
    def test_ipad_release_matches_shared_fixtures(self):
        with open(os.path.join(ROOT, "ipad_fixtures.json"), encoding="utf-8") as handle:
            for case in json.load(handle):
                self.assertEqual(bot.ipad_release(case["title"], case["description"]), (case["family"], case["year"]), case["title"])

    def test_one_generation_is_one_group_and_searchable(self):
        q = QUERIES["ipad"]
        groups = {bot.item_group(q, {"title": title, "text": title}) for title in
                  ("Apple iPad 9e generatie 64 GB", "iPad 9e Gen 64GB Wifi Space Grey", "Apple iPad 2021 64GB")}
        self.assertEqual(len(groups), 1)
        self.assertEqual(bot.zone_term(q, groups.pop()), "ipad 9e generatie")
        self.assertIsNone(bot.zone_term(q, "13-pro"))

    def test_the_kind_of_appliance_separates_named_lines(self):
        q = {"key": "mp-home", "discovery": True}
        key = lambda title: bot.discovery_identity(q, title)["key"]
        self.assertNotEqual(key("KitchenAid Artisan Elektrische Koffiemolen Zwart"), key("KitchenAid Artisan Keukenmachine Zwart"))
        self.assertEqual(key("KitchenAid Artisan Keukenmachine Zwart"), key("KitchenAid Artisan mixer rood"))

    def test_stored_listings_move_to_todays_groups_once(self):
        db = memory_db()
        add(db, "a", "64gb-9egeneratie", qkey="ipad", title="iPad 9e generatie")
        bot.regroup_listings(db, [QUERIES["ipad"]])
        self.assertEqual(db.execute("SELECT grp FROM listings").fetchone()[0], "64gb-ipad-rel2021")
        db.execute("UPDATE listings SET grp='kept'")
        bot.regroup_listings(db, [QUERIES["ipad"]])
        self.assertEqual(db.execute("SELECT grp FROM listings").fetchone()[0], "kept")

    def test_vandaag_is_stored_as_a_date(self):
        self.assertRegex(bot.absolute_date("Vandaag"), r"^20\d\d-\d\d-\d\dT")
        self.assertEqual(bot.absolute_date("22 dec 26"), "2026-12-22")
        self.assertEqual(bot.absolute_date("2026-12-22T10:00:00Z"), "2026-12-22T10:00:00Z")
        self.assertIsNone(bot.absolute_date(None))


class DemandTest(unittest.TestCase):
    def test_share_days_and_level(self):
        db = memory_db()
        for index in range(12):
            add(db, f"h{index}", "128gb-pro", reserved=1 if index < 5 else 0, sold_after=3)
        for index in range(30):
            add(db, f"s{index}", "slow")
        stats = bot.demand_stats(db, NOW - 21 * DAY)
        fast = bot.demand_for(stats, "k", "128gb-pro")
        self.assertEqual((fast["level"], fast["reserved"], fast["listed"], fast["days"]), ("high", 5, 12, 3))
        self.assertEqual(bot.demand_for(stats, "k", "slow")["level"], "low")
        # Another storage of the same model borrows the model's figures.
        self.assertEqual(bot.demand_for(stats, "k", "256gb-pro")["level"], "high")
        self.assertIsNone(bot.demand_for(stats, "k", "unseen"))
        self.assertIsNone(bot.demand_for(stats, "k", "unknown"))

    def test_a_listing_first_seen_reserved_says_nothing_about_days(self):
        db = memory_db()
        for index in range(12):
            add(db, f"h{index}", "pro", reserved=1 if index < 5 else 0, sold_after=0)
        self.assertIsNone(bot.demand_stats(db, NOW - 21 * DAY)[("k", "pro")]["days"])


    def test_fast_movers_name_the_model_and_its_price(self):
        db = memory_db()
        for index in range(12):
            add(db, f"h{index}", "64gb-ipad-rel2021", reserved=1 if index < 5 else 0, sold_after=3, qkey="ipad", price=200 + index)
        for index in range(30):
            add(db, f"s{index}", "air-rel2024", qkey="ipad", price=500)
        rows = bot.fast_movers(db, bot.demand_stats(db, NOW - 21 * DAY), [QUERIES["ipad"]], NOW - 21 * DAY)
        self.assertEqual([(row["name"], row["reserved"], row["days"]) for row in rows], [("ipad 9e generatie", 5, 3)])
        self.assertEqual(rows[0]["price"], 206)


class CategoryFactorTest(unittest.TestCase):
    """A category where sealed items ask much more (LEGO) must not mark down prices of opened ones twice."""
    CFG = json.load(open(os.path.join(ROOT, "config.json"), encoding="utf-8"))
    GENERAL = {"new": 1.06, "like_new": 1.0, "used": 0.94, "refurbished": 1.0}
    LEGO = {"new": 1.1, "like_new": 0.75, "used": 0.7, "refurbished": 1.0}

    def estimate(self, bucket, rows, eu=None):
        comps = [{"price": price, "bucket": kind, "condition": "", "url": "https://x/%d" % n, "title": "x", "city": ""} for n, (price, kind) in enumerate(rows)]
        return bot.market_estimate({}, 150, bucket, comps, eu, {"price": None, "sources": 0}, self.LEGO, self.CFG, general=self.GENERAL)

    def test_used_prices_abroad_are_not_marked_down_as_if_sealed(self):
        found = self.estimate("like_new", [(230 + n, "like_new") for n in range(14)], {"value": 250, "count": 59, "domains": 3, "confidence": "high", "spread": 0.2})
        self.assertTrue(found["agree"])
        self.assertGreater(found["value"], 235)

    def test_opened_items_of_the_model_outweigh_the_category_average(self):
        rows = [(150, "new")] * 5 + [(154, "new"), (155, "new"), (140, "like_new"), (145, "used"), (148, "like_new")]
        self.assertGreaterEqual(self.estimate("like_new", rows)["nl"]["value"], 140)

    def test_sealed_only_evidence_is_still_marked_down(self):
        self.assertLess(self.estimate("like_new", [(150 + n, "new") for n in range(9)])["nl"]["value"], 120)

    def test_neo_2_is_another_drone(self):
        group = lambda title: bot.item_group(QUERIES["drones"], {"title": title, "text": title})
        self.assertNotEqual(group("DJI Neo 2 cameradrone"), group("DJI Neo cameradrone"))
        self.assertEqual(group("Dji neo 1"), group("DJI Neo"))


class WorstCaseTest(unittest.TestCase):
    CFG = {"market_blend": {}, "profitability": {}}

    def estimate(self, price, bucket, rows, factors=None):
        comps = [{"price": float(p), "bucket": b, "condition": b, "url": "https://x/%d" % i, "title": "x", "city": None} for i, (p, b) in enumerate(rows)]
        return bot.market_estimate({}, price, bucket, comps, None, None, factors or dict(bot.DEFAULT_CONDITION_FACTORS), self.CFG)

    def test_low_value_is_the_cheap_quarter(self):
        result = self.estimate(200, "used", [(300, "used"), (320, "used"), (400, "used"), (420, "used"), (440, "used")])
        self.assertEqual((result["value"], result["low"]), (400, 320))

    def test_sealed_sets_do_not_price_a_built_one(self):
        sealed = [(700, "new")] * 12
        result = self.estimate(400, "used", sealed, {"new": 1.25, "used": 0.8, "like_new": 1.0, "refurbished": 1.0})
        self.assertAlmostEqual(result["value"], 700 * 0.8 / 1.25, places=1)
        self.assertNotEqual(result["confidence"], "high")

    def test_best_needs_a_profit_on_a_bad_day(self):
        economics = {"profitable": True, "estimated_profit": 100, "minimum_deal_profit": 40, "profit_roi": 0.5}
        self.assertEqual(bot.deal_status({}, economics, "high", 0.4, 20), "strong")
        self.assertEqual(bot.deal_status({}, economics, "high", 0.4, -5), "good")

    def test_alert_names_worst_case_and_demand(self):
        deal = {"status": "good", "title": "x", "price": 100, "market_value": 200, "estimated_profit": 60, "profit_roi": 0.6, "profit_low": -10,
                "demand": {"level": "high", "reserved": 5, "listed": 12, "days": 3}}
        text = bot.deal_message(deal)
        self.assertIn("Если продать дёшево: −€10", text)
        self.assertIn("зарезервированы 5 из 12, обычно за 3 дн.", text)


class SearchOrderTest(unittest.TestCase):
    def test_models_that_bring_deals_are_searched_more_often(self):
        hot, cold = bot.zone_urgency(NOW - 3600, NOW, 3), bot.zone_urgency(NOW - 2 * 3600, NOW, 0)
        self.assertLess(hot, cold)
        self.assertLess(bot.zone_urgency(NOW - 5 * 3600, NOW, 0), hot)  # nothing waits forever
        db = memory_db()
        add(db, "a", "pro")
        bot.record_status_change(db, "a", "good", "", NOW)
        self.assertEqual(bot.deal_yield(db, NOW - DAY), {("k", "pro"): 1})


if __name__ == "__main__":
    unittest.main()
