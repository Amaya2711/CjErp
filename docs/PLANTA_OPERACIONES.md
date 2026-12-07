# Planta (`/planta/principal`) — migración de FrmPlanta

PV = pendiente de validación. Los SP están en `CjERP.Backend/Database/Planta/` y **no se han ejecutado** en la BD real.

## Equivalencia con el sistema antiguo
| Pestaña VB | Pestaña web | SP de lectura | SP de escritura |
|---|---|---|---|
| Solicitud (+ Grabar material) | Solicitud | `sp_Planta_Catalogos` | `sp_Planta_Solicitud_Registrar`, `sp_Planta_Material_Guardar` |
| X Asignar | x Asignar (estado 1→2) | `sp_Planta_Consultar` | `sp_Planta_Etapa_Grabar` |
| X Requerir (+ Cargar presupuesto masivo) | x Requerir (2→6) | idem | idem + `sp_Planta_Linea_Actualizar` |
| X Comprar (+ OC propias / totales) | x Comprar (6→7, fila por OC) | + `sp_Planta_OrdenCompra_Listar` | idem |
| X Recepcionar | x Recepcionar (7→9) | | |
| X Fabricar | x Fabricar (9→10, crea lote de galvanizado) | | |
| X Galvanizar | x Galvanizar (10→12) | | |
| X Despachar | x Despachar (12→14) | | |
| Dashboard (DevExpress) | Dashboard | `sp_Planta_Dashboard_Resumen` | |
| Reporte (+ Rechazar) | Reporte | `sp_Planta_Consultar` (REPORTE), `sp_Planta_Anexo_Listar` | `sp_Planta_Rechazar` |

## Mejoras ya incluidas (defectos del VB corregidos)
1. **SQL concatenado → parámetros/JSON** (el VB armaba cada INSERT/UPDATE con `&`; inyección y fallos con comillas).
2. **Transacciones**: el VB hacía decenas de comandos sueltos; un error dejaba solicitudes a medias.
3. **Correlativos atómicos** (solicitud 8…, galvanizado 6…): el VB leía el máximo y escribía al final; el de galvanizado **nunca se incrementaba** y la cabecera solo se creaba si la primera fila de la grilla estaba marcada.
4. **"Avanzar lo mío"**: el VB pasaba de estado *todo* lo que tuviera `usuariomod = yo` y el estado N (podía mover líneas de otras sesiones). Ahora solo las líneas enviadas, bloqueadas y verificadas en su estado.
5. **Clave de línea con OC**: desde Recepcionar hay una fila por OC; el VB actualizaba por `NroSolicitud+Posicion` y pisaba todas las OC de la línea. Ahora `NroSolicitud+Posicion+IdOcRel`.
6. **Validaciones reales**: Despachar validaba dos veces la fecha y nunca la imagen; fechas fin ≥ inicio; cantidad > 0; fecha de entrega ≥ hoy; anexo obligatorio; motivo obligatorio al rechazar.
7. **Auditoría** de cada cambio (`AuditoriaCambios`, módulo PLANTA), que el VB no tenía.
8. Una solicitud = un sitio (el VB tomaba el cliente de la primera línea para la cabecera pero permitía mezclar).
9. Fechas ISO (el VB usaba `MM/dd/yyyy` en texto), estados en lista blanca, `Exportar a XLS` en todas las grillas (DataGridPro), filtros por sitio/solicitud/responsable en todas las etapas, grilla agrupada por solicitud.
10. Rechazar acepta varias solicitudes y revierte el ajuste de `MaterialStock`.
11. Bug del VB en la exportación: Galvanizado y Despacho exportaban la grilla cambiada.

## Propuestas pendientes (no hechas, requieren decisión)
- **Cantidad por OC** en Comprar: hoy cada OC copia la cantidad completa de la línea (como el VB). Propuesta: repartir la cantidad entre OC.
- **Correos con PDF** (VB: solicitud y requerimiento): migrar con `ISmtpMailSender` + QuestPDF como en Logística (destinatarios en `Constante`).
- **Permisos por pestaña**: el VB usa `Acceso_Perfil` (idarea 26) y casos especiales de cargo/empleado (84, 64, 102…). Propuesta: `SegPermisoAccion` (`tab.asignar`, …) como `descansomedico`.
- **Estado de stock en Requerir** (VB exigía elegirlo pero no lo guardaba): definir si se guarda y dónde.
- **Estado de fabricación automático** al poner la fecha fin (VB lo forzaba a 5).
- **Anexos desde la línea** (agregar anexos después de crear la solicitud) y vista previa de imágenes.
- **Alertas de entrega** (VB pintaba rojo si faltaban < 5 días; hoy se resalta la fecha) y notificación por WhatsApp/correo de líneas vencidas.
- **Unificar** `DetPlanta` padre/hija de compra: hoy la fila padre queda en estado 7 para siempre (compatibilidad con el VB); se oculta en Reporte/Dashboard.
- Índices sugeridos: `DetPlanta(IdEstado, FechaEntrega)`, `DetPlanta(NroSolicitud, Posicion)`, `DetPlantaDoc(NroSolicitud, Posicion)`.

## Para poner en marcha
1. Revisar y ejecutar `Database/Planta/01…09` (en ese orden) en un entorno de prueba; confirmar columnas reales (`DetPlanta`, `CabPlanta`, `DetPlantaDoc`, `CabGalvanizado`, `DetGalvanizado`, `Kardex`, `MovMaterial`) y los perfiles 16/18/19.
2. Configurar `SharePoint:FolderPaths:planta` en el servidor.
3. Asignar el menú a perfiles/roles desde Seguridad / Menú.
