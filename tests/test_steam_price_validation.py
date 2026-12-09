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

    def test_fetch_steam_rejects_malformed_top_level_response(self):
        with patch.object(update_prices, "fetch_json", return_value=[]):
            with self.assertRaisesRegex(ValueError, "objeto JSON"):
                update_prices.fetch_steam([123])

    def test_fetch_steam_ignores_unpriced_game(self):
        payload = {"123": {"success": True, "data": {"type": "game"}}}
        with patch.object(update_prices, "fetch_json", return_value=payload):
            self.assertEqual(update_prices.fetch_steam([123]), {})

    def test_fetch_steam_rejects_invalid_price_instead_of_publishing_it(self):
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
            with self.assertRaisesRegex(ValueError, "fora do intervalo"):
                update_prices.fetch_steam([123])

    def test_fetch_steam_rejects_invalid_appids(self):
        for appids in ([0], [-1], [True], ["123"]):
            with self.subTest(appids=appids):
                with self.assertRaisesRegex(ValueError, "appids inválida"):
                    update_prices.fetch_steam(appids)

    def test_fetch_steam_rejects_response_missing_requested_appid(self):
        with patch.object(update_prices, "fetch_json", return_value={}):
            with self.assertRaisesRegex(ValueError, "appid 123 ausente"):
                update_prices.fetch_steam([123])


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
