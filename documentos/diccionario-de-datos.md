# Diccionario de datos — Dashboard de métricas personales

Versión 1.0 · Documento del proyecto académico (datos ficticios).

## Formato de importación (CSV o Excel)
El archivo debe tener **exactamente** estas 5 columnas, con este nombre (en cualquier orden):

| Columna | Tipo | Reglas |
|---|---|---|
| `fecha` | texto AAAA-MM-DD | Fecha real y no futura. En Excel también se acepta una celda de tipo fecha. |
| `tipo` | texto | `gasto`, `estudio` o `actividad` |
| `categoria` | texto | Para `gasto`, una de: alimentación, transporte, estudio, entretenimiento, servicios, salud, ropa, otros. Para `estudio`, la asignatura. Para `actividad`, el deporte (ciclismo, caminata, gimnasio, fútbol, yoga, natación, otro). |
| `descripcion` | texto | Obligatoria, máximo 120 caracteres |
| `valor` | número | `gasto`: pesos colombianos (entero > 0, máximo 10.000.000). `estudio` y `actividad`: horas (> 0 y ≤ 24) |

- La primera fila es el encabezado. Los números pueden usar punto o coma decimal.
- Si falta una columna o sobra una desconocida, **se rechaza el archivo completo** y se dice cuáles faltan o sobran.
- Si una fila tiene un error, **se rechaza el archivo completo** y se indica el número de fila (la fila 1 es el encabezado).
- Una fila idéntica a una ya registrada (misma fecha, tipo, categoría, descripción y valor) se omite como duplicada.
- Por seguridad, el servidor solo lee archivos que estén dentro de la carpeta `importar/` del proyecto.

## Tablas
- `registros(id, usuario, fecha, tipo, categoria, descripcion, valor, origen)` — cada gasto, sesión de estudio o actividad.
- `usuarios(codigo, nombre, pin_hash, correo, ciudad, lat, lon)` — el PIN se guarda cifrado (hash SHA-256).
- `sesiones(token, usuario, expira)` — sesiones de 8 horas que se abren con código y PIN.
- `clima(fecha, lat, lon, ...)` — caché de las consultas a la API de Open-Meteo.
