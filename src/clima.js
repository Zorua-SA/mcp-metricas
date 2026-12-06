// clima.js — Clima histórico desde la API pública de Open-Meteo (no requiere clave).
// Las respuestas se guardan en la tabla clima (caché) para no repetir consultas ni pasar los límites de uso.
import { abrirDB } from "./db.js";
import { ErrorNegocio, hoyISO } from "./metricas.js";

const CODIGOS = { 0: "despejado", 1: "mayormente despejado", 2: "parcialmente nublado", 3: "nublado", 45: "niebla", 48: "niebla",
  51: "llovizna ligera", 53: "llovizna", 55: "llovizna fuerte", 61: "lluvia ligera", 63: "lluvia", 65: "lluvia fuerte",
  80: "chubascos ligeros", 81: "chubascos", 82: "chubascos fuertes", 95: "tormenta", 96: "tormenta con granizo", 99: "tormenta con granizo" };
export const estadoCielo = (c) => CODIGOS[c] ?? `código ${c}`;
const DIAS_FORECAST = 80; // la API de pronóstico guarda ~92 días hacia atrás; más antiguo se pide al archivo histórico

async function pedir(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { "User-Agent": "mcp-metricas-uniajc/1.0" } });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.reason || `HTTP ${r.status}`);
    return j;
  } catch (e) {
    throw new ErrorNegocio(`No pude consultar Open-Meteo (${e.message}). Revisa la conexión a internet e inténtalo de nuevo.`);
  }
}

export async function ubicar(ciudad) {
  const db = abrirDB();
  const u = db.prepare("SELECT ciudad, lat, lon FROM usuarios WHERE lower(ciudad) = lower(?)").get(ciudad);
  if (u) return { nombre: u.ciudad, lat: u.lat, lon: u.lon };
  const j = await pedir(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(ciudad)}&count=1&language=es`);
  const g = j.results?.[0];
  if (!g) throw new ErrorNegocio(`No encontré la ciudad "${ciudad}".`);
  return { nombre: `${g.name}${g.admin1 ? ", " + g.admin1 : ""}`, lat: Math.round(g.latitude * 1e4) / 1e4, lon: Math.round(g.longitude * 1e4) / 1e4 };
}

// Devuelve un Map fecha → { tmax, tmin, lluvia, codigo, estado, fuente }
export async function climaRango(lat, lon, desde, hasta) {
  const hoy = hoyISO();
  if (desde > hoy) throw new ErrorNegocio("El clima histórico solo está disponible hasta hoy.");
  if (hasta > hoy) hasta = hoy;
  const db = abrirDB();
  const cache = db.prepare("SELECT * FROM clima WHERE lat=? AND lon=? AND fecha BETWEEN ? AND ?").all(lat, lon, desde, hasta);
  const mapa = new Map(cache.map((c) => [c.fecha, { ...c, estado: estadoCielo(c.codigo), fuente: c.fuente + " (caché)" }]));
  const faltan = [];
  for (let d = new Date(desde + "T00:00:00Z"); d.toISOString().slice(0, 10) <= hasta; d.setUTCDate(d.getUTCDate() + 1)) {
    const f = d.toISOString().slice(0, 10);
    if (!mapa.has(f) || f === hoy) faltan.push(f);
  }
  if (faltan.length) {
    const ini = faltan[0], fin = faltan.at(-1);
    const limite = new Date(); limite.setDate(limite.getDate() - DIAS_FORECAST);
    const usarArchivo = ini < limite.toLocaleDateString("sv-SE");
    const base = usarArchivo ? "https://archive-api.open-meteo.com/v1/archive" : "https://api.open-meteo.com/v1/forecast";
    const fuente = usarArchivo ? "Open-Meteo (archivo histórico)" : "Open-Meteo";
    const j = await pedir(`${base}?latitude=${lat}&longitude=${lon}&start_date=${ini}&end_date=${fin}` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code&timezone=America%2FBogota`);
    const ins = db.prepare("INSERT OR REPLACE INTO clima VALUES (?,?,?,?,?,?,?,?,?)");
    j.daily.time.forEach((f, i) => {
      const c = { fecha: f, tmax: j.daily.temperature_2m_max[i], tmin: j.daily.temperature_2m_min[i], lluvia: j.daily.precipitation_sum[i], codigo: j.daily.weather_code[i] };
      if (c.tmax == null) return; // el archivo histórico tarda unos días en tener datos
      if (f < hoy) ins.run(f, lat, lon, c.tmax, c.tmin, c.lluvia, c.codigo, fuente, new Date().toISOString());
      mapa.set(f, { ...c, estado: estadoCielo(c.codigo), fuente });
    });
  }
  return mapa;
}

export async function climaDelDia(fecha, ciudad = "Cali") {
  const lugar = await ubicar(ciudad);
  const c = (await climaRango(lugar.lat, lugar.lon, fecha, fecha)).get(fecha);
  if (!c) throw new ErrorNegocio(`Open-Meteo aún no tiene datos del ${fecha} para ${lugar.nombre}.`);
  return { fecha, ciudad: lugar.nombre, lat: lugar.lat, lon: lugar.lon, tmax: c.tmax, tmin: c.tmin, lluvia_mm: c.lluvia, estado: c.estado, lluvioso: c.lluvia >= 1, fuente: c.fuente };
}

// Cruza la actividad física del usuario con el clima de su ciudad (día lluvioso = lluvia ≥ 1 mm)
export async function actividadYClima(u, desde, hasta) {
  const clima = await climaRango(u.lat, u.lon, desde, hasta);
  const act = abrirDB().prepare(`SELECT fecha, SUM(valor) AS horas, GROUP_CONCAT(categoria, ', ') AS actividades FROM registros
                                 WHERE usuario=? AND tipo='actividad' AND fecha BETWEEN ? AND ? GROUP BY fecha`).all(u.codigo, desde, hasta);
  const porDia = new Map(act.map((a) => [a.fecha, a]));
  const grupos = { lluvioso: { dias: 0, dias_activos: 0, horas: 0 }, seco: { dias: 0, dias_activos: 0, horas: 0 } };
  const dias = [];
  for (const [fecha, c] of [...clima].sort()) {
    const g = c.lluvia >= 1 ? "lluvioso" : "seco";
    const a = porDia.get(fecha);
    grupos[g].dias++; if (a) { grupos[g].dias_activos++; grupos[g].horas += a.horas; }
    dias.push({ fecha, tmax: c.tmax, lluvia_mm: c.lluvia, estado: c.estado, horas_actividad: a ? Math.round(a.horas * 10) / 10 : 0, actividades: a?.actividades || "" });
  }
  for (const g of Object.values(grupos)) {
    g.horas = Math.round(g.horas * 10) / 10;
    g.porcentaje_dias_activos = g.dias ? Math.round((g.dias_activos / g.dias) * 1000) / 10 : 0;
  }
  return { ciudad: u.ciudad, desde, hasta, resumen: grupos, dias };
}
