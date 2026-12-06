// app.js — Portal del dashboard personal. NO guarda una copia de los datos: cada módulo llama
// al servidor MCP (POST /mcp): tools/call para los datos, resources/list y resources/read para los documentos.
"use strict";

// ───────── Cliente MCP mínimo (JSON-RPC sobre HTTP) ─────────
let idRpc = 0;
async function rpc(method, params) {
  let r;
  try {
    r = await fetch("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++idRpc, method, params }),
    });
  } catch {
    estadoMcp(false);
    throw new Error("No hay conexión con el servidor MCP. ¿Está corriendo «npm start»?");
  }
  estadoMcp(r.ok);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}
async function mcp(herramienta, args = {}) {
  const res = await rpc("tools/call", { name: herramienta, arguments: args });
  if (res.isError) {
    const t = res.content.map((c) => c.text).join("\n").replace(/^⚠️\s*/, "");
    if (/Sesión no válida/.test(t)) { alert("Tu sesión venció. Ingresa de nuevo."); location.reload(); }
    throw new Error(t);
  }
  return res.structuredContent;
}
function estadoMcp(ok) {
  const e = $("#mcp-estado");
  e.classList.toggle("caido", !ok);
  e.textContent = ok ? "● MCP conectado" : "● MCP sin conexión";
}

// ───────── Utilidades ─────────
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pesos = (n) => "$" + Math.round(n || 0).toLocaleString("es-CO");
const hs = (n) => `${(Math.round((n || 0) * 10) / 10).toLocaleString("es-CO")} h`;
const iso = (d) => d.toLocaleDateString("sv-SE");
const CATEGORIAS_GASTO = ["alimentación", "transporte", "estudio", "entretenimiento", "servicios", "salud", "ropa", "otros"];
const DEPORTES = ["ciclismo", "caminata", "gimnasio", "fútbol", "yoga", "natación", "otro"];
function mensaje(el, texto, error = false) { el.hidden = false; el.textContent = texto; el.classList.toggle("error", error); }
const cargando = (el) => (el.innerHTML = `<p class="vacio">Consultando el servidor MCP…</p>`);
const fallo = (el, e) => (el.innerHTML = `<p class="msg error">${esc(e.message)}</p>`);
function tabla(cols, filas) {
  if (!filas.length) return `<p class="vacio">No hay datos para mostrar en este periodo.</p>`;
  return `<div class="tabla-wrap"><table><thead><tr>${cols.map((c) => `<th class="${c.n ? "n" : ""}">${esc(c.t)}</th>`).join("")}</tr></thead><tbody>` +
    filas.map((f) => `<tr>${cols.map((c) => `<td class="${c.n ? "n" : ""}">${esc(c.v(f))}</td>`).join("")}</tr>`).join("") + `</tbody></table></div>`;
}
function barras(items, max, fmt) {
  if (!items.length) return `<p class="vacio">No hay datos para mostrar en este periodo.</p>`;
  return `<div class="barras">${items.map((i) => `<div class="barra-fila"><span class="nom" title="${esc(i.nombre)}">${esc(i.nombre)}</span>
    <div class="pista"><div class="relleno" style="width:${Math.max(1, (i.valor / max) * 100)}%"></div></div><span class="val">${esc(fmt(i))}</span></div>`).join("")}</div>`;
}
// Markdown sencillo → HTML (todo se escapa primero; el contenido de los documentos es dato, nunca código)
function md(texto) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
  const out = []; let tablaAbierta = false, lista = false;
  const cerrar = () => { if (tablaAbierta) { out.push("</tbody></table></div>"); tablaAbierta = false; } if (lista) { out.push("</ul>"); lista = false; } };
  for (const l of texto.replace(/\r/g, "").split("\n")) {
    if (/^\|.*\|\s*$/.test(l)) {
      if (/^\|\s*-/.test(l)) continue;
      const celdas = l.split("|").slice(1, -1).map((c) => inline(c.trim()));
      if (!tablaAbierta) { cerrar(); out.push(`<div class="tabla-wrap"><table><thead><tr>${celdas.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>`); tablaAbierta = true; }
      else out.push(`<tr>${celdas.map((c) => `<td>${c}</td>`).join("")}</tr>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(l) || /^\s*\d+\.\s+/.test(l)) { if (tablaAbierta) cerrar(); if (!lista) { out.push("<ul>"); lista = true; } out.push(`<li>${inline(l.replace(/^\s*([-*]|\d+\.)\s+/, ""))}</li>`); continue; }
    cerrar();
    const h = l.match(/^(#{1,3})\s+(.*)/);
    if (h) out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`);
    else if (l.trim()) out.push(`<p>${inline(l)}</p>`);
  }
  cerrar();
  return out.join("");
}
function descargarCSV(nombre, cab, filas) {
  const c = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(["﻿" + [cab, ...filas].map((f) => f.map(c).join(",")).join("\r\n")], { type: "text/csv" })), download: nombre });
  a.click(); URL.revokeObjectURL(a.href);
}

