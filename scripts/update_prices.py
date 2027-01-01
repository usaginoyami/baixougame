#!/usr/bin/env python3
"""Atualiza data/games.json com os preços em reais (BRL) da Steam Brasil.

Uso:  python scripts/update_prices.py

O script faz duas coisas:

1. Descobre jogos novos. Olha as promoções em destaque da Steam Brasil e
   cadastra em data/discovered.json os jogos com desconto grande que ainda
   não estão no site (veja as constantes DISCOVER, MIN_DISCOUNT etc.).
2. Consulta o preço atual de todos os jogos (data/watchlist.json, a sua lista
   manual, mais data/discovered.json) e grava em data/games.json. O histórico
   só ganha uma linha nova quando algum preço muda.

Só usa a biblioteca padrão do Python (nada para instalar).
"""
import json
import os
import re
import sys
import unicodedata
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
WATCHLIST = ROOT / "data" / "watchlist.json"    # sua lista manual (você edita)
DISCOVERED = ROOT / "data" / "discovered.json"  # jogos cadastrados pelo script
IGNORED = ROOT / "data" / "ignored.json"        # appids que nunca devem entrar
OUT = ROOT / "data" / "games.json"

BATCH = 20      # jogos por requisição de preço
PAUSE = 2.0     # segundos entre requisições, para não sobrecarregar a loja
TZ = ZoneInfo("America/Sao_Paulo")
USER_AGENT = "baixougame/1.0"
MAX_JSON_BYTES = 8 * 1024 * 1024  # limite por resposta das APIs externas

# Descoberta automática de jogos
DISCOVER = os.environ.get("BAIXOUGAME_DISCOVER", "1") != "0"  # False desliga a descoberta
MIN_DISCOUNT = 50       # só cadastra jogos com pelo menos esse desconto (%)
MAX_NEW_PER_RUN = 10    # limite de jogos novos por execução
MAX_COVERS_PER_RUN = 40  # capas buscadas por execução (as já salvas não são buscadas de novo)
COVER_HOSTS = ("steamstatic.com", "steamcdn-a.akamaihd.net")
MAX_GAMES = 300         # limite total de jogos no site (manuais + descobertos)

# Lojas coletadas. Para somar outra loja, crie uma função parecida com
# fetch_steam() e registre aqui (veja o README).
STORE_NAMES = {"steam": "Steam"}

# Lojas que só ganham um botão com o seu link de afiliado, sem preço no site.
# O link de cada jogo vai em data/watchlist.json, no campo "links".
LINK_STORES = {"nuuvem": "Nuuvem", "gmg": "Green Man Gaming"}


