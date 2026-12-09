import io
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import update_prices


class CoverUrlValidationTests(unittest.TestCase):
    def test_accepts_official_hosts(self):
        urls = [
            "https://steamstatic.com/steam/apps/1/header.jpg",
            "https://cdn.steamstatic.com/steam/apps/1/header.jpg",
            "https://steamcdn-a.akamaihd.net/steam/apps/1/header.jpg",
        ]
        for url in urls:
            with self.subTest(url=url):
                self.assertTrue(update_prices.is_allowed_cover_url(url))

    def test_rejects_lookalike_and_untrusted_hosts(self):
        urls = [
            "https://evilsteamstatic.com/header.jpg",
            "https://steamstatic.com.evil.example/header.jpg",
            "https://evil.example/steamstatic.com/header.jpg",
            "http://steamstatic.com/header.jpg",
            "https://steamstatic.com:8443/header.jpg",
            "https://user@evil.example/steamstatic.com/header.jpg",
            "javascript://steamstatic.com/header.jpg",
            "not a URL",
        ]
        for url in urls:
            with self.subTest(url=url):
                self.assertFalse(update_prices.is_allowed_cover_url(url))


class FetchJsonLimitTests(unittest.TestCase):
    def test_fetch_json_accepts_valid_response_within_limit(self):
        response = io.BytesIO(b'{"ok": true}')
        with patch("update_prices.urllib.request.urlopen", return_value=response):
            self.assertEqual(update_prices.fetch_json("https://example.test/data"), {"ok": True})

    def test_fetch_json_rejects_response_over_limit(self):
        response = io.BytesIO(b'{"too": "large"}')
        with patch.object(update_prices, "MAX_JSON_BYTES", 8):
            with patch("update_prices.urllib.request.urlopen", return_value=response):
                with self.assertRaisesRegex(ValueError, "excede o limite"):
                    update_prices.fetch_json("https://example.test/data")


if __name__ == "__main__":
    unittest.main()
