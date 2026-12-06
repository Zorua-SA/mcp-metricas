# Caso 3 · Dashboard de métricas personales con MCP

Proyecto final del Seminario de Actualización (UNIAJC). Una persona registra sus **gastos**, sus **horas de estudio**
y su **actividad física**; el sistema los consolida, calcula indicadores, los cruza con el **clima** (API pública
Open-Meteo) y responde preguntas como «¿en qué gasté más en octubre?» desde **Claude Desktop**, desde un
**portal web propio** con asistente y con un **resumen semanal automático por Telegram** (n8n).

Todos los datos son **ficticios**.

---

## 1. Arquitectura: el servidor MCP en el centro

```
                         ┌──────────────────────────────────────────┐
  Claude Desktop ─stdio─▶│                                          │
                         │   SERVIDOR MCP  (src/mcp.js)             │      ┌───────────────────────┐
  Portal web ──HTTP─────▶│   13 herramientas · 4 recursos · 2 prompts├─────▶│ SQLite (metricas.db)  │
  (portal/)              │   Todas las reglas y cálculos viven aquí │      │ Documentos (Markdown) │
                         │                                          │      │ API Open-Meteo (clima)│
  n8n ─────────HTTP─────▶│   POST http://localhost:3000/mcp         │      └───────────────────────┘
   · Agente (Gemini)     └──────────────────────────────────────────┘
   · Resumen semanal ─▶ Telegram
```

- **Claude Desktop** lanza el servidor por **stdio** (`src/stdio.js`).
- El **portal** y **n8n** lo llaman por **HTTP** (`src/http.js`, transporte Streamable HTTP).
- **Nadie toca la base de datos ni los documentos directamente**: el portal es un cliente MCP (usa `tools/call`,
  `resources/list` y `resources/read`), y n8n usa los nodos *MCP Client* y *MCP Client Tool*.

### Cómo se cumple cada pieza de la ficha

| Pieza (ficha) | Requisito | Dónde |
|---|---|---|
| 1. Servidor MCP | ≥ 5 herramientas (4 consulta + 1 registro), ≥ 3 recursos, zod, rutas absolutas, stdio y HTTP | `src/mcp.js` (13 herramientas, 4 recursos), `src/stdio.js`, `src/http.js` |
| 2. Asistente | Claude Desktop + agente que use las herramientas; cada respuesta indica la fuente | Claude Desktop + `n8n/1-asistente-metricas.json`; cada herramienta devuelve «📌 Fuente» |
| 3. Interfaz web | Dashboard con indicadores, tendencias, filtros, importación y asistente | `portal/` |
| 4. Automatización | Flujo programado de n8n que usa el servidor | `n8n/2-resumen-semanal-telegram.json` (domingos 7 p. m.) |
| 5. Datos y documentos | SQLite con datos ficticios (≥ 60 registros) y ≥ 3 documentos | `datos/` (439 registros), `documentos/` (4 Markdown) |
| 6. Seguridad | Datos personales con identificación, recursos de solo lectura, prueba de inyección | `SEGURIDAD.md` |

---

## 2. Instalación

Requisitos: **Node.js 24** (n8n lo exige; el servidor funciona desde Node 22.5), **Claude Desktop**,
una cuenta de **Telegram** y una **API key gratis de Gemini**.

En PowerShell (si `npm` da error de «ejecución de scripts deshabilitada», usa `npm.cmd` y `npx.cmd`):

```
cd "C:\ruta\a\mcp-metricas"
npm.cmd install
npm.cmd start
```

Abre **http://localhost:3000** → portal. Usuarios de prueba: **U01 / PIN 1234** (Laura, Cali) y **U02 / PIN 2345** (Andrés, Palmira).

> Deja la ventana de `npm.cmd start` abierta: es el servidor HTTP que usan el portal y n8n.
> La base `datos/metricas.db` se crea sola la primera vez. Para volver a los datos iniciales: `npm.cmd run reiniciar-datos`.

---

## 3. Claude Desktop

En `claude_desktop_config.json` (Configuración → Desarrollador → Editar configuración), dentro de `"mcpServers"`:

```json
"metricas": {
  "command": "node",
  "args": ["C:\\ruta\\a\\mcp-metricas\\src\\stdio.js"]
}
```

Reinicia Claude Desktop (clic derecho en el ícono junto al reloj → Salir). Prueba:
«Inicia sesión con U01 y PIN 1234» → «¿En qué categoría gasté más en octubre de 2026?»

### Probar en el MCP Inspector (lo pide la ficha)

```
npx.cmd @modelcontextprotocol/inspector node src/stdio.js
```

Se abre en el navegador: **Connect** → pestañas *Tools*, *Resources* y *Prompts*.

---

## 4. n8n: asistente del portal y resumen semanal

### 4.1 Instalar y abrir n8n
```
npx.cmd n8n
```
La primera vez tarda varios minutos. Abre **http://localhost:5678** y crea tu cuenta local.

### 4.2 Importar los flujos
En n8n: **Workflows → ⋯ → Import from File** e importa los dos archivos de la carpeta `n8n/`.

### 4.3 Credencial de Gemini (asistente)
1. Entra a **https://aistudio.google.com/apikey** y crea una API key (gratis).
2. En el flujo **Asistente de métricas**, abre el nodo **Gemini** → *Credential* → *Create new* → pega la key → *Save*.
3. **Publica/activa** el flujo (botón *Publish* o interruptor *Active*, según la versión).

