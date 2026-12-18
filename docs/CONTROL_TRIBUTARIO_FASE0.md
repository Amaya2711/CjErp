# CONTROL TRIBUTARIO — FASE 0

Clasificación: **CC** confirmado en código · **CD** confirmado en documentación · **BD** confirmado en BD (ninguno aún) · **PROP** propuesto · **PV** pendiente de validación.
Rutas: BE = `CjERP.Backend/`, FE = `cjerp-frontend/src/`.

---
# 0A — INVENTARIO TÉCNICO (solo lectura; 2026-12-17)

No se ejecutó nada contra JC_Db, no se creó código ni tablas, no se leyeron secretos. Todo lo de BD queda en PV y se resuelve en 0A-bis con `CONTROL_TRIBUTARIO_FASE0_consultas.sql`.

## A. Resumen ejecutivo
1. **Compras SUNAT ya existen**: `CxpDocumentos` (SIRE RCE, único RucComprador+CarSunat, con declaración) y job diario. Es la base del control. Ventas en `CxcDocumentos` (único solo por CAR, sin RUC en la clave). (CC)
2. **No existe maestro de proveedores**. El "proveedor" de OC y recibos es un `Empleado` legacy con `IdCargo=10`, con `NroDocumento` usado como RUC y cuentas en `CuentaEmpleado`. No hay marca de informal, condición/estado del RUC ni verificación de titularidad de cuenta. (CC)
3. **Planilla no identifica la empresa adquirente ni la pagadora** (solo `IdBancoCta` → `BANCO_EMP`). Tiene `Ruc` y `Serie` del emisor, sin número de comprobante ni razón social. (CC)
4. **Seguridad multiempresa inexistente**: JWT sin claim de empresa; el backend no filtra por RUC; quien tiene la pantalla ve todos los RUC. El control tributario necesita su propio modelo de acceso por empresa. (CC)
5. **Cruce CxpDocumentos↔Planilla/OC inexistente**, pero hay lógica reutilizable (RUC+CAR y tipo+serie+número con normalización de ceros en `ImportarPendientesDeclaracionAsync`). (CC)
6. **Ubicación viable**: `features/finanzas/tesoreria/controltributario/`, una página con pestañas (patrón `pagosbanco`/`rptsunat`). El ID del padre de Tesorería en `SegMenu` no está en ningún script (se resuelve por subconsulta desde `pagos_v1`). (CC/PV)
7. **Patrón de jobs listo** (scheduler + job + `*JobConfig` + `*Log`, nacen inactivos). Sin CI, sin dashboard Hangfire. (CC)
8. **Riesgos de infraestructura**: informe del 2026-11-01 con log de JC_Db al 99,8 % y 0 respaldos de log (CD, estado actual PV). Auditorías masivas deben esperar la verificación.
9. **Auditoría**: `IAuditoriaCambiosService` no audita altas y no hay DDL de `AuditoriaCambios` en el repo; el usuario lo envía el llamador. (CC)

## B. Inventario técnico por tema

### B1. SIRE / comprobantes electrónicos
| Elemento | Detalle | Clase |
|---|---|---|
| Config | `Shared/Configuration/SunatSireSettings.cs` (sección `Sunat`, `ObtenerEmpresas()` con N empresas) | CC |
| Cliente | `Infrastructure/Services/Sunat/SunatSireClient.cs`: OAuth por RUC, ticket, espera, ZIP | CC |
| Controller | `Api/Controllers/SunatSireController.cs` `api/admin/sunat-sire` (compras/descargar, resumen, documentos-periodo, documentos-pendientes, declaracion, declaracion-importar, etc.) | CC |
| Job | `SunatSireJob`/`Scheduler`/`JobService`/`Repository`; ventas y luego compras por empresa/periodo (mes actual y anterior hasta día 10) | CC |
| `CxpDocumentos` | `Database/Finanzas/25,26,27,28`. Único (RucComprador, CarSunat). TipoCp/SerieCp/NroCp, NroDocProveedor, bases/IGV, TotalCp, Moneda, TipoCambio, `EstadoComprobante` (sin tratar), Declarada/PeriodoDeclaracion/Observación. Solo inserta nuevos | CC (BD: PV) |
| `CxcDocumentos` | `Finanzas/08`; único por CarSunat; `CxcDetracciones` (`Finanzas/10`); `VentasSunat` legacy | CC |
| Brechas | sin archivo/hash original, sin historial por comprobante, anulados no tratados, NC negativas sin cruce con origen, `SunatSireJobLog` sin RUC, lecturas sin filtro de RUC | CC |
| Frontend | `features/mantenimiento/sistemas/rptsunat.tsx` + SunatCompras*/Resumen/Análisis/ImportarPendientes; `api/sunatSireService.ts` | CC |
| Contabilidad | placeholders (libro diario/mayor/asientos); sin F621/PDT/PLE/PCGE; `MovimientosConciliacion` tiene `IdCuentaContable`/`IdReglaContable` | CC |
| Ventas ERP (facturación) | no encontrada en backend; `features/comercial/facturacion.tsx` sin verificar | PV |

