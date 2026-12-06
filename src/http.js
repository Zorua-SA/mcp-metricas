// http.js — Servidor MCP por HTTP (Streamable HTTP) para el portal web y n8n, y servidor del portal.
//   POST http://localhost:3000/mcp   → protocolo MCP (JSON-RPC). Lo usan el portal y n8n.
//   GET  http://localhost:3000/      → portal web (carpeta /portal)
// Modo sin sesión (stateless): cada petición crea un servidor MCP nuevo sobre la misma base de datos.
import express from "express";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { crearServidor } from "./mcp.js";
import { abrirDB, RAIZ } from "./db.js";

const RUTA_CONFIG = join(RAIZ, "config.json");
const config = existsSync(RUTA_CONFIG) ? JSON.parse(readFileSync(RUTA_CONFIG, "utf-8")) : {};
const PUERTO = Number(process.env.PUERTO || config.puerto || 3000);
const HOST = process.env.HOST || config.host || "127.0.0.1"; // solo este computador por defecto

abrirDB();
const app = express();
app.use(express.json({ limit: "2mb" })); // permite subir archivos de hasta 1 MB en base64

app.post("/mcp", async (req, res) => {
  const server = crearServidor();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => { transport.close(); server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error("Error en /mcp:", e);
    if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Error interno" }, id: null });
  }
});
// En modo sin sesión no hay flujo de eventos (GET) ni cierre de sesión (DELETE)
app.get("/mcp", (_req, res) => res.status(405).set("Allow", "POST").send("Método no permitido"));
app.delete("/mcp", (_req, res) => res.status(405).set("Allow", "POST").send("Método no permitido"));

// Configuración pública para el portal (solo la URL del chat de n8n; ningún dato del negocio)
app.get("/config", (_req, res) => res.json({ url_chat_n8n: config.url_chat_n8n || "" }));
app.use(express.static(join(RAIZ, "portal")));

app.listen(PUERTO, HOST, () => {
  console.log(`✅ Métricas MCP por HTTP: http://localhost:${PUERTO}/mcp`);
  console.log(`🖥️  Portal web:            http://localhost:${PUERTO}/`);
});
