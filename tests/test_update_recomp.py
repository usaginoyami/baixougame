import io
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import update_recomp


class BoundedJsonTests(unittest.TestCase):
    def test_read_json_accepts_response_within_limit(self):
        response = io.BytesIO(b'{"games": []}')
        with patch("update_recomp.urllib.request.urlopen", return_value=response):
            self.assertEqual(
                update_recomp.read_json("https://example.test/catalog", max_bytes=32),
                {"games": []},
            )

    def test_read_json_rejects_response_over_limit(self):
        response = io.BytesIO(b'{"games": []}')
        with patch("update_recomp.urllib.request.urlopen", return_value=response):
            with self.assertRaisesRegex(ValueError, "excede o limite"):
                update_recomp.read_json("https://example.test/catalog", max_bytes=4)


class CatalogRepositoryValidationTests(unittest.TestCase):
    def test_extracts_unique_valid_repositories_only(self):
        catalog = {
            "games": [
                {"repo": "owner/project"},
                {"repo": "owner/project"},
                {"repo": "gl:owner/legacy"},
                {"repo": "../outside"},
                {"repo": "owner/../outside"},
                {"repo": "https://example.test/owner/project"},
                {"repo": None},
                None,
            ]
        }
        self.assertEqual(
            update_recomp.catalog_repositories(catalog),
            ["owner/project"],
        )

    def test_rejects_invalid_catalog_shape(self):
        for catalog in (None, [], {}, {"games": {}}):
            with self.subTest(catalog=catalog):
                with self.assertRaisesRegex(ValueError, "Catálogo externo inválido"):
                    update_recomp.catalog_repositories(catalog)

    def test_rejects_excessive_repository_count(self):
        catalog = {"games": [{"repo": f"owner/project-{i}"} for i in range(3)]}
        with patch.object(update_recomp, "MAX_REPOS", 2):
            with self.assertRaisesRegex(ValueError, "excede o limite"):
                update_recomp.catalog_repositories(catalog)


if __name__ == "__main__":
    unittest.main()