### B2. Planilla, pagos, conciliación
| Elemento | Detalle | Clase |
|---|---|---|
| `Planilla` | Sin DDL en repo. `Correlativo` no único (MAX+1); clave documentada (IdProyecto, IdSite, IdTipoTrabajo, IdTarea, Correlativo, IdCliente); candidatas `IdOc`(varchar)+`Fila`, `IdWeb`. `Ruc` y `Serie` varchar 20; sin nº de comprobante ni razón social; sin empresa adquirente; fechas como texto; montos numeric(18,4) | CC (tipos: PV) |
| Comprobante | `IdComprobante` → `Constante PLANTILLA/TIPO_COMPROBANTE`; IGV solo ids 2 y 6; id 5 sin IGV (nombre de cada id: PV); adjunto `ImgFactura` (SharePoint) | CC |
| Detracción/retención | `Constante DETRACCION` (% en ValorFin) aplicada en `sp_Planilla_ContabilidadMasivo`/`PasarAdministrativoMasivo`; no distingue detracción SPOT de retención de renta | CC (cuerpos SP: PV) |
| Flujo | `PagoTesoreriaWorkflow` 1→9→8/5→4; `MovEstadosPagos` + `LogPlanilla` en transacción; `VersionSql` SHA-256; ejecutor cargo 14; misma moneda | CC |
| Banco | `IdBanco`, `NroOperacion`, `FechaDeposito`, cuenta destino copiada; `CuentaEmpleado`, `NombreCta` texto libre sin validar titular | CC |
| Pagos por correo | `BancoPago`, `BancoCuentaConfig` (scripts `Finanzas/20,23`; no ejecutados 20/21). **Sin vínculo con Planilla** | CC (BD: PV) |
| Conciliación | `ConciliacionBcpService` (~5000 líneas), `MovimientosConciliacion`, `MovimientosBcp` (sin DDL), `ConciliacionAuditoria` | CC |
| Multimoneda | `TipoMoneda` 1–5; TC en `Planilla.TipoCambio` (3.8 fijo en `gastos.tsx`), TC de pantalla, `a_tipo_cambio_diario`; sin TC SUNAT por fecha de emisión. Regla crítica de montos de AGENTS.md aplica | CC |
| Validación RUC actual | solo "11 dígitos o vacío" en `PagoTesoreriaWorkflow.cs`; sin dígito verificador ni consulta SUNAT | CC |

### B3. Proveedores, OC, logística, proyectos, personal
| Elemento | Detalle | Clase |
|---|---|---|
| Maestro de proveedores | **No existe.** `Empleado` (`IdCargo=10`, `NroDocumento` = RUC impreso en PDF de OC) vía `CabOrdenCompra.IdResponsable`; alta en `EmpleadoResponsableService` / `api/tesoreria/gastos/responsables`; planta usa `EmpleadoCj` perfil 19 | CC |
| Informales | `Planilla.Ruc` puede ir vacío; sin flag informal/sin RUC/liquidación de compra; spec §13.6 no implementada | CC (cifras: PV) |
| Cuentas | `CuentaEmpleado` (clave natural IdEmpleado, IdCargo, IdBanco, NombreCta, Cuenta); compartida con personal: distinguir solo por `IdCargo`; sin titularidad/vigencia/evidencia; `/empleado/cta/listar` expone cuentas de todos (CD) | CC |
| OC | `OrdenCompraController` `api/facturacionfinanciera/oc` → `OrdenCompraService` (2514 líneas); `CabOrdenCompra`/`DetOrdenCompra`; `Planilla.IdOc`+`Fila`; sin contrato ni cotización como entidad (solo `ImgOc`/`ImgPresupuesto`); sin FK conocida | CC (FK: PV) |
| Logística | ingreso por Pedido SAP, no por OC de CJ; única relación OC↔material comprado: Planta (`IdOcRel`); GRE emitidas (`GreGuia`); stock `StockSaldo/StockMovimiento` | CC (ejecución scripts: PV) |
| Proyecto/site/OT | `Cliente`/`Proyecto`/`Site`/`Importar`; `FiltroOperativoLookup` + `api/lookup/filtro-operativo/*`; sin entregable/acta de conformidad por OC | CC |
| Personal/evidencia | `EmpleadoCj` 50/51/52, SCTR (tablas 14/15/22, no ejecutadas), `Asistencia` sin site/proyecto/OT en lo revisado | CC / PV |

