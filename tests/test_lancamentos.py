import re
import unittest
from pathlib import Path
from urllib.parse import urlparse


ROOT = Path(__file__).resolve().parents[1]
# Mesmos hosts de imagem liberados no CSP de lancamentos/index.html.
IMG_HOSTS = {
    "shared.akamai.steamstatic.com",
    "cdn.cloudflare.steamstatic.com",
    "cdn.akamai.steamstatic.com",
    "steamcdn-a.akamaihd.net",
}


class LancamentosCapasTests(unittest.TestCase):
    def test_todo_lancamento_tem_capa_valida(self):
        dados = (ROOT / "lancamentos" / "dados.js").read_text(encoding="utf-8")
        jogos = re.findall(r'\{\s*data:.*?\}', dados, flags=re.S)
        self.assertGreater(len(jogos), 0)
        for jogo in jogos:
            titulo = re.search(r'titulo:\s*"([^"]+)"', jogo).group(1)
            imagem = re.search(r'imagem:\s*"([^"]+)"', jogo)
            self.assertIsNotNone(imagem, f"{titulo} sem imagem")
            src = imagem.group(1)
            if src.startswith("capas/"):
                self.assertTrue(
                    (ROOT / "lancamentos" / src).is_file(),
                    f"{titulo}: arquivo local {src} não existe",
                )
            else:
                url = urlparse(src)
                self.assertEqual(url.scheme, "https", titulo)
                self.assertIn(url.hostname, IMG_HOSTS, f"{titulo}: host fora do CSP")

    def test_pagina_renderiza_capa(self):
        app = (ROOT / "lancamentos" / "app.js").read_text(encoding="utf-8")
        self.assertIn("lc-cover", app)
        self.assertIn("j.imagem", app)
        style = (ROOT / "style.css").read_text(encoding="utf-8")
        self.assertIn(".lc-cover", style)


if __name__ == "__main__":
    unittest.main()
