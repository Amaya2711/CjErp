# cjerp-mobile — reglas para todas las apps móviles

Apps móviles de CJ ERP. Cada subcarpeta es una app (`logistica/`, futuras `externos/`, …) y todas
comparten `shared/` (login, sesión, cliente HTTP). El único web es `../cjerp-frontend`.
Reglas generales del sistema: `../AGENTS.md`.

## Reglas obligatorias

1. **La app no tiene lógica de negocio propia.** Toda regla, validación y permiso vive en el
   backend (`../CjERP.Backend`). La app solo muestra datos y envía acciones.
2. **No inventar endpoints ni reglas.** Solo se usan endpoints que existen en el backend. Si falta
   uno, se deja un `TODO(backend)` y se avisa; no se simula ni se calcula en el cliente.
3. **Login único:** `POST /api/auth/login` (vía `@cjerp/shared`). No crear otro login, no validar
   clave en la app, no guardar la clave.
4. **Permisos:** el control real es del servidor con `[RequiereMenu("CODIGO_MENU", MenuAccion, cargos)]`
   (`CjERP.Api/Authorization`). Ocultar botones en la app es solo cortesía de interfaz. Los endpoints
   móviles viven en `CjERP.Api/Controllers/Mobile/` bajo `api/mobile/<app>/...`.
5. **Cargos:** `IdCargo` 50 = empleado, 51 = externo (misma tabla EmpleadoCj). Los menús móviles se
   asignan a roles propios (p. ej. "Móvil Logística"), **nunca** al rol estándar (lo comparten ambos cargos).
6. **Montos:** nunca convertir a soles; se muestran en la moneda real (ver memoria `regla-montos-moneda-real`).
7. Respuestas de la API: `{ success, message, data }`; `httpClient` ya desenvuelve `data` y lanza error
   con el mensaje del servidor. Usar `getErrorMessage()` para mostrarlo.
8. Sesiones: el backend admite VARIAS sesiones simultáneas por usuario (cada login crea un SessionId; ActiveUserSessionService). Entrar al móvil NO cierra la web.
9. UI móvil: tarjetas/listas, no tablas anchas; inputs de 16 px; respetar safe-area.

## Desarrollo

```
cd cjerp-mobile
npm install
npm run dev:logistica        # http://localhost:5174 (y http://IP-DE-LA-PC:5174 desde el celular)
```

En desarrollo la API es `http://<host>:5015/api` (backend local). Para probar desde el celular,
agregar el origen `http://IP-DE-LA-PC:5174` a `Cors:AllowedOrigins` de `appsettings.Development.json`
(archivo local, ignorado por git). **No tocar el CORS de producción sin aprobación**; la app
empaquetada con Capacitor necesitará `https://localhost` (Android) y `capacitor://localhost` (iOS).

## Login y aplicaciones (shared + logistica/LoginPage)

Un mismo usuario puede tener acceso a la web y a una o varias apps móviles. El login recibe la **aplicación** (`app`; la web no la envía y
vale `WEB`) y el backend elige el rol **de esa aplicación**; nunca se "tantea" el rol:
- `SegApp` (catálogo: `WEB`, `MOB_LOGISTICA`, futuras `MOB_xxx`; `CargosPermitidos`) y `SegRolApp` (a qué apps pertenece cada rol; un rol sin fila
  pertenece a `WEB`, así los roles actuales no se migran). Script `CjERP.Backend/Database/Seguridad/02_SegApp_SegRolApp.sql` (+ `sp_SegRolApp_Asignar`).
- `AuthService.LoginAsync`: web = comportamiento de siempre (rol web más antiguo, ignorando los roles de apps móviles); app móvil = valida, **antes
  de crear la sesión**, app activa, `Usuario.IdEstado = 1`, `IdCargo` permitido (EmpleadoCj) y un rol activo de esa app. Falla con **403** y motivo
  (`AccesoAplicacionException`); credenciales malas = **401** genérico.
- El JWT lleva el claim `App`; `[RequiereMenu(app, menu, acción)]` exige que coincida, que el usuario siga activo y que alguno de sus roles de esa app
  tenga el permiso (lee la BD, caché 60 s). Un token de una app no sirve en otra.
- La app llama `setAppCodigo("MOB_LOGISTICA")` al arrancar. Validaciones de pantalla: usuario obligatorio; clave obligatoria y máx. 10 caracteres
  (`@pClave NVARCHAR(10)`). Mensajes: 401 «Usuario o contraseña incorrectos.»; 403 = motivo del servidor; 429 / red / timeout / 5xx con mensajes propios.
  Un 401 con sesión abierta, un JWT vencido o la inactividad dejan un aviso que el login muestra una vez. Solo se recuerda el último usuario.