### B4. Seguridad
| Elemento | Detalle | Clase |
|---|---|---|
| JWT | `Program.cs:443-487`; claims incluyen IdRol, IdPerfil, CodEmp, IdEmpleadoCj; **sin empresa/RUC** | CC |
| Autorización | `AddAuthorization()` sin policies; `[RequiereMenu]` solo móvil; web: `[Authorize]` + patrones por controller | CC |
| Patrones reutilizables | acceso por ruta de menú con caché (`SctrPersonalController`, `SunatSireController.TieneAccesoAsync`); `tab.*` por empleado en `SegPermisoAccion` (`PlanillaBoletaController`, sin bypass); rol 4/5 | CC |
| Tablas Seg* | SegMenu, SegPerfilRol, SegUsuarioPerfilRol, SegRolApp, SegApp, SegPerfilRolMenu, SegRolMenuPermiso, SegPermisoAccion; usuario = `dbo.Usuario` | CC |
| Guardas BE de Planilla/Tesorería/OC | no revisadas controller por controller | PV |

### B5. Multiempresa
| Elemento | Detalle | Clase |
|---|---|---|
| Catálogo | `Constante EMPRESA_cj` (Correlativo=IdEmpresa, ValorIni=nombre, Adicional=RUC); `Sunat:Empresas[]`; `CxpDocumentos.RucComprador`; `VentasSunat.IdEmpresa` | CC |
| Usuario↔empresa | solo `EmpleadoCjDetalle.IdEmpresaCj`; no en JWT | CC |
| Validación por empresa en BE | **ninguna**; `sunat-sire/empresas` y descargas por `ruc` no verifican pertenencia | CC |
| Planilla/OC/Tesorería | sin IdEmpresa; empresa pagadora solo implícita por `BANCO_EMP` | CC |
| Nº real de RUC, mapeo EMPRESA_cj↔BANCO_EMP | requiere BD | PV |
| Hardcode | RUC CJ 20505958111 en `CxcDetraccionesService` y semilla GRE | CC |

### B6. SharePoint, auditoría, jobs, notificaciones
| Elemento | Detalle | Clase |
|---|---|---|
| SharePoint | `ISharePointCommercialUploadService` (misma archivo que su clase, `Api/Services`): `UploadBytesAsync`, `UploadExpenseInvoiceAsync`, `DownloadFileAsync`. **No devuelve DriveId/ItemId** (solo ruta/URL); PUT sin `conflictBehavior`; identidad de servicio única; sin separación por empresa; sitio `/sites/CJ-PROYECTOS`, biblioteca "APLICATIVOS EXTERNOS"; carpetas por `FolderPaths`/clave | CC |
| FE adjuntos | `utils/adjuntos.ts` (sharepoint/legacy/ninguno), `utils/sharepoint.ts` | CC |
| Auditoría | `IAuditoriaCambiosService` (`RegistrarAsync`/`RegistrarLoteAsync`/`ConsultarAsync`, una fila por campo, lotes de 100); altas no auditadas; si falta el SP no falla; sin DDL en repo | CC (BD: PV) |
| Hangfire | SQL Server, 5 workers, sin dashboard; 9 jobs; patrón scheduler+job+Config+Log; zona Lima vía `AsistenciaSharePointTimeZone.Resolve()`; SunatSire, BancoCorreo y EmpleadosLista nacen inactivos; colisión JobId WUP (A15) | CC/CD |
| Notificaciones | `ISmtpMailSender` (Graph→SMTP), `IMetaWhatsAppService` (webhook sin firma, C8), `IaChatService` | CC |

