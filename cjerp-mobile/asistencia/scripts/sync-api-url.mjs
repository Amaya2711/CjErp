// Sincroniza con el backend de ESTA solucion la URL de produccion y el puerto de desarrollo, para que un cambio
// en el backend se refleje aqui sin tocar codigo de la app:
//   - URL de produccion : cjerp-mobile/shared/src/httpClient.ts (productionApiBaseUrl, la misma que usa la app de logistica)
//   - puerto de desarrollo: CjERP.Api/Properties/launchSettings.json (perfil "http": applicationUrl http://localhost:PUERTO)
// Escribe src/apiBase.generated.js. Corre solo antes de start/android/ios/build (ver package.json).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const destino = resolve(aqui, '../src/apiBase.generated.js');
const httpClient = resolve(aqui, '../../shared/src/httpClient.ts');
const launch = resolve(aqui, '../../../CjERP.Backend/CjERP.Api/Properties/launchSettings.json');

const leer = (ruta) => { try { return readFileSync(ruta, 'utf8'); } catch { return null; } };

let produccion = null;
const ts = leer(httpClient);
if (ts) produccion = ts.match(/productionApiBaseUrl\s*=\s*"([^"]+)"/)?.[1] ?? null;

let puertoDev = null;
const ls = leer(launch);
if (ls) {
  try {
    const perfil = JSON.parse(ls.replace(/^﻿/, '')).profiles?.http?.applicationUrl ?? '';
    const m = perfil.match(/http:\/\/localhost:(\d+)/);
    puertoDev = m ? Number(m[1]) : null;
  } catch { puertoDev = null; }
}

if (!produccion || !puertoDev) {
  // Fuera de la solucion (o archivos movidos) se conserva el archivo generado que ya esta versionado.
  console.warn('[sync-api-url] No se pudo leer el backend de la solucion; se conserva src/apiBase.generated.js.');
  process.exit(0);
}

writeFileSync(destino,
`// GENERADO por scripts/sync-api-url.mjs a partir del backend de la solucion. No editar a mano.
export const PRODUCTION_API_BASE_URL = '${produccion}';
export const DEV_API_PORT = ${puertoDev};
`);
console.log(`[sync-api-url] produccion=${produccion} puertoDev=${puertoDev}`);
