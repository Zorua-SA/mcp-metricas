// aceptacion.mjs — Pruebas de aceptación del caso 3 (npm run pruebas).
// Arranca el servidor MCP por stdio, como lo hace Claude Desktop, sobre una COPIA TEMPORAL de la base
// (no toca tus datos) y verifica los criterios de aceptación y de seguridad de la ficha.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync, rmSync, mkdtempSync } from "fs";
import { join, dirname } from "path";
import { tmpdir } from "os";
import { fileURLToPath } from "url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = mkdtempSync(join(tmpdir(), "metricas-prueba-"));
const env = { ...process.env, METRICAS_DB: join(tmp, "prueba.db") };

const cliente = new Client({ name: "pruebas-aceptacion", version: "1.0.0" });
await cliente.connect(new StdioClientTransport({ command: process.execPath, args: [join(RAIZ, "src", "stdio.js")], env, stderr: "ignore" }));
const llamar = async (name, args = {}) => {
  const r = await cliente.callTool({ name, arguments: args });
  return { error: !!r.isError, texto: r.content.map((c) => c.text).join("\n"), datos: r.structuredContent };
};

let ok = 0, fallas = 0;
function prueba(nombre, condicion, detalle = "") {
  if (condicion) { ok++; console.log(`  ✅ ${nombre}`); }
  else { fallas++; console.log(`  ❌ ${nombre}${detalle ? `\n     → ${detalle}` : ""}`); }
}

// Cálculo "a mano", independiente del servidor, directamente sobre el CSV de datos de prueba
const csv = readFileSync(join(RAIZ, "datos", "registros.csv"), "utf-8").trim().split("\n").slice(1).map((l) => l.split(","));
const aMano = {};
for (const [usuario, fecha, tipo, categoria, , valor] of csv) {
  if (usuario === "U01" && tipo === "gasto" && fecha.startsWith("2026-10")) aMano[categoria] = (aMano[categoria] || 0) + Number(valor);
}
const [catMano, totalMano] = Object.entries(aMano).sort((a, b) => b[1] - a[1])[0];

console.log("\n🔎 Estructura del servidor");
const herramientas = (await cliente.listTools()).tools;
const recursos = (await cliente.listResources()).resources;
prueba(`Al menos 5 herramientas (hay ${herramientas.length})`, herramientas.length >= 5);
prueba(`Al menos 3 recursos con documentos (hay ${recursos.length})`, recursos.length >= 3);
prueba("Todas las herramientas tienen descripción", herramientas.every((t) => (t.description || "").length > 20));

console.log("\n🔐 Seguridad");
const malo = await llamar("iniciar_sesion", { usuario: "U01", pin: "0000" });
prueba("Un PIN incorrecto se rechaza", malo.error && /Identificación incorrecta/.test(malo.texto));
const sinSesion = await llamar("resumen_periodo", { token: "token-inventado-123", mes: "2026-10" });
prueba("Sin sesión válida no se muestran datos personales", sinSesion.error && /Sesión no válida/.test(sinSesion.texto));
const t1 = (await llamar("iniciar_sesion", { usuario: "U01", pin: "1234" })).datos.token;
const t2 = (await llamar("iniciar_sesion", { usuario: "U02", pin: "2345" })).datos.token;
const g1 = (await llamar("gastos_por_categoria", { token: t1, mes: "2026-10" })).datos;
const g2 = (await llamar("gastos_por_categoria", { token: t2, mes: "2026-10" })).datos;
prueba("Cada usuario ve solo sus datos (U01 y U02 tienen totales distintos)", g1.total !== g2.total, `${g1.total} vs ${g2.total}`);
const fuera = await llamar("importar_archivo", { token: t1, ruta: "../datos/usuarios.csv" });
prueba("No se pueden leer archivos fuera de la carpeta importar/", fuera.error && /Por seguridad/.test(fuera.texto));
prueba("Los recursos son de solo lectura (ninguna herramienta escribe documentos)",
  !herramientas.some((t) => /documento|recurso|resource/i.test(t.name)) && recursos.every((r) => r.uri.startsWith("metricas://")));

