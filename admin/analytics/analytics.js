"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const number = new Intl.NumberFormat("pt-BR");
  const bytes = (value) => {
    if (!Number.isFinite(value) || value <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
    return (value / Math.pow(1024, index)).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " " + units[index];
  };
  const shortDate = (value) => {
    const parts = String(value || "").split("-");
    return parts.length === 3 ? parts[2] + "/" + parts[1] : value;
  };
  const countryName = (code) => ({
    BR: "Brasil", US: "Estados Unidos", GB: "Reino Unido", NL: "Países Baixos",
    BE: "Bélgica", DE: "Alemanha", FR: "França", IT: "Itália", ES: "Espanha",
    PT: "Portugal", CA: "Canadá", JP: "Japão", CN: "China", SG: "Singapura",
    PL: "Polônia", IN: "Índia", AU: "Austrália", RU: "Rússia"
  })[code] || code || "Não identificado";
  const browserName = (name) => ({
    Unknown: "Não identificado", ChromeMobile: "Chrome Mobile",
    ChromeDerivative: "Navegador baseado em Chromium", AppleBot: "AppleBot"
  })[name] || name || "Não identificado";

  function setStatus(message, error) {
    $("status").textContent = message;
    $("status").classList.toggle("error", !!error);
  }
  function card(label, value, note) {
    const el = document.createElement("article");
    el.className = "analytics-card";
    const title = document.createElement("span");
    title.className = "analytics-card-label";
    title.textContent = label;
    const numberEl = document.createElement("strong");
    numberEl.className = "analytics-card-value";
    numberEl.textContent = value;
    const noteEl = document.createElement("span");
    noteEl.className = "analytics-card-note";
    noteEl.textContent = note;
    el.append(title, numberEl, noteEl);
    return el;
  }
  function renderSummary(daily) {
    const today = daily[daily.length - 1] || {};
    const totals = daily.reduce((acc, row) => {
      acc.pageViews += Number(row.pageViews) || 0;
      acc.requests += Number(row.requests) || 0;
      acc.bytes += Number(row.bytes) || 0;
      return acc;
    }, { pageViews: 0, requests: 0, bytes: 0 });
    const average = daily.length
      ? Math.round(daily.reduce((sum, row) => sum + (Number(row.visitors) || 0), 0) / daily.length)
      : 0;
    $("summary").replaceChildren(
      card("IPs únicos hoje", number.format(Number(today.visitors) || 0), "Estimativa diária da Cloudflare"),
      card("Visualizações de página", number.format(totals.pageViews), "No período selecionado"),
      card("Requisições", number.format(totals.requests), "Inclui páginas, imagens e arquivos"),
      card("Dados transferidos", bytes(totals.bytes), "Tráfego entregue pela Cloudflare")
    );
    $("chart-total").textContent = number.format(average) + " IPs únicos/dia em média";
  }
  function renderChart(daily) {
    const host = $("chart");
    host.replaceChildren();
    const max = Math.max(1, ...daily.map((row) => Number(row.visitors) || 0));
    for (const row of daily) {
      const value = Number(row.visitors) || 0;
      const day = document.createElement("div");
      day.className = "analytics-day";
      day.title = row.date + ": " + number.format(value) + " IPs únicos; " +
        number.format(Number(row.pageViews) || 0) + " visualizações";
      const wrap = document.createElement("div");
      wrap.className = "analytics-bar-wrap";
      const bar = document.createElement("div");
      bar.className = "analytics-bar";
      bar.style.height = Math.max(2, value / max * 140) + "px";
      bar.setAttribute("aria-label", number.format(value) + " IPs únicos");
      wrap.append(bar);
      const label = document.createElement("span");
      label.className = "analytics-day-label";
      label.textContent = shortDate(row.date);
      day.append(wrap, label);
      host.append(day);
    }
    if (!daily.length) {
      const empty = document.createElement("p");
      empty.className = "analytics-empty";
      empty.textContent = "Sem dados para o período.";
      host.append(empty);
    }
  }
  function renderRanking(id, rows, nameOf) {
    const host = $(id);
    host.replaceChildren();
    const max = Math.max(1, ...rows.map((row) => Number(row.count) || 0));
    for (const row of rows) {
      const item = document.createElement("li");
      const name = document.createElement("span");
      name.className = "rank-name";
      name.textContent = nameOf(row);
      const value = document.createElement("span");
      value.className = "rank-value";
      value.textContent = number.format(Number(row.count) || 0);
      const track = document.createElement("span");
      track.className = "rank-track";
      const fill = document.createElement("span");
      fill.className = "rank-fill";
      fill.style.setProperty("--rank-width", Math.max(1, (Number(row.count) || 0) / max * 100) + "%");
      track.append(fill);
      item.append(name, value, track);
      host.append(item);
    }
    if (!rows.length) {
      const empty = document.createElement("li");
      empty.className = "analytics-empty";
      empty.textContent = "Sem dados para o período.";
      host.append(empty);
    }
  }
  async function load() {
    const range = $("range").value;
    $("refresh").disabled = true;
    setStatus("Consultando estatísticas da Cloudflare…");
    try {
      const response = await fetch("/admin/analytics-api?range=" + encodeURIComponent(range), {
        method: "GET", credentials: "same-origin", cache: "no-store",
        headers: { "Accept": "application/json" }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new Error("Acesso não autorizado. Entre novamente pelo Cloudflare Access.");
        }
        throw new Error(data.error || "Não foi possível carregar as estatísticas (HTTP " + response.status + ").");
      }
      if (!Array.isArray(data.daily)) throw new Error("A resposta de analytics está incompleta.");
      renderSummary(data.daily);
      renderChart(data.daily);
      renderRanking("pages", data.pages || [], (row) => row.name || "/");
      renderRanking("countries", data.countries || [], (row) => countryName(row.name));
      renderRanking("browsers", data.browsers || [], (row) => browserName(row.name));
      $("updated").textContent = "Atualizado em " + new Date(data.generatedAt).toLocaleString("pt-BR") +
        " · Fuso dos dados: UTC";
      setStatus("Dados carregados.");
    } catch (error) {
      setStatus(error && error.message ? error.message : "Falha ao carregar os dados.", true);
    } finally {
      $("refresh").disabled = false;
    }
  }
  $("refresh").addEventListener("click", load);
  $("range").addEventListener("change", load);
  load();
})();