def fetch_json(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        body = resp.read(MAX_JSON_BYTES + 1)
    if len(body) > MAX_JSON_BYTES:
        raise ValueError(f"Resposta JSON excede o limite de {MAX_JSON_BYTES} bytes.")
    return json.loads(body)


def parse_price_overview(price_overview, appid):
    """Valida o objeto de preço da Steam; valores monetários chegam em centavos."""
    if not isinstance(price_overview, dict):
        raise ValueError(f"Resposta de preço inválida para o appid {appid}.")
    fields = ("final", "initial", "discount_percent")
    values = [price_overview.get(key) for key in fields]
    if any(not isinstance(value, int) or isinstance(value, bool) for value in values):
        raise ValueError(f"Campos monetários inválidos para o appid {appid}.")
    final, initial, cut = values
    if final < 0 or initial < 0 or final > initial or not 0 <= cut <= 100:
        raise ValueError(f"Valores de preço fora do intervalo para o appid {appid}.")
    if initial == 0 and cut != 0:
        raise ValueError(f"Desconto incompatível com preço inicial para o appid {appid}.")
    return {
        "price": final / 100,
        "regular": initial / 100,
        "cut": cut,
        "url": f"https://store.steampowered.com/app/{appid}/",
    }


def _steam_entry_price(appid, entry):
    """Preço de uma entrada da Steam; None se ela não tem preço.

    Levanta ValueError se a entrada é inválida (success=false, data vazio
    ou price_overview fora do esperado), para o chamador isolar o appid.
    """
    if not isinstance(entry, dict):
        raise ValueError(f"resposta inválida para o appid {appid}")
    if entry.get("success") is not True:
        raise ValueError(f"success=false para o appid {appid}")
    data = entry.get("data")
    if isinstance(data, list) and not data:
        raise ValueError(f"data vazio para o appid {appid}")
    if not isinstance(data, dict):
        raise ValueError(f"dados inválidos para o appid {appid}")
    overview = data.get("price_overview")
    if overview is None:
        return None  # grátis ou ainda sem preço
    return parse_price_overview(appid, overview)


def _fetch_steam_payload(appids):
    query = urllib.parse.urlencode({
        "appids": ",".join(str(appid) for appid in appids),
        "cc": "br",
        "filters": "price_overview",
    })
    payload = fetch_json(f"https://store.steampowered.com/api/appdetails?{query}")
    if not isinstance(payload, dict):
        raise ValueError("resposta de preços da Steam não é um objeto JSON")
    return payload


def fetch_steam(appids):
    """Preços da Steam Brasil para os appids pedidos.

    Retorna (found, failed): found é {appid: {"price": centavos,
    "regular": centavos, "cut": %}} e failed é o conjunto de appids que
    não puderam ser precificados (ausentes, inválidos ou erro de rede),
    mesmo após re-tentar um a um. Um appid inválido não derruba o lote:
    os demais jogos do lote recebem o preço novo normalmente, e só quem
    falhou mantém o preço anterior. Jogos grátis ou não lançados
    simplesmente não aparecem em nenhum dos dois.
    """
    if (not isinstance(appids, (list, tuple)) or not appids or
            any(type(appid) is not int or appid <= 0 for appid in appids)):
        raise ValueError("Lista de appids inválida para a Steam.")
    found = {}
    failed = set()
    retry = []
    try:
        payload = _fetch_steam_payload(appids)
    except Exception as exc:  # rede fora, limite de requisições etc.
        print(f"Lote Steam falhou ({exc}); re-tentando appid a appid.",
              file=sys.stderr)
        retry = list(appids)
    else:
        for appid in appids:
            if str(appid) not in payload:
                retry.append(appid)
                continue
            try:
                price = _steam_entry_price(appid, payload[str(appid)])
            except ValueError:
                retry.append(appid)
                continue
            if price is not None:
                found[appid] = price
    for appid in retry:
        try:
            payload = _fetch_steam_payload([appid])
            if str(appid) not in payload:
                raise ValueError(f"appid {appid} ausente na resposta individual")
            price = _steam_entry_price(appid, payload[str(appid)])
        except Exception as exc:
            failed.add(appid)
            print(f"Sem preço para o appid {appid}: {exc}", file=sys.stderr)
        else:
            if price is not None:
                found[appid] = price
            else:
                failed.add(appid)
                print(f"Sem preço para o appid {appid}: sem price_overview "
                      "na resposta individual", file=sys.stderr)
    return found, failed


def fetch_cover(appid):
    """Endereço real da capa. Jogos novos usam um caminho com código (hash) que
    não dá para adivinhar, então perguntamos à Steam. Devolve None se falhar."""
    qs = urllib.parse.urlencode({"appids": appid, "cc": "br", "filters": "basic"})
    raw = fetch_json(f"https://store.steampowered.com/api/appdetails?{qs}")
    entry = raw.get(str(appid)) or {}
    data = entry.get("data")
    url = data.get("header_image") if isinstance(data, dict) else None
    if not isinstance(url, str):
        return None
    url = url.split("?")[0]
    if is_allowed_cover_url(url):
        return url
    return None


def is_allowed_cover_url(url):
    """Aceita apenas HTTPS nos domínios oficiais de imagens da Steam."""
    try:
        parsed = urllib.parse.urlparse(url)
        host = (parsed.hostname or "").lower().rstrip(".")
        port = parsed.port
    except ValueError:
        return False
    if parsed.scheme != "https" or not host or parsed.username or parsed.password:
        return False
    if port not in (None, 443):
        return False
    return any(host == domain or host.endswith("." + domain) for domain in COVER_HOSTS)


def featured_deals():
    """Promoções em destaque da Steam BR com desconto >= MIN_DISCOUNT.

    Junta todas as listas da vitrine (promoções, mais vendidos, oferta do dia
    etc.) e devolve do maior para o menor desconto.
    """
    raw = fetch_json("https://store.steampowered.com/api/featuredcategories?cc=br&l=portuguese")
    if not isinstance(raw, dict):
        raise ValueError("Resposta inválida da vitrine da Steam.")
    deals = {}
    for source, category in raw.items():
        if not isinstance(category, dict):
            continue
        items = category.get("items") or []
        if not isinstance(items, list):
            continue
        for item in items:
            if not isinstance(item, dict) or item.get("type") != 0 or item.get("discounted") is not True:
                continue
            if item.get("currency") not in (None, "BRL"):
                continue
            cut = item.get("discount_percent")
            appid = item.get("id")
            if (not isinstance(cut, int) or isinstance(cut, bool)
                    or not 0 <= cut <= 100
                    or not isinstance(appid, int) or isinstance(appid, bool) or appid <= 0):
                continue
            if cut < MIN_DISCOUNT:
                continue
            if appid not in deals or cut > deals[appid]["cut"]:
                deals[appid] = {"appid": appid, "name": item.get("name") if isinstance(item.get("name"), str) else "", "cut": cut, "source": source}
    return sorted(deals.values(), key=lambda d: -d["cut"])


def game_name_if_game(appid):
    """Nome do jogo, ou None se não for um jogo pago (DLC, trilha, demo...)."""
    raw = fetch_json(f"https://store.steampowered.com/api/appdetails?appids={appid}&cc=br&l=portuguese")
    entry = raw.get(str(appid)) or {}
    data = entry.get("data")
    if not entry.get("success") or not isinstance(data, dict):
        return None
    if data.get("type") != "game" or data.get("is_free"):
        return None
    return data.get("name") or ""


def discover(known, ignored, room, today):
    """Devolve a lista de jogos novos a cadastrar (respeitando os limites)."""
    added = []
    for deal in featured_deals():
        if len(added) >= min(MAX_NEW_PER_RUN, room):
            break
        if deal["appid"] in known or deal["appid"] in ignored:
            continue
        try:
            name = game_name_if_game(deal["appid"])
        except Exception as exc:
            print(f"Não consegui conferir o jogo {deal['appid']}: {exc}", file=sys.stderr)
            name = None
        time.sleep(PAUSE)
        if name is None:
            continue  # não é jogo (ou a conferência falhou): fica de fora
        added.append({
            "appid": deal["appid"],
            "name": name or deal["name"],
            "added": today,
            "via": deal["source"],
        })
    return added


def load_list(path):
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def safe_https_url(value):
    """Aceita apenas URLs HTTPS sem credenciais ou portas não padrão."""
    try:
        parsed = urllib.parse.urlsplit(str(value))
        return (parsed.scheme == "https" and bool(parsed.hostname)
                and parsed.username is None and parsed.password is None
                and parsed.port in (None, 443))
    except (TypeError, ValueError):
        return False

def markdown_inline(value):
    """Escapa texto externo para que nomes não virem Markdown/HTML no resumo."""
    special = set("\\`*_{}[]()#+.!|<>")
    return "".join("\\" + char if char in special else char for char in str(value))

def write_summary(lines):
    """Escreve no resumo da execução do GitHub Actions, se estiver rodando lá."""
    target = os.environ.get("GITHUB_STEP_SUMMARY")
    if target and lines:
        with open(target, "a", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")


def slugify(name):
    """'Baldur's Gate 3' -> 'baldurs-gate-3' (sem acento, só a-z, 0-9 e hífen)."""
    s = unicodedata.normalize("NFKD", name)
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"['’]", "", s)
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def assign_slugs(games):
    """Dá a cada jogo um endereço estável. Quem já tinha slug mantém o mesmo
    (o link de uma página nunca muda); jogo novo usa o nome e, se já existir
    igual, acrescenta o appid."""
    used = {g["slug"] for g in games if g.get("slug")}
    for g in games:
        if g.get("slug"):
            continue
        base = slugify(g["name"]) or "jogo"
        slug = base if base not in used else f"{base}-{g['appid']}"
        used.add(slug)
        g["slug"] = slug


def main():
    watchlist = load_list(WATCHLIST)
    discovered = load_list(DISCOVERED)
    ignored = {int(a) for a in load_list(IGNORED)}
    today = datetime.now(TZ).date().isoformat()

    # jogos que você mandou ignorar saem dos descobertos
    kept = [d for d in discovered if d["appid"] not in ignored]
    if len(kept) != len(discovered):
        discovered = kept
        save_json(DISCOVERED, discovered)

    summary = []
    if DISCOVER:
        known = {i["appid"] for i in watchlist} | {d["appid"] for d in discovered}
        room = MAX_GAMES - len(known)
        if room <= 0:
            print(f"Limite de {MAX_GAMES} jogos atingido; descoberta pulada.")
        else:
            try:
                new = discover(known, ignored, room, today)
            except Exception as exc:  # a descoberta nunca derruba a coleta de preços
                print(f"Descoberta falhou (os preços seguem normalmente): {exc}", file=sys.stderr)
                new = []
            if new:
                discovered.extend(new)
                save_json(DISCOVERED, discovered)
                print(f"{len(new)} jogo(s) novo(s) cadastrado(s):")
                summary.append(f"### Jogos novos ({len(new)})")
                for g in new:
                    print(f"  + {g['name']} ({g['appid']})")
                    summary.append(f"- {markdown_inline(g['name'])} (`{g['appid']}`)")
            else:
                print("Nenhum jogo novo encontrado nas promoções.")

    manual_ids = {i["appid"] for i in watchlist}
    items = list(watchlist) + [d for d in discovered if d["appid"] not in manual_ids]

    previous = {}
    if OUT.exists():
        old = json.loads(OUT.read_text(encoding="utf-8"))
        if not old.get("sample"):  # dados de exemplo não viram histórico real
            previous = {g["appid"]: g for g in old.get("games", [])}

    appids = [item["appid"] for item in items]
    steam = {}
    failed_appids = set()
    batches = [appids[i:i + BATCH] for i in range(0, len(appids), BATCH)]

    for n, batch in enumerate(batches):
        found, failed = fetch_steam(batch)
        steam.update(found)
        failed_appids.update(failed)
        if failed:
            print(f"Lote {n + 1}/{len(batches)}: {len(failed)} appid(s) sem "
                  f"preço novo: {sorted(failed)}", file=sys.stderr)
        if n < len(batches) - 1:
            time.sleep(PAUSE)

    if appids and not steam and len(failed_appids) == len(appids):
        print("Nenhum preço obtido; arquivo mantido como estava.", file=sys.stderr)
        sys.exit(1)

    games = []
    for item in items:
        appid = item["appid"]
        game = previous.get(appid, {"appid": appid, "history": []})
        game["name"] = item["name"]

        links = {k: v for k, v in (item.get("links") or {}).items() if k in LINK_STORES and safe_https_url(v)}
        if links:
            game["links"] = links
        else:
            game.pop("links", None)

        stores = {}
        if appid in steam:
            stores["steam"] = steam[appid]
        elif appid in previous and appid in failed_appids:
            stores = game.get("stores", {})  # coleta falhou só para este jogo: mantém o último preço
        game["stores"] = stores

        snapshot = {key: info["price"] for key, info in stores.items()}
        history = game.setdefault("history", [])
        if snapshot and (not history or history[-1]["p"] != snapshot):
            history.append({"d": today, "p": snapshot})
        games.append(game)

    # capa: guarda o endereço real de cada jogo (só busca os que ainda não têm)
    asked = 0
    for g in games:
        if g.get("cover") or asked >= MAX_COVERS_PER_RUN:
            continue
        if asked:
            time.sleep(PAUSE)
        asked += 1
        try:
            cover = fetch_cover(g["appid"])
        except Exception as exc:  # sem capa salva, o site usa o endereço padrão
            print(f"Capa de {g['appid']} não obtida: {exc}", file=sys.stderr)
            continue
        if cover:
            g["cover"] = cover

    games.sort(key=lambda g: g["name"].lower())
    assign_slugs(games)
    result = {
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "currency": "BRL",
        "sample": False,
        "stores": STORE_NAMES,
        "link_stores": LINK_STORES,
        "games": games,
    }
    save_json(OUT, result)
    priced = sum(1 for g in games if g["stores"])
    print(f"{priced}/{len(games)} jogos com preço. Salvo em {OUT}.")
    write_summary(summary)


if __name__ == "__main__":
    main()
