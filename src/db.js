// db.js — Base de datos SQLite de las métricas personales (node:sqlite, incluido en Node 22.5+).
// Rutas absolutas calculadas desde este archivo. Si la base no existe, se crea con los CSV de /datos.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, existsSync } from "fs";
import { createHash } from "crypto";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
// METRICAS_DB permite usar otra base (las pruebas usan una copia temporal para no tocar tus datos)
export const RUTA_DB = process.env.METRICAS_DB || join(RAIZ, "datos", "metricas.db");
export const RUTA_DATOS = join(RAIZ, "datos");
export const RUTA_DOCUMENTOS = join(RAIZ, "documentos");
export const RUTA_IMPORTAR = join(RAIZ, "importar");

export const hashPin = (usuario, pin) => createHash("sha256").update(`metricas:${usuario}:${pin}`).digest("hex");

// Lector de CSV (admite comillas y comas dentro de comillas)
export function partirCSV(texto) {
  const filas = []; let fila = [], campo = "", comillas = false;
  const t = texto.replace(/^﻿/, "").replace(/\r/g, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === ",") { fila.push(campo); campo = ""; }
    else if (c === "\n") { fila.push(campo); filas.push(fila); fila = []; campo = ""; }
    else campo += c;
  }
  if (campo !== "" || fila.length) { fila.push(campo); filas.push(fila); }
  return filas.filter((f) => f.some((x) => x.trim() !== ""));
}
function leerCSV(ruta) {
  const [cab, ...resto] = partirCSV(readFileSync(ruta, "utf-8"));
  return resto.map((f) => Object.fromEntries(f.map((v, i) => [cab[i], v])));
}

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS usuarios (
  codigo TEXT PRIMARY KEY, nombre TEXT NOT NULL, pin_hash TEXT NOT NULL,
  correo TEXT, ciudad TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS registros (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario TEXT NOT NULL REFERENCES usuarios(codigo),
  fecha TEXT NOT NULL CHECK (fecha GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  tipo TEXT NOT NULL CHECK (tipo IN ('gasto','estudio','actividad')),
  categoria TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  valor REAL NOT NULL CHECK (valor > 0),
  origen TEXT NOT NULL DEFAULT 'manual'
);
CREATE INDEX IF NOT EXISTS idx_reg ON registros(usuario, fecha, tipo);
CREATE TABLE IF NOT EXISTS sesiones (
  token TEXT PRIMARY KEY, usuario TEXT NOT NULL REFERENCES usuarios(codigo), expira INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS clima (
  fecha TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
  tmax REAL, tmin REAL, lluvia REAL, codigo INTEGER, fuente TEXT, consultado TEXT,
  PRIMARY KEY (fecha, lat, lon)
);
CREATE TABLE IF NOT EXISTS importaciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, usuario TEXT NOT NULL, archivo TEXT NOT NULL,
  fecha TEXT NOT NULL, filas INTEGER NOT NULL, duplicadas INTEGER NOT NULL
);
`;

function sembrar(db) {
  const usuarios = leerCSV(join(RUTA_DATOS, "usuarios.csv"));
  const registros = leerCSV(join(RUTA_DATOS, "registros.csv"));
  db.exec("BEGIN");
  try {
    const u = db.prepare("INSERT INTO usuarios VALUES (?,?,?,?,?,?,?)");
    for (const x of usuarios) u.run(x.codigo, x.nombre, hashPin(x.codigo, x.pin), x.correo, x.ciudad, +x.lat, +x.lon);
    const r = db.prepare("INSERT INTO registros (usuario,fecha,tipo,categoria,descripcion,valor,origen) VALUES (?,?,?,?,?,?,'datos de prueba')");
    for (const x of registros) r.run(x.usuario, x.fecha, x.tipo, x.categoria, x.descripcion, +x.valor);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
}

let instancia;
export function abrirDB() {
  if (instancia) return instancia;
  const db = new DatabaseSync(RUTA_DB);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(ESQUEMA);
  if (db.prepare("SELECT COUNT(*) AS n FROM usuarios").get().n === 0) sembrar(db);
  instancia = db;
  return db;
}
