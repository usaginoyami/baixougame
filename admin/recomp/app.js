"use strict";
// Usagi Curador: edita catalog/catalog.json do repositório pelo celular e publica num único commit.
const REPO = "usaginoyami/UsagiGameLauncher", BRANCH = "main", DIR = "catalog";
const RAW = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${DIR}/`;
const API = "https://api.github.com";
const PUBLISHER_API = "https://publisher.baixougame.com.br";
const PLATFORMS = ["N64","Xbox 360","Xbox One","Xbox","PS4","PS3","PS2","PS1","PSP","GameCube","Wii","Switch","Dreamcast","SNES","NES","Game Boy","GBA","DS","Outros"];
const TARGETS = ["Windows","Linux","macOS","Android","Switch","Portátil ARM64","Navegador"];
// "Portado para" aceita várias plataformas: no catálogo vira texto "Windows, Switch"; vazio = só Windows.
const KNOWN_TARGETS = new Map(TARGETS.map(t => [t.toLowerCase(), t]));
const splitTargets = v => {
  const out = [];
  for (const raw of Array.isArray(v) ? v : String(v || "").split(/[,;]/)) {
    const t = String(raw).trim().replace(/\s+/g, " ").slice(0, 30), name = KNOWN_TARGETS.get(t.toLowerCase()) || t;
    if (name && !out.some(o => o.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  return out.slice(0, 8);
};
const joinTargets = v => { const t = splitTargets(v); return t.length === 1 && t[0] === "Windows" ? "" : t.join(", "); };
const GUESS = [["N64",/\bn64\b|nintendo ?64/i],["Xbox 360",/xbox ?360|xenon/i],["Xbox One",/xbox ?one/i],["PS4",/\bps4\b|playstation ?4/i],
  ["PS3",/\bps3\b|playstation ?3/i],["PSP",/\bpsp\b/i],["Dreamcast",/dreamcast/i],["SNES",/\bsnes\b|super nintendo/i],["NES",/\bnes\b|famicom/i],
  ["PS2",/\bps2\b|playstation ?2/i],["PS1",/\bps1\b|\bpsx\b|playstation ?1/i],["GameCube",/game ?cube|\bgcn\b/i],["Wii",/\bwii\b/i],
  ["Switch",/nintendo switch|\bswitch\b/i],["GBA",/\bgba\b/i],["Game Boy",/game ?boy/i],["DS",/\bnds\b|nintendo ds/i],["Xbox",/\bxbox\b/i]];

const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v; else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, ""); else if (v !== false && v != null) n.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(c));
  return n;
};
const S = { games: [], sha: "", dirty: new Map(), newCovers: new Map(), gone: new Set(), loaded: false };
const keyOf = g => g.repo.toLowerCase();
const coverFile = key => "covers/" + key.replace(/[^a-z0-9._-]/g, "_").slice(0, 70) + ".jpg";
const isExt = g => g.repo.toLowerCase().startsWith("ext/");

function toast(msg, ms = 3500) {
  const t = $("#toast"); t.textContent = msg; t.style.display = "block";
  clearTimeout(toast.id); toast.id = setTimeout(() => { t.style.display = "none"; }, ms);
}

// ------------------------------------------------------------------ GitHub
async function gh(path, opts = {}) {
  const { allow404, ...init } = opts;
  const headers = { Accept: "application/vnd.github+json", ...(init.headers || {}) };
  const r = await fetch(API + path, { ...init, headers });
  if (r.status === 404 && allow404) return null;
  if (!r.ok) throw new Error(`GitHub respondeu ${r.status}.`);
  return r.status === 204 ? null : r.json();
}
const b64utf8 = s => { const b = new TextEncoder().encode(s); let bin = ""; b.forEach(x => bin += String.fromCharCode(x)); return btoa(bin); };
const fromB64utf8 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, "")), c => c.charCodeAt(0)));

async function fetchCatalog() {
  const r = await fetch(RAW + "catalog.json?t=" + Date.now(), { cache: "no-store" });
  if (!r.ok) throw new Error("Não consegui ler o catálogo publicado.");
  return { games: (await r.json()).games || [], sha: "" };
}

async function load() {
  $("#count").textContent = "Carregando…";
  try {
    const { games, sha } = await fetchCatalog();
    S.games = games; S.sha = sha; S.loaded = true;
    S.dirty.clear(); S.newCovers.clear(); S.gone.clear();
  } catch (e) { toast(e.message, 6000); $("#count").textContent = "Sem conexão com o catálogo"; }
  render();
}

async function publish() {
  if (!S.dirty.size) { toast("Não há alterações para enviar."); return; }
  const btn = $("#btnPublish"); btn.disabled = true; btn.textContent = "Criando PR…";
  try {
    const covers = {};
    for (const [key, dataUrl] of S.newCovers) {
      if (S.gone.has(key)) continue;
      const comma = dataUrl.indexOf(",");
      if (comma < 0) throw new Error("Uma das capas está em formato inválido.");
      covers[key] = dataUrl.slice(comma + 1);
    }
    const changes = [...S.dirty.entries()].map(([repo, operation]) => ({
      repo, operation,
      game: operation === "delete" ? null : (S.games.find(g => keyOf(g) === repo) || null)
    }));
    const response = await fetch(PUBLISHER_API + "/publish", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ changes, covers })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `O publicador respondeu ${response.status}.`);
    S.dirty.clear(); S.gone.clear(); S.newCovers.clear();
    render();
    toast(`PR #${result.number} criada. Revise antes de mesclar: ${result.url}`, 10000);
  } catch (e) {
    toast(e.message || "Não foi possível criar a Pull Request.", 7000);
  } finally {
    btn.disabled = false; btn.textContent = "Criar Pull Request";
  }
}

