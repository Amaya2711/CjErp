import { apiRequest } from './http';

// Tracking en segundo plano. El servidor toma el empleado del token; estas llamadas lanzan Error si fallan
// (la cola de reintentos de backgroundLocationTask las captura).
export const startTrackingSessionRequest = async (body = {}) => {
  const data = await apiRequest('/tracking/session/start', { method: 'POST', body });
  return { success: true, ...data };
};

export const stopTrackingSessionRequest = async (body = {}) => {
  const data = await apiRequest('/tracking/session/stop', { method: 'POST', body });
  return { success: true, ...data };
};

export const sendTrackingPointsBatchRequest = async (body = {}) => {
  const data = await apiRequest('/tracking/points/batch', { method: 'POST', body, timeoutMs: 30000 });
  return { success: true, ...data };
};
