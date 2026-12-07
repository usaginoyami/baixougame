import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class PublicSectionCspTests(unittest.TestCase):
    def test_launches_page_uses_local_script_and_csp(self):
        page = (ROOT / "lancamentos" / "index.html").read_text(encoding="utf-8")
        self.assertIn('script-src \'self\' https://static.cloudflareinsights.com', page)
        self.assertIn('<script src="app.js"></script>', page)
        self.assertNotRegex(page, r'<script>(?!\s*</script>)')

    def test_recomp_page_allows_catalog_origin_and_uses_local_script(self):
        page = (ROOT / "recomp" / "index.html").read_text(encoding="utf-8")
        self.assertIn('connect-src \'self\' https://raw.githubusercontent.com', page)
        self.assertIn('<script src="app.js"></script>', page)
        self.assertNotRegex(page, r'<script>(?!\s*</script>)')


if __name__ == "__main__":
    unittest.main()
