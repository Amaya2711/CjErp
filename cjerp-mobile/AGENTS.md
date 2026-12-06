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
al VALIDADOR de la lista que devuelve `dbo.sp_ListarValidadorLogistica` (empleados con perfil 82; se excluye a quien despacha) y, con todo lo
obligatorio completo, «Autorizar despacho» llama a `POST /despachar` con `idValidador`. NO hay clave del validador (decisión 2026-12-04: se
identifica por su IdEmpleado). El servidor exige que el id esté en ese procedimiento y sea distinto de quien despacha (400, nunca 401/403, para no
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