// ───────── Sesión (token en memoria; al recargar se pide el PIN otra vez) ─────────
let sesion = null; // { token, usuario, nombre, ciudad }
$("#form-login").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  try {
    sesion = await mcp("iniciar_sesion", { usuario: $("#login-usuario").value, pin: $("#login-pin").value });
    $("#login-pin").value = "";
    $("#login").hidden = true; $("#app").hidden = false;
    $("#usuario-nombre").textContent = sesion.nombre;
    $("#usuario-info").textContent = `${sesion.usuario} · ${sesion.ciudad}`;
    $("#form-clima").ciudad.value = sesion.ciudad;
    irA("dashboard");
  } catch (e) { mensaje($("#login-error"), e.message, true); }
});
$("#btn-salir").addEventListener("click", () => location.reload());

// ───────── Filtros de periodo y categoría ─────────
$("#f-categoria").innerHTML += CATEGORIAS_GASTO.map((c) => `<option>${c}</option>`).join("");
function periodoActual() {
  const v = $("#f-periodo").value, hoy = new Date();
  if (v === "personalizado") return { desde: $("#f-desde").value, hasta: $("#f-hasta").value };
  if (v.startsWith("mes")) {
    const k = Number(v.split("-")[1] || 0);
    const ini = new Date(hoy.getFullYear(), hoy.getMonth() - k, 1);
    const fin = k === 0 ? hoy : new Date(hoy.getFullYear(), hoy.getMonth() - k + 1, 0);
    return { desde: iso(ini), hasta: iso(fin) };
  }
  const ini = new Date(hoy); ini.setDate(ini.getDate() - Number(v) + 1);
  return { desde: iso(ini), hasta: iso(hoy) };
}
$("#f-periodo").addEventListener("change", () => {
  const p = $("#f-periodo").value === "personalizado";
  $$(".rango").forEach((l) => (l.hidden = !p));
  if (p && !$("#f-desde").value) { // propone el último mes como rango inicial
    const h = new Date(), d = new Date(); d.setDate(d.getDate() - 29);
    $("#f-desde").value = iso(d); $("#f-hasta").value = iso(h);
  }
  if (!p || ($("#f-desde").value && $("#f-hasta").value)) recargar();
});
$$("#f-desde, #f-hasta, #f-categoria").forEach((el) => el.addEventListener("change", recargar));

// ───────── Navegación ─────────
const TITULOS = { dashboard: "Dashboard", registros: "Registros", importar: "Importar archivo", clima: "Actividad y clima", documentos: "Documentos" };
const CARGAR = { dashboard: cargarDashboard, registros: cargarRegistros, importar: cargarImportar, clima: cargarClima, documentos: cargarDocumentos };
let vistaActual = "dashboard";
function irA(v) {
  vistaActual = v;
  $$(".menu nav button").forEach((b) => b.classList.toggle("activo", b.dataset.vista === v));
  $$(".vista").forEach((s) => (s.hidden = s.id !== `v-${v}`));
  $("#titulo-vista").textContent = TITULOS[v];
  $("#filtros").hidden = !["dashboard", "registros", "clima"].includes(v);
  CARGAR[v]();
}
function recargar() { CARGAR[vistaActual](); }
$$(".menu nav button").forEach((b) => b.addEventListener("click", () => irA(b.dataset.vista)));