// ------------------------------------------------------------------ lista
function coverSrc(g) {
  const k = keyOf(g);
  if (S.newCovers.has(k)) return S.newCovers.get(k);
  if (!g.cover) return "";
  if (!g.cover.startsWith("https://")) return RAW + g.cover;
  try {
    const url = new URL(g.cover);
    return url.protocol === "https:" && url.hostname === "raw.githubusercontent.com" &&
      !url.username && !url.password && (!url.port || url.port === "443") ? url.href : "";
  } catch { return ""; }
}

function render() {
  const q = $("#search").value.trim().toLowerCase(), plat = $("#platformFilter").value;
  const sel = $("#platformFilter"), have = [...new Set(S.games.map(g => g.platform).filter(Boolean))].sort();
  if (sel.options.length !== have.length + 1 || [...sel.options].slice(1).some((o, i) => o.value !== have[i])) {
    sel.replaceChildren(el("option", { value: "" }, "Todas as plataformas"), ...have.map(p => el("option", { value: p }, p)));
    sel.value = have.includes(plat) ? plat : "";
  }
  const shown = S.games.filter(g => (!sel.value || g.platform === sel.value) &&
    (!q || `${g.name} ${g.repo} ${g.platform} ${g.description || ""}`.toLowerCase().includes(q)))
    .sort((a, b) => (a.name || "").localeCompare(b.name || "", "pt", { sensitivity: "base" }));
  $("#count").textContent = S.loaded ? `${shown.length} de ${S.games.length} jogos` : "";
  const list = $("#list");
  list.replaceChildren(...(shown.length ? shown.map(card) : [el("div", { class: "empty" }, S.loaded ? "Nenhum jogo encontrado." : "Carregando…")]));
  const n = S.dirty.size;
  $("#publishBar").hidden = n === 0;
  $("#publishText").textContent = `${n} alteração(ões) não publicadas`;
}

function card(g) {
  const src = coverSrc(g), k = keyOf(g);
  const thumb = el("div", { class: "thumb" }, src ? "" : (g.name || "?").slice(0, 1).toUpperCase());
  if (src) thumb.style.backgroundImage = `url("${src.replace(/"/g, "%22")}")`;
  return el("button", { class: "game", onclick: () => openEditor(g) }, thumb,
    el("div", { class: "info" }, el("div", { class: "name" }, g.name || g.repo),
      el("div", { class: "repo" }, isExt(g) ? (g.link || "Fora do GitHub") : g.repo.replace(/^gl:/i, "")),
      el("div", { class: "repo", hidden: !/^gl:/i.test(g.repo) }, "GitLab"),
      el("div", { class: "chips" }, el("span", { class: "chip" }, g.platform || "Outros"),
        joinTargets(g.target) ? el("span", { class: "chip" }, "→ " + splitTargets(g.target).join(", ")) : null,
        isExt(g) ? el("span", { class: "chip ext" }, "Fora do GitHub") : null,
        g.adult ? el("span", { class: "chip adult" }, "Adulto") : null,
        S.dirty.has(k) ? el("span", { class: "chip dirty" }, "Alterado") : null)));
}

// ------------------------------------------------------------------ editor
function field(label, input, hint) { return el("div", { class: "field" }, el("label", {}, label), input, hint ? el("div", { class: "hint" }, hint) : null); }
const select = (opts, value) => { const s = el("select"); for (const o of opts) s.append(el("option", { value: o }, o)); if (value && !opts.includes(value)) s.append(el("option", { value }, value)); s.value = value || opts[0]; return s; };

