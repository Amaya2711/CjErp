import { httpClient } from "@cjerp/shared";
import type { FiltroRelacion } from "./despachosApi";
import type { Agencia, EnvioLinea } from "./enviosApi";

export { reducirImagen } from "./despachosApi";

/** Endpoints reales del backend: CjERP.Api/Controllers/Mobile/MobileLogisticaExcedentesController.cs. No inventar otros. */
const BASE = "/mobile/logistica/excedentes";

/** Misma forma que las líneas de envío (el SP de excedentes devuelve las mismas columnas); IdEstado = 15, 17 o 25. */
export type ExcedenteLinea = EnvioLinea;

export const consultarExcedentes = (solicitudes?: string, relacion?: FiltroRelacion | null) =>
  httpClient.get<ExcedenteLinea[]>(BASE, {
    params: {
      solicitudes: solicitudes?.trim() || undefined,
      idCliente: relacion ? Number(relacion.idCliente) : undefined,
      idProyecto: relacion ? Number(relacion.idProyecto) : undefined,
      idSite: relacion ? relacion.idSite : undefined,
      correSite: relacion ? Number(relacion.correlativo) : undefined,
    },
  });

/** Mismo catálogo cliente-proyecto-site del ERP web, con el permiso del menú de excedentes. */
export const listarFiltrosExcedente = () => httpClient.get<FiltroRelacion[]>(`${BASE}/filtros`);

export const listarAgenciasExcedente = () => httpClient.get<Agencia[]>(`${BASE}/agencias`);

/** Alta de una agencia nueva (nombre y RUC de 11 dígitos obligatorios; el servidor rechaza nombres o RUC repetidos). */
export const crearAgenciaExcedente = (nombre: string, ruc: string) => httpClient.post<Agencia>(`${BASE}/agencias`, { nombre, ruc: ruc.trim() });

/** Sube la foto del excedente a SharePoint (nombre EXCE_nroguia_id) y devuelve la ruta para registrar. */
export const subirImagenExcedente = (archivo: File, nroGuia: string) => {
  const form = new FormData();
  form.append("archivo", archivo);
  form.append("nroGuia", nroGuia);
  return httpClient.post<{ fileName: string; fileUrl: string; storagePath: string }>(`${BASE}/imagen`, form, { timeout: 120000 });
};

/** Sube la foto de UNA línea (nombre EXCE_solicitud_posicion_id). Su ruta va en `imagen` de esa línea y termina en DetSolicitud.ImagenExcedente. */
export const subirImagenExcedenteLinea = (archivo: File, nroSolicitud: string, posicion: string) => {
  const form = new FormData();
  form.append("archivo", archivo);
  form.append("nroSolicitud", nroSolicitud);
  form.append("posicion", posicion);
  return httpClient.post<{ fileName: string; fileUrl: string; storagePath: string }>(`${BASE}/imagen`, form, { timeout: 120000 });
};

export type RegistrarExcedente = {
  items: { nroSolicitud: string; posicion: string; imagen?: string }[];
  nroGuia: string;
  idAgencia: number;
  /** Foto general (opcional): la usan las líneas que no tienen foto propia. */
  imagenExcedente?: string;
};

/** Registra la guía de retorno, la agencia de retorno y la foto: las líneas pasan a «recojo de excedentes» (28). */
export const registrarExcedente = (payload: RegistrarExcedente) => httpClient.post<{ procesadas: number }>(`${BASE}/registrar`, payload);

/** Descarga una imagen de logística (foto del despacho o del excedente): el servidor decide si está en el sistema antiguo o en SharePoint. */
export const descargarImagenExcedente = (referencia: string) =>
  httpClient.get<Blob>(`${BASE}/imagen`, { params: { ref: referencia }, responseType: "blob" });
