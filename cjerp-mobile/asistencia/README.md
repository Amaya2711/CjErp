# CJ Asistencia (móvil, trabajadores de campo)

App Expo (React Native) para marcar INGRESO/SALIDA con GPS y foto, y seguir la ruta en segundo plano.
Forma parte de la solución CJ ERP: usa el login único (`POST /api/auth/login`, app `MOB_ASISTENCIA`) y los endpoints `api/mobile/asistencia/*` del backend `CjERP.Backend`.
**Acceso: todo usuario y empleado activos** (`Usuario.IdEstado = 1` y `EmpleadoCj.IdActivo`, NULL = activo). No hay rol, cargo ni permiso que asignar.

## Desarrollo
```
cd cjerp-mobile/asistencia
npm install
npm start            # antes sincroniza URL/puerto del backend (scripts/sync-api-url.mjs)
```
- Emulador Android: usa `http://10.0.2.2:<puerto del backend>/api` (puerto leído de `launchSettings.json`, perfil `http`).
- Celular físico: `EXPO_PUBLIC_API_BASE_URL=http://<IP de la PC>:5015/api npm start`.
- Producción: la URL sale de `cjerp-mobile/shared/src/httpClient.ts` (`productionApiBaseUrl`).

## Antes de usarla (BD, aprobar y ejecutar a mano)
1. `CjERP.Backend/Database/Mobile/Asistencia/01_tablas_tracking.sql` (solo si no existen ya las tablas de tracking).
No se necesita ningún otro script ni asignar roles.

## Origen
Copiada de `Cj_Movil_Empleados/mobile-app-fresh`. Se quitaron las pantallas heredadas no usadas (aprobación de pagos, reportes, OC) y el backend Node.
El repo antiguo y su backend en Railway siguen intactos hasta que se decida retirarlos.
