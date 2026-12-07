import base64
import hashlib
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import build_pages


class GeneratedPageCspTests(unittest.TestCase):
    def test_generated_game_page_has_strict_csp_and_json_ld_hash(self):
        game = {
            "appid": 1,
            "name": "Jogo de teste",
            "slug": "jogo-de-teste",
            "stores": {},
            "history": [],
        }
        data = {"stores": {}, "link_stores": {}}
        site = {"name": "baixougame", "url": "https://baixougame.com.br/"}
        page = build_pages.page_html(game, data, site, "2026-12-07")

        json_ld = re.search(r'<script type="application/ld\+json">(.*?)</script>', page, re.S)
        csp = re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"]+)"', page)
        self.assertIsNotNone(json_ld)
        self.assertIsNotNone(csp)

        digest = base64.b64encode(hashlib.sha256(json_ld.group(1).encode("utf-8")).digest()).decode("ascii")
        policy = csp.group(1)
        self.assertIn("default-src 'none'", policy)
        self.assertIn("object-src 'none'", policy)
        self.assertIn(f"'sha256-{digest}'", policy)
        self.assertNotIn("'unsafe-inline'", policy.split("script-src ", 1)[1].split(";", 1)[0])


if __name__ == "__main__":
    unittest.main()
