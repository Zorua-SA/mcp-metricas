// metricas.js — Reglas y cálculos del caso 3. TODAS las cifras se calculan aquí; el modelo solo las explica.
import { randomBytes } from "crypto";
import { readFileSync, statSync } from "fs";
import { resolve, sep, basename, extname, join } from "path";
import { abrirDB, hashPin, partirCSV, RUTA_IMPORTAR, RUTA_DOCUMENTOS } from "./db.js";

export class ErrorNegocio extends Error {}
const db = () => abrirDB();

export const TIPOS = ["gasto", "estudio", "actividad"];
export const CATEGORIAS_GASTO = ["alimentación", "transporte", "estudio", "entretenimiento", "servicios", "salud", "ropa", "otros"];
export const DEPORTES = ["ciclismo", "caminata", "gimnasio", "fútbol", "yoga", "natación", "otro"];
const COLUMNAS = ["fecha", "tipo", "categoria", "descripcion", "valor"];
const HORAS_SESION = 8;

export const pesos = (n) => "$" + Math.round(n || 0).toLocaleString("es-CO");
export const horas = (n) => `${Math.round((n || 0) * 10) / 10} h`;
const r1 = (n) => Math.round((n || 0) * 10) / 10;
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

// ───────── Fechas ─────────
export const hoyISO = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-DD en hora local
function fechaValida(f) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return false;
  const d = new Date(f + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === f;
}
const masDias = (f, n) => { const d = new Date(f + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diasEntre = (a, b) => Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000) + 1;
const lunesDe = (f) => { const d = new Date(f + "T00:00:00Z"); const w = (d.getUTCDay() + 6) % 7; return masDias(f, -w); };
function periodo(desde, hasta) {
  if (!fechaValida(desde)) throw new ErrorNegocio(`Fecha inicial no válida: "${desde}". Usa AAAA-MM-DD.`);
  if (!fechaValida(hasta)) throw new ErrorNegocio(`Fecha final no válida: "${hasta}". Usa AAAA-MM-DD.`);
  if (desde > hasta) throw new ErrorNegocio(`La fecha inicial (${desde}) es posterior a la final (${hasta}).`);
  return { desde, hasta, dias: diasEntre(desde, hasta) };
}
export function mesAPeriodo(mes) {
  if (!/^\d{4}-\d{2}$/.test(mes)) throw new ErrorNegocio(`Mes no válido: "${mes}". Usa AAAA-MM, por ejemplo 2026-10.`);
  const [y, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

// ───────── Sesión: código + PIN → token de 8 horas ─────────
export function iniciarSesion(usuario, pin) {
  const u = db().prepare("SELECT * FROM usuarios WHERE codigo = ?").get(String(usuario).toUpperCase().trim());
  // Mismo mensaje si el usuario no existe o el PIN es incorrecto (no revela cuál falló)
  if (!u || u.pin_hash !== hashPin(u.codigo, String(pin).trim())) throw new ErrorNegocio("Identificación incorrecta: revisa tu código de usuario y tu PIN.");
  const token = randomBytes(16).toString("hex");
  const expira = Date.now() + HORAS_SESION * 3600_000;
  db().prepare("DELETE FROM sesiones WHERE expira < ?").run(Date.now());
  db().prepare("INSERT INTO sesiones VALUES (?,?,?)").run(token, u.codigo, expira);
  return { token, usuario: u.codigo, nombre: u.nombre, ciudad: u.ciudad, expira: new Date(expira).toLocaleString("es-CO") };
}
export function usuarioDeSesion(token) {
  const s = db().prepare("SELECT s.expira, u.* FROM sesiones s JOIN usuarios u ON u.codigo = s.usuario WHERE s.token = ?").get(String(token || ""));
  if (!s || s.expira < Date.now()) throw new ErrorNegocio("Sesión no válida o vencida. Inicia sesión con tu código y tu PIN (herramienta iniciar_sesion).");
  return s;
}
export function cerrarSesion(token) { db().prepare("DELETE FROM sesiones WHERE token = ?").run(String(token || "")); }
export function perfil(u) {
  const n = db().prepare("SELECT COUNT(*) AS n, MIN(fecha) AS primero, MAX(fecha) AS ultimo FROM registros WHERE usuario = ?").get(u.codigo);
  return { codigo: u.codigo, nombre: u.nombre, correo: u.correo, ciudad: u.ciudad, registros: n.n, primer_registro: n.primero, ultimo_registro: n.ultimo };
}

// ───────── Validación de un registro (importación y registro manual) ─────────
function numero(v) {
  if (typeof v === "number") return v;
  const t = String(v ?? "").trim().replace(/\s/g, "").replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}
function normalizarFecha(v) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v ?? "").trim();
}
export function validarRegistro(x) {
  const errores = [];
  const fecha = normalizarFecha(x.fecha);
  const tipo = String(x.tipo ?? "").trim().toLowerCase();
  const categoria = String(x.categoria ?? "").trim();
  const descripcion = String(x.descripcion ?? "").trim();
  const valor = numero(x.valor);
  if (!fechaValida(fecha)) errores.push(`fecha "${fecha}" no es una fecha válida AAAA-MM-DD`);
  else if (fecha > hoyISO()) errores.push(`fecha ${fecha} está en el futuro`);
  if (!TIPOS.includes(tipo)) errores.push(`tipo "${tipo}" no es gasto, estudio ni actividad`);
  if (!categoria) errores.push("falta la categoría");
  else if (tipo === "gasto" && !CATEGORIAS_GASTO.includes(categoria.toLowerCase())) errores.push(`categoría de gasto "${categoria}" no válida (usa: ${CATEGORIAS_GASTO.join(", ")})`);
  else if (tipo === "actividad" && !DEPORTES.includes(categoria.toLowerCase())) errores.push(`actividad "${categoria}" no válida (usa: ${DEPORTES.join(", ")})`);
  if (!descripcion) errores.push("falta la descripción");
  else if (descripcion.length > 120) errores.push("la descripción supera 120 caracteres");
  if (isNaN(valor)) errores.push(`valor "${x.valor}" no es un número`);
  else if (valor <= 0) errores.push("el valor debe ser mayor que 0");
  else if (tipo === "gasto" && (!Number.isInteger(valor) || valor > 10_000_000)) errores.push("un gasto debe ser un entero de pesos entre 1 y 10.000.000");
  else if (tipo !== "gasto" && valor > 24) errores.push("las horas deben estar entre 0 y 24");
  return { errores, registro: { fecha, tipo, categoria: tipo === "estudio" ? categoria : categoria.toLowerCase(), descripcion, valor } };
}

const yaExiste = (usuario, r) => !!db().prepare(
  "SELECT 1 FROM registros WHERE usuario=? AND fecha=? AND tipo=? AND categoria=? AND descripcion=? AND valor=?"
).get(usuario, r.fecha, r.tipo, r.categoria, r.descripcion, r.valor);

export function agregarRegistro(u, datos) {
  const { errores, registro } = validarRegistro(datos);
  if (errores.length) throw new ErrorNegocio(`Registro rechazado: ${errores.join("; ")}.`);
  const r = db().prepare("INSERT INTO registros (usuario,fecha,tipo,categoria,descripcion,valor,origen) VALUES (?,?,?,?,?,?,'manual')")
    .run(u.codigo, registro.fecha, registro.tipo, registro.categoria, registro.descripcion, registro.valor);
  return { id: Number(r.lastInsertRowid), ...registro };
}

// ───────── Importación de CSV o Excel ─────────
async function leerFilas(buffer, formato) {
  if (formato === "csv") {
    const filas = partirCSV(buffer.toString("utf-8"));
    if (!filas.length) throw new ErrorNegocio("El archivo está vacío.");
    return { cabecera: filas[0].map((c) => c.trim().toLowerCase()), filas: filas.slice(1) };
  }
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { throw new ErrorNegocio("No pude leer el Excel: ¿es un archivo .xlsx válido?"); }
  const ws = wb.worksheets[0];
  if (!ws) throw new ErrorNegocio("El Excel no tiene hojas.");
  const valor = (c) => { const v = c?.value; if (v && typeof v === "object" && !(v instanceof Date)) return v.result ?? v.text ?? (v.richText ? v.richText.map((t) => t.text).join("") : ""); return v ?? ""; };
  const filas = [];
  ws.eachRow({ includeEmpty: false }, (row) => { const f = []; for (let i = 1; i <= Math.max(row.cellCount, 5); i++) f.push(valor(row.getCell(i))); filas.push(f); });
  if (!filas.length) throw new ErrorNegocio("El Excel está vacío.");
  const cab = filas[0].map((c) => String(c).trim().toLowerCase()).filter(Boolean);
  return { cabecera: cab, filas: filas.slice(1).map((f) => f.slice(0, cab.length)) };
}

export async function importarArchivo(u, { ruta, nombre_archivo, contenido_base64, tipo = "mixto" }) {
  let buffer, nombre;
  if (contenido_base64) {
    nombre = basename(String(nombre_archivo || "archivo.csv"));
    buffer = Buffer.from(contenido_base64, "base64");
  } else if (ruta) {
    // Seguridad: solo se leen archivos dentro de la carpeta importar/ del proyecto
    const abs = resolve(RUTA_IMPORTAR, String(ruta));
    if (!abs.startsWith(RUTA_IMPORTAR + sep)) throw new ErrorNegocio(`Por seguridad solo se importan archivos de la carpeta importar/ (${RUTA_IMPORTAR}).`);
    try { if (statSync(abs).size > 1_000_000) throw new ErrorNegocio("El archivo supera 1 MB."); buffer = readFileSync(abs); }
    catch (e) { if (e instanceof ErrorNegocio) throw e; throw new ErrorNegocio(`No encontré el archivo "${ruta}" en la carpeta importar/.`); }
    nombre = basename(abs);
  } else throw new ErrorNegocio("Indica la ruta del archivo (dentro de importar/) o su contenido.");
  if (buffer.length > 1_000_000) throw new ErrorNegocio("El archivo supera 1 MB.");
  const ext = extname(nombre).toLowerCase();
  const formato = ext === ".csv" ? "csv" : ext === ".xlsx" ? "xlsx" : null;
  if (!formato) throw new ErrorNegocio(`Formato no soportado: "${ext || nombre}". Usa .csv o .xlsx.`);

  const { cabecera, filas } = await leerFilas(buffer, formato);
  const faltan = COLUMNAS.filter((c) => !cabecera.includes(c));
  const sobran = cabecera.filter((c) => !COLUMNAS.includes(c));
  if (faltan.length || sobran.length) {
    throw new ErrorNegocio(`Archivo rechazado: las columnas no coinciden con el formato (fecha, tipo, categoria, descripcion, valor).` +
      (faltan.length ? ` Faltan: ${faltan.join(", ")}.` : "") + (sobran.length ? ` Columnas desconocidas: ${sobran.join(", ")}.` : ""));
  }
  if (!filas.length) throw new ErrorNegocio("El archivo solo tiene encabezado, no tiene datos.");
  const esperado = { gastos: "gasto", estudio: "estudio", actividad: "actividad" }[tipo];
  const errores = [], validos = [];
  filas.forEach((f, i) => {
    const obj = Object.fromEntries(cabecera.map((c, j) => [c, f[j]]));
    const { errores: e, registro } = validarRegistro(obj);
    if (esperado && registro.tipo !== esperado && !e.length) e.push(`tipo "${registro.tipo}" no corresponde a un archivo de ${tipo}`);
    if (e.length) errores.push(`Fila ${i + 2}: ${e.join("; ")}`);
    else validos.push(registro);
  });
  if (errores.length) {
    throw new ErrorNegocio(`Archivo rechazado (${errores.length} fila(s) con error; no se importó nada):\n${errores.slice(0, 15).join("\n")}` +
      (errores.length > 15 ? `\n… y ${errores.length - 15} más.` : ""));
  }
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    let insertados = 0, duplicados = 0; const vistos = new Set();
    const ins = d.prepare("INSERT INTO registros (usuario,fecha,tipo,categoria,descripcion,valor,origen) VALUES (?,?,?,?,?,?,?)");
    for (const r of validos) {
      const clave = JSON.stringify(r);
      if (vistos.has(clave) || yaExiste(u.codigo, r)) { duplicados++; continue; }
      vistos.add(clave);
      ins.run(u.codigo, r.fecha, r.tipo, r.categoria, r.descripcion, r.valor, `importación: ${nombre}`); insertados++;
    }
    d.prepare("INSERT INTO importaciones (usuario,archivo,fecha,filas,duplicadas) VALUES (?,?,?,?,?)").run(u.codigo, nombre, new Date().toISOString(), insertados, duplicados);
    d.exec("COMMIT");
    const porTipo = TIPOS.map((t) => [t, validos.filter((r) => r.tipo === t).length]).filter(([, n]) => n);
    return { archivo: nombre, formato, filas_leidas: filas.length, insertados, duplicados, por_tipo: Object.fromEntries(porTipo) };
  } catch (e) { d.exec("ROLLBACK"); throw e; }
}

