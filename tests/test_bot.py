"""Offline scanner tests: no network, no Telegram. Run: python -m unittest discover -s tests"""
import json
import hashlib
import os
import sys
import tempfile
import time
import urllib.request
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
TMP = tempfile.mkdtemp()
os.environ["DEAL_DB"] = os.path.join(TMP, "state.db")
os.environ["DEAL_FEED"] = os.path.join(TMP, "data", "deals.json")

import bot  # noqa: E402
from external_fake import FakeExternalMarket  # noqa: E402

CFG = {
    "postcode": "7671", "distance_km": 50, "pages": 1, "seed_pages": 1, "min_samples": 3,
    "market_days": 21, "max_age_hours": 720,
    "queries": [{"key": "ps5", "label": "PlayStation 5", "query": "playstation 5",
                 "include_any": ["ps5"], "min_price": 100, "threshold": 0.2}],
}


def listing(item_id, price, date=None, title="PS5 console"):
    return {
        "itemId": item_id, "title": title, "description": "in goede staat",
        "priceInfo": {"priceCents": int(price * 100), "priceType": "FIXED"},
        "location": {"cityName": "Almelo", "distanceMeters": 12000},
        "vipUrl": f"/v/{item_id}", "date": date,
        "pictures": [{"largeUrl": f"//images.example/{item_id}.jpg"}],
    }


