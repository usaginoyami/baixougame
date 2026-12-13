import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import build_pages
import update_prices


class SecurityHardeningTests(unittest.TestCase):
    def test_affiliate_urls_require_https_without_credentials_or_custom_ports(self):
        self.assertTrue(update_prices.safe_https_url("https://www.nuuvem.com/item"))
        self.assertFalse(update_prices.safe_https_url("http://www.nuuvem.com/item"))
        self.assertFalse(update_prices.safe_https_url("https://user:pass@www.nuuvem.com/item"))
        self.assertFalse(update_prices.safe_https_url("https://www.nuuvem.com:8443/item"))

    def test_analytics_tag_rejects_untrusted_script_hosts_and_attribute_names(self):
        tag = build_pages.analytics_tag({
            "analytics": {
                "src": "https://static.cloudflareinsights.com/beacon.min.js",
                "attrs": {
                    "data-cf-beacon": '" onerror="alert(1)',
                    "onload": "alert(1)",
                },
            }
        })
        self.assertIn("static.cloudflareinsights.com/beacon.min.js", tag)
        self.assertIn("data-cf-beacon=", tag)
        self.assertNotIn(' onerror="', tag)
        self.assertNotIn(' onload="', tag)
        self.assertEqual(build_pages.analytics_tag({"analytics": {"src": "https://evil.example/x.js"}}), "")

    def test_markdown_summary_escapes_untrusted_game_names(self):
        rendered = update_prices.markdown_inline("[game](<https://evil.example>) <img>")
        self.assertIn("\\<img\\>", rendered)
        self.assertIn("\\[game\\]", rendered)
        self.assertIn("\\\\[", rendered)


if __name__ == "__main__":
    unittest.main()