// ───────── Dashboard ─────────
let tendencia = null, metricaTendencia = "gasto";
async function cargarDashboard() {
  const p = periodoActual(), cat = $("#f-categoria").value;
  if (!p.desde || !p.hasta) return;
  $("#periodo-texto").textContent = `Del ${p.desde} al ${p.hasta}`;
  cargando($("#g-categorias"));
  try {
    const base = { token: sesion.token, ...p };
    const [r, g, t, h, mt] = await Promise.all([
      mcp("resumen_periodo", base),
      mcp("gastos_por_categoria", cat ? { ...base, categoria: cat } : base),
      mcp("tendencia_semanal", base),
      mcp("horas_productivas", { ...base, agrupar: "asignatura" }),
      mcp("avance_metas", { token: sesion.token, mes: p.hasta.slice(0, 7) }),
    ]);
    const catSel = cat ? g.categorias[0] : null;
    $("#kpis").innerHTML = [
      cat ? [`Gasto en ${cat}`, pesos(catSel?.total), catSel ? `${catSel.porcentaje} % del total (${pesos(g.total)})` : "sin gastos"]
          : ["Gasto total", pesos(r.gasto_total), `${r.numero_gastos} gastos`],
      ["Gasto promedio diario", pesos(r.gasto_promedio_diario), `${r.dias} días`],
      ["Horas de estudio", hs(r.horas_estudio), `${r.sesiones_estudio} sesiones`],
      ["Estudio por día", hs(r.horas_estudio_por_dia), r.asignatura_mas_horas ? `más: ${r.asignatura_mas_horas.asignatura}` : ""],
      ["Días activos", r.dias_activos, `de ${r.dias} días`],
      ["Horas de actividad", hs(r.horas_actividad), "actividad física"],
    ].map(([l, v, s]) => `<div class="kpi"><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div><small>${esc(s)}</small></div>`).join("");
    const maxG = Math.max(1, ...g.categorias.map((c) => c.total));
    $("#g-categorias").innerHTML = barras(g.categorias.map((c) => ({ nombre: c.categoria, valor: c.total, pct: c.porcentaje })), maxG, (i) => `${pesos(i.valor)} · ${i.pct}%`) +
      `<p class="ayuda">Total del periodo: ${pesos(g.total)}</p>`;
    tendencia = t; dibujarTendencia();
    const maxH = Math.max(1, ...h.grupos.map((x) => x.horas));
    $("#g-asignaturas").innerHTML = barras(h.grupos.map((x) => ({ nombre: x.grupo, valor: x.horas })), maxH, (i) => hs(i.valor)) +
      `<p class="ayuda">Total: ${hs(h.total)} · ${hs(h.promedio_por_dia)} por día</p>`;
    $("#metas").innerHTML = `<p class="ayuda" style="margin:0 0 6px">Mes ${esc(mt.mes)} (del ${esc(mt.desde)} al ${esc(mt.hasta)})</p>` + mt.metas.map((x) => {
      const color = x.cumple ? "var(--ent)" : "var(--rojo)";
      const val = x.unidad === "pesos" ? pesos(x.valor) : `${x.valor} ${x.unidad}`;
      return `<div class="meta"><span>${x.cumple ? "✅" : "❌"}</span><span>${esc(x.descripcion)}</span><strong>${esc(val)}</strong>
        <div class="pista"><div class="relleno" style="width:${Math.min(100, x.avance_pct)}%;background:${color}"></div></div></div>`;
    }).join("");
  } catch (e) { fallo($("#g-categorias"), e); }
}
$("#tabs-tendencia").addEventListener("click", (ev) => {
  const b = ev.target.closest("button"); if (!b) return;
  metricaTendencia = b.dataset.m;
  $$("#tabs-tendencia button").forEach((x) => x.classList.toggle("activo", x === b));
  dibujarTendencia();
});
function dibujarTendencia() {
  if (!tendencia) return;
  const s = tendencia.semanas, k = metricaTendencia;
  if (!s.length) { $("#g-tendencia").innerHTML = `<p class="vacio">Sin datos.</p>`; return; }
  const fmt = k === "gasto" ? pesos : hs;
  const W = 600, H = 200, px = 46, py = 24, max = Math.max(1, ...s.map((w) => w[k]));
  const x = (i) => px + (s.length === 1 ? (W - px * 2) / 2 : (i * (W - px * 2)) / (s.length - 1));
  const y = (v) => H - py - (v / max) * (H - py * 2);
  const puntos = s.map((w, i) => `${x(i)},${y(w[k])}`).join(" ");
  $("#g-tendencia").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Tendencia semanal">
    <line x1="${px}" y1="${H - py}" x2="${W - px}" y2="${H - py}" stroke="#e3ddd0"/>
    <text x="${px}" y="${py - 8}" font-size="12" fill="#6f6a60">máx. ${esc(fmt(max))}</text>
    <polyline points="${puntos}" fill="none" stroke="var(--acento)" stroke-width="2.5"/>
    ${s.map((w, i) => `<circle cx="${x(i)}" cy="${y(w[k])}" r="4" fill="var(--acento)"><title>Semana del ${w.desde}: ${fmt(w[k])}</title></circle>
      <text x="${x(i)}" y="${H - 6}" font-size="12" text-anchor="middle" fill="#6f6a60">${w.desde.slice(8)}/${w.desde.slice(5, 7)}</text>`).join("")}
  </svg>`;
}

// ───────── Registros ─────────
let registros = [];
async function cargarRegistros() {
  const p = periodoActual(); if (!p.desde || !p.hasta) return;
  $("#periodo-texto").textContent = `Del ${p.desde} al ${p.hasta}`;
  const f = $("#form-registro"); if (!f.fecha.value) f.fecha.value = iso(new Date());
  const args = { token: sesion.token, ...p, limite: 300 };
  if ($("#reg-tipo").value) args.tipo = $("#reg-tipo").value;
  if ($("#f-categoria").value) args.categoria = $("#f-categoria").value;
  cargando($("#tabla-registros"));
  try {
    const r = await mcp("listar_registros", args);
    registros = r.registros;
    $("#tabla-registros").innerHTML = `<p class="ayuda">${r.total} registro(s); se muestran ${r.mostrados}.</p>` + tabla([
      { t: "Fecha", v: (x) => x.fecha }, { t: "Tipo", v: (x) => x.tipo }, { t: "Categoría", v: (x) => x.categoria },
      { t: "Descripción", v: (x) => x.descripcion }, { t: "Valor", v: (x) => (x.tipo === "gasto" ? pesos(x.valor) : hs(x.valor)), n: 1 }, { t: "Origen", v: (x) => x.origen },
    ], registros);
  } catch (e) { fallo($("#tabla-registros"), e); }
}
$("#reg-tipo").addEventListener("change", cargarRegistros);
$("#btn-csv").addEventListener("click", () => descargarCSV("mis-registros.csv", ["fecha", "tipo", "categoria", "descripcion", "valor"], registros.map((x) => [x.fecha, x.tipo, x.categoria, x.descripcion, x.valor])));
function ajustarFormRegistro() {
  const t = $("#r-tipo").value;
  $("#lista-categorias").innerHTML = (t === "gasto" ? CATEGORIAS_GASTO : t === "actividad" ? DEPORTES :
    ["Bases de Datos II", "Ingeniería de Software I", "Seminario de Actualización", "Cálculo III", "Inglés IV"]).map((c) => `<option value="${c}">`).join("");
  $("#r-valor").placeholder = t === "gasto" ? "Pesos" : "Horas";
  $("#r-valor").step = t === "gasto" ? "1" : "0.1";
}
$("#r-tipo").addEventListener("change", ajustarFormRegistro); ajustarFormRegistro();
$("#form-registro").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const d = Object.fromEntries(new FormData(ev.target));
  try {
    const r = await mcp("agregar_registro", { token: sesion.token, ...d, valor: Number(d.valor) });
    mensaje($("#msg-registro"), `✅ Registro #${r.id} guardado: ${r.fecha} · ${r.tipo} · ${r.categoria} · ${r.tipo === "gasto" ? pesos(r.valor) : hs(r.valor)}.`);
    ev.target.descripcion.value = ""; ev.target.valor.value = "";
    cargarRegistros();
  } catch (e) { mensaje($("#msg-registro"), e.message, true); }
});