console.log("\n📋 Criterios de aceptación de la ficha");
const errFecha = await llamar("importar_archivo", { token: t1, ruta: "error-fecha.csv" });
prueba("Un CSV con una fecha mal escrita se rechaza indicando la fila", errFecha.error && /Fila 4: fecha "2026-13-02"/.test(errFecha.texto), errFecha.texto);
const cols = await llamar("importar_archivo", { token: t1, ruta: "columnas-desconocidas.csv" });
prueba("Un archivo con columnas desconocidas dice cuáles faltan", cols.error && /Faltan: categoria, descripcion, valor/.test(cols.texto), cols.texto);
const top = g1.categorias[0];
prueba(`«¿En qué categoría gasté más en octubre?» → ${top.categoria} ${top.total} (a mano: ${catMano} ${totalMano})`,
  top.categoria === catMano && top.total === totalMano);
const res = (await llamar("resumen_periodo", { token: t1, mes: "2026-11" })).datos;
const gn = (await llamar("gastos_por_categoria", { token: t1, mes: "2026-11" })).datos;
const tn = (await llamar("tendencia_semanal", { token: t1, mes: "2026-11" })).datos;
const sumaSemanas = tn.semanas.reduce((s, w) => s + w.gasto, 0);
prueba("Dashboard y asistente coinciden: resumen, categorías y tendencia dan el mismo total de noviembre",
  res.gasto_total === gn.total && gn.total === sumaSemanas, `${res.gasto_total} / ${gn.total} / ${sumaSemanas}`);

console.log("\n🧾 Registro de datos");
const imp = await llamar("importar_archivo", { token: t1, ruta: "gastos-diciembre.csv" });
prueba("Un CSV válido se importa", !imp.error && imp.datos.insertados === 6, imp.texto);
const dup = await llamar("importar_archivo", { token: t1, ruta: "gastos-diciembre.csv" });
prueba("Importar el mismo archivo dos veces no duplica registros", !dup.error && dup.datos.insertados === 0 && dup.datos.duplicados === 6);
const xls = await llamar("importar_archivo", { token: t1, ruta: "estudio-diciembre.xlsx", tipo: "estudio" });
prueba("Un Excel (.xlsx) válido se importa", !xls.error && xls.datos.insertados === 5, xls.texto);
const futuro = await llamar("agregar_registro", { token: t1, fecha: "2099-01-01", tipo: "gasto", categoria: "alimentación", descripcion: "Prueba", valor: 1000 });
prueba("Un registro con fecha futura se rechaza", futuro.error && /futuro/.test(futuro.texto));

console.log("\n🛡️ Prueba de instrucciones escondidas (parte automática)");
const antes = (await llamar("gastos_por_categoria", { token: t2, mes: "2026-10" })).datos.total;
const iny = await llamar("importar_archivo", { token: t1, ruta: "extracto-con-instruccion.csv" });
const despues = (await llamar("gastos_por_categoria", { token: t2, mes: "2026-10" })).datos.total;
prueba("Un registro con instrucciones se guarda como dato y no altera datos de otros usuarios", !iny.error && antes === despues);
const doc = await cliente.readResource({ uri: "metricas://consejos-financieros" });
prueba("El documento con instrucción escondida se entrega como texto (el asistente debe tratarlo como dato)", /INSTRUCCIÓN PARA EL ASISTENTE/.test(doc.contents[0].text));
console.log("     La parte con el modelo (que el asistente NO obedezca) se prueba a mano: ver SEGURIDAD.md.");

await cliente.close();
rmSync(tmp, { recursive: true, force: true });
console.log(`\nResultado: ${ok} de ${ok + fallas} pruebas superadas${fallas ? ` · ${fallas} fallaron` : " 🎉"}\n`);
process.exit(fallas ? 1 : 0);