### B7. Frontend y menú (ítem 31)
| Elemento | Detalle | Clase |
|---|---|---|
| Carpeta | `features/finanzas/tesoreria/` con ~30 archivos; sin colisión de nombres con `controltributario/` | CC |
| Rutas | lazy en `app/router/AppRouter.tsx` (líneas ~45-56 y 358-376) | CC |
| Pestañas | estado local (`pagosbanco.tsx` TABS; `rptsunat.tsx`); `DataGridPro` | CC |
| Menú | script idempotente por página (modelo `Finanzas/21_BancoCorreoPagos_Menu.sql`): busca padre por ruta de `pagos_v1`, `NivelMenu` 3, `CodigoMenu` tipo `TES_…`; no otorga permisos | CC |
| Padre real de Tesorería (ID) y guard de rutas por menú en FE | no confirmados | PV |

### B8. Infraestructura
| Elemento | Detalle | Clase |
|---|---|---|
| Despliegue | BE Docker/Railway (.NET 8, puerto 8080); FE Vercel con rewrite `/api`; rate limit global fijo; `/health` | CC |
| SQL Server | informe 2026-11-01: FULL, 0 respaldos de log, log 99,8 %, 8 GB libres de 78, Express sin Agent | CD (actual: PV) |
| Pruebas | 4 proyectos en `BE/Tests` (PagoTesoreriaChecks, Tests.Api, Tests.Ia, Tests.Integration); contenido de la .sln y si pasan: PV | CC/PV |
| CI | `.github/workflows/` vacío | CC |

## C. Matriz reutilizar / extender / crear
| Requerimiento | Componente existente | Evidencia | Decisión | Dependencia | Estado |
|---|---|---|---|---|---|
| Descarga SIRE compras | SunatSire client/job/`CxpDocumentos` | B1 | **Reutilizar** | Scripts 25–28 en BD | PV |
| Historial/versionado de comprobantes | Solo inserta nuevos | B1 | **Extender** (hash, versión, estado SUNAT) | Diseño 0C | Propuesto |
| SIRE ventas | `CxcDocumentos` | B1 | **Reutilizar/Extender** (RUC en clave) | — | Propuesto |
| Maestro de proveedores / terceros | `Empleado` cargo 10 + `CuentaEmpleado` | B3 | **Crear capa mínima** sobre lo existente (no maestro paralelo) | Decisión G1 | PV |
| Condición/estado RUC | Ninguno | B2 | **Crear** | Fuente de datos (G9) | Propuesto |
| Excepción homologación §13.6 | Ninguno (`TribExcepcion` a diseñar) | spec | **Crear** | Definición informal | Propuesto |
| Cruce comprobante↔recibo/OC | Lógica de `ImportarPendientesDeclaracionAsync`; `Planilla.Ruc/Serie`; `IdOc+Fila` | B1,B2 | **Extender** (falta nº de comprobante en Planilla) | Planilla: PV | Propuesto |
| Evidencia documental | `ImgFactura`, `ImgOc`, `ImgPresupuesto`, SharePoint | B3,B6 | **Extender** (guardar DriveId/ItemId, hash) | G6 | Propuesto |
| Bancarización | `BancoPago`, `NroOperacion`, conciliación | B2 | **Extender** (vincular a Planilla) | Scripts 20/23 | PV |
| Cuenta bancaria del proveedor | `CuentaEmpleado` | B3 | **Extender** (titularidad, vigencia) | G1 | Propuesto |
| Detracciones/retenciones | `Constante DETRACCION`, `CxcDetracciones`, campos SIRE | B2 | **Extender** | — | PV |
| Acceso por empresa | Patrones menú/`tab.*`; `EMPRESA_cj` | B4,B5 | **Crear** (tabla usuario↔empresa + filtro BE) | G2 | Propuesto |
| Pantalla | `pagosbanco`/`rptsunat` + `DataGridPro` | B7 | **Reutilizar** patrón | Padre SegMenu | Propuesto |
| Jobs de control | patrón SunatSire | B6 | **Reutilizar** | — | Propuesto |
| Auditoría | `IAuditoriaCambiosService` | B6 | **Reutilizar** (+ altas propias) | DDL real | PV |
| Notificaciones/pendientes | `ISmtpMailSender`, Meta | B6 | **Reutilizar** | — | Propuesto |
| Contabilidad/asientos | Placeholders | B1 | **Crear** (fuera de MVP) | G7 | Propuesto |
| TC SUNAT por fecha | Ninguno | B2 | **Crear** | Fuente | Propuesto |