// ───────── Consultas e indicadores ─────────
const sumar = (usuario, tipo, p, extra = "", args = []) => db().prepare(
  `SELECT COALESCE(SUM(valor),0) AS total, COUNT(*) AS n FROM registros WHERE usuario=? AND tipo=? AND fecha BETWEEN ? AND ? ${extra}`
).get(usuario, tipo, p.desde, p.hasta, ...args);

function indicadores(usuario, p) {
  const g = sumar(usuario, "gasto", p), e = sumar(usuario, "estudio", p), a = sumar(usuario, "actividad", p);
  const dias_activos = db().prepare("SELECT COUNT(DISTINCT fecha) AS n FROM registros WHERE usuario=? AND tipo='actividad' AND fecha BETWEEN ? AND ?").get(usuario, p.desde, p.hasta).n;
  return {
    gasto_total: g.total, gasto_promedio_diario: Math.round(g.total / p.dias), numero_gastos: g.n,
    horas_estudio: r1(e.total), horas_estudio_por_dia: r1(e.total / p.dias), sesiones_estudio: e.n,
    horas_actividad: r1(a.total), dias_activos,
  };
}

export function resumenPeriodo(u, desde, hasta) {
  const p = periodo(desde, hasta);
  const ind = indicadores(u.codigo, p);
  const cat = gastosPorCategoria(u, desde, hasta).categorias[0] || null;
  const asig = db().prepare(`SELECT categoria, SUM(valor) AS h FROM registros WHERE usuario=? AND tipo='estudio' AND fecha BETWEEN ? AND ?
                             GROUP BY categoria ORDER BY h DESC LIMIT 1`).get(u.codigo, desde, hasta);
  return { ...p, ...ind, categoria_mayor_gasto: cat, asignatura_mas_horas: asig ? { asignatura: asig.categoria, horas: r1(asig.h) } : null };
}

