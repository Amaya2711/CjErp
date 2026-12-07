import httpClient from "./httpClient";
import type {
  PlantaAnexo,
  PlantaCampo,
  PlantaCatalogo,
  PlantaConsulta,
  PlantaDashboardFila,
  PlantaEtapaGrabar,
  PlantaLinea,
  PlantaLineaClave,
  PlantaOrdenCompra,
  PlantaSolicitudRegistrar,
  TipoArchivoPlanta,
} from "../models/planta";

/** Backend: CjERP.Api/Controllers/PlantaController.cs (SP en CjERP.Backend/Database/Planta). */
const BASE = "/planta";

export const listarCatalogosPlanta = () => httpClient.get<PlantaCatalogo[]>(`${BASE}/catalogos`);

export const consultarLineasPlanta = (c: PlantaConsulta) =>
  httpClient.get<PlantaLinea[]>(`${BASE}/lineas`, {
    params: {
      etapa: c.etapa,
      nroSolicitud: c.nroSolicitud?.trim() || undefined,
      usuario: c.usuario?.trim() || undefined,
      idResponsable: c.idResponsable,
      idCliente: c.idCliente,
      idProyecto: c.idProyecto,
      idSite: c.idSite,
      correSite: c.correSite,
      desde: c.desde || undefined,
      hasta: c.hasta || undefined,
    },
    timeout: 120000,
  });

export const listarAnexosPlanta = (nroSolicitud: string, posicion: string) =>
  httpClient.get<PlantaAnexo[]>(`${BASE}/anexos`, { params: { nroSolicitud, posicion } });

export const listarOrdenesCompraPlanta = (filtro: { idSite?: string; correSite?: number; tipoTrabajo?: string; texto?: string }) =>
  httpClient.get<PlantaOrdenCompra[]>(`${BASE}/ordenes-compra`, { params: filtro, timeout: 90000 });

export const registrarSolicitudPlanta = (payload: PlantaSolicitudRegistrar) =>
  httpClient.post<{ nroSolicitud: string; lineas: number }>(`${BASE}/solicitud`, payload, { timeout: 120000 });

/** Guarda UN campo en una o varias líneas. Fechas yyyy-MM-dd; vacío = NULL. */
export const actualizarLineasPlanta = (items: PlantaLineaClave[], campo: PlantaCampo, valor: string | number | null) =>
  httpClient.post<{ procesadas: number }>(`${BASE}/linea/actualizar`, {
    items,
    campo,
    valor: valor === null || valor === undefined ? null : String(valor),
  });

export const grabarEtapaPlanta = (payload: PlantaEtapaGrabar) =>
  httpClient.post<{ procesadas: number }>(`${BASE}/etapa/grabar`, payload, { timeout: 180000 });

export const rechazarSolicitudesPlanta = (solicitudes: string[], observacion: string) =>
  httpClient.post<{ procesadas: number }>(`${BASE}/rechazar`, { solicitudes, observacion });

export const guardarMaterialPlanta = (material: { codPap?: string; nombreMaterial: string; unidadMedida?: string }) =>
  httpClient.post<{ codPap: string; creado: boolean }>(`${BASE}/material`, material);

export const obtenerDashboardPlanta = (desde?: string, hasta?: string) =>
  httpClient.get<PlantaDashboardFila[]>(`${BASE}/dashboard`, { params: { desde: desde || undefined, hasta: hasta || undefined }, timeout: 120000 });

/** Sube un archivo a SharePoint y devuelve su ruta (`storagePath`) para guardarla en la solicitud o en la línea. */
export const subirArchivoPlanta = async (archivo: File, tipo: TipoArchivoPlanta, datos: { nroSolicitud?: string; posicion?: string } = {}) => {
  const form = new FormData();
  form.append("archivo", archivo);
  form.append("tipo", tipo);
  if (datos.nroSolicitud) form.append("nroSolicitud", datos.nroSolicitud);
  if (datos.posicion) form.append("posicion", datos.posicion);
  return httpClient.post<{ fileName: string; fileUrl: string; storagePath: string }>(`${BASE}/imagen`, form, { timeout: 120000 });
};
