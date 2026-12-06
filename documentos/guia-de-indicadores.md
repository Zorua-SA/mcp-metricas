# Guía de indicadores — cómo se calcula cada cifra

Versión 1.0 · Todas las cifras las calcula el servidor MCP; el asistente solo las explica.

| Indicador | Fórmula |
|---|---|
| Gasto total | Suma de `valor` de los registros tipo `gasto` del periodo |
| Gasto por categoría | Suma por `categoria`; porcentaje = gasto de la categoría ÷ gasto total × 100 |
| Gasto promedio diario | Gasto total ÷ número de días del periodo |
| Horas productivas | Suma de horas de los registros tipo `estudio` |
| Horas productivas por día | Horas productivas ÷ número de días del periodo |
| Días activos | Número de días distintos con al menos un registro tipo `actividad` |
| Horas de actividad | Suma de horas de los registros tipo `actividad` |
| Tendencia semanal | Los indicadores anteriores agrupados por semana (lunes a domingo) |
| Variación entre periodos | (periodo B − periodo A) ÷ periodo A × 100 |
| Cumplimiento de metas | Valor del indicador frente a la meta del documento `metricas://metas` |

## Clima
El clima histórico se consulta en la API pública de **Open-Meteo** (sin clave):
temperatura máxima y mínima, lluvia acumulada (mm) y estado del cielo.
Un día se considera **lluvioso** si la lluvia acumulada es de 1 mm o más.
