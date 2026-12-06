// Cliente de /api/mobile/asistencia del backend de la solucion (reemplaza al backend Node de Cj_Movil_Empleados).
// Se conservan los nombres y las formas de respuesta que ya esperan las pantallas: arreglo para el mes,
// { error: true, message } ante fallo, etc. El empleado lo determina el servidor por el token (se ignora codEmp/usuarioAct).
import { apiRequest } from './http';

const fallo = (error) => ({ error: true, message: error?.message || String(error) });

export const getAsistencia = async ({ fechaAsistencia } = {}) => {
  try {
    return await apiRequest('', { query: { fechaAsistencia } });
  } catch (error) {
    return fallo(error);
  }
};

export const registerAsistencia = async ({ tipo, lat, lon, accuracy, fechaAsistencia, comentario, estadoMarcacion, estadoSalida, imagenBase64 } = {}) => {
  try {
    const body = { tipo, fechaAsistencia };
    if (typeof comentario !== 'undefined') body.comentario = String(comentario || '').slice(0, 250);
    if (typeof lat !== 'undefined' && typeof lon !== 'undefined') { body.lat = lat; body.lon = lon; }
    if (typeof accuracy !== 'undefined') body.accuracy = accuracy;
    if (typeof estadoMarcacion !== 'undefined') body.estadoMarcacion = estadoMarcacion;
    if (typeof estadoSalida !== 'undefined') body.estadoSalida = estadoSalida;
    if (typeof imagenBase64 !== 'undefined') body.imagenBase64 = imagenBase64;
    // La subida de la foto puede tardar mas que una consulta.
    const data = await apiRequest('/register', { method: 'POST', body, timeoutMs: 60000 });
    return {
      success: true,
      imagen: data?.imagen ?? null,
      imageUpload: { success: data?.imagenSubida === true, error: data?.advertencia ?? null },
      trackingSession: data?.trackingSessionId ? { sessionId: data.trackingSessionId } : null,
      warning: data?.advertencia ?? null,
    };
  } catch (error) {
    return fallo(error);
  }
};

export const validarListadoDiario = async ({ usuarioCre } = {}) => {
  try {
    const data = await apiRequest('/listado-diario', { method: 'POST', body: { usuarioCre } });
    return { success: true, data: Array.isArray(data) ? data : [] };
  } catch (error) {
    return fallo(error);
  }
};

export const getConstanteOficinas = async () => {
  try {
    const data = await apiRequest('/constante-oficinas');
    return { success: true, valorFin: data?.valorFin ?? null, data: data?.filas ?? [] };
  } catch (error) {
    return fallo(error);
  }
};
