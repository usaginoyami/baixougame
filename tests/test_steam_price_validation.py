import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import update_prices


class SteamPriceValidationTests(unittest.TestCase):
    def test_parses_valid_brl_prices_from_cents(self):
        result = update_prices.parse_price_overview(
            {"final": 4990, "initial": 9990, "discount_percent": 50},
            123,
        )
        self.assertEqual(
            result,
            {
                "price": 49.9,
                "regular": 99.9,
                "cut": 50,
                "url": "https://store.steampowered.com/app/123/",
            },
        )

    def test_rejects_missing_or_non_integer_price_fields(self):
        invalid = [
            {},
            {"final": "4990", "initial": 9990, "discount_percent": 50},
            {"final": True, "initial": 9990, "discount_percent": 50},
            {"final": 4990, "initial": 9990.0, "discount_percent": 50},
            {"final": 4990, "initial": 9990, "discount_percent": "50"},
        ]
        for value in invalid:
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    update_prices.parse_price_overview(value, 123)

    def test_rejects_negative_inverted_and_out_of_range_values(self):
        invalid = [
            {"final": -1, "initial": 9990, "discount_percent": 50},
            {"final": 10000, "initial": 9990, "discount_percent": 0},
            {"final": 4990, "initial": 9990, "discount_percent": 101},
            {"final": 0, "initial": 0, "discount_percent": 50},
        ]
        for value in invalid:
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    update_prices.parse_price_overview(value, 123)

    def test_fetch_steam_isolates_malformed_top_level_response(self):
        with patch.object(update_prices, "fetch_json", return_value=[]):
            found, failed = update_prices.fetch_steam([123])
        self.assertEqual(found, {})
        self.assertEqual(failed, {123})

    def test_fetch_steam_ignores_unpriced_game(self):
        payload = {"123": {"success": True, "data": {"type": "game"}}}
        with patch.object(update_prices, "fetch_json", return_value=payload):
            self.assertEqual(update_prices.fetch_steam([123]), ({}, set()))

    def test_fetch_steam_isolates_invalid_price(self):
        payload = {
            "123": {
                "success": True,
                "data": {
                    "price_overview": {
                        "final": 10000,
                        "initial": 9990,
                        "discount_percent": 0,
                    }
                },
            }
        }
        with patch.object(update_prices, "fetch_json", return_value=payload):
            found, failed = update_prices.fetch_steam([123])
        self.assertEqual(found, {})
        self.assertEqual(failed, {123})

    def test_fetch_steam_rejects_invalid_appids(self):
        for appids in ([0], [-1], [True], ["123"]):
            with self.subTest(appids=appids):
                with self.assertRaisesRegex(ValueError, "appids inválida"):
                    update_prices.fetch_steam(appids)

    def test_fetch_steam_isolates_missing_appid(self):
        with patch.object(update_prices, "fetch_json", return_value={}):
            found, failed = update_prices.fetch_steam([123])
        self.assertEqual(found, {})
        self.assertEqual(failed, {123})

    def test_invalid_appid_does_not_discard_batch(self):
        valid = {
            "success": True,
            "data": {"price_overview": {"final": 299, "initial": 2999,
                                        "discount_percent": 90}},
        }
        batch = {"218620": valid, "71340": {"success": False, "data": []}}

        def fake_fetch(url):
            if "71340" in url and "218620" not in url:
                return {"71340": {"success": False, "data": []}}
            if "999999" in url and "218620" not in url:
                return {}
            return batch

        with patch.object(update_prices, "fetch_json", side_effect=fake_fetch):
            found, failed = update_prices.fetch_steam([218620, 71340, 999999])
        self.assertEqual(found[218620]["price"], 2.99)
        self.assertEqual(set(found), {218620})
        self.assertEqual(failed, {71340, 999999})

    def test_batch_network_failure_retries_each_appid(self):
        valid = {
            "success": True,
            "data": {"price_overview": {"final": 4990, "initial": 9990,
                                        "discount_percent": 50}},
        }

        def fake_fetch(url):
            if "123%2C124" in url or "123,124" in url:
                raise OSError("rede fora")
            appid = "123" if "appids=123" in url else "124"
            return {appid: valid}

        with patch.object(update_prices, "fetch_json", side_effect=fake_fetch):
            found, failed = update_prices.fetch_steam([123, 124])
        self.assertEqual(set(found), {123, 124})
        self.assertEqual(failed, set())


class FeaturedDealValidationTests(unittest.TestCase):
    def test_only_accepts_valid_discount_and_positive_appid(self):
        payload = {
            "specials": {
                "items": [
                    {"type": 0, "discounted": True, "currency": "BRL",
                     "discount_percent": 75, "id": 123, "name": "Game"},
                    {"type": 0, "discounted": True, "currency": "BRL",
                     "discount_percent": 150, "id": 124, "name": "Bad discount"},
                    {"type": 0, "discounted": True, "currency": "BRL",
                     "discount_percent": 80, "id": -1, "name": "Bad appid"},
                    {"type": 0, "discounted": True, "currency": "USD",
                     "discount_percent": 90, "id": 125, "name": "Wrong currency"},
                ]
            }
        }
        with patch.object(update_prices, "fetch_json", return_value=payload):
            self.assertEqual(
                update_prices.featured_deals(),
                [{"appid": 123, "name": "Game", "cut": 75, "source": "specials"}],
            )

    def test_rejects_non_object_featured_response(self):
        with patch.object(update_prices, "fetch_json", return_value=[]):
            with self.assertRaisesRegex(ValueError, "vitrine da Steam"):
                update_prices.featured_deals()


if __name__ == "__main__":
    unittest.main()
