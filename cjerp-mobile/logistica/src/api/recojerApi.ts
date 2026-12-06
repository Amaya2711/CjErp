import { httpClient } from "@cjerp/shared";
import type { FiltroRelacion } from "./despachosApi";
import type { EnvioLinea } from "./enviosApi";

export { reducirImagen } from "./despachosApi";

/** Endpoints reales del backend: CjERP.Api/Controllers/Mobile/MobileLogisticaRecojerController.cs. No inventar otros. */
const BASE = "/mobile/logistica/recojer";

/** Misma forma que las líneas de envío, más los datos del retorno (guía, agencia, foto del excedente); IdEstado = 28. */
export type RecojerLinea = EnvioLinea;

export const consultarRecojer = (solicitudes?: string, relacion?: FiltroRelacion | null) =>
  httpClient.get<RecojerLinea[]>(BASE, {
    params: {
      solicitudes: solicitudes?.trim() || undefined,
      idCliente: relacion ? Number(relacion.idCliente) : undefined,
      idProyecto: relacion ? Number(relacion.idProyecto) : undefined,
      idSite: relacion ? relacion.idSite : undefined,
      correSite: relacion ? Number(relacion.correlativo) : undefined,
    },
  });

/** Mismo catálogo cliente-proyecto-site del ERP web, con el permiso del menú de recojer. */
export const listarFiltrosRecojer = () => httpClient.get<FiltroRelacion[]>(`${BASE}/filtros`);

/** Sube la foto de UNA línea (nombre RECO_solicitud_posicion_id). Su ruta va en `imagen` de esa línea y termina en DetSolicitud.ImagenRecojo. */
export const subirImagenRecojerLinea = (archivo: File, nroSolicitud: string, posicion: string) => {
  const form = new FormData();
  form.append("archivo", archivo);
  form.append("nroSolicitud", nroSolicitud);
  form.append("posicion", posicion);
  return httpClient.post<{ fileName: string; fileUrl: string; storagePath: string }>(`${BASE}/imagen`, form, { timeout: 120000 });
};

/** Sube la foto general (la usan las líneas que no tienen la suya). */
export const subirImagenRecojerGeneral = (archivo: File) => {
  const form = new FormData();
  form.append("archivo", archivo);
  return httpClient.post<{ fileName: string; fileUrl: string; storagePath: string }>(`${BASE}/imagen`, form, { timeout: 120000 });
};

export type RegistrarRecojer = {
  items: { nroSolicitud: string; posicion: string; imagen?: string }[];
  observacion?: string;
  /** Foto general (opcional): la usan las líneas que no tienen foto propia. */
  imagenRecojo?: string;
};

/** Da la conformidad del recojo: las líneas pasan a 19 y el excedente vuelve al stock disponible. */
export const registrarRecojer = (payload: RegistrarRecojer) => httpClient.post<{ procesadas: number }>(`${BASE}/registrar`, payload);

/** Descarga una imagen de logística (foto del despacho o del excedente): el servidor decide si está en el sistema antiguo o en SharePoint. */
export const descargarImagenRecojer = (referencia: string) =>
  httpClient.get<Blob>(`${BASE}/imagen`, { params: { ref: referencia }, responseType: "blob" });
