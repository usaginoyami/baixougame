import sys
import unittest
from pathlib import Path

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


if __name__ == "__main__":
    unittest.main()
