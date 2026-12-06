import { ASISTENCIA_API } from '../config';

// Sesion en memoria: el token del login unico del ERP. No se guarda la clave.
let session = { token: null };
let onUnauthorized = () => {};

export const setSessionToken = (token) => { session = { token: token || null }; };
export const clearSessionToken = () => { session = { token: null }; };
/** App.js registra que hacer ante un 401 (sesion vencida): volver al login. */
export const setUnauthorizedHandler = (handler) => { onUnauthorized = handler || (() => {}); };

const DEFAULT_TIMEOUT_MS = 15000;

/**
 * Llama a un endpoint de /api/mobile/asistencia. Devuelve el contenido de `data` del sobre { success, message, data }.
 * Lanza Error con el mensaje del servidor (message) si la respuesta no es 2xx o success=false.
 */
export const apiRequest = async (path, { method = 'GET', body, query, timeoutMs = DEFAULT_TIMEOUT_MS, headers = {} } = {}) => {
  const params = query ? new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString() : '';
  const url = `${ASISTENCIA_API}${path}${params ? `?${params}` : ''}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const payload = await res.json().catch(() => null);
    if (res.status === 401) {
      clearSessionToken();
      onUnauthorized();
      throw new Error('Su sesión terminó. Ingrese de nuevo.');
    }
    if (!res.ok || payload?.success === false) {
      const detail = payload?.message
        || (res.status === 403 ? 'No tiene permiso para esta operación.' : null)
        || `Error HTTP ${res.status}`;
      const error = new Error(detail);
      error.status = res.status;
      throw error;
    }
    return payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload;
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('El servidor tardó demasiado en responder. Intente de nuevo.');
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
};
