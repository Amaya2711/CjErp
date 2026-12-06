import { httpClient } from "@cjerp/shared";
import type { FiltroRelacion } from "./despachosApi";

export { reducirImagen } from "./despachosApi";

/** Endpoints reales del backend: CjERP.Api/Controllers/Mobile/MobileLogisticaEnviosController.cs. No inventar otros. */
const BASE = "/mobile/logistica/envios";

export type EnvioLinea = {
  nroSolicitud: string;
  pedidoSap?: string | null;
  correlativo?: string | null;
  posicion: string;
  codPap?: string | null;
  nombreMaterial?: string | null;
  unidadMedida?: string | null;
  esEquipo: boolean;
  /** Cantidad despachada: es la que se envía (en envío no hay cantidad parcial). */
  cantSap: number;
  serie?: string | null;
  observacion?: string | null;
  /** Foto del despacho: código numérico del sistema antiguo o ruta de SharePoint (sistema nuevo). */
  rutaImagen?: string | null;
  origenImagen?: "ANTIGUO" | "NUEVO" | null;
  idEstado: number;
  nomEstado?: string | null;
  idCliente?: number | null;
  idProyecto?: number | null;
  idSite?: string | null;
  correSite?: number | null;
  tipoTrabajo?: string | null;
  nombreSite?: string | null;
  nombreProyecto?: string | null;
  nombreCliente?: string | null;
  fechaCreacion?: string | null;
  fechaSolicitud?: string | null;
  fechaAprobar?: string | null;
  fechaDespacho?: string | null;
  solicitante?: string | null;
  esSistemaNuevo: boolean;
  /** Solo en x Recojer: datos del retorno del excedente ya registrado. */
  nroGuiaExce?: string | null;
  fechaExce?: string | null;
  imagenExcedente?: string | null;
  agenciaRetorno?: string | null;
};

export const consultarEnvios = (solicitudes?: string, relacion?: FiltroRelacion | null) =>
  httpClient.get<EnvioLinea[]>(BASE, {
    params: {
      solicitudes: solicitudes?.trim() || undefined,
      idCliente: relacion ? Number(relacion.idCliente) : undefined,
      idProyecto: relacion ? Number(relacion.idProyecto) : undefined,
      idSite: relacion ? relacion.idSite : undefined,
      correSite: relacion ? Number(relacion.correlativo) : undefined,
    },
  });

/** Mismo catálogo cliente-proyecto-site del ERP web, con el permiso del menú de envíos. */
export const listarFiltrosEnvio = () => httpClient.get<FiltroRelacion[]>(`${BASE}/filtros`);

export type Agencia = { idAgencia: number; nombre: string; ruc?: string | null };
export const listarAgencias = () => httpClient.get<Agencia[]>(`${BASE}/agencias`);

/** Alta de una agencia nueva (nombre obligatorio; RUC opcional de 11 dígitos). El servidor rechaza nombres o RUC repetidos. */
export const crearAgencia = (nombre: string, ruc?: string) =>
  httpClient.post<Agencia>(`${BASE}/agencias`, { nombre, ruc: ruc?.trim() || undefined });

/** Sube la foto de la guía a SharePoint (nombre GUIA_nroguia_id) y devuelve la ruta para registrar el envío. */
export const subirImagenGuia = (archivo: File, nroGuia: string) => {
  const form = new FormData();
  form.append("archivo", archivo);
  form.append("nroGuia", nroGuia);
  return httpClient.post<{ fileName: string; fileUrl: string; storagePath: string }>(`${BASE}/imagen`, form, { timeout: 120000 });
};

/** Sube la foto de ENVÍO de una línea (nombre ENVIO_solicitud_posicion_id). Su ruta va en `imagen` de esa línea y termina en DetSolicitud.ImagenEnvio. */
export const subirImagenEnvioLinea = (archivo: File, nroSolicitud: string, posicion: string) => {
  const form = new FormData();
  form.append("archivo", archivo);
  form.append("nroSolicitud", nroSolicitud);
  form.append("posicion", posicion);
  return httpClient.post<{ fileName: string; fileUrl: string; storagePath: string }>(`${BASE}/imagen`, form, { timeout: 120000 });
};

export type RegistrarEnvio = {
  items: { nroSolicitud: string; posicion: string; imagen?: string }[];
  nroGuia: string;
  idAgencia: number;
  monto: number;
  fechaEnvio: string; // yyyy-mm-dd
  horaEnvio: string; // HH:mm
  descripcion?: string;
  imagenGuia: string;
};

/** Registra la guía y pasa las líneas de «despachado» a «enviado a campo». No hay validador. */
export const registrarEnvio = (payload: RegistrarEnvio) => httpClient.post<{ procesadas: number }>(`${BASE}/enviar`, payload);

/**
 * Descarga una imagen de logística. El servidor decide dónde buscarla: código solo de dígitos = gestor del sistema ANTIGUO;
 * ruta con carpeta y extensión = SharePoint (sistema NUEVO).
 */
export const descargarImagen = (referencia: string) =>
  httpClient.get<Blob>(`${BASE}/imagen`, { params: { ref: referencia }, responseType: "blob" });

/** Misma regla que el servidor, solo para mensajes. */
export const origenDeImagen = (referencia?: string | null): "antiguo" | "nuevo" | null => {
  const r = referencia?.trim();
  if (!r) return null;
  return /^\d+$/.test(r) ? "antiguo" : "nuevo";
};