// ───────── Importar ─────────
async function cargarImportar() {
  try {
    const r = await rpc("resources/read", { uri: "metricas://diccionario-de-datos" });
    $("#diccionario").innerHTML = md(r.contents[0].text);
  } catch (e) { fallo($("#diccionario"), e); }
}
$("#form-importar").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const archivo = $("#archivo").files[0]; if (!archivo) return;
  if (archivo.size > 1_000_000) return mensaje($("#msg-importar"), "El archivo supera 1 MB.", true);
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const btn = ev.submitter; btn.disabled = true;
  try {
    const r = await mcp("importar_archivo", { token: sesion.token, nombre_archivo: archivo.name, contenido_base64: btoa(bin), tipo: $("#imp-tipo").value });
    mensaje($("#msg-importar"), `✅ ${r.archivo}: ${r.insertados} registro(s) importados` + (r.duplicados ? `, ${r.duplicados} duplicado(s) omitido(s)` : "") +
      `. Por tipo: ${Object.entries(r.por_tipo).map(([t, n]) => `${t} ${n}`).join(", ")}.`);
  } catch (e) { mensaje($("#msg-importar"), e.message, true); }
  finally { btn.disabled = false; }
});

// ───────── Actividad y clima ─────────
async function cargarClima() {
  const p = periodoActual(); if (!p.desde || !p.hasta) return;
  $("#periodo-texto").textContent = `Del ${p.desde} al ${p.hasta}`;
  if (!$("#form-clima").fecha.value) { const d = new Date(); d.setDate(d.getDate() - 1); $("#form-clima").fecha.value = iso(d); }
  cargando($("#clima-resumen")); $("#clima-dias").innerHTML = "";
  try {
    const r = await mcp("actividad_y_clima", { token: sesion.token, ...p });
    const card = (t, g) => `<div class="kpi"><div class="l">${t}</div><div class="v">${g.porcentaje_dias_activos} %</div>
      <small>activo ${g.dias_activos} de ${g.dias} días · ${hs(g.horas)}</small></div>`;
    $("#clima-resumen").innerHTML = `<div class="clima-cards">${card("☀ Días secos", r.resumen.seco)}${card("🌧 Días lluviosos (≥ 1 mm)", r.resumen.lluvioso)}</div>`;
    $("#clima-dias").innerHTML = `<div class="dias-clima">${r.dias.map((d) => `<div class="dia ${d.lluvia_mm >= 1 ? "lluvia" : ""} ${d.horas_actividad ? "activo" : ""}"
      title="${esc(d.fecha)}: ${esc(d.estado)}, ${d.lluvia_mm} mm${d.actividades ? " · " + esc(d.actividades) : ""}">
      <strong>${d.fecha.slice(8)}/${d.fecha.slice(5, 7)}</strong><br>${Math.round(d.tmax)}° · ${d.lluvia_mm} mm<br>${d.horas_actividad ? hs(d.horas_actividad) : "—"}</div>`).join("")}</div>
      <p class="ayuda">Azul = día lluvioso · línea verde = hiciste actividad física. Fuente: Open-Meteo + tus registros.</p>`;
  } catch (e) { fallo($("#clima-resumen"), e); }
}
$("#form-clima").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = Object.fromEntries(new FormData(ev.target));
  cargando($("#clima-dia"));
  try {
    const r = await mcp("clima_del_dia", f);
    $("#clima-dia").innerHTML = `<p><strong>${esc(r.ciudad)}, ${esc(r.fecha)}:</strong> ${esc(r.estado)} · máx. ${r.tmax} °C · mín. ${r.tmin} °C · lluvia ${r.lluvia_mm} mm (${r.lluvioso ? "día lluvioso" : "día seco"})</p><p class="ayuda">Fuente: ${esc(r.fuente)}</p>`;
  } catch (e) { fallo($("#clima-dia"), e); }
});

