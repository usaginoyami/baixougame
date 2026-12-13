(function () {
  const CFG = window.RECOMP_CONFIG;
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return e;
  }
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const plural = n => n + (n === 1 ? ' jogo' : ' jogos');
  const httpsOnly = u => {
    try {
      const url = new URL(u);
      return url.protocol === 'https:' && !url.username && !url.password &&
        (!url.port || url.port === '443') ? url.href : '';
    } catch { return ''; }
  };
  const rawCoverOnly = u => {
    const safe = httpsOnly(u);
    if (!safe) return '';
    try { return new URL(safe).hostname === 'raw.githubusercontent.com' ? safe : ''; }
    catch { return ''; }
  };
  const ts = s => { const t = Date.parse(s || ''); return isNaN(t) ? 0 : t; };
  const gh = g => /^[\w.-]+\/[\w.-]+$/.test(g.repo || '');

  function projectUrl(g) {
    if (httpsOnly(g.link)) return g.link;
    if (/^gl:/.test(g.repo)) return 'https://gitlab.com/' + g.repo.slice(3);
    return gh(g) ? 'https://github.com/' + g.repo : '';
  }
  function releasesUrl(g) {
    if (httpsOnly(g.link) || !gh(g)) return '';
    return projectUrl(g) + '/releases/latest';
  }
  function coverUrl(g) {
    if (!g.cover) return '';
    return /^covers\/[\w.-]+$/.test(g.cover) ? CFG.base + g.cover : rawCoverOnly(g.cover);
  }
  function repoLabel(g) { return /^gl:/.test(g.repo) ? g.repo.slice(3) : (gh(g) ? g.repo : ''); }

  const fmtStars = n => n >= 1000 ? (n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : String(n);
  function ago(t) {
    const d = Math.floor((Date.now() - t) / 864e5);
    if (d < 1) return 'hoje';
    if (d === 1) return 'ontem';
    if (d < 30) return 'há ' + d + ' dias';
    if (d < 365) { const m = Math.floor(d / 30); return 'há ' + m + (m === 1 ? ' mês' : ' meses'); }
    const y = Math.floor(d / 365); return 'há ' + y + (y === 1 ? ' ano' : ' anos');
  }

  // "Portado para" pode ter várias plataformas ("Windows, Android" ou lista); cada uma é uma categoria.
  // Vazio quer dizer só Windows.
  const CANON = { windows: 'Windows', linux: 'Linux', macos: 'macOS', android: 'Android', switch: 'Switch', navegador: 'Navegador' };
  const destinos = g => {
    const cache = g._destinos;
    if (cache) return cache;
    const partes = Array.isArray(g.target) ? g.target : String(g.target || '').split(/[,;]/);
    const out = [];
    for (const p of partes) {
      const t = String(p).replace(/\s+/g, ' ').trim().slice(0, 30), nome = CANON[t.toLowerCase()] || t;
      if (nome && !out.some(o => o.toLowerCase() === nome.toLowerCase())) out.push(nome);
    }
    return (g._destinos = out.length ? out.slice(0, 8) : ['Windows']);
  };
  const state = { dest: 'Todos', plat: 'Todas', q: '', sort: 'novos', soRelease: false, soAtivos: false };
  let jogos = [], stats = {};
  const st = g => stats[g.repo] || {};
  const pushT = g => ts(st(g).pushed);
  const relT = g => ts(st(g).release_date);
  const ANO = 365 * 864e5;

  const sorters = {
    nome: (a, b) => a.name.localeCompare(b.name, 'pt-BR'),
    estrelas: (a, b) => (st(b).stars || 0) - (st(a).stars || 0) || sorters.nome(a, b),
    atualizado: (a, b) => pushT(b) - pushT(a) || sorters.nome(a, b),
    release: (a, b) => relT(b) - relT(a) || sorters.nome(a, b),
    novos: (a, b) => ts(b.added_at) - ts(a.added_at) || sorters.nome(a, b)
  };

  function chip(label, pressed, onclick) {
    const b = h('button', { class: 'chip', type: 'button', 'aria-pressed': String(pressed) }, label);
    b.addEventListener('click', onclick);
    return b;
  }
  const texto = g => norm(g.name + ' ' + g.repo + ' ' + g.platform + ' ' + g.description);
  const passaBusca = g => !state.q || texto(g).includes(state.q);
  const passaExtra = g => (!state.soRelease || !!st(g).release) && (!state.soAtivos || (pushT(g) && Date.now() - pushT(g) < ANO && !st(g).archived));
  const passaDest = g => state.dest === 'Todos' || destinos(g).includes(state.dest);
  const passa = g => passaDest(g) && (state.plat === 'Todas' || (g.platform || 'Outros') === state.plat) && passaBusca(g) && passaExtra(g);

  function capaDe(g) {
    const cu = coverUrl(g);
    return h('span', { class: 'cover' },
      cu ? [h('img', { class: 'bg', src: cu, alt: '', loading: 'lazy' }), h('img', { class: 'fg', src: cu, alt: g.name, loading: 'lazy' })]
         : h('span', { class: 'ph', style: 'background:var(--surface-2)', 'aria-hidden': 'true' }, (g.name || '?').charAt(0).toUpperCase()));
  }
  function metaDe(g) {
    const s = st(g), meta = [];
    if (typeof s.stars === 'number') meta.push(h('span', { title: s.stars.toLocaleString('pt-BR') + ' estrelas no GitHub' }, h('span', { class: 'rc-star' }, '★ '), h('b', {}, fmtStars(s.stars))));
    if (s.release) meta.push(h('span', {}, 'Release ', h('b', {}, s.release), s.release_date ? ' · ' + ago(ts(s.release_date)) : ''));
    else if (typeof s.stars === 'number') meta.push(h('span', {}, 'Sem release'));
    if (s.pushed) meta.push(h('span', {}, 'Atividade ' + ago(ts(s.pushed))));
    return meta;
  }
  function tagsDe(g) {
    return [h('span', { class: 'lc-plat' }, g.platform || 'Outros'),
      ...destinos(g).map(d => h('span', { class: 'lc-tag', title: 'Portado para ' + d }, '→ ' + d)),
      st(g).archived ? h('span', { class: 'lc-tag rc-tag-old' }, 'Arquivado') : null];
  }
  function botoesDe(g) {
    const pu = projectUrl(g), ru = releasesUrl(g);
    return [pu ? h('a', { class: 'linkbtn', href: pu, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Abrir o projeto ' + g.name }, 'Projeto') : null,
      ru ? h('a', { class: 'linkbtn primary', href: ru, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Baixar a release de ' + g.name }, 'Baixar') : null];
  }

  function linha(g) {
    const rl = repoLabel(g), meta = metaDe(g);
    return h('li', {},
      h('article', { class: 'card rc-card' },
        capaDe(g),
        h('div', { class: 'titlerow' }, h('h3', { class: 'name', style: 'margin:0' }, g.name)),
        rl ? h('p', { class: 'rc-repo' }, rl) : null,
        h('div', { class: 'rc-tags', style: 'margin-top:8px' }, tagsDe(g)),
        h('p', { class: 'rc-desc' }, g.description || ''),
        meta.length ? h('div', { class: 'rc-meta', style: 'margin-bottom:12px' }, meta) : null,
        h('div', { class: 'strip rc-strip' }, botoesDe(g))));
  }

  function renderDestaque() {
    const box = document.getElementById('destaque');
    const alvo = norm(CFG.destaque || '').trim();
    const g = alvo && jogos.find(x => norm(x.repo) === alvo);
    if (!g) { box.hidden = true; return; }
    const rl = repoLabel(g), meta = metaDe(g);
    box.replaceChildren(h('article', { class: 'rc-feat' },
      capaDe(g),
      h('div', { class: 'rc-feat-body' },
        h('span', { class: 'rc-feat-badge' }, '★ Escolha do editor'),
        h('h2', {}, g.name),
        rl ? h('p', { class: 'rc-repo' }, rl) : null,
        h('div', { class: 'rc-tags' }, tagsDe(g)),
        CFG.nota ? h('p', { class: 'rc-nota' }, CFG.nota) : null,
        g.description ? h('p', { class: 'rc-desc' }, g.description) : null,
        meta.length ? h('div', { class: 'rc-meta' }, meta) : null,
        h('div', { class: 'rc-feat-act' }, botoesDe(g)))));
    box.hidden = false;
  }

  function render() {
    const base = jogos.filter(g => passaBusca(g) && passaExtra(g) && passaDest(g));
    const plats = [...new Set(jogos.map(g => g.platform || 'Outros'))].sort((a, b) => a === 'Outros' ? 1 : b === 'Outros' ? -1 : a.localeCompare(b));
    const cp = document.getElementById('chips-plat');
    cp.replaceChildren(chip('Todas (' + base.length + ')', state.plat === 'Todas', () => { state.plat = 'Todas'; render(); }));
    for (const p of plats) {
      const n = base.filter(g => (g.platform || 'Outros') === p).length;
      cp.append(chip(p + ' (' + n + ')', state.plat === p, () => { state.plat = p; render(); }));
    }
    const baseD = jogos.filter(g => passaBusca(g) && passaExtra(g) && (state.plat === 'Todas' || (g.platform || 'Outros') === state.plat));
    const dests = [...new Set(jogos.flatMap(destinos))].sort((a, b) => a === 'Windows' ? -1 : b === 'Windows' ? 1 : a.localeCompare(b, 'pt-BR'));
    const cd = document.getElementById('chips-dest');
    cd.replaceChildren(h('span', { class: 'foot', style: 'align-self:center' }, 'Portado para:'),
      chip('Todos (' + baseD.length + ')', state.dest === 'Todos', () => { state.dest = 'Todos'; render(); }));
    for (const d of dests) {
      const n = baseD.filter(g => destinos(g).includes(d)).length;
      cd.append(chip('→ ' + d + ' (' + n + ')', state.dest === d, () => { state.dest = d; render(); }));
    }
    const ce = document.getElementById('chips-extra');
    const temStats = Object.keys(stats).length > 0;
    ce.hidden = !temStats;
    ce.replaceChildren(
      chip('Com release', state.soRelease, () => { state.soRelease = !state.soRelease; render(); }),
      chip('Ativos no último ano', state.soAtivos, () => { state.soAtivos = !state.soAtivos; render(); }));

    const cont = document.getElementById('lista');
    cont.replaceChildren();
    const ord = sorters[state.sort] || sorters.nome;
    const lista = jogos.filter(passa).sort(ord);
    if (!lista.length) { cont.append(h('p', { class: 'empty' }, 'Nenhum jogo encontrado. Troque a plataforma, o destino, a busca ou os filtros.')); return; }
    if (state.sort !== 'nome') {
      cont.append(h('section', { class: 'lc-month', 'aria-label': 'Jogos' },
        h('div', { class: 'group' }, h('h2', {}, document.getElementById('sort').selectedOptions[0].textContent), h('span', { class: 'count' }, lista.length)),
        h('ul', { class: 'grid' }, lista.map(linha))));
      return;
    }
    const grupos = state.plat === 'Todas' ? plats : [state.plat];
    for (const p of grupos) {
      const doGrupo = lista.filter(g => (g.platform || 'Outros') === p);
      if (!doGrupo.length) continue;
      cont.append(h('section', { class: 'lc-month', style: 'margin-bottom:22px', 'aria-label': p },
        h('div', { class: 'group' }, h('h2', {}, p), h('span', { class: 'count' }, doGrupo.length)),
        h('ul', { class: 'grid' }, doGrupo.map(linha))));
    }
  }

  const toggleFiltros = document.getElementById('toggle-filtros');
  const painelFiltros = document.getElementById('painel-filtros');
  toggleFiltros.addEventListener('click', () => {
    const aberto = toggleFiltros.getAttribute('aria-expanded') === 'true';
    toggleFiltros.setAttribute('aria-expanded', String(!aberto));
    painelFiltros.hidden = aberto;
    toggleFiltros.textContent = aberto ? '⚙ Filtrar' : '✕ Fechar filtros';
  });

  document.getElementById('q').addEventListener('input', e => { state.q = norm(e.target.value.trim()); render(); });
  document.getElementById('sort').addEventListener('change', e => { state.sort = e.target.value; render(); });

  const getJson = url => fetch(url, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  Promise.all([
    getJson(CFG.base + 'catalog.json'),
    getJson('../data/recomp-stats.json').catch(() => null)
  ]).then(([data, extra]) => {
    stats = (extra && extra.stats) || {};
    jogos = (data.games || []).filter(g => g && g.name && !g.adult);
    const quando = data.updated ? new Date(data.updated).toLocaleDateString('pt-BR') : '';
    const est = extra && extra.updated ? ' Estrelas atualizadas em ' + new Date(extra.updated).toLocaleDateString('pt-BR') + '.' : '';
    document.getElementById('periodo').textContent = plural(jogos.length) + (quando ? '. Catálogo atualizado em ' + quando + '.' : '.') + est;
    if (!Object.keys(stats).length) {
      const o = document.querySelector('#sort option[value="estrelas"]');
      for (const v of ['estrelas', 'atualizado', 'release']) document.querySelector('#sort option[value="' + v + '"]').disabled = true;
    }
    renderDestaque();
    render();
  }).catch(() => {
    document.getElementById('periodo').textContent = 'Não consegui carregar o catálogo agora. Tente de novo em instantes.';
  });
})();