- Para dar acceso a una app: crear el rol → `EXEC dbo.sp_SegRolApp_Asignar @IdRol, 'MOB_LOGISTICA'` → darle el menú `MOB_LOG_DESPACHOS` → asignarlo al
  usuario (Seguridad **agrega**, no reemplaza el rol de la web).
- Hallazgos del login web (no corregidos, la web depende de ellos): no valida `Usuario.IdEstado`; clave en texto plano de ≤ 10 caracteres; crea
  ESTANDAR-ESTANDAR si el usuario no tiene perfil-rol web; `LoginResponseDto.IdCargo` solo se llena en apps móviles (el SP no lo devuelve).

## App logistica: x Despachar

Reglas del flujo (decisiones aprobadas, sistema antiguo y anomalías): `../docs/mobile/despachos-reglas-legado.md`.
Endpoints: `api/mobile/logistica/despachos` (`MobileLogisticaDespachosController`): GET (pendientes), GET `series`,
POST `imagen`, POST `despachar`, POST `rechazar`. Permisos por acción: Ver / Editar / Aprobar sobre `MOB_LOG_DESPACHOS`.
Reglas que la app NO decide (las valida el backend/SP): foto obligatoria, serie obligatoria en equipos (40), cantidad
parcial solo en no equipos (la diferencia vuelve a Disponible), motivo obligatorio al rechazar.
Rol a crear en Seguridad / Roles: "Despachador móvil".
**Menú principal (2026-12-04):** `/` = menú de Logística (`MenuPrincipal.tsx`) con una opción por etapa: **X DESPACHAR** (`/despachar`, `/despachar/solicitud/:nro`,
`/despachar/resumen`; pestañas Menú / Despacho / Resumen) y **X ENVIAR** (`/enviar`, `/enviar/solicitud/:nro`, `/enviar/resumen`; ver `docs/mobile/despachos-reglas-legado.md` §10: pestañas Envío / Resumen con los datos de la guía de remisión, sin validador).
Cada etapa nueva = una opción del menú, su ruta, su menú en `SegMenu` (p. ej. `MOB_LOG_ENVIOS`) y sus permisos en el rol.

**Flujo en 2 pestañas (decidido 2026-12-01):** «Despacho» (lista → detalle de la solicitud; serie/escáner, observación, foto) y «Resumen».
En el detalle, «Agregar al resumen» NO despacha: guarda la línea en el celular (`src/preparados.tsx`, localStorage por usuario). En «Resumen» se elige
al VALIDADOR de la lista que devuelve `dbo.sp_ListarValidadorLogistica` (empleados con perfil 82; incluye a quien despacha, que puede ser su propio validador, decisión 2026-12-14) y, con todo lo
obligatorio completo, «Autorizar despacho» llama a `POST /despachar` con `idValidador`. NO hay clave del validador (decisión 2026-12-04: se
identifica por su IdEmpleado). El servidor exige que el id esté en ese procedimiento (puede ser quien despacha) (400, nunca 401/403, para no
cerrar la sesión). El validador se guarda en `CabSolicitud.IdValidador2`: **`IdValidador` NO** (es el aprobador, lo escribe
`sp_Logistica_Solicitud_Aprobar`; 4.225 filas lo tienen). El rechazo sigue siendo inmediato (no pasa por el resumen).

**Alcance (decidido 2026-12-01, reemplaza la regla anterior de solo lectura):** la app LEE y OPERA (despachar / rechazar) solicitudes de
AMBOS sistemas. `CabSolicitud.IdWeb = 1` (`esSistemaNuevo`) es solo REFERENCIA (etiqueta y filtro `origen`). Diferencia solo en el
stock, dentro de `sp_Logistica_Despacho_Grabar/Rechazar` (script 25): IdWeb = 1 usa `sp_Stock_Mover` (libro); IdWeb NULL mueve las colas
de `MaterialStock` (Enviado +, Despachado −, diferencia a Disponible), igual que el VB, sin validar saldo de la cola.

## Pendiente / decisiones abiertas

- Empaquetado Capacitor (Android/iOS) y almacenamiento seguro (`setStorage()` en `shared/src/storage.ts`).
- Escaneo de código de barras para la serie (hoy se escribe o se elige de la lista).
- Configurar `SharePoint:FolderPaths:despachos` y ejecutar `Database/Logistica/25` (tras 24) y el menú móvil.
- Reutilizar la infraestructura móvil existente: `api/mobile/version`, `dispositivos`, `comunicaciones`.
- SQL del menú: `../CjERP.Backend/Database/Mobile/Logistica/00_menu_mobile_despachos.sql` (no ejecutado).

