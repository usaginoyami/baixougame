"use strict";
const ZONE_ID = "54d52520bceba2b6ce478a32e14acfa3";
const ACCESS_TEAM = "gentle-hall-9e75.cloudflareaccess.com";
const ACCESS_AUD = "1ec62a72fe321195e2376bcfb6451f62916db950ad6e28266f85c0328bb64d81";
const encoder = new TextEncoder();
let jwksCache = null;
let jwksExpires = 0;

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}
function base64url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
function decodePart(value) {
  return JSON.parse(new TextDecoder().decode(base64url(value)));
}
function cookieValue(request, name) {
  const cookies = request.headers.get("Cookie") || "";
  for (const part of cookies.split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}
async function getJwks() {
  if (jwksCache && Date.now() < jwksExpires) return jwksCache;
  const response = await fetch("https://" + ACCESS_TEAM + "/cdn-cgi/access/certs", { cf: { cacheTtl: 300 } });
  if (!response.ok) throw new Error("Não foi possível validar a sessão do Cloudflare Access.");
  const data = await response.json();
  jwksCache = Array.isArray(data.keys) ? data.keys : [];
  jwksExpires = Date.now() + 5 * 60 * 1000;
  return jwksCache;
}
async function verifyAccess(request) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion") || cookieValue(request, "CF_Authorization");
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const header = decodePart(parts[0]);
  const claims = decodePart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") return false;
  const issuer = "https://" + ACCESS_TEAM;
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== issuer || !audiences.includes(ACCESS_AUD) ||
      !Number.isFinite(claims.exp) || claims.exp <= now ||
      (claims.nbf && claims.nbf > now + 60)) return false;
  const jwk = (await getJwks()).find((key) => key.kid === header.kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey("jwk", jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, base64url(parts[2]),
    encoder.encode(parts[0] + "." + parts[1]));
}
function addDays(date, amount) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}
async function analytics(env, range) {
  const days = ({ "7d": 7, "30d": 30, "90d": 90 })[range] || 30;
  const today = new Date().toISOString().slice(0, 10);
  const fromDate = addDays(today, -(days - 1));
  const beforeDate = addDays(fromDate, -1);
  const untilDate = addDays(today, 1);
  const fromTime = fromDate + "T00:00:00Z";
  const untilTime = untilDate + "T00:00:00Z";
  const query =
    "query {" +
    " viewer { zones(filter: {zoneTag: " + JSON.stringify(ZONE_ID) + "}) {" +
    " daily: httpRequests1dGroups(limit: 100, filter: {date_gt: " + JSON.stringify(beforeDate) + ", date_lt: " + JSON.stringify(untilDate) + "}, orderBy: [date_ASC]) {" +
    " dimensions { date } sum { requests pageViews bytes } uniq { uniques } }" +
    " pages: httpRequestsAdaptiveGroups(limit: 10, filter: {datetime_geq: " + JSON.stringify(fromTime) + ", datetime_lt: " + JSON.stringify(untilTime) + "}, orderBy: [count_DESC]) { dimensions { clientRequestPath } count }" +
    " countries: httpRequestsAdaptiveGroups(limit: 10, filter: {datetime_geq: " + JSON.stringify(fromTime) + ", datetime_lt: " + JSON.stringify(untilTime) + "}, orderBy: [count_DESC]) { dimensions { clientCountryName } count }" +
    " browsers: httpRequestsAdaptiveGroups(limit: 8, filter: {datetime_geq: " + JSON.stringify(fromTime) + ", datetime_lt: " + JSON.stringify(untilTime) + "}, orderBy: [count_DESC]) { dimensions { userAgentBrowser } count }" +
    " } } }";
  const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + env.CF_ANALYTICS_TOKEN,
      "Content-Type": "application/json",
      "Accept": "application/json"
    },
    body: JSON.stringify({ query })
  });
  if (!response.ok) throw new Error("A consulta de analytics da Cloudflare falhou.");
  const payload = await response.json();
  if (Array.isArray(payload.errors) && payload.errors.length) {
    throw new Error("A Cloudflare recusou a consulta de analytics. Confira a permissão Analytics Read do token.");
  }
  const zone = payload && payload.data && payload.data.viewer &&
    Array.isArray(payload.data.viewer.zones) ? payload.data.viewer.zones[0] : null;
  if (!zone) throw new Error("A Cloudflare não retornou dados para a zona do site.");
  const daily = (zone.daily || []).map((row) => ({
    date: row.dimensions.date,
    visitors: Number(row.uniq && row.uniq.uniques) || 0,
    pageViews: Number(row.sum && row.sum.pageViews) || 0,
    requests: Number(row.sum && row.sum.requests) || 0,
    bytes: Number(row.sum && row.sum.bytes) || 0
  }));
  const mapRows = (rows, key) => (rows || []).map((row) => ({
    name: row.dimensions && row.dimensions[key] ? row.dimensions[key] : "Não identificado",
    count: Number(row.count) || 0
  }));
  return {
    range: range,
    timezone: "UTC",
    generatedAt: new Date().toISOString(),
    daily: daily,
    pages: mapRows(zone.pages, "clientRequestPath"),
    countries: mapRows(zone.countries, "clientCountryName"),
    browsers: mapRows(zone.browsers, "userAgentBrowser")
  };
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/admin/analytics-api") return json({ error: "Rota não encontrada." }, 404);
    if (request.method !== "GET") return json({ error: "Método não permitido." }, 405);
    try {
      if (!(await verifyAccess(request))) return json({ error: "Acesso não autorizado." }, 401);
    } catch {
      return json({ error: "Não foi possível validar sua sessão. Entre novamente pelo Cloudflare Access." }, 401);
    }
    if (!env.CF_ANALYTICS_TOKEN) {
      return json({ error: "O painel ainda precisa do segredo CF_ANALYTICS_TOKEN no Worker." }, 503);
    }
    try {
      const range = url.searchParams.get("range") || "30d";
      if (!["7d", "30d", "90d"].includes(range)) return json({ error: "Período inválido." }, 400);
      return json(await analytics(env, range), 200);
    } catch (error) {
      return json({ error: error && error.message ? error.message : "Falha ao consultar analytics." }, 502);
    }
  }
};