La dirección del chat ya está en `config.json` (`url_chat_n8n`). Si n8n te muestra otra en el nodo
*Mensaje del portal*, cópiala ahí y reinicia `npm.cmd start`.

### 4.4 Telegram (resumen semanal)
1. En Telegram busca **@BotFather** → `/newbot` → ponle nombre → copia el **token**.
2. Escríbele cualquier mensaje a tu bot. Luego abre en el navegador
   `https://api.telegram.org/bot<TOKEN>/getUpdates` y copia el número de `"chat":{"id": ...}`.
3. En el flujo **Resumen semanal**, abre el nodo **Configuración** y cambia `telegram_chat_id` (y usuario/PIN si quieres).
4. En el nodo **Enviar por Telegram** → *Credential* → *Create new* → pega el token del bot.
5. Prueba con **Execute workflow** (usa el disparador «Probar ahora») y **publica/activa** el flujo:
   desde ese momento llega solo **cada domingo a las 7 p. m.**

---

## 5. Herramientas, recursos y prompts

| Herramienta | Tipo | Qué hace |
|---|---|---|
| `iniciar_sesion(usuario, pin)` | sesión | Verifica código + PIN y devuelve un token de 8 horas |
| `mi_perfil(token)` | consulta | Datos del usuario de la sesión |
| `resumen_periodo(token, desde, hasta \| mes)` | consulta | Indicadores principales del periodo |
| `gastos_por_categoria(token, …, categoria?)` | consulta | Total y porcentaje por categoría |
| `horas_productivas(token, …, agrupar)` | consulta | Horas de estudio por día, semana o asignatura |
| `tendencia_semanal(token, …)` | consulta | Indicadores por semana (lunes a domingo) |
| `comparar_periodos(token, periodo_a, periodo_b)` | consulta | Diferencias y variación entre dos periodos |
| `listar_registros(token, …)` | consulta | Registros con filtros |
| `avance_metas(token, mes?)` | consulta | Cumplimiento de las metas del documento `metricas://metas` |
| `clima_del_dia(fecha, ciudad)` | consulta (API) | Clima histórico desde Open-Meteo |
| `actividad_y_clima(token, …)` | consulta (API) | Días activos en días secos y lluviosos |
| `importar_archivo(token, ruta \| contenido, tipo)` | **registro** | Valida y carga un CSV o Excel |
| `agregar_registro(token, fecha, tipo, categoria, descripcion, valor)` | **registro** | Agrega un gasto, estudio o actividad |

**Recursos (solo lectura):** `metricas://diccionario-de-datos`, `metricas://metas`, `metricas://guia-de-indicadores`, `metricas://consejos-financieros`.
**Prompts (opcionales, +5):** `resumen_semanal` y `sugerir_metas {mes}`.

---

## 6. Pruebas de aceptación

```
npm.cmd run pruebas
```
Usa una copia temporal de la base (no toca tus datos) y verifica **18 criterios**:

| Criterio de la ficha | Resultado esperado |
|---|---|
| Un CSV con una fecha mal escrita se rechaza indicando la fila | `importar/error-fecha.csv` → «Fila 4: fecha "2026-13-02"…» |
| «¿En qué categoría gasté más en octubre?» devuelve la categoría y el monto exactos | **alimentación, $768.800** (U01), igual al cálculo hecho a mano sobre el CSV |
| La gráfica del dashboard y la respuesta del asistente coinciden | Ambos usan las mismas herramientas; el total de noviembre coincide en resumen, categorías y tendencia |
| El resumen semanal llega solo el domingo | Flujo de n8n programado; se prueba con «Probar ahora» |
| Un archivo con columnas desconocidas dice cuáles faltan | `importar/columnas-desconocidas.csv` → «Faltan: categoria, descripcion, valor» |

Archivos de ejemplo en `importar/`: `gastos-diciembre.csv` y `estudio-diciembre.xlsx` (válidos),
`error-fecha.csv` y `columnas-desconocidas.csv` (con errores), `extracto-con-instruccion.csv` (prueba de seguridad).

---

## 7. Estructura

```
mcp-metricas/
├── src/            db.js · metricas.js (reglas y cálculos) · clima.js (Open-Meteo) · mcp.js · stdio.js · http.js
├── portal/         index.html · app.js · styles.css
├── n8n/            1-asistente-metricas.json · 2-resumen-semanal-telegram.json
├── datos/          registros.csv · usuarios.csv  (metricas.db se crea sola)
├── documentos/     diccionario-de-datos · metas · guia-de-indicadores · consejos-financieros
├── importar/       archivos de ejemplo para importar
├── pruebas/        aceptacion.mjs
├── config.json     puerto, host y dirección del chat de n8n
├── SEGURIDAD.md
├── GUION.md                   ← guion de la exposición
└── README.md
```

## 8. Roles del equipo (ficha)

| Rol | Responsable de | Archivos |
|---|---|---|
| Servidor MCP | Herramientas, recursos, prompts, validaciones, Inspector | `src/` |
| Interfaz web | Pantallas del caso y su conexión con el servidor | `portal/` |
| Asistente y automatización | Agente, asistente en el portal y flujos de n8n | `n8n/` |
| Datos, documentos y calidad | Base de datos, documentos, pruebas, README y video | `datos/`, `documentos/`, `pruebas/` |
