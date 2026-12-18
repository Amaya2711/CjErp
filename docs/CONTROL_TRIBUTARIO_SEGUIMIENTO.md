# SEGUIMIENTO — CONTROL TRIBUTARIO Y AUDITORÍA PREVENTIVA SUNAT

Reanudar siempre desde este archivo. Estados: Pendiente · En desarrollo · Implementado sin validar · Validado técnicamente · Validado funcionalmente · Validado tributariamente · Aprobado · Bloqueado · No aplicable.

## Estado actual
- Fase: 0 — Diagnóstico
- Subetapa: 0A — Inventario técnico (terminada 2026-12-17; sin validar en BD)
- Último requisito atendido: 0A completa: `FASE0.md` (secciones A–H) y `FASE0_consultas.sql` (no ejecutado).
- Siguiente actividad: 0A-bis (el usuario ejecuta las consultas por bloques y pega resultados). Requiere autorización explícita.
- Hallazgos clave: sin maestro de proveedores (Empleado cargo 10); Planilla sin empresa ni nº de comprobante; sin seguridad por empresa; sin cruce SIRE↔Planilla; log de JC_Db crítico el 2026-11-01 (estado actual PV).

## Decisiones aprobadas
- Ubicación: `features/finanzas/tesoreria/controltributario/`, rutas `/finanzas/tesoreria/controltributario*`, preferentemente una página con pestañas (viabilidad a confirmar en 0A; ítem padre de SegMenu = PV).
- Se contempla la excepción de homologación de proveedores críticos/informales (spec §13.6), con tope inicial 10% (base por número y monto a definir en 0D).
- Ejecución por subetapas independientes; no se crean tablas hasta Fase 1 (diseño en 0C).

## Subetapas
| Subetapa | Estado | Entregable | Observaciones |
|---|---|---|---|
| 0A Inventario técnico | Implementado sin validar | FASE0.md, FASE0_consultas.sql | Solo código/docs; BD en PV |
| 0A-bis Validación BD | Pendiente | Resultados de consultas | Requiere ejecución por el usuario |
| 0B Matriz normativa | Pendiente | FASE0.md (sección 0B) | Validar con responsable tributario |
| 0C Diseño | Pendiente | FASE0.md (sección 0C) | — |
| 0D Línea base y piloto | Pendiente | FASE0.md (sección 0D) | — |

## Pendientes y bloqueos
- Responsable tributario aprobador: por identificar.
- Ambiente de pruebas: por definir antes de la Fase 1.
- Definición de "proveedor informal" para CJ y base del tope 10%: por decidir.
- Decisiones abiertas de 0A (FASE0.md §G): maestro de proveedores, seguridad por empresa, empresa adquirente en Planilla, evidencia (DriveId/hash), infraestructura (log/respaldos), fuente de condición del RUC y TC SUNAT.
- Ubicación bajo Tesorería: confirmada viable; ID del padre en SegMenu = PV.
