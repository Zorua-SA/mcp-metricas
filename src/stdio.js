// stdio.js — Punto de entrada para Claude Desktop (transporte stdio).
// Importante: por stdio no se puede escribir nada en stdout fuera del protocolo; los avisos van a stderr.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { crearServidor } from "./mcp.js";
import { abrirDB } from "./db.js";

abrirDB(); // crea y llena la base si no existe
await crearServidor().connect(new StdioServerTransport());
console.error("Servidor MCP metricas-personales listo por stdio");