// Caixas de marcar para "Portado para" (uma ou mais plataformas) + campo para as que não estão na lista.
function targetPicker(value) {
  const have = splitTargets(value); if (!have.length) have.push("Windows");
  const boxes = TARGETS.map(t => el("label", { class: "tcheck" }, el("input", { type: "checkbox", checked: have.includes(t) }), t));
  const extra = el("input", { placeholder: "Outras (separe por vírgula)", value: have.filter(h => !KNOWN_TARGETS.has(h.toLowerCase())).join(", ") });
  return {
    node: el("div", {}, el("div", { class: "tgrid" }, boxes), extra),
    get: () => joinTargets([...boxes.filter(b => b.firstChild.checked).map(b => b.textContent), ...splitTargets(extra.value)]),
  };
}

function closeSheet() { $("#sheet").hidden = true; $("#sheet").replaceChildren(); document.body.style.overflow = ""; }
function showSheet(...kids) { const s = $("#sheet"); s.replaceChildren(...kids); s.hidden = false; s.scrollTop = 0; document.body.style.overflow = "hidden"; }

function resizeToJpeg(file, max = 640) {
  const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
  const maxBytes = 10 * 1024 * 1024;
  const maxDimension = 12000;
  const maxPixels = 40_000_000;
  if (!file || !allowed.has(file.type)) {
    return Promise.reject(new Error("Use uma imagem JPG, PNG ou WebP."));
  }
  if (file.size > maxBytes) {
    return Promise.reject(new Error("A imagem deve ter no máximo 10 MB."));
  }
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    const cleanup = () => URL.revokeObjectURL(url);
    img.onload = () => {
      if (!img.width || !img.height || img.width > maxDimension || img.height > maxDimension ||
          img.width * img.height > maxPixels) {
        cleanup();
        reject(new Error("A imagem tem dimensões grandes demais."));
        return;
      }
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      const ctx = c.getContext("2d");
      if (!ctx) { cleanup(); reject(new Error("Não consegui processar essa imagem.")); return; }
      ctx.drawImage(img, 0, 0, c.width, c.height);
      cleanup(); resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { cleanup(); reject(new Error("Não consegui abrir essa imagem.")); };
    img.src = url;
  });
}

