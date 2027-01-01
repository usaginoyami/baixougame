import test from 'node:test';
import assert from 'node:assert/strict';

const FIELDS = { name: 80, platform: 60, target: 120, description: 600, notes: 400, asset_hint: 500, homepage: 500, cover_title: 200, link: 1000, cover: 500, added_at: 40 };
const REPO = /^(?:gl:)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
function safeHttps(v) { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443'); } catch { return false; } }
function safeCover(v) { if (/^covers\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp|gif)$/i.test(v)) return true; try { const u = new URL(v); return u.protocol === 'https:' && u.hostname === 'raw.githubusercontent.com' && !u.username && !u.password && (!u.port || u.port === '443'); } catch { return false; } }

test('scan live catalog against validateCatalog rules', async () => {
  const res = await fetch('https://raw.githubusercontent.com/usaginoyami/UsagiGameLauncher/main/catalog/catalog.json');
  const catalog = await res.json();
  const failures = [];
  const seen = new Set();
  for (const g of catalog.games) {
    const id = `${g.name} (${g.repo})`;
    if (!REPO.test(String(g.repo || '').trim())) failures.push(`${id}: repo inválido`);
    if (seen.has(String(g.repo).toLowerCase())) failures.push(`${id}: repo duplicado`);
    seen.add(String(g.repo).toLowerCase());
    for (const [field, max] of Object.entries(FIELDS)) {
      const v = g[field];
      if (v == null) continue;
      if (typeof v !== 'string') { failures.push(`${id}: ${field} não é texto`); continue; }
      if (v.trim().length > max) failures.push(`${id}: ${field} tem ${v.trim().length} > ${max}`);
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)) failures.push(`${id}: ${field} tem controle`);
    }
    if (!String(g.name || '').trim()) failures.push(`${id}: nome vazio`);
    if (g.link && !safeHttps(g.link.trim())) failures.push(`${id}: link=${JSON.stringify(g.link)}`);
    if (g.homepage) { const hp = /^[a-z][a-z0-9+.-]*:\/\//i.test(g.homepage.trim()) ? g.homepage.trim() : `https://${g.homepage.trim()}`; if (!safeHttps(hp) && !/^http:\/\//i.test(hp)) failures.push(`${id}: homepage=${JSON.stringify(g.homepage)}`); }
    if (g.cover && !safeCover(g.cover.trim())) failures.push(`${id}: cover=${JSON.stringify(g.cover)}`);
    if (g.adult != null && typeof g.adult !== 'boolean') failures.push(`${id}: adult não booleano`);
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});