export function gastosPorCategoria(u, desde, hasta, categoria) {
  const p = periodo(desde, hasta);
  if (categoria && !CATEGORIAS_GASTO.includes(categoria)) throw new ErrorNegocio(`Categoría desconocida: "${categoria}". Válidas: ${CATEGORIAS_GASTO.join(", ")}.`);
  const filas = db().prepare(`SELECT categoria, SUM(valor) AS total, COUNT(*) AS registros FROM registros
     WHERE usuario=? AND tipo='gasto' AND fecha BETWEEN ? AND ? GROUP BY categoria ORDER BY total DESC`).all(u.codigo, p.desde, p.hasta);
  const total = filas.reduce((s, f) => s + f.total, 0);
  const cats = filas.map((f) => ({ ...f, porcentaje: pct(f.total, total) }));
  return { ...p, total, categorias: categoria ? cats.filter((c) => c.categoria === categoria) : cats };
}

export function horasProductivas(u, desde, hasta, agrupar = "dia") {
  const p = periodo(desde, hasta);
  const filas = db().prepare(`SELECT fecha, categoria, valor FROM registros WHERE usuario=? AND tipo='estudio' AND fecha BETWEEN ? AND ? ORDER BY fecha`)
    .all(u.codigo, p.desde, p.hasta);
  const clave = { dia: (f) => f.fecha, semana: (f) => lunesDe(f.fecha), asignatura: (f) => f.categoria }[agrupar];
  if (!clave) throw new ErrorNegocio('agrupar debe ser "dia", "semana" o "asignatura".');
  const m = new Map();
  for (const f of filas) m.set(clave(f), (m.get(clave(f)) || 0) + f.valor);
  const total = filas.reduce((s, f) => s + f.valor, 0);
  let grupos = [...m].map(([grupo, h]) => ({ grupo, horas: r1(h) }));
  if (agrupar === "asignatura") grupos.sort((a, b) => b.horas - a.horas);
  return { ...p, agrupar, total: r1(total), promedio_por_dia: r1(total / p.dias), grupos };
}