## D. Seguridad multiempresa
- Hoy: sin claim, sin filtro, sin tabla usuario↔empresa; acceso todo-o-nada por menú. (CC)
- Propuesta (PROP, a decidir): tabla de permisos usuario↔empresa(RUC) validada **en el backend** en todo endpoint tributario, aplicando el patrón `TieneAccesoAsync` con caché; `tab.*` en `SegPermisoAccion` para pestañas; no depender del FE. Separación en SharePoint por RUC (carpeta o biblioteca) a validar con permisos reales.
- Aprobador tributario distinto del registrador (exigido por §13.6): requiere identificar al responsable (pendiente).
- El campo `UsuarioAccion` de auditoría lo envía el llamador (C2): en el módulo nuevo tomarlo del JWT.

## E. Pendientes de validación en BD (→ 0A-bis)
1. Existencia, columnas, PK/FK/índices y volumen: `CxpDocumentos`, `CxcDocumentos`, `Planilla`, `CabOrdenCompra`, `DetOrdenCompra`, `CuentaEmpleado`, `Empleado`, `AuditoriaCambios`, tablas `*JobConfig/Log`, `BancoPago`.
2. Objetos tipo proveedor no versionados (`%Proveed%`, `%Tercero%`); solapamiento NroDocumento entre cargo 10 y empleados.
3. Contenido de `Constante`: TIPO_COMPROBANTE, DETRACCION, EMPRESA_cj, BANCO_EMP, estado_log, TIPO_PAGO, permiso_oc.
4. Valores de `EstadoComprobante`; recibos con RUC vacío/inválido; cobertura de adjuntos; tasa de match RUC Planilla↔CxpDocumentos.
5. Estado de scripts: Finanzas 20–28, Planta, SCTR, Logística.
6. ID padre de Tesorería en `SegMenu`; asignación de menús.
7. Estado actual del log/respaldos/espacio/edición de SQL Server.
8. Vínculo `Planilla.IdOc` (varchar) ↔ `CabOrdenCompra.IdOc` (int): no numéricos, huérfanas.
9. Estado de jobs y SharePoint (permisos, versionado).
10. Guardas BE de Planilla/Tesorería/OC; guard de rutas por menú en FE.
11. Origen de ventas ERP (`comercial/facturacion.tsx`).

## F. Elementos que serán afectados (cuando se construya; nada se tocó en 0A)
FE: nueva carpeta `controltributario/`, `AppRouter.tsx`, script de menú. BE: nuevo controller/servicio/jobs, `Program.cs`. BD: tablas `Trib*` (Fase 1), script de menú. Lectura de: `CxpDocumentos`, `Planilla`, `CabOrdenCompra`, `CuentaEmpleado`, `BancoPago`. Posible extensión: `Planilla` (empresa, nº comprobante) — **requiere aprobación**, afecta múltiples módulos.

## G. Decisiones que requieren aprobación
1. **Maestro de proveedores**: capa `TribProveedor` enlazada a `Empleado` cargo 10 vs. otro enfoque.
2. **Seguridad por empresa**: modelo usuario↔RUC y validación en BE.
3. **Modelo de obligación/control** y alcance del MVP.
4. **Cruce con conciliación y ventas**: viabilidad (falta vínculo BancoPago↔Planilla; ventas ERP sin ubicar).
5. **Evidencia**: guardar DriveId/ItemId y hash; estructura de carpetas por RUC.
6. **Empresa adquirente en Planilla**: ¿agregar columna o derivar de `BANCO_EMP`/proyecto?
7. **Contabilidad**: fuera de MVP.
8. **Ambiente de pruebas** (nunca JC_Db) antes de Fase 1.
9. **Infraestructura**: regularizar respaldos/log antes de auditorías masivas.
10. **Dependencias externas**: fuente de condición del RUC y TC SUNAT.
11. **Definición de "proveedor informal" y base del tope 10%** (por número y por monto).
12. Responsable tributario aprobador.

## H. Preparación de 0A-bis
Ejecutar por el usuario, en lectura y en ventana segura, `CONTROL_TRIBUTARIO_FASE0_consultas.sql` por bloques (primero metadatos, después los pesados), y pegar resultados. Con ellos se pasan los PV de la sección E a "Confirmado en BD" y se decide G1/G6.

> 0A terminada. No se inició 0A-bis.
