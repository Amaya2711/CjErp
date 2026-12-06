import { Platform } from 'react-native';
import { DEV_API_PORT, PRODUCTION_API_BASE_URL } from './apiBase.generated';

// Raiz de la API del backend de la solucion (CjERP.Api), con el sufijo /api.
// La URL de produccion y el puerto de desarrollo NO se editan aqui: salen del backend (scripts/sync-api-url.mjs).
// Para probar contra otro servidor: EXPO_PUBLIC_API_BASE_URL (p. ej. http://192.168.1.20:5015/api en un celular fisico).
const isProductionBuild = typeof __DEV__ !== 'undefined' ? !__DEV__ : false;

const defaultLocalBaseUrl = Platform.select({
  android: `http://10.0.2.2:${DEV_API_PORT}/api`, // emulador Android -> PC
  default: `http://localhost:${DEV_API_PORT}/api`,
});

export const BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL || '').trim()
  || (isProductionBuild ? PRODUCTION_API_BASE_URL : defaultLocalBaseUrl);

// Codigo de aplicacion (SegApp.CodigoApp) con el que esta app inicia sesion.
export const APP_CODIGO = 'MOB_ASISTENCIA';
// Prefijo de los endpoints de esta app en el backend.
export const ASISTENCIA_API = `${BASE_URL}/mobile/asistencia`;