export function tendenciaSemanal(u, desde, hasta) {
  const p = periodo(desde, hasta);
  const semanas = [];
  for (let ini = lunesDe(p.desde); ini <= p.hasta; ini = masDias(ini, 7)) {
    const sp = { desde: ini < p.desde ? p.desde : ini, hasta: masDias(ini, 6) > p.hasta ? p.hasta : masDias(ini, 6) };
    sp.dias = diasEntre(sp.desde, sp.hasta);
    const i = indicadores(u.codigo, sp);
    semanas.push({ semana: ini, desde: sp.desde, hasta: sp.hasta, gasto: i.gasto_total, horas_estudio: i.horas_estudio, horas_actividad: i.horas_actividad, dias_activos: i.dias_activos });
  }
  return { ...p, semanas };
}

export function compararPeriodos(u, a, b) {
  const pa = periodo(a.desde, a.hasta), pb = periodo(b.desde, b.hasta);
  const ia = indicadores(u.codigo, pa), ib = indicadores(u.codigo, pb);
  const claves = ["gasto_total", "gasto_promedio_diario", "horas_estudio", "horas_estudio_por_dia", "horas_actividad", "dias_activos"];
  const comparacion = claves.map((k) => ({
    indicador: k, periodo_a: ia[k], periodo_b: ib[k], diferencia: r1(ib[k] - ia[k]),
    variacion_pct: ia[k] ? Math.round(((ib[k] - ia[k]) / ia[k]) * 1000) / 10 : null,
  }));
  const ga = gastosPorCategoria(u, a.desde, a.hasta).categorias, gb = gastosPorCategoria(u, b.desde, b.hasta).categorias;
  const cats = [...new Set([...ga, ...gb].map((c) => c.categoria))];
  const por_categoria = cats.map((c) => {
    const x = ga.find((g) => g.categoria === c)?.total || 0, y = gb.find((g) => g.categoria === c)?.total || 0;
    return { categoria: c, periodo_a: x, periodo_b: y, diferencia: y - x };
  }).sort((m, n) => Math.abs(n.diferencia) - Math.abs(m.diferencia));
  return { periodo_a: pa, periodo_b: pb, comparacion, gastos_por_categoria: por_categoria };
}

