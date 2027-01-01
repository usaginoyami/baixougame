const encoder = new TextEncoder();
const API = "https://api.github.com";
const REPO_PATH = "catalog/catalog.json";
let accessKeysCache = null;
let accessKeysExpires = 0;

function json(data, status, origin) {
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Vary"] = "Origin";
  }
  return new Response(status === 204 ? null : JSON.stringify(data), { status, headers });
}
function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function decodeB64url(value) {
  const s = value.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - s.length % 4) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeB64url(value)));
}
function derLength(n) {
  if (n < 128) return Uint8Array.of(n);
  const bytes = [];
  while (n > 0) { bytes.unshift(n & 255); n >>>= 8; }
  return Uint8Array.from([0x80 | bytes.length, ...bytes]);
}
function der(tag, value) {
  const len = derLength(value.length);
  const out = new Uint8Array(1 + len.length + value.length);
  out[0] = tag; out.set(len, 1); out.set(value, 1 + len.length);
  return out;
}
function concatBytes(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) { out.set(p, offset); offset += p.length; }
  return out;
}
function privateKeyDer(pem) {
  if (typeof pem !== "string" || !pem.trim()) throw new Error("Chave privada do GitHub App ausente.");
  const normalized = pem.replace(/^\uFEFF/, "").trim()
    .replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\\r/g, "\n")
    .replace(/\r\n?/g, "\n")
    .replace(/^(['"])([\s\S]*)\1$/, "$2").trim();
  const match = normalized.match(/-----BEGIN (PRIVATE KEY|RSA PRIVATE KEY)-----([\s\S]+?)-----END \1-----/);
  if (!match) throw new Error("PEM inválido: esperado PRIVATE KEY (PKCS#8) ou RSA PRIVATE KEY (PKCS#1).");
  const clean = match[2].replace(/\s/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 === 1) {
    throw new Error("Conteúdo Base64 da chave privada inválido.");
  }
  let raw;
  try {
    const bin = atob(clean);
    raw = Uint8Array.from(bin, c => c.charCodeAt(0));
  } catch {
    throw new Error("Não foi possível decodificar o conteúdo PEM da chave privada.");
  }
  if (!raw.length) throw new Error("Chave privada PEM vazia.");
  if (match[1] === "PRIVATE KEY") return { der: raw, format: "PKCS#8" };
  const algorithm = Uint8Array.from([0x30,0x0d,0x06,0x09,0x2a,0x86,0x48,0x86,0xf7,0x0d,0x01,0x01,0x01,0x05,0x00]);
  return {
    der: der(0x30, concatBytes(Uint8Array.of(0x02,0x01,0x00), algorithm, der(0x04, raw))),
    format: "PKCS#1"
  };
}
async function signJwt(claims, pem) {
  const parsed = privateKeyDer(pem);
  const key = await crypto.subtle.importKey("pkcs8", parsed.der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, true, ["sign"]);
  const privateJwk = await crypto.subtle.exportKey("jwk", key);
  const publicKey = await crypto.subtle.importKey("jwk", {
    kty: "RSA", n: privateJwk.n, e: privateJwk.e,
    alg: "RS256", ext: true, key_ops: ["verify"]
  }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, true, ["verify"]);

  const header = b64url(encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = b64url(encoder.encode(JSON.stringify(claims)));
  const input = encoder.encode(header + "." + payload);
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, input));
  const signatureValid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, signature, input);
  if (!signatureValid) throw new Error("A assinatura RS256 do GitHub App falhou na validação local.");

  const spki = await crypto.subtle.exportKey("spki", publicKey);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", spki));
  let digestBinary = "";
  for (const byte of digest) digestBinary += String.fromCharCode(byte);
  const fingerprint = "SHA256:" + btoa(digestBinary);
  const keyBits = decodeB64url(privateJwk.n).length * 8;

  return {
    token: header + "." + payload + "." + b64url(signature),
    diagnostics: { pemFormat: parsed.format, keyBits, fingerprint, signatureValid }
  };
}
function cookieValue(request, name) {
  const cookies = request.headers.get("Cookie") || "";
  for (const part of cookies.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}
async function getAccessKeys(teamDomain) {
  if (accessKeysCache && Date.now() < accessKeysExpires) return accessKeysCache;
  const response = await fetch("https://" + teamDomain + "/cdn-cgi/access/certs", { cf: { cacheTtl: 300 } });
  if (!response.ok) throw new Error("Não foi possível consultar as chaves do Cloudflare Access.");
  const data = await response.json();
  accessKeysCache = data.keys || [];
  accessKeysExpires = Date.now() + 5 * 60 * 1000;
  return accessKeysCache;
}
async function readLimitedBody(request, maxBytes) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        const error = new Error("Envio excede o limite de 8 MB.");
        error.status = 413;
        throw error;
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const error = new Error("O corpo da requisição não contém UTF-8 válido.");
    error.status = 400;
    throw error;
  }
}
async function verifyAccess(request, env) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion") || cookieValue(request, "CF_Authorization");
  if (!token) throw new Error("Acesso negado. Entre pelo Cloudflare Access.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Sessão do Cloudflare Access inválida.");
  const header = decodeJsonPart(parts[0]);
  if (header.alg !== "RS256" || (header.typ != null && header.typ !== "JWT") || typeof header.kid !== "string" || !header.kid) throw new Error("Formato de token do Cloudflare Access inválido.");
  const claims = decodeJsonPart(parts[1]);
  const team = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const issuer = "https://" + team;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== issuer || !aud.includes(env.ACCESS_AUD) ||
      !Number.isFinite(claims.exp) || claims.exp <= now ||
      (claims.nbf && claims.nbf > now + 60)) throw new Error("Sessão do Cloudflare Access expirada ou inválida.");
  const jwk = (await getAccessKeys(team)).find(k => k.kid === header.kid);
  if (!jwk) throw new Error("Chave de assinatura do Cloudflare Access não encontrada.");
  const key = await crypto.subtle.importKey("jwk", jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key,
    decodeB64url(parts[2]), encoder.encode(parts[0] + "." + parts[1]));
  if (!valid) throw new Error("Assinatura do Cloudflare Access inválida.");
  if (!isAllowedAccessEmail(claims, env)) {
    throw new Error("A conta autenticada não está autorizada a publicar.");
  }
  return claims;
}
function cleanString(value, max, field, optional = true) {
  if (value == null && optional) return "";
  if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)) {
    throw new Error("Campo inválido no catálogo: " + field + ".");
  }
  return value.trim();
}
function safeHttps(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && (!u.port || u.port === "443");
  } catch { return false; }
}
function isAllowedAccessEmail(claims, env) {
  const email = typeof claims?.email === "string" ? claims.email.trim().toLowerCase() : "";
  const allowed = String(env.ACCESS_ALLOWED_EMAILS || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  return Boolean(email && allowed.length && allowed.includes(email));
}
function validRepo(repo) {
  if (typeof repo !== "string" || repo.length > 180) return false;
  if (repo.startsWith("ext/")) return /^ext\/[a-z0-9][a-z0-9-]{0,55}$/.test(repo);
  const value = repo.startsWith("gl:") ? repo.slice(3) : repo;
  const segments = value.split("/");
  const expectedSegments = repo.startsWith("gl:")
    ? segments.length >= 2 && segments.length <= 8
    : segments.length === 2;
  return expectedSegments && segments.every(segment =>
    segment.length > 0 && segment.length <= 100 &&
    segment !== "." && segment !== ".." &&
    /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(segment)
  );
}
function safeCoverUrl(value) {
  try {
    const url = new URL(value);
    return safeHttps(value) && url.hostname === "raw.githubusercontent.com";
  } catch { return false; }
}
function coverPath(repo) {
  return "covers/" + repo.toLowerCase().replace(/[^a-z0-9._-]/g, "_").slice(0, 70) + ".jpg";
}
function jpegDimensions(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("A capa enviada não é JPEG.");
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) { i++; continue; }
    const marker = bytes[i + 1]; i += 2;
    if (marker === 0xd9 || marker === 0xda) break;
    const len = (bytes[i] << 8) | bytes[i + 1];
    if (len < 2 || i + len > bytes.length) break;
    if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
      return { height: (bytes[i + 3] << 8) | bytes[i + 4], width: (bytes[i + 5] << 8) | bytes[i + 6] };
    }
    i += len;
  }
  throw new Error("Não foi possível validar as dimensões da capa JPEG.");
}
function validateCatalog(input) {
  if (!input || input.schema !== 1 || !Array.isArray(input.games) || input.games.length > 5000) {
    throw new Error("Estrutura do catálogo inválida.");
  }
  const seen = new Set();
  const fields = {
    name: 80, platform: 60, target: 120, description: 600, notes: 400,
    asset_hint: 500, homepage: 500, cover_title: 200, link: 1000, cover: 500, added_at: 40
  };
  const games = input.games.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Jogo inválido no catálogo.");
    const repo = cleanString(raw.repo, 180, "repo", false);
    const name = cleanString(raw.name, 80, "name", false);
    if (!validRepo(repo) || !name) throw new Error("Identificador ou nome de jogo inválido.");
    const key = repo.toLowerCase();
    if (seen.has(key)) throw new Error("O catálogo contém identificadores duplicados.");
    seen.add(key);
    const game = { repo, name };
    for (const [field, max] of Object.entries(fields)) {
      if (field === "cover" && raw[field] == null) continue;
      const value = cleanString(raw[field], max, field);
      if (field === "link" && value && !safeHttps(value)) throw new Error("Links de jogos devem usar HTTPS sem credenciais.");
      if (field === "homepage" && value) { const homepage = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`; if (!safeHttps(homepage) && !/^http:\/\//i.test(homepage)) throw new Error(`Homepage inválida para ${name} (${repo}): ${value}. Deve ser uma URL http(s) válida.`); game[field] = homepage; }
      if (field === "cover" && value && !(value.startsWith("covers/") && /^covers\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp|gif)$/i.test(value)) && !safeCoverUrl(value)) {
        throw new Error(`Caminho ou URL de capa inválido para ${name} (${repo}): ${value}. URLs externas de capa devem usar raw.githubusercontent.com.`);
      }
      if (value && field !== "homepage") game[field] = value;
    }
    if (raw.adult != null && typeof raw.adult !== "boolean") throw new Error("Campo adult inválido.");
    game.adult = raw.adult === true;
    return game;
  });
  return { schema: 1, updated: new Date().toISOString().replace(/\.\d{3}Z$/, "+00:00"), games };
}
async function githubRequest(token, path, method = "GET", body) {
  const response = await fetch(API + path, {
    method,
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "BaixouGame-Publisher",
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch {}
  if (!response.ok) {
    const clean = (value) => String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
    const detail = clean(data.message);
    const apiErrors = Array.isArray(data.errors)
      ? data.errors.slice(0, 3).map((item) => clean(typeof item === "string" ? item : item && (item.message || item.code))).filter(Boolean)
      : [];
    const requestId = clean(response.headers.get("x-github-request-id"));
    const operation = clean(method + " " + path);
    const parts = ["GitHub API recusou a operação (" + response.status + ").", "Operação: " + operation + "."];
    if (detail) parts.push("Detalhe: " + detail);
    if (apiErrors.length) parts.push("Erros: " + apiErrors.join("; "));
    if (requestId) parts.push("Request ID: " + requestId);
    const error = new Error(parts.join(" "));
    error.status = response.status;
    throw error;
  }
  return data;
}
async function diagnoseGitHubAppJwt(jwt, installationId) {
  const checks = [
    ["Autenticação do GitHub App", "/app"],
    ["Instalação do GitHub App", "/app/installations/" + encodeURIComponent(installationId)]
  ];
  const results = [];
  for (const [label, path] of checks) {
    try {
      const response = await fetch(API + path, {
        headers: {
          "Accept": "application/vnd.github+json",
          "Authorization": "Bearer " + jwt,
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "BaixouGame-Publisher"
        }
      });
      const raw = await response.text();
      let data = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch {}
      const detail = typeof data.message === "string" ? data.message : "";
      results.push(label + ": HTTP " + response.status +
        (detail ? " (" + detail.replace(/[\x00-\x1F\x7F]/g, " ").slice(0, 160) + ")" : ""));
    } catch {
      results.push(label + ": falha de conexão");
    }
  }
  return results.join("; ");
}
async function installationToken(env) {
  const now = Math.floor(Date.now() / 1000);
  const appId = String(env.GITHUB_APP_ID || "").trim();
  if (!/^\d+$/.test(appId)) throw new Error("GITHUB_APP_ID deve conter o ID numérico do GitHub App.");
  const signed = await signJwt({ iat: now - 60, exp: now + 540, iss: appId }, env.GITHUB_PRIVATE_KEY);
  const jwt = signed.token;
  const repositoryId = String(env.GITHUB_REPOSITORY_ID || "").trim();
  if (!/^\d+$/.test(repositoryId)) {
    throw new Error("GITHUB_REPOSITORY_ID deve conter o ID numérico do repositório de destino.");
  }
  const result = await fetch(API + "/app/installations/" + env.GITHUB_INSTALLATION_ID + "/access_tokens", {
    method: "POST",
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + jwt,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "BaixouGame-Publisher",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      repository_ids: [Number(repositoryId)],
      permissions: { contents: "write", pull_requests: "write" }
    })
  });
  if (!result.ok) {
    const responseText = await result.text();
    let failure = {};
    try { failure = responseText ? JSON.parse(responseText) : {}; } catch {}
    const rawDetail = typeof failure.message === "string" ? failure.message : responseText;
    const detail = String(rawDetail || "Resposta sem detalhe do GitHub.").replace(/[\x00-\x1F\x7F]/g, " ").trim().slice(0, 240);
    const requestId = result.headers.get("X-GitHub-Request-Id") || "indisponível";
    const diagnosis = await diagnoseGitHubAppJwt(jwt, env.GITHUB_INSTALLATION_ID);
    const local = "PEM=" + signed.diagnostics.pemFormat +
      "; RSA=" + signed.diagnostics.keyBits + " bits" +
      "; assinatura local=" + (signed.diagnostics.signatureValid ? "válida" : "inválida") +
      "; iss=" + appId +
      "; fingerprint pública=" + signed.diagnostics.fingerprint;
    throw new Error("GitHub App token request failed (HTTP " + result.status + "): " +
      (detail || "Resposta sem detalhe do GitHub.") + " | Request ID: " + requestId +
      " | Diagnóstico: " + diagnosis + " | JWT local: " + local +
      ". Compare o fingerprint com o exibido nas configurações do GitHub App.");
  }
  return (await result.json()).token;
}
function decodeCover(value) {
  if (typeof value !== "string" || value.length > 1400000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error("Arquivo de capa inválido ou muito grande.");
  }
  const binary = atob(value);
  if (binary.length > 1024 * 1024) throw new Error("Cada capa deve ter no máximo 1 MB.");
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  const size = jpegDimensions(bytes);
  if (!size.width || !size.height || size.width > 640 || size.height > 640 || size.width * size.height > 409600) {
    throw new Error("A capa excede as dimensões permitidas (640 × 640).");
  }
  return value;
}
function decodeGitHubUtf8(content) {
  const binary = atob(String(content || "").replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0)));
}
function mergeCatalogChanges(latest, changes) {
  if (!latest || latest.schema !== 1 || !Array.isArray(latest.games) ||
      !Array.isArray(changes) || changes.length > 5000) {
    throw new Error("Alterações do catálogo inválidas.");
  }
  const byRepo = new Map(latest.games.map(game => [String(game.repo).toLowerCase(), game]));
  for (const change of changes) {
    if (!change || typeof change !== "object") throw new Error("Alteração inválida.");
    const repo = cleanString(change.repo, 180, "repo", false);
    if (!validRepo(repo)) throw new Error("Identificador inválido na alteração.");
    const key = repo.toLowerCase();
    if (change.operation === "delete") {
      byRepo.delete(key);
    } else if (change.operation === "upsert" && change.game && typeof change.game === "object" &&
               String(change.game.repo || "").toLowerCase() === key) {
      byRepo.set(key, change.game);
    } else {
      throw new Error("Operação de catálogo inválida.");
    }
  }
  const games = [...byRepo.values()].sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "pt", { sensitivity: "base" }));
  return validateCatalog({ schema: 1, games });
}
async function createCatalogPullRequest(env, changes, covers) {
  const token = await installationToken(env);
  const repo = env.TARGET_REPOSITORY;
  const ref = await githubRequest(token, "/repos/" + repo + "/git/ref/heads/main");
  const baseSha = ref.object.sha;
  const latestFile = await githubRequest(token, "/repos/" + repo + "/contents/catalog/catalog.json?ref=" + baseSha);
  const latestCatalog = JSON.parse(decodeGitHubUtf8(latestFile.content));
  const catalog = mergeCatalogChanges(latestCatalog, changes);
  const head = await githubRequest(token, "/repos/" + repo + "/git/commits/" + baseSha);
  const branch = "catalog-update-" + Date.now() + "-" + crypto.randomUUID().slice(0, 8);
  const entries = [];
  const catalogBlob = await githubRequest(token, "/repos/" + repo + "/git/blobs", "POST", {
    content: JSON.stringify(catalog, null, 2), encoding: "utf-8"
  });
  entries.push({ path: REPO_PATH, mode: "100644", type: "blob", sha: catalogBlob.sha });

  let totalCoverBytes = 0;
  for (const [gameRepo, encoded] of Object.entries(covers)) {
    const game = catalog.games.find(g => g.repo.toLowerCase() === gameRepo.toLowerCase());
    if (!game || game.cover !== coverPath(game.repo)) throw new Error("Capa sem jogo correspondente ou caminho divergente.");
    const safeBase64 = decodeCover(encoded);
    totalCoverBytes += Math.floor(safeBase64.length * 3 / 4);
    if (totalCoverBytes > 6 * 1024 * 1024) throw new Error("O total das capas excede 6 MB.");
    const blob = await githubRequest(token, "/repos/" + repo + "/git/blobs", "POST", { content: safeBase64, encoding: "base64" });
    entries.push({ path: "catalog/" + coverPath(game.repo), mode: "100644", type: "blob", sha: blob.sha });
  }
  const tree = await githubRequest(token, "/repos/" + repo + "/git/trees", "POST", { base_tree: head.tree.sha, tree: entries });
  const commit = await githubRequest(token, "/repos/" + repo + "/git/commits", "POST", {
    message: "Atualiza catálogo Recomp pelo painel BaixouGame",
    tree: tree.sha, parents: [baseSha]
  });
  await githubRequest(token, "/repos/" + repo + "/git/refs", "POST", { ref: "refs/heads/" + branch, sha: commit.sha });
  const pr = await githubRequest(token, "/repos/" + repo + "/pulls", "POST", {
    title: "Atualização do catálogo Recomp",
    head: branch,
    base: "main",
    body: "PR criada pelo painel administrativo do BaixouGame.\n\n- Catálogo validado no servidor.\n- Capas verificadas por formato, tamanho e dimensões.\n- Nenhuma alteração foi aplicada diretamente à main.\n\nRevise os dados antes de mesclar."
  });
  return { number: pr.number, url: pr.html_url, branch };
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowedOrigin = env.ALLOWED_ORIGIN;
    if (origin !== allowedOrigin) return json({ error: "Origem não autorizada." }, 403);
    if (request.method === "OPTIONS") return json({}, 204, allowedOrigin);
    if (request.method !== "POST" || new URL(request.url).pathname !== "/publish") {
      return json({ error: "Rota não encontrada." }, 404, allowedOrigin);
    }
    try {
      await verifyAccess(request, env);
    } catch (error) {
      return json({ error: error.message || "Acesso negado pelo Cloudflare Access." }, 401, allowedOrigin);
    }
    try {
      const contentLength = request.headers.get("Content-Length");
      if (contentLength !== null) {
        if (!/^\d+$/.test(contentLength)) return json({ error: "Cabeçalho Content-Length inválido." }, 400, allowedOrigin);
        if (Number(contentLength) > 8 * 1024 * 1024) return json({ error: "Envio excede o limite de 8 MB." }, 413, allowedOrigin);
      }
      const raw = await readLimitedBody(request, 8 * 1024 * 1024);
      const payload = JSON.parse(raw);
      if (!Array.isArray(payload.changes)) return json({ error: "A lista de alterações está ausente." }, 400, allowedOrigin);
      const covers = payload.covers && typeof payload.covers === "object" && !Array.isArray(payload.covers) ? payload.covers : {};
      if (Object.keys(covers).length > 50) return json({ error: "Muitas capas em um único envio." }, 413, allowedOrigin);
      const result = await createCatalogPullRequest(env, payload.changes, covers);
      return json({ ok: true, ...result }, 201, allowedOrigin);
    } catch (error) {
      return json({ error: error.message || "Falha ao criar PR." }, error.status || 400, allowedOrigin);
    }
  }
};

export { readLimitedBody, validRepo, isAllowedAccessEmail, safeCoverUrl };