class ScannerTests(unittest.TestCase):
    def setUp(self):
        for path in (os.environ["DEAL_DB"], os.environ["DEAL_FEED"]):
            if os.path.exists(path):
                os.remove(path)
        self.sleep = mock.patch.object(bot.time, "sleep", lambda *_: None)
        self.sleep.start()
        self.net = mock.patch.object(urllib.request, "urlopen", side_effect=AssertionError("network call"))
        self.net.start()
        # Independent market research is offline in tests: a controllable fake of market-cli.ts.
        self.external = FakeExternalMarket()
        self.external_patch = mock.patch.object(bot, "run_external_research", self.external)
        self.external_patch.start()
        # Matching of offers to one listing has its own tests (real Node run); here titles are placeholders.
        self.revalue_patch = mock.patch.object(bot, "revalue_for_listings", lambda *_: {})
        self.revalue_patch.start()

    def tearDown(self):
        self.revalue_patch.stop()
        self.external_patch.stop()
        self.sleep.stop()
        self.net.stop()

    def run_scan(self, listings, dry=False):
        db = bot.open_db()
        try:
            with mock.patch.object(bot, "fetch_query", return_value=listings):
                return bot.run_once(CFG, db, dry)
        finally:
            db.close()

    def test_catalog_receives_deal_without_telegram(self):
        self.external.set(used=[400] * 6)
        seed = [listing(str(i), 400, date=datetime.now(timezone.utc).isoformat()) for i in range(1, 7)]
        self.assertTrue(self.run_scan(seed))
        self.assertEqual(bot.load_feed()["deals"], [])
        now = datetime.now(timezone.utc).isoformat()
        deal = listing("99", 250, date=now, title="PS5 met 2 controllers")
        self.assertTrue(self.run_scan(seed + [deal]))
        feed = bot.load_feed()
        self.assertEqual(feed["deals"][0]["listing_id"], "99")
        self.assertEqual(feed["deals"][0]["status"], "strong")
        self.assertEqual([d["listing_id"] for d in feed["deals"]], ["99"])
        self.assertEqual(feed["deals"][0]["price"], 250.0)
        self.assertEqual(feed["deals"][0]["market_price"], 400.0)
        self.assertAlmostEqual(feed["deals"][0]["discount"], 0.375, places=3)
        self.assertEqual(feed["deals"][0]["listing_url"], "https://www.marktplaats.nl/v/99")
        self.assertTrue(feed["scannedAt"])

    def test_known_listing_is_re_evaluated_when_external_market_arrives(self):
        now = datetime.now(timezone.utc).isoformat()
        first = [listing("a", 400, now), listing("b", 400, now), listing("99", 250, now)]
        self.run_scan(first)  # no independent prices yet: everything stays a candidate
        self.assertEqual(len(bot.load_feed()["deals"]), 3)
        self.assertEqual({d["status"] for d in bot.load_feed()["deals"]}, {"candidate"})
        self.external.set(used=[400] * 6)
        db = bot.open_db()
        db.execute("DELETE FROM external_valuations")  # cached empty result: force a fresh search
        db.commit()
        db.close()
        self.run_scan(first + [listing("c", 400, now)])
        updated = bot.load_feed()["deals"]
        target = next(item for item in updated if item["listing_id"] == "99")
        self.assertEqual(target["status"], "strong")

    def test_listing_published_29_days_ago_is_eligible_with_30_day_window(self):
        self.external.set(used=[400] * 6)
        posted = (datetime.now(timezone.utc) - timedelta(days=29)).isoformat()
        seed = [listing(f"old-{i}", 400, date=posted) for i in range(1, 7)]
        deal = listing("old-deal", 250, date=posted, title="PS5 met 2 controllers")
        self.assertTrue(self.run_scan(seed + [deal]))
        feed = bot.load_feed()
        target = next(item for item in feed["deals"] if item["listing_id"] == "old-deal")
        self.assertEqual(target["status"], "strong")
        self.assertEqual(target["posted_at"], posted)

    def test_listing_published_31_days_ago_is_excluded(self):
        posted = (datetime.now(timezone.utc) - timedelta(days=31)).isoformat()
        seed = [listing(f"expired-{i}", 400, date=posted) for i in range(1, 7)]
        deal = listing("expired-deal", 250, date=posted, title="PS5 met 2 controllers")
        self.assertTrue(self.run_scan(seed + [deal]))
        self.assertEqual(bot.load_feed()["deals"], [])

    def test_iphone_search_rejects_replacement_parts_not_phones(self):
        with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as handle:
            config = json.load(handle)
        iphone = next(q for q in config["queries"] if q["key"] == "iphone-16")
        self.assertFalse(bot.title_matches_query(iphone, "Scherm voor iPhone 16 Plus Zwart Service Pack"))
        self.assertFalse(bot.title_matches_query(iphone, "Scherm met Sensor Flex voor iPhone 16 Pro Max Zwart Pulled"))
        self.assertTrue(bot.title_matches_query(iphone, "Apple iPhone 16 Zwart, 88% Batterijconditie"))
        self.assertTrue(bot.title_matches_query(iphone, "iPhone 16 Pro Max 256GB - scherm krasvrij"))

    def test_dutch_marktplaats_date_labels_are_parsed(self):
        now_label = f"{datetime.now(timezone.utc).day} {['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'][datetime.now(timezone.utc).month - 1]} {datetime.now(timezone.utc).year % 100:02d}"
        self.assertLess(bot.age_hours(now_label), 1)
        self.assertGreaterEqual(bot.age_hours("Eergisteren"), 47)
        self.assertLessEqual(bot.age_hours("Eergisteren"), 49)
        self.assertGreater(bot.age_hours("18 okt 26"), 7 * 24)

    def test_model_filters_reject_old_generations(self):
        rayban = {
            "include_any": ["ray-ban", "rayban", "ray ban"],
            "require_regex": r"(?=.*\bray[\s-]?ban\b)(?=.*\bmeta\b)(?=.*\bwayfarer\b)(?=.*\bgen(?:eration)?[\s.-]*(?:[2-9]\d*|1\d+)\b)",
            "exclude": ["case", "hoesje"],
        }
        self.assertTrue(bot.title_matches_query(rayban, "Ray-Ban Meta Wayfarer Gen 2"))
        self.assertFalse(bot.title_matches_query(rayban, "Ray-Ban Meta Wayfarer Gen 1"))
        self.assertFalse(bot.title_matches_query(rayban, "Ray-Ban Meta Skyler Gen 3"))

        airpods = {
            "include_any": ["airpods pro"],
            "require_regex": r"(?=.*\bairpods[\s-]*pro\b)(?=.*(?:\bpro[\s-]*3\b|\b3(?:rd)?[\s.-]*(?:gen(?:eration)?|e[\s-]*generatie)\b|\bgen(?:eration)?[\s.-]*3\b))",
            "exclude": ["case", "hoesje"],
        }
        self.assertTrue(bot.title_matches_query(airpods, "AirPods Pro 3"))
        self.assertFalse(bot.title_matches_query(airpods, "AirPods Pro 2"))

    def test_duplicate_search_results_are_counted_once(self):
        now = datetime.now(timezone.utc).isoformat()
        rows = [listing("a", 400, now), listing("b", 400, now), listing("c", 400, now),
                listing("a", 400, now), listing("b", 400, now)]
        self.assertTrue(self.run_scan(rows))
        stats = bot.load_feed()["scannerStats"]
        self.assertEqual(stats["checked"], 5)
        self.assertEqual(stats["unique"], 3)
        self.assertEqual(stats["duplicates"], 2)

    def test_candidate_without_comparables_is_visible_but_not_claimed_as_a_deal(self):
        now = datetime.now(timezone.utc).isoformat()
        self.assertTrue(self.run_scan([listing("solo", 180, now)]))
        deals = bot.load_feed()["deals"]
        self.assertEqual([item["listing_id"] for item in deals], ["solo"])
        self.assertEqual(deals[0]["status"], "candidate")
        self.assertIsNone(deals[0]["market_price"])
        self.assertIsNone(deals[0]["estimated_profit"])

    def test_query_aliases_are_model_specific_and_ps5_accessories_are_rejected(self):
        with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as handle:
            config = json.load(handle)
        q = next(item for item in config["queries"] if item["key"] == "ps5")
        self.assertTrue(bot.title_matches_query(q, "PS5 Slim Console"))
        self.assertTrue(bot.title_matches_query(q, "PlayStation 5 Disc Edition Console"))
        self.assertFalse(bot.title_matches_query(q, "PlayStation 5 Portal remote player"))
        self.assertFalse(bot.title_matches_query(q, "WD Black SSD 2TB for PS5"))
        self.assertFalse(bot.title_matches_query(q, "Thrustmaster racing wheel for PS5"))
        feed = {"deals": [
            {"listing_id": "good-1", "category_key": "ps5", "title": "PS5 console", "description": "", "price": 300,
             "listing_url": "https://www.marktplaats.nl/v/good-1", "status": "good", "estimated_profit": 70, "profit_roi": 0.4,
             "detected_at": datetime.now(timezone.utc).isoformat()},
            {"listing_id": "candidate-1", "category_key": "ps5", "title": "PS5 Slim Console", "description": "", "price": 100,
             "listing_url": "https://www.marktplaats.nl/v/candidate-1", "status": "candidate", "estimated_profit": 5, "profit_roi": 0.05,
             "detected_at": datetime.now(timezone.utc).isoformat()},
        ], "updatedAt": None, "valuationVersion": bot.FEED_SCHEMA_VERSION, "scannerVersion": bot.SCANNER_DATA_VERSION}
        with open(os.environ["DEAL_FEED"], "w", encoding="utf-8") as handle:
            json.dump(feed, handle)
        db = bot.open_db()
        try:
            self.assertTrue(self.run_scan([]))
        finally:
            db.close()
        refreshed = bot.load_feed()["deals"]
        self.assertEqual([d["listing_id"] for d in refreshed], ["good-1", "candidate-1"])

    def test_iphone_generation_aliases_do_not_cross_categories(self):
        with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as handle:
            config = json.load(handle)
        iphone16 = next(q for q in config["queries"] if q["key"] == "iphone-16")
        iphone14 = next(q for q in config["queries"] if q["key"] == "iphone-14")
        self.assertFalse(bot.title_matches_query(iphone16, "iPhone 14 Pro 128GB"))
        self.assertTrue(bot.title_matches_query(iphone14, "iPhone 14 Pro 128GB"))

    def test_airpods_max_search_is_limited_to_second_generation(self):
        with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as handle:
            config = json.load(handle)
        q = next(q for q in config["queries"] if q["key"] == "airpods-max")
        self.assertTrue(bot.title_matches_query(q, "Apple AirPods Max 2"))
        self.assertTrue(bot.title_matches_query(q, "AirPods Max 2nd generation"))
        self.assertFalse(bot.title_matches_query(q, "Apple AirPods Max"))
        self.assertFalse(bot.title_matches_query(q, "AirPods Max 1"))

    def test_strict_product_groups_do_not_fall_back_to_category_medians(self):
        with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as handle:
            config = json.load(handle)
        ps5 = next(q for q in config["queries"] if q["key"] == "ps5")
        self.assertEqual(bot.group_of(ps5, "PlayStation 5 Portal remote player"), "unknown")
        self.assertNotEqual(bot.group_of(ps5, "PlayStation 5 Slim Console"), "unknown")
        self.assertTrue(ps5["strict_group"])

    def test_ps5_search_accepts_console_models_but_rejects_games(self):
        with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as handle:
            config = json.load(handle)
        ps5 = next(q for q in config["queries"] if q["key"] == "ps5")
        for title in (
            "Sony PlayStation 5 Slim Console",
            "PS5 Disc Edition",
            "PlayStation 5 Disc versie met 2 controllers",
            "Sony PS5 CFI-1216A",
        ):
            self.assertTrue(bot.title_matches_query(ps5, title), title)
        self.assertNotEqual(bot.group_of(ps5, "Sony PS5 CFI-1216A"), "unknown")
        for title in (
            "PlayStation 5 FIFA 25 game",
            "PS5 God of War Ragnarok",
            "PlayStation 5 Spider-Man 2 spel",
            "PS5 games bundle",
        ):
            self.assertFalse(bot.title_matches_query(ps5, title), title)

    def test_ai_search_variants_are_anchored_to_target_product(self):
        q = {
            "key": "rayban", "query": "ray-ban meta wayfarer",
            "include_any": ["ray-ban", "rayban", "wayfarer", "rw4012"],
            "search_variants": ["ray-ban meta wayfarer gen 2", "RW4012"],
        }
        values = [
            "Ray-Ban Meta Wayfarer RW4012",
            "Meta Wayfarer Gen 1",
            "Sony camera second hand",
            "site:marktplaats.nl ray-ban",
            "Ray Ban Meta Wayfarer Gen2 AI glasses",
        ]
        self.assertEqual(
            bot.clean_ai_search_variants(q, values),
            ["Ray-Ban Meta Wayfarer RW4012", "Ray Ban Meta Wayfarer Gen2 AI glasses"],
        )

    def test_ai_search_plan_is_cached_for_seven_days(self):
        q = {
            "key": "rayban", "query": "ray-ban meta wayfarer", "label": "Ray-Ban Meta Wayfarer",
            "include_any": ["ray-ban", "rayban", "wayfarer", "rw4012"],
            "search_variants": ["ray-ban meta wayfarer gen 2"],
            "ai_discovery": True,
        }
        db = bot.open_db()
        try:
            with mock.patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}):
                with mock.patch.object(bot, "request_ai_search_plan", return_value=["Ray-Ban Meta Wayfarer RW4012"]) as planner:
                    first = bot.get_ai_search_variants(db, q)
                    second = bot.get_ai_search_variants(db, q)
            self.assertEqual(first, ["Ray-Ban Meta Wayfarer RW4012"])
            self.assertEqual(second, first)
            planner.assert_called_once()
        finally:
            db.close()

    def test_ai_cannot_rescue_a_zero_price_listing(self):
        now = datetime.now(timezone.utc).isoformat()
        free_item = listing("free-item", 0, now, title="Unrelated Bluetooth speaker")
        verdict = {
            "free-item": {
                "same_product": True, "comparable": True, "is_accessory": False,
                "confidence": 0.99, "variant": "console", "reason": "test",
            }
        }
        db = bot.open_db()
        try:
            with mock.patch.object(bot, "fetch_query", return_value=[free_item]), \
                 mock.patch.object(bot, "review_listings_with_ai", return_value=verdict):
                self.assertTrue(bot.run_once(CFG, db, dry=False))
            self.assertEqual(bot.load_feed()["deals"], [])
        finally:
            db.close()

    def test_profit_floor_is_50_eur(self):
        cfg = {"profitability": {"market_resale_factor": 0.95, "buyer_negotiation_rate": 0.04, "selling_fee_rate": 0.08, "fixed_selling_cost_eur": 10, "min_profit_eur": 50, "min_roi": 0.2}}
        result = bot.calculate_resale_economics({"min_profit_eur": 50, "min_roi": 0.2}, 160, 127, 12, "marktplaats", cfg=cfg)
        self.assertFalse(result["profitable"])
        self.assertLess(result["estimated_profit"], 50)

    def test_model_required_categories_do_not_group_unknown_models_together(self):
        q = {"group_type": "model_required", "group_regex": r"\b(?:mini\s*3|mavic\s*3)\b"}
        self.assertEqual(bot.group_of(q, "DJI Mini 3 Pro drone"), "mini3")
        self.assertEqual(bot.group_of(q, "Drone complete set"), "unknown")

    def test_all_queries_failing_does_not_touch_feed(self):
        db = bot.open_db()
        try:
            with mock.patch.object(bot, "fetch_query", side_effect=OSError("blocked")):
                self.assertFalse(bot.run_once(CFG, db))
        finally:
            db.close()
        self.assertFalse(os.path.exists(os.environ["DEAL_FEED"]))

    def test_dry_run_writes_nothing(self):
        self.run_scan([listing("1", 400)], dry=True)
        self.assertFalse(os.path.exists(os.environ["DEAL_FEED"]))

    def test_no_telegram_sender_exists(self):
        for name in ("tg", "send", "format_deal", "get_chat_id"):
            self.assertFalse(hasattr(bot, name), name)

    def test_unknown_category_key_in_cached_feed_is_ignored(self):
        cached = {
            "updatedAt": None,
            "deals": [{
                "listing_id": "missing-q",
                "category_key": "totally-unknown",
                "title": "PS5 console",
                "description": "",
                "price": 430,
                "listing_url": "https://www.marktplaats.nl/v/missing-q",
                "status": "candidate",
            }],
        }
        with open(os.environ["DEAL_FEED"], "w", encoding="utf-8") as handle:
            json.dump(cached, handle)
        db = bot.open_db()
        try:
            self.assertTrue(self.run_scan([], dry=False))
        finally:
            db.close()
        self.assertEqual(bot.load_feed()["deals"], [])

    def test_external_website_links_are_rejected_and_email_is_allowed(self):
        now = datetime.now(timezone.utc).isoformat()
        linked = listing("linked", 150, now)
        linked["description"] = "Visit our shop https://example-store.nl/product"
        clean = listing("clean", 150, now)
        clean["description"] = "See our listing on https://www.marktplaats.nl/v/clean"
        self.assertTrue(self.run_scan([linked, clean]))
        self.assertEqual([item["listing_id"] for item in bot.load_feed()["deals"]], ["clean"])
        self.assertTrue(bot.has_external_website_link("shop.example.nl"))
        self.assertFalse(bot.has_external_website_link("seller@gmail.com"))

    def test_iphone_64gb_160_euro_is_unprofitable_at_127_market_median(self):
        cfg={"profitability":{"market_resale_factor":0.95,"buyer_negotiation_rate":0.04,"selling_fee_rate":0.08,"fixed_selling_cost_eur":10,"min_profit_eur":40,"min_roi":0.2}}
        result=bot.calculate_resale_economics({"min_profit_eur":55,"min_roi":0.25},160,127,12,"marktplaats",cfg=cfg)
        self.assertFalse(result["profitable"])
        self.assertLess(result["estimated_profit"],-60)

    def test_iphone_variants_and_storage_do_not_share_market_group(self):
        with open(os.path.join(ROOT,"config.json"),encoding="utf-8") as handle: config=json.load(handle)
        q=next(q for q in config["queries"] if q["key"]=="iphone-12")
        self.assertEqual(bot.group_of(q,"iPhone 12 64GB"),"64gb")
        self.assertEqual(bot.group_of(q,"iPhone 12 Pro 128GB"),"128gb-pro")
        self.assertEqual(bot.group_of(q,"iPhone 12 without storage"),"unknown")

    def test_camera_categories_use_model_specific_filters(self):
        with open(os.path.join(ROOT,"config.json"),encoding="utf-8") as handle: config=json.load(handle)
        sony=next(q for q in config["queries"] if q["key"]=="camera-sony")
        canon=next(q for q in config["queries"] if q["key"]=="camera-canon")
        self.assertTrue(bot.title_matches_query(sony,"Sony A7 IV systeemcamera body"))
        self.assertFalse(bot.title_matches_query(sony,"Sony camera tas"))
        self.assertTrue(bot.title_matches_query(canon,"Canon EOS R6 Mark II body"))

    def test_prices_above_5000_are_not_blocked_by_a_global_cap(self):
        q={"min_price":1}
        item={"title":"Sony camera body","id":"x","price":25000,"ptype":"FIXED","dist_km":1,"external_link":False}
        self.assertIsNone(bot.primary_rejection(q,item,{"distance_km":50}))

    def test_nationwide_search_does_not_reject_listings_by_old_centre_distance(self):
        q={"min_price":1}
        item={"title":"Sony camera body","id":"x","price":25000,"ptype":"FIXED","dist_km":340,"external_link":False}
        self.assertIsNone(bot.primary_rejection(q,item,{"distance_km":50,"nationwide_search":True}))
        self.assertEqual(bot.primary_rejection(q,item,{"distance_km":50,"nationwide_search":False}),"distance")

    def test_rayban_gen2_accepts_wayfarer_and_rw4012_variants(self):
        with open(os.path.join(ROOT,"config.json"),encoding="utf-8") as handle: config=json.load(handle)
        q=next(q for q in config["queries"] if q["key"]=="rayban")
        self.assertTrue(bot.title_matches_query(q,"Ray-Ban Meta Wayfarer Gen 2 RW4012 Matte Zwart"))
        self.assertTrue(bot.title_matches_query(q,"Ray-Ban Meta Gen 2 RW4012"))
        self.assertTrue(bot.title_matches_query(q,"Rayban Meta Wayfarer Gen 2"))
        self.assertFalse(bot.title_matches_query(q,"Ray-Ban Meta Wayfarer Gen 1 RW4006"))
        self.assertEqual(bot.group_of(q,"Ray-Ban Meta Gen 2 RW4012"),"wayfarer-gen-2")

    def test_ai_reviews_are_cached_until_listing_text_changes(self):
        db = bot.open_db()
        item = {
            "id": "ai-1", "title": "PS5 console",
            "description": "PlayStation 5 disc edition in goede staat",
            "price": 250,
        }
        verdict = {
            "ai-1": {
                "same_product": True, "comparable": True, "is_accessory": False,
                "confidence": 0.98, "variant": "disc", "reason": "Exacte PS5 disc-console",
            }
        }
        try:
            with mock.patch.dict(os.environ, {"OLLAMA_HOST": "http://127.0.0.1:11434"}):
                with mock.patch.object(bot, "request_ai_listing_review", return_value=verdict) as request_ai:
                    first = bot.review_listings_with_ai(db, CFG["queries"][0], [item])
                    second = bot.review_listings_with_ai(db, CFG["queries"][0], [item])
                    self.assertTrue(first["ai-1"]["same_product"])
                    self.assertTrue(second["ai-1"]["comparable"])
                    self.assertEqual(request_ai.call_count, 1)
                    changed = {**item, "description": "PlayStation 5 controller only"}
                    refreshed = bot.review_listings_with_ai(db, CFG["queries"][0], [changed])
                    self.assertIn("ai-1", refreshed)
                    self.assertEqual(request_ai.call_count, 2)
        finally:
            db.close()

    def test_ai_can_confidently_reject_accessory_mismatch(self):
        now = datetime.now(timezone.utc).isoformat()
        seed = [listing(f"ai-seed-{i}", 400, now) for i in range(1, 7)]
        target = listing("ai-accessory", 80, now, title="PS5 controller")
        self.external.set(used=[400] * 6)  # independent market: seeds at 400 are not deals
        def decisions(db, query, items):
            return {
                "ai-accessory": {
                    "same_product": False, "comparable": False, "is_accessory": True,
                    "confidence": 0.99, "variant": "controller",
                    "reason": "Контроллер является аксессуаром, а не консолью",
                }
            }
        db = bot.open_db()
        try:
            with mock.patch.object(bot, "fetch_query", return_value=seed + [target]), \
                 mock.patch.object(bot, "review_listings_with_ai", side_effect=decisions):
                self.assertTrue(bot.run_once(CFG, db, dry=False))
            self.assertEqual(bot.load_feed()["deals"], [])
        finally:
            db.close()

    def test_marktplaats_v2_search_result_is_normalized(self):
        row={"itemId":"m123","title":"Ray-Ban Meta Gen 2 RW4012",
             "priceModel":{"modelType":"fixed","askingPrice":32500},
             "translations":[{"locale":"nl-NL","description":"Wayfarer Gen 2"}],
             "_links":{"mp:advertisement-website-link":{"href":"https://link.marktplaats.nl/m123"}}}
        parsed=bot.parse_listing(row)
        self.assertEqual(parsed["price"],325)
        self.assertEqual(parsed["ptype"],"FIXED")
        self.assertEqual(parsed["id"],"m123")
        self.assertIn("Wayfarer",parsed["text"])

    def test_rayban_meta_wayfarer_without_rayban_brand_word_is_accepted(self):
        with open(os.path.join(ROOT,"config.json"),encoding="utf-8") as handle: config=json.load(handle)
        q=next(q for q in config["queries"] if q["key"]=="rayban")
        self.assertTrue(bot.title_matches_query(q,"Meta Wayfarer Gen 2 RW4012"))

    def test_rayban_code_in_description_is_accepted(self):
        with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as handle:
            config=json.load(handle)
        q=next(q for q in config["queries"] if q["key"]=="rayban")
        row=listing("rb-gen2-description", 230, datetime.now(timezone.utc).isoformat(),
                    title="Ray-Ban Meta Wayfarer slimme bril")
        row["description"]="Modelnummer RW4012, Meta Wayfarer Gen 2"
        item=bot.parse_listing(row)
        self.assertIsNone(bot.primary_rejection(q, item, {
            "distance_km":50
        }))
        self.assertEqual(bot.group_of(q, item["text"]), "wayfarer-gen-2")

    def test_rayban_wayfarer_gen2_without_meta_word_is_accepted(self):
        with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as handle:
            config=json.load(handle)
        q=next(q for q in config["queries"] if q["key"]=="rayban")
        self.assertTrue(bot.title_matches_query(q, "Ray-Ban Wayfarer Gen 2 RW4012 Matte Black"))
        self.assertTrue(bot.title_matches_query(q, "RW4012 601S1Z 50-22"))
        self.assertFalse(bot.title_matches_query(q, "Ray-Ban Wayfarer Gen 1 RW4006"))
        self.assertEqual(bot.group_of(q, "Ray-Ban Wayfarer Gen 2 RW4012"), "wayfarer-gen-2")

    def test_existing_feed_keeps_cached_products_over_800_euros(self):
        os.makedirs(os.path.dirname(os.environ["DEAL_FEED"]), exist_ok=True)
        old_deal = {
            "listing_id": "old-900", "category_key": "ps5", "title": "PS5 console",
            "description": "", "price": 900, "listing_url": "https://www.marktplaats.nl/v/old-900",
            "status": "strong", "estimated_profit": 100, "profit_roi": 0.4,
            "detected_at": datetime.now(timezone.utc).isoformat(),
        }
        zero_deal = {
            "listing_id": "old-zero", "category_key": "ps5", "title": "PS5 console",
            "description": "", "price": 0, "listing_url": "https://www.marktplaats.nl/v/old-zero",
            "status": "candidate", "estimated_profit": 200, "profit_roi": 2.0,
            "detected_at": datetime.now(timezone.utc).isoformat(),
        }
        with open(os.environ["DEAL_FEED"], "w", encoding="utf-8") as handle:
            json.dump({"deals": [old_deal, zero_deal], "updatedAt": None,
                       "valuationVersion": bot.FEED_SCHEMA_VERSION,
                       "scannerVersion": bot.SCANNER_DATA_VERSION}, handle)
        self.assertTrue(self.run_scan([]))
        deals = bot.load_feed()["deals"]
        self.assertEqual([deal["listing_id"] for deal in deals], ["old-900"])


    def test_scanner_version_change_preserves_market_observation_history(self):
        db = bot.open_db()
        now = int(time.time())
        db.execute("INSERT INTO listings(id,qkey,grp,title,price,first_seen,last_seen) VALUES(?,?,?,?,?,?,?)", ("historic", "ps5", "all", "PS5 console", 400, now, now))
        db.execute("INSERT OR REPLACE INTO meta(k,v) VALUES('scanner_version','3')")
        db.commit()
        db.close()
        self.assertTrue(self.run_scan([]))
        db = bot.open_db()
        try:
            row = db.execute("SELECT price FROM listings WHERE id='historic'").fetchone()
            self.assertEqual(row[0], 400)
        finally:
            db.close()

    def test_feed_has_no_fixed_500_product_cap(self):
        now = datetime.now(timezone.utc).isoformat()
        feed = {
            "valuationVersion": bot.FEED_SCHEMA_VERSION,
            "scannerVersion": bot.SCANNER_DATA_VERSION,
            "updatedAt": now,
            "deals": [
                {"listing_id": f"cached-{index}", "title": f"PS5 console {index}",
                 "description": "", "price": 200 + index, "market_price": None, "discount": None,
                 "estimated_profit": None, "profit_roi": None, "status": "candidate",
                 "category_key": "ps5", "category_label": "PlayStation 5", "model_group": "all",
                 "listing_url": f"https://www.marktplaats.nl/v/cached-{index}", "warning_flags": [],
                 "posted_at": now, "detected_at": now, "active": True}
                for index in range(525)
            ],
        }
        os.makedirs(os.path.dirname(os.environ["DEAL_FEED"]), exist_ok=True)
        with open(os.environ["DEAL_FEED"], "w", encoding="utf-8") as handle:
            json.dump(feed, handle)
        self.assertTrue(self.run_scan([]))
        self.assertEqual(len(bot.load_feed()["deals"]), 525)

    def test_without_model_groups_other_marktplaats_listings_are_not_compared(self):
        now = datetime.now(timezone.utc).isoformat()
        # Marktplaats is full of listings at 600, but independent shops/platforms say 350-400. This query has no
        # model groups, so the Marktplaats listings may be other models: only the exact-model offers count.
        marktplaats = [listing(f"mp-{i}", 600, now, title="PS5 console") for i in range(8)]
        # 180 of 375 (48%): cheap enough to profit, not so cheap that it needs an authenticity check.
        target = listing("external-deal", 180, now, title="PS5 console")
        self.external.set(used=[350, 360, 370, 380, 390, 400])
        self.assertTrue(self.run_scan(marktplaats + [target]))
        result = next(item for item in bot.load_feed()["deals"] if item["listing_id"] == "external-deal")
        self.assertEqual(result["status"], "strong")
        self.assertEqual(result["price_reference_type"], "market_blend")
        self.assertEqual(result["market_basis"]["method"], "eu")
        self.assertEqual(result["market_value"], 375.0)
        self.assertEqual(result["market_price"], 375.0)
        self.assertEqual(result["marktplaats_median"], 600.0)  # context only
        self.assertTrue(result["market_sources"])
        self.assertFalse(any("marktplaats.nl" in source["url"] or "2dehands" in source["url"] for source in result["market_sources"]))
        self.assertTrue(result["market_checked_at"])

    def test_often_faked_product_is_held_for_an_authenticity_check(self):
        now = datetime.now(timezone.utc).isoformat()
        self.external.set(used=[350, 360, 370, 380, 390, 400])
        faked = json.loads(json.dumps(CFG))
        for query in faked["queries"]:
            query["counterfeit_risk"] = "high"
        db = bot.open_db()
        try:
            with mock.patch.object(bot, "fetch_query", return_value=[listing("maybe-fake", 180, now, title="PS5 console")]):
                self.assertTrue(bot.run_once(faked, db))
        finally:
            db.close()
        result = next(item for item in bot.load_feed()["deals"] if item["listing_id"] == "maybe-fake")
        self.assertEqual(result["status"], "candidate")
        self.assertEqual(result["authenticity"]["verdict"], "check")
        self.assertIsNotNone(result["estimated_profit"])  # the possible profit is still shown
        self.assertTrue(result["evaluation_reason"].startswith("Проверь подлинность"))

    def test_without_independent_prices_marktplaats_is_not_used_as_fallback(self):
        now = datetime.now(timezone.utc).isoformat()
        marktplaats = [listing(f"mp-{i}", 600, now, title="PS5 console") for i in range(10)]
        self.assertTrue(self.run_scan(marktplaats + [listing("cheap", 150, now, title="PS5 console")]))
        result = next(item for item in bot.load_feed()["deals"] if item["listing_id"] == "cheap")
        self.assertEqual(result["status"], "candidate")
        self.assertIsNone(result["market_value"])
        self.assertIsNone(result["estimated_profit"])
        self.assertEqual(result["price_reference_type"], "insufficient_data")

if __name__ == "__main__":
    unittest.main()