## App gerencia: aprobar pagos (APROBAR / RE-APROBAR / % FICTICIO > 70 / HORMIGA)

App `MOB_GERENCIA` (`gerencia/`, puerto 5175, `npm run dev:gerencia`). Réplica móvil de las bandejas **Aprobar** (Planilla.Estado 0) y **Re-aprobar** (6) de
`/finanzas/tesoreria/pagos_v2`. Menú principal con una opción por bandeja; cada opción = un menú de `SegMenu` (`MOB_GER_APROBAR`, `MOB_GER_REAPROBAR`,
  `MOB_GER_FICTICIO`, `MOB_GER_HORMIGA`). **HORMIGA** = Estado 10 con % Ficticio <= 70 (aprobar = codEstado 1; sin Regularizar). **% FICTICIO > 70** = estados 6 y 10 con
  % Ficticio > 70, agrupada por estado de planilla: Re-aprobar procesa cada recibo según su estado (6 → 6, 10 → 1); Regularizar solo los de estado 6 (el cliente envía
  `estado` de cada recibo y el SP revalida la transición).
- **Permisos como logística:** el rol "GERENCIA MOVIL" solo da pertenencia a la app; cada opción se da por **permiso individual por empleado**
  (Seguridad / Permisos de acciones, tipo menú): *Ver* = entrar y consultar, *Ejecutar* = aprobar/re-aprobar/rechazar/observar. `RequiereMenuAttribute`
  trata `MOB_GER_*` como `MOB_LOG_*` (`soloIndividual`). No todos los usuarios de la app ven ambas opciones. `SegApp.CargosPermitidos = '50'`.
- Backend: `Controllers/Mobile/MobileGerenciaAccesoController.cs` (`api/mobile/gerencia`: `menus`, `acceso`) y `MobileGerenciaPagosController.cs`
  (`api/mobile/gerencia/pagos`: `aprobar` / `reaprobar` / `hormiga` / `ficticio` (listas), `aprobar/contador`, `detalle/{resumen|suma-responsable|historial-sitio|historial-oc}`, y
  acciones `{aprobar|reaprobar}/{aprobar|reaprobar|rechazar|observar}` `hormiga/{aprobar|rechazar|observar}`, `ficticio/{reaprobar|rechazar|observar|regularizar}` y `{aprobar|reaprobar}/regularizar`). Reutiliza `IPlanillaConsultaService` (`pagos-v1`, `planilla-ot-resumen`,
  `planilla-oc-resumen`) y `IPlanillaService.ProcesarAprobacionMasivaAsync`: mismos SP que la web. El **código de estado lo decide el servidor**
  (aprobar 10, re-aprobar 6, observar 2, rechazar 3; regularizar = aprobar 10 (en APROBAR) o re-aprobar 6 (en RE-APROBAR) con `idRegularizar = 1`, no genera depósito); observar/rechazar exigen motivo; bloques de 40. El % Ficticio y el consumo de OC se calculan en el
  servidor igual que `pagos_v2` (Re-aprobar oculta los de % Ficticio > 70, como la web).
- SQL (no ejecutado): `../CjERP.Backend/Database/Mobile/Gerencia/00_app_menus_gerencia.sql` (SegApp, rol, perfil y los menús APROBAR/RE-APROBAR; requiere `Seguridad/02`)
  y `01_menus_hormiga_ficticio.sql` (menús HORMIGA y % FICTICIO).
- Lo que **no** hay aún (siguientes pasos): Exportar, Observadas/Total Órdenes, cambio manual de estado, edición del gasto, tipos de
  cambio editables (el servidor usa los valores por defecto de la web: 3.50 / 3.80 / 0.057 / 0.0010 — `TODO(backend)`: tomarlos de una constante).
- Diferencias deliberadas con la web: la lista llega completa y se pagina en el celular (40 en 40); Resumen muestra consumo de OT/OC sin el detalle de
  conversión por moneda; «Suma resp.» muestra los recibos del responsable con su total por moneda real.