function openEditor(g, isNew = false) {
  const draft = { ...g }, key = keyOf(g);
  let cover = coverSrc(g), newCover = null, removeCover = false;
  const f = {
    name: el("input", { value: g.name || "", maxlength: 80 }),
    platform: select(PLATFORMS, g.platform || "Outros"),
    target: targetPicker(g.target),
    description: el("textarea", { maxlength: 600 }, g.description || ""),
    notes: el("textarea", { maxlength: 400 }, g.notes || ""),
    link: el("input", { type: "url", value: g.link || "", placeholder: "https://…" }),
    adult: el("input", { type: "checkbox" }),
  };
  f.adult.checked = !!g.adult;
  const thumb = el("div", { class: "thumb" }, cover ? "" : "?");
  const paint = () => { thumb.style.backgroundImage = cover ? `url("${cover}")` : ""; thumb.textContent = cover ? "" : "?"; };
  paint();
  const file = el("input", { type: "file", accept: "image/*", hidden: true });
  file.addEventListener("change", async () => {
    if (!file.files[0]) return;
    try { newCover = await resizeToJpeg(file.files[0]); cover = newCover; removeCover = false; paint(); }
    catch (e) { toast(e.message); }
  });
  const coverSearch = coverSearchUI(g, f, data => { newCover = data; cover = data; removeCover = false; paint(); });  const save = () => {
    const name = f.name.value.trim();
    if (!name) { toast("Dê um nome ao jogo."); return; }
    if (f.link.value.trim() && !/^https:\/\//i.test(f.link.value.trim())) { toast("O link precisa começar com https://"); return; }
    Object.assign(draft, { name, platform: f.platform.value, target: f.target.get(),
      description: f.description.value.trim(), notes: f.notes.value.trim(), link: f.link.value.trim(), adult: f.adult.checked });
    if (newCover) { S.newCovers.set(key, newCover); draft.cover = coverFile(key); }
    else if (removeCover) { S.newCovers.delete(key); delete draft.cover; }
    const i = S.games.findIndex(x => keyOf(x) === key);
    if (i < 0 && !draft.added_at) draft.added_at = new Date().toISOString().slice(0, 19);
    if (i >= 0) S.games[i] = draft; else S.games.push(draft);
    S.dirty.set(key, "upsert"); S.gone.delete(key);
    closeSheet(); render();
  };
  const remove = () => {
    if (!confirm(`Remover “${draft.name}” do catálogo? Só some para todos quando você publicar.`)) return;
    S.games = S.games.filter(x => keyOf(x) !== key);
    S.dirty.set(key, "delete"); S.newCovers.delete(key); S.gone.add(key);
    closeSheet(); render();
  };
  showSheet(
    el("div", { class: "top" }, el("button", { class: "ghost", onclick: closeSheet }, "✕"), el("h2", {}, isNew ? "Novo jogo" : "Editar jogo"), el("button", { class: "primary", onclick: save }, "Salvar")),
    isExt(g) ? el("p", { class: "hint" }, "Jogo de fora do GitHub: o link é a página para baixar.") : el("p", { class: "hint" }, g.repo),
    field("Nome", f.name), field("Plataforma original", f.platform),
    field("Portado para", f.target.node, "Marque todas as plataformas onde o port roda. Sem nenhuma marcada, vale Windows."),
    field("Descrição", f.description), field("Aviso (opcional)", f.notes, "Aparece em laranja no painel do jogo."),
    field("Link da página", f.link, isExt(g) ? "Obrigatório para o app abrir a página." : "Opcional."),
    el("div", { class: "field check" }, f.adult, el("label", {}, "Conteúdo adulto ou sugestivo (fica escondido por padrão)")),
    el("div", { class: "field" }, el("label", {}, "Capa / print"),
      el("div", { class: "cover-edit" }, thumb, el("div", {},
        el("button", { onclick: () => file.click() }, "Escolher imagem"), " ",
        el("button", { onclick: () => { cover = ""; newCover = null; removeCover = true; paint(); } }, "Sem capa"), " ", coverSearch.btn,
        el("p", { class: "hint" }, "Tire um print ou escolha da galeria ou busque automaticamente. A imagem é reduzida antes de enviar."))), file),
    coverSearch.status, coverSearch.opts, isNew ? el("span", { hidden: true }) : el("button", { class: "danger", onclick: remove }, "Remover do catálogo"));
}

// ------------------------------------------------------------------ adicionar
function guessPlatform(text) { for (const [p, re] of GUESS) if (re.test(text)) return p; return "Outros"; }
const pretty = s => s.replace(/[_-]/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim();

function parseGitlab(text) {
  const t = text.trim();
  if (!/^gl:|gitlab\.com/i.test(t)) return null;
  let path = /^gl:/i.test(t) ? t.slice(3) : t.split(/gitlab\.com[/:]/i)[1] || "";
  path = path.split(/[?#]/)[0].split("/-/")[0];
  const parts = path.split("/").filter(Boolean);
  if (parts.length && /\.git$/i.test(parts[parts.length - 1])) parts[parts.length - 1] = parts[parts.length - 1].slice(0, -4);
  if (parts.length < 2 || !parts.every(p => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(p))) return "invalid";
  return parts.join("/");
}

function openAdd() {
  const repo = el("input", { placeholder: "dono/repositório ou link do GitHub ou GitLab", autocapitalize: "none", autocorrect: "off" });
  const go = el("button", { class: "primary" }, "Buscar");
  go.addEventListener("click", async () => {
    const gl = parseGitlab(repo.value);
    if (gl) {
      if (gl === "invalid") { toast("Link do GitLab inválido."); return; }
      const id = "gl:" + gl;
      if (S.games.some(g => keyOf(g) === id.toLowerCase())) { toast("Esse projeto já está no catálogo."); return; }
      go.disabled = true; go.textContent = "Buscando…";
      try {
        // sem o token do GitHub: ele só vai para o GitHub
        const r = await fetch("https://gitlab.com/api/v4/projects/" + encodeURIComponent(gl));
        if (!r.ok) throw new Error("Não achei esse projeto no GitLab (precisa ser público).");
        const info = await r.json();
        const text = `${info.path} ${info.description || ""} ${(info.topics || []).join(" ")}`;
        openEditor({ repo: id, name: pretty(info.path || gl.split("/").pop()), platform: guessPlatform(text), target: "", description: info.description || "", notes: "", asset_hint: "", homepage: "", cover_title: "", link: "", adult: false }, true);
      } catch (e) { toast(e.message); go.disabled = false; go.textContent = "Buscar"; }
      return;
    }
    const m = repo.value.trim().match(/(?:github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git|\/.*)?$/);
    if (!m) { toast("Use o formato dono/repositório."); return; }
    const full = `${m[1]}/${m[2]}`;
    if (S.games.some(g => keyOf(g) === full.toLowerCase())) { toast("Esse repositório já está no catálogo."); return; }
    go.disabled = true; go.textContent = "Buscando…";
    try {
      const info = await gh(`/repos/${full}`);
      const text = `${info.name} ${info.description || ""} ${(info.topics || []).join(" ")}`;
      openEditor({ repo: info.full_name, name: pretty(info.name), platform: guessPlatform(text), target: "", description: info.description || "", notes: "", asset_hint: "", homepage: "", cover_title: "", link: "", adult: false }, true);
    } catch (e) { toast(e.message); go.disabled = false; go.textContent = "Buscar"; }
  });
  const name = el("input", { placeholder: "Nome do jogo" });
  const ext = el("button", {}, "Continuar");
  ext.addEventListener("click", () => {
    const n = name.value.trim(); if (!n) { toast("Dê um nome ao jogo."); return; }
    const slug = n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "jogo";
    let id = "ext/" + slug, i = 2; while (S.games.some(g => keyOf(g) === id)) id = `ext/${slug}-${i++}`;
    openEditor({ repo: id, name: n, platform: "Outros", target: "", description: "", notes: "", asset_hint: "", homepage: "", cover_title: "", link: "", adult: false }, true);
  });
  showSheet(el("div", { class: "top" }, el("button", { class: "ghost", onclick: closeSheet }, "✕"), el("h2", {}, "Adicionar jogo")),
    el("h3", {}, "Do GitHub ou GitLab"), field("Repositório", repo), go,
    el("h3", {}, "De fora do GitHub (itch.io, site…)"), field("Nome", name), ext);
}

// ------------------------------------------------------------------ configurações
function openSettings() {
  showSheet(
    el("div", { class: "top" }, el("button", { class: "ghost", onclick: closeSheet }, "✕"), el("h2", {}, "Publicação protegida")),
    el("p", { class: "hint" }, "O painel não usa mais token pessoal do GitHub no navegador."),
    el("p", {}, "Entre pelo Cloudflare Access para editar e criar uma Pull Request. O publicador usa o GitHub App no servidor e nunca grava diretamente na branch main."),
    el("p", { class: "warn" }, "Se a publicação não estiver disponível, o Worker e o Cloudflare Access ainda precisam ser configurados.")
  );
}

// ------------------------------------------------------------------ início
$("#search").addEventListener("input", render);
$("#platformFilter").addEventListener("change", render);
$("#fab").addEventListener("click", openAdd);
$("#btnSettings").addEventListener("click", openSettings);
$("#btnPublish").addEventListener("click", publish);
$("#btnSync").addEventListener("click", () => {
  if (S.dirty.size && !confirm("Recarregar descarta as alterações não publicadas. Continuar?")) return;
  load();
});
window.addEventListener("beforeunload", e => { if (S.dirty.size) { e.preventDefault(); e.returnValue = ""; } });
load();
setTimeout(() => toast("Entre pelo Cloudflare Access para editar e criar uma Pull Request.", 6000), 800);
// ---- Descobrir recomps novos no GitHub ----
// Busca pública (sem token, respeita o limite da API) por repositórios com os
// tópicos de recompilação estática, mais recentes primeiro. Quem já está no
// catálogo ou no rascunho fica de fora. "Adicionar" só abre o editor
// preenchido: nada entra no rascunho até salvar, e nada é publicado sem o
// fluxo normal de "Criar Pull Request".
const DISCOVER_TOPICS = ["static-recompilation", "recompilation"];
const discover = { page: 0, results: [], seen: new Set(), loading: false, hasMore: false, loaded: false, message: "", ui: null };

function knownRepos() {
  const known = new Set();
  const add = repo => { if (repo) known.add(String(repo).replace(/^gl:/i, "").toLowerCase()); };
  for (const g of S.games || []) add(g && g.repo);
  if (S.dirty) for (const repo of S.dirty.keys()) add(repo);
  return known;
}

async function fetchDiscoverPage(page) {
  const pages = await Promise.all(DISCOVER_TOPICS.map(async topic => {
    const q = encodeURIComponent(`topic:${topic} fork:false archived:false`);
    const r = await fetch(`${API}/search/repositories?q=${q}&sort=updated&order=desc&per_page=50&page=${page}`,
      { headers: { Accept: "application/vnd.github+json" } });
    if (r.status === 403 || r.status === 429) {
      const reset = Number(r.headers.get("x-ratelimit-reset"));
      const when = reset ? new Date(reset * 1000).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
      throw new Error(`Limite de buscas do GitHub atingido (a busca é sem token). Tente de novo ${when ? "depois das " + when : "em alguns minutos"}.`);
    }
    if (!r.ok) throw new Error(`O GitHub respondeu ${r.status} na busca. Tente de novo.`);
    const data = await r.json();
    return Array.isArray(data.items) ? data.items : [];
  }));
  discover.hasMore = pages.some(items => items.length >= 50);
  const known = knownRepos();
  const fresh = [];
  for (const repo of pages.flat()) {
    const key = String(repo.full_name || "").toLowerCase();
    if (!key || discover.seen.has(key)) continue;
    discover.seen.add(key);
    if (!known.has(key)) fresh.push(repo);
  }
  fresh.sort((a, b) => String(b.pushed_at || "").localeCompare(String(a.pushed_at || "")));
  return fresh;
}

function discoverRow(repo) {
  const row = document.createElement("div"); row.className = "discover-item";
  const main = document.createElement("div"); main.className = "discover-main";
  const title = document.createElement("a"); title.className = "discover-title";
  title.textContent = repo.full_name;
  title.href = /^https:\/\/github\.com\//.test(repo.html_url || "") ? repo.html_url : "#";
  title.target = "_blank"; title.rel = "noopener";
  main.append(title);
  if (repo.description) {
    const desc = document.createElement("p"); desc.className = "discover-desc";
    desc.textContent = repo.description; main.append(desc);
  }
  const meta = document.createElement("p"); meta.className = "discover-meta";
  const updated = repo.pushed_at ? new Date(repo.pushed_at).toLocaleDateString("pt-BR") : "";
  meta.textContent = [`★ ${(repo.stargazers_count || 0).toLocaleString("pt-BR")}`,
    updated && `atualizado em ${updated}`, repo.language].filter(Boolean).join(" · ");
  main.append(meta);
  const add = document.createElement("button"); add.className = "primary discover-add";
  add.type = "button"; add.textContent = "Adicionar";
  add.addEventListener("click", () => addDiscover(repo));
  row.append(main, add);
  return row;
}

function renderDiscover() {
  const ui = discover.ui; if (!ui) return;
  const known = knownRepos();
  const items = discover.results.filter(r => !known.has(String(r.full_name).toLowerCase()));
  ui.status.textContent = discover.message ||
    (items.length ? `${items.length} recomp(s) fora do catálogo, mais recentes primeiro.` : "");
  ui.list.replaceChildren(...items.map(discoverRow));
  if (!items.length && !discover.loading && !discover.message) {
    const empty = document.createElement("p"); empty.className = "hint";
    empty.textContent = "Nenhum recomp novo nesta página. Use \"Carregar mais\" para ver os próximos.";
    ui.list.append(empty);
  }
  ui.more.hidden = discover.loading || (!discover.hasMore && !discover.message);
  ui.more.textContent = discover.message && !discover.loaded ? "Tentar de novo" : "Carregar mais";
}

async function loadDiscover(page) {
  if (discover.loading) return;
  discover.loading = true; discover.message = "Buscando recomps no GitHub…";
  renderDiscover();
  try {
    const fresh = await fetchDiscoverPage(page);
    discover.results.push(...fresh);
    discover.page = page; discover.loaded = true; discover.message = "";
  } catch (e) {
    discover.message = e && e.message ? e.message : "Não deu para buscar no GitHub. Verifique a conexão e tente de novo.";
  } finally {
    discover.loading = false; renderDiscover();
  }
}

function addDiscover(repo) {
  if (discover.ui) discover.ui.overlay.hidden = true;
  openEditor({
    repo: repo.full_name,
    name: pretty(repo.name),
    platform: guessPlatform(`${repo.name} ${repo.description || ""} ${(repo.topics || []).join(" ")}`),
    target: "", description: repo.description || "", notes: "", cover: "",
    link: repo.homepage && /^https:\/\//i.test(repo.homepage) ? repo.homepage : "",
    adult: false,
  }, true);
}

function openDiscover() {
  if (!discover.ui) {
    const overlay = document.createElement("div"); overlay.className = "discover-overlay";
    const card = document.createElement("div"); card.className = "discover-card";
    const title = document.createElement("h2"); title.textContent = "Recomps novos no GitHub";
    const hint = document.createElement("p"); hint.className = "hint";
    hint.textContent = "Busca pública por tópicos de recompilação estática, sem forks nem arquivados. Quem já está no catálogo (ou no rascunho) não aparece. Adicionar abre o editor preenchido; só entra no rascunho ao salvar.";
    const status = document.createElement("div"); status.className = "discover-status"; status.setAttribute("role", "status");
    const list = document.createElement("div"); list.className = "discover-list";
    const actions = document.createElement("div"); actions.className = "discover-actions";
    const more = document.createElement("button"); more.className = "ghost discover-more"; more.type = "button";
    more.textContent = "Carregar mais";
    more.addEventListener("click", () => loadDiscover(discover.loaded ? discover.page + 1 : 1));
    const close = document.createElement("button"); close.className = "ghost"; close.type = "button";
    close.textContent = "Fechar";
    close.addEventListener("click", () => { overlay.hidden = true; });
    overlay.addEventListener("click", e => { if (e.target === overlay) overlay.hidden = true; });
    actions.append(more, close);
    card.append(title, hint, status, list, actions);
    overlay.append(card);
    document.body.append(overlay);
    discover.ui = { overlay, status, list, more };
  }
  discover.ui.overlay.hidden = false;
  renderDiscover();
  if (!discover.loaded && !discover.loading) loadDiscover(1);
}

const btnDiscover = $("#btnDiscover");
if (btnDiscover) btnDiscover.addEventListener("click", openDiscover);

// Busca automática de capa: imagens do repositório do jogo (README via raw,
// sem gastar a API do GitHub), capa oficial da Steam e imagens da Wikipédia.
// A escolhida é baixada e reduzida igual ao upload manual, então entra no
// rascunho como covers/<id>.jpg, formato que o publicador já aceita.
const COVER_IMG_RE = /\.(?:jpe?g|png|webp)(?:[?#].*)?$/i;
const COVER_BAD_RE = /badge|shield|favicon|workflow|status|build|sponsor|discord|twitter|youtube|button|arrow/i;
function coverScore(label) {
  const s = String(label).toLowerCase();
  let n = 0;
  if (/cover|box|key.?art|capa/.test(s)) n += 60;
  if (/banner|header|hero|title|artwork|poster/.test(s)) n += 45;
  if (/screenshot|screen|gameplay|print/.test(s)) n += 30;
  if (/logo/.test(s)) n += 15;
  if (/icon/.test(s)) n -= 40;
  if (COVER_BAD_RE.test(s)) n -= 80;
  return n;
}
async function coverFromRepo(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || "")) return [];
  const base = `https://raw.githubusercontent.com/${repo}/HEAD/`;
  const out = [], seen = new Set();
  const add = (url, label, bonus = 0) => {
    if (!url || seen.has(url) || !COVER_IMG_RE.test(url)) return;
    seen.add(url);
    out.push({ url, label, source: "repositório do jogo", score: coverScore(label) + bonus });
  };
  for (const name of ["README.md", "readme.md", ".github/README.md"]) {
    try {
      const r = await fetch(base + name);
      if (!r.ok) continue;
      const text = await r.text();
      for (const m of text.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)|<img[^>]+src=["']([^"']+)["']/gi)) {
        let u = m[1] || m[2];
        if (!u) continue;
        if (/^(?:https?:)?\/\//.test(u)) {
          if (u.startsWith("https://raw.githubusercontent.com/")) add(u, u.split("/").pop(), 25);
          continue;
        }
        u = u.replace(/^\.\//, "").split(/[?#]/)[0];
        add(base + u.split("/").map(encodeURIComponent).join("/"), u, 25);
      }
      break;
    } catch { /* sem README acessível: tenta os caminhos comuns abaixo */ }
  }
  for (const p of ["cover.jpg", "cover.png", "banner.jpg", "banner.png", "logo.png",
    "screenshot.jpg", "screenshot.png", "docs/cover.jpg", "docs/banner.png",
    "docs/screenshot.png", "assets/cover.jpg", "assets/banner.png", "assets/logo.png",
    "images/cover.jpg", "images/banner.png", ".github/banner.png", ".github/logo.png"])
    add(base + p, p, 10);
  return out;
}
async function coverFromSteam(name) {
  try {
    const r = await fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(name)}&l=portuguese&cc=BR`);
    if (!r.ok) return [];
    const d = await r.json();
    return (d.items || []).slice(0, 3).map(i => ({
      url: `https://cdn.cloudflare.steamstatic.com/steam/apps/${i.id}/header.jpg`,
      label: i.name, source: "Steam",
      score: 40 + (i.name.toLowerCase() === name.toLowerCase() ? 20 : 0),
    }));
  } catch { return []; }
}
async function coverFromWikipedia(name) {
  const out = [];
  for (const lang of ["en", "pt"]) {
    try {
      const api = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&origin=*`;
      const s = await (await fetch(`${api}&list=search&srsearch=${encodeURIComponent(name)}&srlimit=3`)).json();
      const titles = (s.query?.search || []).map(x => x.title);
      for (const title of titles.slice(0, 2)) {
        const d = await (await fetch(`${api}&prop=images&imlimit=50&titles=${encodeURIComponent(title)}`)).json();
        const page = Object.values(d.query?.pages || {})[0];
        const files = (page?.images || []).map(i => i.title)
          .filter(t => COVER_IMG_RE.test(t) && !COVER_BAD_RE.test(t)).slice(0, 12);
        if (!files.length) continue;
        const info = await (await fetch(`${api}&prop=imageinfo&iiprop=url%7Csize&iiurlwidth=640&titles=${encodeURIComponent(files.join("|"))}`)).json();
        for (const p of Object.values(info.query?.pages || {})) {
          const ii = p.imageinfo?.[0];
          if (!ii) continue;
          out.push({
            url: ii.thumburl || ii.url,
            label: p.title.replace(/^File:/, ""),
            source: `Wikipédia (${title})`,
            score: coverScore(p.title) + (title.toLowerCase() === name.toLowerCase() ? 20 : 0),
          });
        }
        if (out.length) return out;
      }
    } catch { /* tenta o próximo idioma */ }
  }
  return out;
}
function probeCover(c) {
  return new Promise(res => {
    const img = new Image();
    const t = setTimeout(() => res(null), 8000);
    img.onload = () => { clearTimeout(t); res(img.naturalWidth >= 200 && img.naturalHeight >= 100 ? c : null); };
    img.onerror = () => { clearTimeout(t); res(null); };
    img.src = c.url;
  });
}
async function findCoverCandidates(repo, name) {
  const groups = await Promise.all([coverFromRepo(repo), coverFromSteam(name), coverFromWikipedia(name)]);
  const seen = new Set(), all = [];
  for (const c of groups.flat()) {
    if (seen.has(c.url)) continue;
    seen.add(c.url); all.push(c);
  }
  all.sort((a, b) => b.score - a.score);
  const ok = await Promise.all(all.slice(0, 14).map(probeCover));
  return ok.filter(Boolean).slice(0, 6);
}
function coverSearchUI(g, f, apply) {
  const opts = el("div", { class: "cover-opts" });
  const status = el("p", { class: "hint" });
  const btn = el("button", { type: "button" }, "🔎 Buscar capa");
  btn.addEventListener("click", async () => {
    const name = (g.cover_title || f.name.value || "").replace(/\s*\([^)]*\)\s*/g, " ").trim();
    if (!name) { toast("Dê um nome ao jogo para buscar a capa."); return; }
    btn.disabled = true;
    btn.textContent = "Buscando…";
    opts.replaceChildren();
    status.textContent = "Procurando no repositório do jogo, na Steam e na Wikipédia…";
    try {
      const found = await findCoverCandidates(isExt(g) ? "" : g.repo, name);
      if (!found.length) {
        status.textContent = "Nenhuma capa encontrada automaticamente. A capa atual foi mantida; você ainda pode escolher uma imagem.";
        return;
      }
      status.textContent = "Toque numa opção para usar como capa. Confira na prévia antes de salvar:";
      for (const c of found) {
        const opt = el("button", { type: "button", class: "cover-opt", title: `${c.label} — ${c.source}` },
          el("img", { src: c.url, alt: c.label, loading: "lazy" }),
          el("span", {}, c.source));
        opt.addEventListener("click", async () => {
          opt.disabled = true;
          try {
            const r = await fetch(c.url);
            if (!r.ok) throw new Error(`Não consegui baixar essa imagem (${r.status}).`);
            const blob = await r.blob();
            apply(await resizeToJpeg(new File([blob], "capa", { type: blob.type })));
            opts.querySelectorAll(".cover-opt").forEach(b => b.classList.toggle("sel", b === opt));
            status.textContent = `Capa de ${c.source} aplicada na prévia. Salve para entrar no rascunho.`;
          } catch (e) { toast(e.message || "Não consegui usar essa imagem."); }
          opt.disabled = false;
        });
        opts.append(opt);
      }
    } catch {
      status.textContent = "A busca falhou (rede ou limite de requisições). A capa atual foi mantida; tente de novo em instantes.";
    } finally {
      btn.disabled = false;
      btn.textContent = "🔎 Buscar capa";
    }
  });
  return { btn, opts, status };
}
