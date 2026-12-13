const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const BRL0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const money = n => BRL.format(n);
const dmy = s => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
const dm = s => { const [, m, d] = s.split('-'); return `${d}/${m}`; };
const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function safeHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      (!url.port || url.port === '443') ? url.href : '';
  } catch { return ''; }
}

const NS = 'http://www.w3.org/2000/svg';
function build(make, attrs, kids) {
  const el = make();
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const h = (tag, attrs, ...kids) => build(() => document.createElement(tag), attrs, kids);
const sv = (tag, attrs, ...kids) => build(() => document.createElementNS(NS, tag), attrs, kids);

const OFFER_CHIPS = [['all', 'Todos'], ['deals', 'Em promoção'], ['low', 'No menor preço']];
const PRICE_CHIPS = [['', 'Qualquer preço'], ['10', 'Até R$ 10'], ['30', 'Até R$ 30'], ['60', 'Até R$ 60']];
const SERIES_COLORS = ['var(--accent)', 'var(--s2)', 'var(--s3)'];
const PAGE = 60;
const state = { data: null, q: '', sort: 'cut', offer: 'all', store: null, price: null, today: null, modal: null, shown: PAGE };
const RAIL_MAX = 8, RAIL_MIN = 3;
let resizer = null;

const storeName = key => (state.data.stores && state.data.stores[key]) || key;

function bestOf(game) {
  let best = null;
  for (const [key, info] of Object.entries(game.stores || {})) {
    if (!best || info.price < best.price) best = { key, ...info };
  }
  return best;
}
function offerOf(game) {
  if (state.store) {
    const info = (game.stores || {})[state.store];
    return info ? { key: state.store, ...info } : null;
  }
  return bestOf(game);
}
function lowOf(game, only) {
  let low = null;
  for (const e of game.history || []) {
    for (const [key, price] of Object.entries(e.p)) {
      if (only && key !== only) continue;
      if (!low || price < low.price) low = { key, price, date: e.d };
    }
  }
  return low;
}
function highOf(game) {
  let high = null;
  for (const e of game.history || []) for (const price of Object.values(e.p)) if (high == null || price > high) high = price;
  return high;
}
function isLow(game, offer) {
  const low = lowOf(game, state.store);
  return !!(offer && low && (game.history || []).length >= 2 && offer.price <= low.price + 0.005);
}

function visibleGames() {
  const q = norm(state.q.trim());
  let games = state.data.games.filter(g => !q || norm(g.name).includes(q));
  if (state.store) games = games.filter(g => offerOf(g));
  if (state.price != null) games = games.filter(g => { const o = offerOf(g); return o && o.price <= state.price; });
  if (state.offer === 'deals') games = games.filter(g => { const o = offerOf(g); return o && o.cut > 0; });
  if (state.offer === 'low') games = games.filter(g => isLow(g, offerOf(g)));
  const withPrice = games.filter(offerOf), without = games.filter(g => !offerOf(g));
  const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR');
  const by = {
    cut: (a, b) => offerOf(b).cut - offerOf(a).cut || offerOf(a).price - offerOf(b).price,
    price: (a, b) => offerOf(a).price - offerOf(b).price,
    name: byName,
  }[state.sort];
  return [...withPrice.sort(by), ...without.sort(byName)];
}

/* capa: tenta a imagem da loja e cai num bloco colorido com as iniciais */
const coverUrls = game => [
  /^https:\/\//.test(game.cover || '') ? game.cover : null,
  `https://cdn.cloudflare.steamstatic.com/steam/apps/${game.appid}/header.jpg`,
  `https://cdn.akamai.steamstatic.com/steam/apps/${game.appid}/header.jpg`,
].filter(Boolean);
function cover(game) {
  let hue = 0;
  for (const ch of game.name) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  const initials = game.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
  const ph = h('span', { class: 'ph', style: `background:linear-gradient(135deg,hsl(${hue} 42% 30%),hsl(${(hue + 40) % 360} 48% 16%))` }, initials);
  const box = h('span', { class: 'cover' }, ph);
  const urls = coverUrls(game);
  let i = 0;
  const img = h('img', { alt: '', loading: 'lazy', decoding: 'async', width: 460, height: 215, referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => { i++; if (i < urls.length) img.src = urls[i]; else img.remove(); });
  img.src = urls[0];
  box.append(img);
  return box;
}

function renderCard(game) {
  const offer = offerOf(game);
  const low = isLow(game, offer);
  const strip = offer
    ? h('span', { class: low ? 'strip low' : 'strip' },
        h('span', { class: 'cutcol' },
          h('span', { class: offer.cut > 0 ? 'cut' : 'cut none' }, offer.cut > 0 ? `−${offer.cut}%` : '0%'),
          h('span', { class: 'shop' }, storeName(offer.key))),
        h('span', { class: 'pricecol' },
          h('span', { class: 'price' }, money(offer.price)),
          offer.cut > 0 ? h('span', { class: 'old' }, money(offer.regular)) : null),
        h('span', { class: 'more' }, 'detalhes ›'))
    : h('span', { class: 'strip' }, h('span', { class: 'nostore' }, 'Sem preço no Brasil'));

  const cv = cover(game);
  if (low) cv.append(h('span', { class: 'flag' }, 'Menor preço registrado'));

  const chev = sv('svg', { class: 'chev', width: 14, height: 14, viewBox: '0 0 14 14', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    sv('path', { d: 'M3 5l4 4 4-4' }));

  const btn = h('button', { class: 'card', type: 'button', 'aria-haspopup': 'dialog' },
    cv, h('span', { class: 'titlerow' }, h('span', { class: 'name' }, game.name), chev), strip);
  btn.addEventListener('click', () => openModal(game, btn));
  return h('li', {}, btn);
}

/* mostra os jogos aos poucos (PAGE por vez) para a página continuar rápida com muitos jogos */
function renderGrid(keepShown) {
  if (!keepShown) state.shown = PAGE;
  const games = visibleGames();
  const part = games.slice(0, state.shown);
  document.getElementById('grid').replaceChildren(...(games.length
    ? part.map(renderCard)
    : [h('li', { class: 'empty' }, 'Nenhum jogo encontrado. Tente outro nome ou outro filtro.')]));
  document.getElementById('count').textContent = games.length;
  const more = document.getElementById('more');
  const left = games.length - part.length;
  more.hidden = left <= 0;
  more.textContent = `Mostrar mais (${left} restantes)`;
  renderRail();
}

/* "Melhores promoções agora": só aparece quando não há busca nem filtro */
function renderRail() {
  const box = document.getElementById('rail-box');
  const filtering = state.q.trim() || state.offer !== 'all' || state.store || state.price != null;
  const deals = filtering ? [] : state.data.games
    .map(g => ({ g, o: bestOf(g) }))
    .filter(x => x.o && x.o.cut > 0)
    .sort((a, b) => b.o.cut - a.o.cut || a.o.price - b.o.price)
    .slice(0, RAIL_MAX).map(x => x.g);
  box.hidden = deals.length < RAIL_MIN;
  if (box.hidden) return;
  document.getElementById('rail').replaceChildren(...deals.map(renderCard));
  document.getElementById('rail-count').textContent = deals.length;
}

/* chips de filtro: criados uma vez e só atualizados, para não perder o foco */
function makeChips() {
  const chip = (label, value, group) => h('button', { class: 'chip', type: 'button', 'data-group': group, 'data-value': value, 'aria-pressed': 'false' }, label);
  const offerBox = document.getElementById('chips-offer');
  offerBox.append(...OFFER_CHIPS.map(([v, label]) => chip(label, v, 'offer')));

  document.getElementById('chips-price').append(...PRICE_CHIPS.map(([v, label]) => chip(label, v, 'price')));

  const keys = Object.keys(state.data.stores || {}).filter(k => state.data.games.some(g => g.stores && g.stores[k]));
  const storeBox = document.getElementById('chips-store');
  if (keys.length > 1) {
    storeBox.hidden = false;
    storeBox.append(chip('Todas as lojas', '', 'store'), ...keys.map(k => chip(storeName(k), k, 'store')));
  }
  document.querySelector('.toolbar').addEventListener('click', e => {
    const b = e.target.closest('.chip');
    if (!b) return;
    if (b.dataset.group === 'offer') state.offer = b.dataset.value;
    else if (b.dataset.group === 'price') state.price = b.dataset.value ? Number(b.dataset.value) : null;
    else state.store = b.dataset.value || null;
    syncChips();
    renderGrid();
  });
  syncChips();
}
function syncChips() {
  for (const b of document.querySelectorAll('.chip')) {
    const g = b.dataset.group;
    const cur = g === 'offer' ? state.offer : g === 'price' ? (state.price == null ? '' : String(state.price)) : (state.store || '');
    const on = cur === b.dataset.value;
    b.setAttribute('aria-pressed', String(on));
  }
}

/* janela de detalhes */
function renderDetail(game) {
  const stores = Object.entries(game.stores || {}).sort((a, b) => a[1].price - b[1].price);
  const low = lowOf(game), high = highOf(game);
  const history = game.history || [];
  const keys = chartKeys(game);

  const table = stores.length ? h('div', { class: 'scroll' },
    h('table', {},
      h('thead', {}, h('tr', {}, ...['Loja', 'Preço', 'Preço cheio', 'Desconto', ''].map(t => h('th', {}, t)))),
      h('tbody', {}, ...stores.map(([key, info], i) =>
        h('tr', { class: i === 0 && stores.length > 1 ? 'best' : '' },
          h('td', {}, storeName(key), i === 0 && stores.length > 1 ? h('span', { class: 'best-flag' }, 'menor preço') : null),
          h('td', { class: 'num' }, money(info.price)),
          h('td', { class: 'num' }, info.cut > 0 ? money(info.regular) : '–'),
          h('td', { class: 'num' }, info.cut > 0 ? `−${info.cut}%` : '–'),
          h('td', {}, safeHttpsUrl(info.url)
            ? h('a', { href: safeHttpsUrl(info.url), target: '_blank', rel: 'noopener noreferrer' }, 'Ir à loja')
            : null)))
      ))) : h('p', { class: 'note' }, 'Este jogo não tem preço em reais nas lojas acompanhadas.');

  let history_block;
  if (history.length < 2) {
    history_block = h('p', { class: 'note' }, `O histórico deste jogo começa em ${history[0] ? dmy(history[0].d) : 'breve'}. As variações de preço aparecem aqui conforme forem acontecendo.`);
  } else {
    history_block = h('div', {},
      keys.length > 1 ? h('div', { class: 'legend' }, ...keys.map((k, i) =>
        h('span', {}, h('i', { style: `background:${SERIES_COLORS[i % SERIES_COLORS.length]}` }), storeName(k)))) : null,
      h('div', { class: 'chart' }),
      low ? h('div', { class: 'stats' },
        h('span', {}, 'Menor preço registrado: ', h('b', {}, money(low.price)), ` em ${dmy(low.date)} (${storeName(low.key)})`),
        high != null ? h('span', {}, 'Maior: ', h('b', {}, money(high))) : null) : null);
  }

  const linkStoreName = key => (state.data.link_stores && state.data.link_stores[key]) || key;
  const linkEntries = Object.entries(game.links || {}).map(([key, url]) => [key, safeHttpsUrl(url)]).filter(([, url]) => url);
  const linksBlock = linkEntries.length ? h('div', {},
    h('h3', {}, 'Ver também em'),
    h('div', { class: 'links' }, ...linkEntries.map(([key, url]) =>
      h('a', { class: 'linkbtn', href: url, target: '_blank', rel: 'sponsored noopener' }, `Ver na ${linkStoreName(key)}`))),
    h('p', { class: 'links-note' }, 'Link de afiliado. O preço não aparece aqui, confira na loja.')) : null;

  return h('div', {},
    cover(game),
    h('div', { class: 'dbody' },
      h('h2', { id: 'm-title' }, game.name),
      h('div', {}, h('h3', {}, 'Preço por loja'), table),
      linksBlock,
      h('div', {}, h('h3', {}, 'Histórico de preço'), history_block),
      game.slug ? h('a', { class: 'pagelink', href: `jogos/${game.slug}/` }, 'Abrir página do jogo ›') : null));
}

function chartKeys(game) {
  const keys = [];
  for (const e of game.history || []) for (const k of Object.keys(e.p)) if (!keys.includes(k)) keys.push(k);
  return keys;
}
function niceStep(raw) {
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}

function drawChart(box, game) {
  const history = game.history || [];
  if (!history.length || !box.clientWidth) return;
  const width = Math.max(260, Math.floor(box.clientWidth));
  const height = 220, m = { l: 58, r: 12, t: 10, b: 26 };
  const pw = width - m.l - m.r, ph = height - m.t - m.b;

  const prices = history.flatMap(e => Object.values(e.p));
  let min = Math.min(...prices), max = Math.max(...prices);
  if (min === max) min = max * 0.8;
  const step = niceStep((max - min) / 4);
  const lo = Math.max(0, Math.floor(min / step) * step), hi = Math.ceil(max / step) * step;

  const x0 = dayNum(history[0].d);
  const xEnd = Math.max(dayNum(history[history.length - 1].d), state.today ? dayNum(state.today) : 0);
  const span = Math.max(1, xEnd - x0);
  const X = d => m.l + ((d - x0) / span) * pw;
  const Y = p => m.t + (1 - (p - lo) / (hi - lo)) * ph;

  const svg = sv('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img',
    'aria-label': `Histórico de preço de ${game.name} em reais` });

  for (let v = lo; v <= hi + step / 2; v += step) {
    svg.append(sv('line', { class: 'gridline', x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v) }));
    svg.append(sv('text', { class: 'tick', x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, BRL0.format(v)));
  }
  svg.append(sv('line', { class: 'ax', x1: m.l, x2: width - m.r, y1: m.t + ph, y2: m.t + ph }));

  const dayAt = f => new Date((x0 + span * f) * 864e5).toISOString().slice(0, 10);
  [[0, 'start'], [0.5, 'middle'], [1, 'end']].forEach(([f, anchor]) => {
    svg.append(sv('text', { class: 'tick', x: m.l + pw * f, y: height - 6, 'text-anchor': anchor }, dm(dayAt(f))));
  });

  chartKeys(game).forEach((key, i) => {
    const pts = history.filter(e => e.p[key] != null).map(e => [dayNum(e.d), e.p[key]]);
    if (!pts.length) return;
    let d = `M${X(pts[0][0])},${Y(pts[0][1])}`;
    for (let j = 1; j < pts.length; j++) d += ` H${X(pts[j][0])} V${Y(pts[j][1])}`;
    d += ` H${X(xEnd)}`;
    svg.append(sv('path', { class: 'series', d, style: `stroke:${SERIES_COLORS[i % SERIES_COLORS.length]}` }));
  });

  const low = lowOf(game);
  if (low) svg.append(sv('circle', { class: 'dot', cx: X(dayNum(low.date)), cy: Y(low.price), r: 5, style: 'fill:var(--good)' }));
  box.replaceChildren(svg);
}

function openModal(game, trigger) {
  state.modal = { game, trigger };
  const body = document.getElementById('m-body');
  body.replaceChildren(renderDetail(game));
  document.getElementById('modal').hidden = false;
  document.body.style.overflow = 'hidden';
  document.getElementById('m-close').focus();
  const box = body.querySelector('.chart');
  if (box) {
    requestAnimationFrame(() => drawChart(box, game));
    if ('ResizeObserver' in window) { resizer = new ResizeObserver(() => drawChart(box, game)); resizer.observe(box); }
  }
}
function closeModal() {
  if (!state.modal) return;
  document.getElementById('modal').hidden = true;
  document.body.style.overflow = '';
  if (resizer) { resizer.disconnect(); resizer = null; }
  const { trigger } = state.modal;
  state.modal = null;
  if (trigger && document.contains(trigger)) trigger.focus();
}

function wireModal() {
  const overlay = document.getElementById('modal');
  document.getElementById('m-close').addEventListener('click', closeModal);
  overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });
  document.addEventListener('keydown', e => {
    if (!state.modal) return;
    if (e.key === 'Escape') { closeModal(); return; }
    if (e.key !== 'Tab') return;
    const f = [...overlay.querySelectorAll('button, a[href]')].filter(el => !el.disabled);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}

/* medidor de visitas: o endereço do script fica em site.json (campo analytics) */
async function loadAnalytics() {
  try {
    const res = await fetch('site.json', { cache: 'no-cache' });
    if (!res.ok) return;
    const a = (await res.json()).analytics || {};
    if (typeof a.src !== 'string' || !a.src.startsWith('https://')) return;
    const el = document.createElement('script');
    el.defer = true;
    el.src = a.src;
    for (const [k, v] of Object.entries(a.attrs || {})) el.setAttribute(k, String(v));
    document.head.append(el);
    document.getElementById('stats-note').hidden = false;
  } catch (err) { /* sem medidor, o site segue igual */ }
}

async function boot() {
  loadAnalytics();
  const grid = document.getElementById('grid');
  try {
    const res = await fetch('data/games.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    state.data = await res.json();
  } catch (err) {
    grid.replaceChildren(h('li', { class: 'empty' }, 'Não foi possível carregar os preços agora. Tente de novo em instantes.'));
    return;
  }
  const when = new Date(state.data.updated);
  state.today = when.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const stamp = when.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  document.getElementById('stamp').textContent = `Atualizado em ${stamp.replace(',', ' às')}`;

  document.getElementById('aff').hidden = !state.data.games.some(g => g.links && Object.keys(g.links).length);

  if (state.data.sample) {
    const n = document.getElementById('notice');
    n.append(h('strong', {}, 'Dados de exemplo. '), 'Os preços e o histórico abaixo são inventados, só para mostrar o layout. Quando o script de atualização rodar, eles são trocados pelos preços reais.');
    n.hidden = false;
  }

  document.getElementById('q').addEventListener('input', e => { state.q = e.target.value; renderGrid(); });
  document.getElementById('sort').addEventListener('change', e => { state.sort = e.target.value; renderGrid(); });
  document.getElementById('more').addEventListener('click', () => { state.shown += PAGE; renderGrid(true); });
  const q0 = new URLSearchParams(location.search).get('q');
  if (q0) { state.q = q0; document.getElementById('q').value = q0; }
  makeChips();
  wireModal();
  renderGrid();
}
boot();
