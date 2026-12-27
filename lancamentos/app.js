(function () {
  const CFG = window.LANCAMENTOS_CONFIG || {};
  const linkPreco = CFG.linkPreco || (t => '../?q=' + encodeURIComponent(t));
  const PLATS = { 'Todas': null, 'PC': ['PC'], 'PlayStation': ['PS5'], 'Xbox': ['Xbox'], 'Nintendo': ['Switch', 'Switch 2'] };
  // Mesmos hosts de imagem liberados no CSP da página; capa fora da lista vira iniciais.
  const IMG_HOSTS = new Set([
    'shared.akamai.steamstatic.com',
    'cdn.cloudflare.steamstatic.com',
    'cdn.akamai.steamstatic.com',
    'steamcdn-a.akamaihd.net'
  ]);

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return e;
  }
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
  const diasAte = d => Math.round((d - today()) / 864e5);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const plural = n => n + (n === 1 ? ' lançamento' : ' lançamentos');
  const quando = n => n === 0 ? 'hoje' : n === 1 ? 'amanhã' : 'em ' + n + ' dias';
  const mesKey = d => d.getFullYear() + '-' + d.getMonth();

  const jogos = (window.LANCAMENTOS || [])
    .map(j => Object.assign({ _d: parse(j.data) }, j))
    .filter(j => diasAte(j._d) >= 0)
    .sort((a, b) => a._d - b._d);

  const meses = [];
  for (const j of jogos) {
    const k = mesKey(j._d);
    if (!meses.some(m => m.k === k)) meses.push({ k, nome: cap(j._d.toLocaleDateString('pt-BR', { month: 'long' })), ano: j._d.getFullYear() });
  }

  const state = { mes: 'todos', plat: 'Todas' };
  const passa = j => { const alvo = PLATS[state.plat]; return !alvo || j.plataformas.some(p => alvo.includes(p)); };

  function chip(label, pressed, onclick) {
    return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(pressed), onclick }, label);
  }

  function renderChips() {
    const filtrados = jogos.filter(passa);
    const cm = document.getElementById('chips-mes');
    cm.replaceChildren(chip('Todos (' + filtrados.length + ')', state.mes === 'todos', () => { state.mes = 'todos'; render(); }));
    for (const m of meses) {
      const n = filtrados.filter(j => mesKey(j._d) === m.k).length;
      cm.append(chip(m.nome + ' (' + n + ')', state.mes === m.k, () => { state.mes = m.k; render(); }));
    }
    const cp = document.getElementById('chips-plat');
    cp.replaceChildren(...Object.keys(PLATS).map(nome => chip(nome, state.plat === nome, () => { state.plat = nome; render(); })));
  }

  function capa(j) {
    const src = typeof j.imagem === 'string' ? j.imagem.trim() : '';
    let ok = /^capas\/[\w.-]+$/.test(src);
    if (!ok && src) {
      try {
        const u = new URL(src);
        ok = u.protocol === 'https:' && IMG_HOSTS.has(u.hostname);
      } catch { ok = false; }
    }
    if (!ok) {
      const iniciais = j.titulo.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();
      return h('div', { class: 'lc-cover lc-cover--ph', 'aria-hidden': 'true' }, iniciais || '?');
    }
    return h('span', { class: 'lc-cover' },
      h('img', { src, alt: 'Capa de ' + j.titulo, loading: 'lazy', decoding: 'async', width: '460', height: '215' }));
  }

  function linha(j) {
    const dow = j._d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    const mes = j._d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
    return h('li', { class: 'lc-row' },
      h('div', { class: 'lc-date' }, h('b', {}, String(j._d.getDate()).padStart(2, '0')), h('small', {}, dow + ' · ' + mes)),
      capa(j),
      h('div', { class: 'lc-info' },
        h('div', { class: 'lc-title' }, h('h3', {}, j.titulo), h('span', { class: j.incerto ? 'lc-tag maybe' : 'lc-tag' }, j.tag || '')),
        h('div', { class: 'lc-plats' }, j.plataformas.map(p => h('span', { class: 'lc-plat' }, p)))),
      h('div', { class: 'lc-act' },
        h('span', { class: 'lc-when' }, quando(diasAte(j._d))),
        h('a', { class: 'linkbtn', href: linkPreco(j.titulo), 'aria-label': 'Seguir preço de ' + j.titulo }, 'Seguir preço')));
  }

  function renderLista() {
    const cont = document.getElementById('lista');
    cont.replaceChildren();
    const filtrados = jogos.filter(passa);
    let algum = false;
    for (const m of meses) {
      if (state.mes !== 'todos' && state.mes !== m.k) continue;
      const doMes = filtrados.filter(j => mesKey(j._d) === m.k);
      if (!doMes.length) continue;
      algum = true;
      cont.append(h('section', { class: 'lc-month', 'aria-label': m.nome + ' ' + m.ano },
        h('div', { class: 'group' }, h('h2', {}, m.nome + ' ' + m.ano), h('span', { class: 'count' }, doMes.length)),
        h('ul', { class: 'lc-list' }, doMes.map(linha))));
    }
    if (!algum) cont.append(h('p', { class: 'empty' }, 'Nenhum lançamento nessa combinação. Troque o mês ou a plataforma.'));
  }

  function render() { renderChips(); renderLista(); }

  const per = document.getElementById('periodo');
  per.textContent = meses.length
    ? 'De ' + meses[0].nome.toLowerCase() + ' de ' + meses[0].ano + ' a ' + meses[meses.length - 1].nome.toLowerCase() + ' de ' + meses[meses.length - 1].ano + '. ' + plural(jogos.length) + '.'
    : 'Nenhum lançamento futuro cadastrado.';

  const d = jogos.find(j => j.destaque);
  if (d) {
    const n = diasAte(d._d);
    const box = document.getElementById('destaque');
    box.append(h('strong', {}, d.titulo), ' sai ' + quando(n) + ' (' + d._d.toLocaleDateString('pt-BR') + ') para ' + d.plataformas.join(' e ') + '.');
    box.hidden = false;
  }
  render();
})();
