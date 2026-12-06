// reiniciar.js — Borra la base de datos para que se vuelva a crear con los datos de prueba (npm run reiniciar-datos).
// Cierra antes Claude Desktop y el servidor HTTP, porque tienen la base abierta.
import { rmSync } from "fs";
import { RUTA_DB, abrirDB } from "./db.js";
for (const f of [RUTA_DB, RUTA_DB + "-wal", RUTA_DB + "-shm"]) rmSync(f, { force: true });
abrirDB();
console.log("✅ Base de datos recreada con los datos de prueba:", RUTA_DB);