## Varias apps móviles: una carpeta por app
Estructura: `cjerp-mobile/shared` (código común) y `cjerp-mobile/<app>` (una carpeta por app: `logistica`, mañana `externos`, etc.). Cada app es
independiente: su propio `package.json`, `vite.config.ts` (puerto propio: logistica 5174, la siguiente 5175…), `vercel.json`, código de aplicación
en `SegApp` (`MOB_<APP>`, ver «Login y aplicaciones») y su propio proyecto de Vercel.
Para crear una app nueva:
1. Copiar la carpeta de una app existente a `cjerp-mobile/<app>` y renombrar en su `package.json` (`cjerp-mobile-<app>`); cambiar `setAppCodigo("MOB_<APP>")` en `main.tsx` y el puerto en `vite.config.ts`.
2. Agregarla a `workspaces` y los scripts `dev:<app>` / `build:<app>` en `cjerp-mobile/package.json`; ajustar `-w <app>` en su `vercel.json`.
3. BD: fila en `SegApp` (+ cargos permitidos), rol propio ligado con `sp_SegRolApp_Asignar`, menú `MOB_<APP>_*` y `[RequiereMenu("MOB_<APP>", ...)]` en sus controladores.
4. Vercel: proyecto nuevo sobre el mismo repositorio con **Root Directory = `cjerp-mobile/<app>`** (la configuración de build ya viaja en su `vercel.json`;
   debe estar activo «Include source files outside of the Root Directory», que es el valor por defecto, porque usa `../shared`).
   Ignored Build Step recomendado (solo reconstruye si cambia la app o `shared`): `git diff --quiet HEAD^ HEAD -- . ../shared`.
El backend (Railway) y la BD son únicos y los comparten el ERP web y todas las apps: un cambio en `CjERP.Backend` afecta a todas.

## Excepción: `asistencia/` (Expo / React Native, no es web)
`asistencia/` es la app nativa de asistencia remota de trabajadores de campo (antes el repo aparte `Cj_Movil_Empleados`). Es la única app que NO usa
Vite/React 19 ni `shared/` (Expo 51 usa React 18 y módulos nativos), por eso **no está en `workspaces`** y se instala por separado (`cd asistencia && npm install`).
- Backend: solo `api/mobile/asistencia/...` (`MobileAsistenciaController`), app `MOB_ASISTENCIA`. **Abierta a todo usuario activo**: sin rol, cargo ni menú (`AppsAbiertasAUsuariosActivos` en `AuthService` + `[RequiereAppActiva]`); solo se valida `Usuario.IdEstado = 1` y `EmpleadoCj.IdActivo` (NULL = activo). No crear rol ni SegApp para ella. SQL (solo tablas de tracking) en `../CjERP.Backend/Database/Mobile/Asistencia/` (no ejecutado).
- La URL de producción y el puerto de desarrollo del backend NO se editan en la app: `asistencia/scripts/sync-api-url.mjs` los lee de `shared/src/httpClient.ts` y de
  `CjERP.Api/Properties/launchSettings.json` y genera `src/apiBase.generated.js` (corre solo en `npm start/android/ios/build`). Si cambia el backend, se actualiza ese archivo con `npm run sync-api`.
- No copiar el `.env` del repo antiguo: su `EXPO_PUBLIC_API_BASE_URL` apuntaba al backend Node y pisaría la URL del backend de la solución.
- El empleado sale siempre del token (claim `CodEmp`), nunca del cuerpo de la petición.

## App ti (2026-12-31; PV: sin probar escrituras en BD real)
`cjerp-mobile/ti` (`npm run dev:ti`, puerto 5176): login con usuario y clave de `dbo.Usuario` (login único, `setAppCodigo("MOB_TI")`). Opciones de soporte, cada una con permiso INDIVIDUAL por empleado (`[RequiereMenu]` trata `MOB_TI_*` como solo individual; Ver = consultar, Ejecutar = modificar): `MOB_TI_ESTADOS` (cambiar `Planilla.Estado` vía `sp_Planilla_CambiarEstadoManual`; no permite asignar 4 PAGADO ni tocar pagados), `MOB_TI_TAREAS` (alta en `Constante` campo `TAREA`), `MOB_TI_MONTOS` (Subtotal/IGV/Total/MontoRetencion/TotalPagar en su moneda real; advertencias de coherencia a confirmar; no modifica pagados). Todo con motivo obligatorio y auditoría (`AuditoriaCambios`, Modulo `TI`). Backend: `MobileTiAccesoController` (`api/mobile/ti/acceso|menus`), `MobileTiScriptsController` (`api/mobile/ti/scripts/*`) → `ITiScriptsService`/`TiScriptsService`. SQL: `CjERP.Backend/Database/Mobile/TI/00_app_menus_ti.sql` y `01_menus_scripts_ti.sql` (ejecutados en JC_Db el 2026-12-31). PV: si otras tablas (p. ej. DetOrdenCompra) dependen de los montos de Planilla; TotalPagar puede incluir detracción.
