# PLAN DE EJECUCIÓN — CONTROL TRIBUTARIO Y AUDITORÍA PREVENTIVA SUNAT (CJ TELECOM)

Complementa `CONTROL_TRIBUTARIO_ESPECIFICACION.md` y **prevalece sobre ella** en orden de ejecución, hitos, aprobaciones y criterios de implementación.

## 1. Preparación
- Especificación: `docs/CONTROL_TRIBUTARIO_ESPECIFICACION.md`. Seguimiento permanente: `docs/CONTROL_TRIBUTARIO_SEGUIMIENTO.md`.
- Identificar: responsable tributario aprobador, responsable técnico, responsable funcional, responsables de Compras/Tesorería/Logística/Operaciones, responsable de BD, patrocinador gerencial.
- La ausencia de aprobación tributaria no impide el diagnóstico técnico, pero impide activar reglas legales no aprobadas.

## 2. Fase 0 — Diagnóstico por subetapas (cada subetapa = una solicitud independiente)
Al terminar cada subetapa: escribirla en `FASE0.md`, actualizar `SEGUIMIENTO.md` y DETENERSE.

- **0A — Inventario técnico.** Solo código y documentación. Entrega `FASE0.md`, `FASE0_consultas.sql` (solo lectura, no ejecutado) y `SEGUIMIENTO.md`. Subagentes de exploración de solo lectura permitidos, con informe único consolidado.
- **0A-bis — Validación de BD.** El usuario/administrador ejecuta las consultas en réplica, ambiente autorizado o ventana segura; se confirman estructuras, PK/FK, índices, relaciones, unicidad, volúmenes, SP desplegados, almacenamiento, log, modelo de recuperación y viabilidad de conciliación. Identificar diferencias entre réplica y producción. Sin modificaciones.
- **0B — Matriz normativa y reglas.** Detalle completo solo para las reglas del MVP: TRIB-001, 002, 003, 004, 005, 009, 010, 012, 013. Las demás: una línea (código, dependencia, fase prevista). Clasificar: obligación legal / política interna / indicador de riesgo / control manual / automático / pendiente de validación. No activar reglas. Entregar al responsable tributario.
- **0C — Diseño definitivo.** Arquitectura, ER, tablas mínimas (con justificación), SP, funciones, vistas, endpoints, pantallas, menús, permisos, seguridad multiempresa, motor de reglas, modelo de obligación comercial, expedientes, excepción de homologación de proveedores críticos (spec §13.6), jobs, pruebas, rollback, despliegue. No implementar.
- **0D — Línea base y piloto.** Indicadores actuales (compras conciliadas, proveedores evaluados, pagos con trazabilidad, expedientes completos, tiempos de preparación/revisión, horas manuales, IGV pendiente de evaluación, IGV potencialmente observado, tiempo de atención de observaciones, % de proveedores con excepción por número y por monto). Si no hay datos, definir procedimiento de medición. Elegir empresa, períodos, proyectos, proveedores y usuarios del piloto; metas y criterios de aceptación.
- **Aprobación de Fase 0:** diagnóstico, alcance, dependencias críticas, modelo de seguridad, ambiente de pruebas y diseño mínimo.

## 3. Fase 1 — Infraestructura tributaria
Modelo de datos mínimo (scripts `Database/Trib/NN_*.sql`; no se crean todas las tablas candidatas), motor de reglas versionado, estados, seguridad multiempresa, permisos, auditoría, infraestructura de alertas. Reglas sin fuentes disponibles quedan inactivas. Pruebas en ambiente aislado.

## 4. Fase 2 — SIRE y proveedores
Conciliación de compras, validación de comprobantes, Proveedores 360° (incluye excepción de homologación para proveedores críticos), RUC y condición fiscal, capacidad operativa básica, SSCO, historial, alertas, bandeja inicial, dashboard básico. Reutilizar CxpDocumentos, CxcDocumentos y la integración SIRE. Ventas solo con contraparte ERP verificable.
**Hito 1 — Producto inicial de monitoreo tributario** (modo observación, solo reglas aprobadas, piloto controlado). No es el MVP.