// ───────── Documentos (recursos MCP, solo lectura) ─────────
async function cargarDocumentos() {
  cargando($("#lista-docs"));
  try {
    const { resources } = await rpc("resources/list", {});
    $("#lista-docs").innerHTML = resources.map((r) => `<button class="doc-item" data-uri="${esc(r.uri)}"><strong>${esc(r.title || r.name)}</strong><small>${esc(r.uri)}</small></button>`).join("");
  } catch (e) { fallo($("#lista-docs"), e); }
}
$("#lista-docs").addEventListener("click", async (ev) => {
  const b = ev.target.closest(".doc-item"); if (!b) return;
  $$(".doc-item").forEach((x) => x.classList.toggle("activo", x === b));
  $("#doc-titulo").textContent = b.querySelector("strong").textContent;
  try { $("#doc-contenido").innerHTML = md((await rpc("resources/read", { uri: b.dataset.uri })).contents[0].text); }
  catch (e) { fallo($("#doc-contenido"), e); }
});

// ───────── Asistente (agente de n8n que usa el servidor MCP) ─────────
let urlChat = "";
const idChat = "portal-" + Math.random().toString(36).slice(2, 10);
fetch("/config").then((r) => r.json()).then((c) => (urlChat = c.url_chat_n8n || "")).catch(() => {});
$("#btn-chat").addEventListener("click", () => { $("#chat").hidden = !$("#chat").hidden; if (!$("#chat").hidden) $("#chat-input").focus(); });
$("#btn-cerrar-chat").addEventListener("click", () => ($("#chat").hidden = true));
const formatoBot = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
function burbuja(clase, html) {
  const d = document.createElement("div"); d.className = `m ${clase}`; d.innerHTML = html;
  $("#chat-msgs").append(d); $("#chat-msgs").scrollTop = 1e9; return d;
}
$("#form-chat").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const texto = $("#chat-input").value.trim(); if (!texto) return;
  $("#chat-input").value = "";
  burbuja("yo", esc(texto));
  if (!urlChat) { burbuja("bot error", "El asistente aún no está conectado: falta la URL del chat de n8n en config.json (url_chat_n8n). Mira el README."); return; }
  const espera = burbuja("bot pensando", "Consultando tus métricas…");
  try {
    const r = await fetch(urlChat, {
      method: "POST", headers: { "Content-Type": "application/json" },
      // Se envía el token de la sesión (no el PIN) para que el agente consulte solo los datos de este usuario
      body: JSON.stringify({ action: "sendMessage", sessionId: idChat,
        chatInput: `[Contexto del portal: token de sesión ${sesion.token}; usuario ${sesion.usuario} (${sesion.nombre}); hoy es ${iso(new Date())}] ${texto}` }),
    });
    if (!r.ok) throw new Error(`n8n respondió ${r.status}`);
    const j = await r.json();
    const salida = Array.isArray(j) ? j[0]?.output : j.output ?? j.text;
    espera.className = "m bot"; espera.innerHTML = formatoBot(salida || "(sin respuesta)");
  } catch (e) {
    espera.className = "m bot error";
    espera.textContent = `No pude hablar con el agente de n8n: ${e.message}. ¿Está abierto n8n y activo el flujo «Asistente de métricas»?`;
  }
});
