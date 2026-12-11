import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class PublicSectionCspTests(unittest.TestCase):
    def test_launches_page_uses_local_script_and_csp(self):
        page = (ROOT / "lancamentos" / "index.html").read_text(encoding="utf-8")
        self.assertIn('script-src \'self\' https://static.cloudflareinsights.com', page)
        self.assertIn('<script src="app.js"></script>', page)
        self.assertNotRegex(page, r'<script>(?!\\s*</script>)')

    def test_recomp_page_allows_catalog_origin_and_uses_local_script(self):
        page = (ROOT / "recomp" / "index.html").read_text(encoding="utf-8")
        self.assertIn('connect-src \'self\' https://raw.githubusercontent.com', page)
        self.assertIn('<script src="app.js"></script>', page)
        self.assertNotRegex(page, r'<script>(?!\\s*</script>)')

    def test_bulk_admin_page_has_restrictive_default_policy(self):
        page = (ROOT / "admin" / "index.html").read_text(encoding="utf-8")
        csp = re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"]+)"', page)
        self.assertIsNotNone(csp)
        policy = csp.group(1)
        for directive in (
            "default-src 'none'",
            "object-src 'none'",
            "base-uri 'none'",
            "form-action 'none'",
            "script-src 'self' https://static.cloudflareinsights.com",
            "connect-src 'self' https://api.github.com https://cloudflareinsights.com",
        ):
            self.assertIn(directive, policy)


if __name__ == "__main__":
    unittest.main()