## 5. Fase 3 — Control financiero
Obligaciones comerciales, aplicaciones de pago, bancarización, titularidad, cambios de cuenta, depósitos en efectivo, origen de fondos, pagos a terceros, fraccionamiento, duplicidad de vouchers, rendiciones, reembolsos, detracciones, conciliación financiera. No desconocer automáticamente el crédito fiscal por ausencia del nombre del depositante. Modo observación.

## 6. Fase 4 — Fehaciencia y expedientes
Matriz de evidencias, capacidad operativa relacionada con el servicio, conformidades, causalidad, evidencia alternativa, checklist dinámico, SharePoint, expedientes, exportaciones.
**Hito 2 — MVP de control tributario preventivo:** evaluar proveedor, conciliar con SUNAT, revisar bancarización y detracciones, evaluar fehaciencia y causalidad, detectar documentación faltante, asignar responsables, registrar resoluciones, generar expedientes básicos, cuantificar exposición preliminar sin duplicidades. No se declara completado con fallas críticas de seguridad, datos, trazabilidad o funcionamiento.

## 7. Fase 5 — Versión empresarial integral
Dashboard gerencial, conciliación de seis dimensiones, auditoría histórica, cuantificación consolidada, indicadores de gestión, comparación de resultados, escalamiento, pruebas integrales y de rendimiento, regresión.
**Hito 3:** medir resultados frente a la línea base de 0D.

## 8. Fase 6 — Fiscalización y cierre
Cierre tributario, tratamiento fiscal avanzado, simulador, fiscalizaciones, requerimientos, vencimientos, expedientes de respuesta, historial de documentos entregados. Validar con el responsable tributario.

## 9. Fase 7 — Controles preventivos
Secuencia: observación → advertencia → restricción selectiva. Para una restricción exigir: regla aprobada, fundamento legal o política interna, pruebas, datos suficientes, revisión de falsas alertas, impacto operativo, responsable, escalamiento, mecanismo de desactivación y aprobación expresa. No bloquear por fallas de SUNAT o falta temporal de información.

## 10. Fase 8 — Inteligencia artificial
Solo tras estabilizar el motor determinístico. Permisos, aislamiento por empresa, revisión humana y protección de información confidencial. El módulo no depende de IA.

## 11. Ambiente de pruebas (antes de la Fase 1)
Backend, frontend y BD de pruebas aislados; SharePoint de pruebas; notificaciones controladas; jobs independientes; datos ficticios o anonimizados. No usar JC_Db como ambiente de pruebas.

## 12. Despliegue
Rama autorizada → revisión → validación de scripts → instalación en pruebas → pruebas técnicas, funcionales, tributarias y de seguridad → verificación de respaldos → plan de rollback → aprobación → despliegue controlado → validación posterior → activación selectiva en observación. Nada se despliega ni migra en producción automáticamente.

## 13. Control por fase
Antes: leer especificación, AGENTS.md y SEGUIMIENTO.md; revisar decisiones aprobadas y dependencias. Al finalizar entregar: resumen, requerimientos atendidos, archivos creados/modificados, tablas y SP afectados, servicios y endpoints, pantallas y permisos, pruebas ejecutadas y resultados reales, evidencias, riesgos, pendientes, impacto en procesos existentes, rollback y recomendación de avance.
Estados: Pendiente · En desarrollo · Implementado sin validar · Validado técnicamente · Validado funcionalmente · Validado tributariamente · Aprobado · Bloqueado · No aplicable. No usar "completado" si faltan pruebas o validaciones.

## 14. Continuidad
Reanudar desde `SEGUIMIENTO.md` (fase, subetapa, último requisito, archivos, decisiones, pruebas, pendientes, siguiente actividad autorizada). No reiniciar fases completas ni modificar decisiones aprobadas sin autorización.

## 15. Medición de beneficios
Comparar con la línea base: tiempo ahorrado, horas manuales reducidas, cobertura de conciliación/evaluación/bancarización/documental, alertas resueltas, tiempo de resolución, IGV potencialmente expuesto, expedientes preparados, contingencias detectadas preventivamente. Separar contingencias detectadas, subsanadas, ahorro operativo medido y beneficio económico acreditado; la exposición detectada no es ahorro efectivo.

## 16. Instrucción inmediata
Ejecutar solo la preparación del proyecto y la subetapa 0A. No ejecutar automáticamente otras subetapas ni fases. No modificar procesos productivos. Toda ampliación de alcance se registra y aprueba antes.