export function listarRegistros(u, { desde, hasta, tipo, categoria, limite = 300 } = {}) {
  const cond = ["usuario = ?"], args = [u.codigo];
  if (desde || hasta) { const p = periodo(desde || "2000-01-01", hasta || hoyISO()); cond.push("fecha BETWEEN ? AND ?"); args.push(p.desde, p.hasta); }
  if (tipo) { cond.push("tipo = ?"); args.push(tipo); }
  if (categoria) { cond.push("categoria = ?"); args.push(categoria); }
  const w = cond.join(" AND ");
  const total = db().prepare(`SELECT COUNT(*) AS n FROM registros WHERE ${w}`).get(...args).n;
  const registros = db().prepare(`SELECT id, fecha, tipo, categoria, descripcion, valor, origen FROM registros WHERE ${w} ORDER BY fecha DESC, id DESC LIMIT ?`).all(...args, limite);
  return { total, mostrados: registros.length, registros };
}

export function categoriasUsadas(u) {
  return db().prepare("SELECT tipo, categoria, COUNT(*) AS n FROM registros WHERE usuario=? GROUP BY tipo, categoria ORDER BY tipo, n DESC").all(u.codigo);
}

// ───────── Metas (documento metricas://metas) ─────────
export function leerMetas() {
  const md = readFileSync(join(RUTA_DOCUMENTOS, "metas.md"), "utf-8");
  return md.split("\n").filter((l) => /^\|\s*[a-z_]+\s*\|/.test(l) && !l.includes("indicador"))
    .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
    .map(([indicador, condicion, meta, unidad, descripcion]) => ({ indicador, condicion, meta: Number(meta), unidad, descripcion }));
}
export function avanceMetas(u, mes) {
  const m = mes || hoyISO().slice(0, 7);
  const p = mesAPeriodo(m);
  if (p.hasta > hoyISO() && p.desde <= hoyISO()) p.hasta = hoyISO(); // mes en curso: hasta hoy
  const per = periodo(p.desde, p.hasta);
  const ind = indicadores(u.codigo, per);
  const cat = Object.fromEntries(gastosPorCategoria(u, per.desde, per.hasta).categorias.map((c) => [c.categoria, c.total]));
  const semanas = per.dias / 7;
  const valores = {
    gasto_mensual_total: ind.gasto_total, gasto_mensual_alimentacion: cat["alimentación"] || 0, gasto_mensual_entretenimiento: cat["entretenimiento"] || 0,
    horas_estudio_semana: r1(ind.horas_estudio / semanas), dias_activos_semana: r1(ind.dias_activos / semanas),
  };
  const metas = leerMetas().map((x) => {
    const valor = valores[x.indicador];
    const cumple = valor === undefined ? null : x.condicion === "maximo" ? valor <= x.meta : valor >= x.meta;
    return { ...x, valor, cumple, avance_pct: valor === undefined ? null : pct(valor, x.meta) };
  });
  return { mes: m, desde: per.desde, hasta: per.hasta, metas };
}
