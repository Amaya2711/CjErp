import httpClient from "./httpClient";

export type OrdenCompraCabeceraOtDto = {
  cliente: string;
  proyecto: string;
  site: string;
  tipoTrabajo: string;
  tarea: string;
};

export type OrdenCompraCabeceraDto = {
  /** Combinaciones distintas cliente/proyecto/site/tipo de trabajo/tarea de todas las posiciones de la OC. */
  ots?: OrdenCompraCabeceraOtDto[];
  /** Texto "Detalle" de cada posición de la OC. */
  detallePosiciones?: { fila: number; cliente: string; proyecto: string; site: string; tipoTrabajo: string; ot: string; tarea: string; detalle: string }[];
  idOc: number;
  idSolicitante: number;
  solicitante: string;
  solicitanteCabecera?: string | null;
  idResponsable: number;
  responsable: string;
  subtotal: number;
  igv: number;
  total: number;
  moneda: string;
  comprobante: string;
  idAprobador1?: number | null;
  idAprobador2?: number | null;
  idAprobador3?: number | null;
  idValidador?: number | null;
  validador?: string | null;
  validadorCabecera?: string | null;
  validador2?: string | null;
  validador3?: string | null;
  estado: string;
  nroDocumento?: string;
  fecha?: string | null;
  idEstado?: number | null;
  estadoOc?: number | null;
  idSite?: string;
  nombreSite?: string;
  idProyecto?: number | null;
  nombreCliente?: string;
  nombreProyecto?: string;
};

export type OrdenCompraDetalleDto = {
  idOc: number;
  idSolicitante?: number | null;
  solicitante?: string;
  idResponsable?: number | null;
  responsable?: string;
  idMoneda?: number | null;
  moneda?: string;
  idCliente?: number | null;
  nombreCliente?: string;
  idProyecto?: number | null;
  nombreProyecto?: string;
  idSite?: string;
  nombreSite?: string;
  tipoTrabajo?: string;
  idTarea?: number | null;
  tarea?: string;
  detalle?: string;
  cantidad?: number;
  precioUnitario?: number;
  ot?: string;
  subtotalD?: number;
  igvD?: number;
  totalD?: number;
  fila?: number | null;
  correlativo?: number | null;
  estado?: string;
  /** DetOrdenCompra.IdEstado de la posición (6 = rechazada). */
  idEstadoDetalle?: number | null;
  gestor?: string;
  rutaImagen?: string;
  imgOc?: string;
  imgPresupuesto?: string;
  ocAdela?: string;
  ocPor?: string;
  cuenta?: string;
  cuentaInter?: string;
  nombreCta?: string;
  banco?: string;
  idBanco?: number | null;
  idComprobante?: number | null;
  ocAdeMon?: number;
  ocPorAde?: number;
  idAprobador1?: number | null;
  idAprobador2?: number | null;
  idAprobador3?: number | null;
  monFic?: number;
  porFict?: number;
  idValidador?: number | null;
  idGestor?: number | null;
};

export type OrdenCompraConsultaParams = {
  idCliente?: number | null;
  idProyecto?: number | null;
  idSite?: string | null;
  correlativo?: number | null;
  ot?: string | null;
  tipoTrabajo?: string | null;
  idSolicitante?: number | null;
  idResponsable?: number | null;
  idOc?: string | null;
  /** Solo cabeceras: devuelve únicamente las OC pendientes de 1ra/2da/3ra validación (bandeja de aprobación). */
  soloPendientesAprobacion?: boolean;
  /** Solo cabeceras: rango de fecha de creación (yyyy-MM-dd, inclusive). */
  fechaDesde?: string;
  fechaHasta?: string;
};

export type OrdenCompraInsertDetallePayload = {
  fila?: number | null;
  idCliente: number;
  idProyecto: number;
  idSite: string;
  correlativo?: number | null;
  tipoTrabajo?: string;
  idTarea?: number | null;
  ot?: string;
  detalle: string;
  cantidad: number;
  precioUnitario: number;
  idComprobante?: number | null;
  imgOc?: string;
  imgPresupuesto?: string;
  peso?: number;
  /** Solo al insertar: fuerza DetOrdenCompra.IdEstado (la carga masiva envía 1). */
  idEstadoDetalle?: number | null;
};

export type OrdenCompraInsertPayload = {
  idSolicitante: number;
  idResponsable: number;
  idWeb: number;
  fechaOrden: string;
  observacion: string;
  usuarioCreacion: string;
  fechaCreacion: string;
  horaCreacion: string;
  idMoneda: number;
  idComprobante: number;
  idEstado: number;
  idValidador: number;
  idGestor: number;
  idFormaPago: number;
  diasPago: number;
  peso: number;
  detalle: OrdenCompraInsertDetallePayload[];
};

export type OrdenCompraRechazoMasivoPayload = {
  idsOc: number[];
  observacion: string;
  idAprobador?: number;
  /** El backend rechaza la petición si alguna OC tiene recibos asociados. */
  soloSinRecibos?: boolean;
};

export type OrdenCompraAprobarPayload = {
  idsOc: number[];
  nivel?: number;
  idAprobador?: number;
  observacion?: string;
};

export type OrdenCompraAprobacionResult = {
  idOc: number;
  nivel: number;
  idAprobador: number;
};

export type OrdenCompraCorreoAprobacionResult = {
  idOc: number;
  enviado: boolean;
  destinatarios: number;
  mensaje: string;
};

export type OrdenCompraAprobarResponse = {
  aprobaciones: OrdenCompraAprobacionResult[];
  correos: OrdenCompraCorreoAprobacionResult[];
};

export type OrdenCompraEditarDetallePayload = {
  idOc: number;
  idSite: string;
  correlativo?: number | null;
  fila?: number | null;
  campo: string;
  valor?: string | null;
  idUsuario?: number | null;
  usuarioAccion?: string;
};

export type OrdenCompraReciboDto = {
  correlativo: number;
  fecIngreso?: string | null;
  subtotal?: number;
  igv?: number;
  total?: number;
  moneda?: string;
  detalle?: string;
  rutaImagen?: string;
  idCliente?: number | null;
  idProyecto?: number | null;
  idSite?: string;
  correSite?: number | null;
  tipoTrabajo?: string;
  comprobante?: string;
  responsable?: string;
  nroDocumento?: string;
  estado?: string;
  tarea?: string;
  fila?: number | null;
  idOc?: number | null;
  cliente?: string;
  proyecto?: string;
  site?: string;
  ot?: string;
  cuenta?: string;
  comentario?: string;
  bien?: string;
  serie?: string;
  tipoPago?: string;
  solicitante?: string;
  gestor?: string;
  validador?: string;
  fechaEmision?: string | null;
  fechaVencimiento?: string | null;
};

export type OrdenCompraActualizarPayload = OrdenCompraInsertPayload & {
  idOc: number;
};

export type OrdenCompraEdicionDto = {
  idOc: number;
  idSolicitante: number;
  idResponsable: number;
  idValidador: number;
  idGestor: number;
  idMoneda: number;
  idComprobante: number;
  idFormaPago: number;
  diasPago: number;
  peso: number;
  fechaOrden?: string | null;
  observacion?: string;
  detalle: OrdenCompraDetalleDto[];
};

export type OrdenCompraRecibosParams = {
  idOc: number;
  fila?: number | null;
};

export type OrdenCompraAsociarRecibosPayload = {
  idOc: number;
  fila?: number | null;
  nivel?: number;
  correlativos: number[];
};

export type OrdenCompraAsociarRecibosResult = {
  idOc: number;
  solicitados: number;
  asociados: number;
};

export type OrdenCompraMontoOcDto = {
  idOc?: number | null;
  fechaOc?: string | null;
  idCliente?: number | null;
  idProyecto?: number | null;
  correlativo?: number | null;
  nombreCliente?: string;
  nombreProyecto?: string;
  tipoTrabajo?: string;
  idSite?: string;
  nombreSite?: string;
  montoOc?: number;
  pagadoFic?: number;
  avanceFic?: number;
  pagado?: number;
  avance?: number;
  saldo?: number;
  detalle?: string;
  estado?: string;
  fila?: number | null;
  solicitante?: string;
};

export type OrdenCompraConsumoDto = {
  idOc: number;
  fila?: number | null;
  totalOc: number;
  pagadoOc: number;
};

export type OrdenCompraGenerarPagoNuevoPayload = {
  idOc: number;
  fila: number;
  idTarea: number;
  idComprobante: number;
  monto: number;
  cuenta: string;
  cuentaInter: string;
  nombreCta: string;
};

export type OrdenCompraGenerarPagoNuevoResult = {
  correlativo: number;
  idOc: number;
  fila: number;
  subtotal: number;
  igv: number;
  total: number;
};


// La bandeja trae todas las cabeceras y el backend permite hasta 120 s para esa consulta
// (commandTimeout del store); con el timeout global de 30 s el cliente cortaba antes que el servidor.
const OC_CONSULTA_TIMEOUT_MS = 120_000;

export async function buscarOrdenCompraCabecera(params?: OrdenCompraConsultaParams) {
  return await httpClient.get<OrdenCompraCabeceraDto[]>("/facturacionfinanciera/oc/cabecera", {
    params,
    timeout: OC_CONSULTA_TIMEOUT_MS,
  });
}

export async function buscarOrdenCompraDetalle(params?: OrdenCompraConsultaParams) {
  return await httpClient.get<OrdenCompraDetalleDto[]>("/facturacionfinanciera/oc/detalle", {
    params,
    timeout: OC_CONSULTA_TIMEOUT_MS,
  });
}

export async function insertarOrdenCompra(payload: OrdenCompraInsertPayload) {
  // Guardar con muchas posiciones (carga masiva) hace varios SP/UPDATE por fila; con la BD lenta supera los 30 s globales.
  return await httpClient.post<{ idOc: number }>("/facturacionfinanciera/oc", payload, {
    timeout: OC_CONSULTA_TIMEOUT_MS,
  });
}

export async function obtenerOrdenCompraEdicion(idOc: number) {
  return await httpClient.get<OrdenCompraEdicionDto>(`/facturacionfinanciera/oc/${idOc}/edicion`);
}

export async function actualizarOrdenCompra(payload: OrdenCompraActualizarPayload) {
  return await httpClient.put<{ idOc: number }>(`/facturacionfinanciera/oc/${payload.idOc}`, payload, {
    timeout: OC_CONSULTA_TIMEOUT_MS,
  });
}

/** Elimina una posición (fila de DetOrdenCompra) de la orden de compra y recalcula sus totales. */
export async function eliminarDetalleOrdenCompra(idOc: number, fila: number) {
  return await httpClient.delete<OrdenCompraEliminarDetalleResultDto>(`/facturacionfinanciera/oc/${idOc}/detalle/${fila}`);
}

export type OrdenCompraRechazarDetalleResultDto = {
  idOc: number;
  filasRechazadas: number[];
  ocRechazada: boolean;
  subtotal: number;
  igv: number;
  total: number;
};

/** Rechaza (sin eliminar) posiciones de la OC: quedan visibles con estado Rechazada. Todo o nada. */
export async function rechazarDetalleOrdenCompra(idOc: number, filas: number[], observacion: string) {
  return await httpClient.post<OrdenCompraRechazarDetalleResultDto>(
    `/facturacionfinanciera/oc/${idOc}/detalle/rechazar`,
    { filas, observacion },
  );
}

export type OrdenCompraEliminarDetalleResultDto = {
  idOc: number;
  fila: number;
  idSite?: string | null;
  detalle?: string | null;
  cantidad: number;
  precioUnitario: number;
  posicionesRestantes: number;
  subtotal: number;
  igv: number;
  total: number;
};

export async function rechazarOrdenCompraMasivo(payload: OrdenCompraRechazoMasivoPayload) {
  return await httpClient.post("/facturacionfinanciera/oc/rechazar-masivo", payload);
}

export async function aprobarOrdenCompra(payload: OrdenCompraAprobarPayload) {
  return await httpClient.post<OrdenCompraAprobarResponse>("/facturacionfinanciera/oc/aprobar", payload);
}

export async function editarDetalleOrdenCompra(payload: OrdenCompraEditarDetallePayload) {
  return await httpClient.post("/facturacionfinanciera/oc/detalle/editar", payload);
}

export async function buscarRecibosAsociadosOrdenCompra(params: OrdenCompraRecibosParams) {
  return await httpClient.get<OrdenCompraReciboDto[]>("/facturacionfinanciera/oc/recibos/asociados", { params });
}

export async function buscarRecibosSinAsociarOrdenCompra(params: OrdenCompraRecibosParams) {
  return await httpClient.get<OrdenCompraReciboDto[]>("/facturacionfinanciera/oc/recibos/sin-asociar", { params });
}

export type OrdenCompraDesasociarRecibosResult = {
  idOc: number;
  solicitados: number;
  desasociados: number;
};

/** Desasocia recibos de la OC: Planilla.IdOc = NULL y Fila = NULL por correlativo. */
export async function desasociarRecibosOrdenCompra(payload: { idOc: number; correlativos: number[] }) {
  return await httpClient.post<OrdenCompraDesasociarRecibosResult>("/facturacionfinanciera/oc/recibos/desasociar", payload);
}

export async function asociarRecibosOrdenCompra(payload: OrdenCompraAsociarRecibosPayload) {
  return await httpClient.post<OrdenCompraAsociarRecibosResult>("/facturacionfinanciera/oc/recibos/asociar", payload);
}

export async function buscarMontoOcOrdenCompra(params: OrdenCompraRecibosParams) {
  return await httpClient.get<OrdenCompraMontoOcDto[]>("/facturacionfinanciera/oc/monto-oc", { params });
}

export async function buscarConsumoOrdenCompra(
  params: OrdenCompraRecibosParams,
  options?: { signal?: AbortSignal }
) {
  return await httpClient.get<OrdenCompraConsumoDto | null>("/facturacionfinanciera/oc/consumo", {
    params,
    signal: options?.signal,
  });
}

export async function generarPagoNuevoOrdenCompra(payload: OrdenCompraGenerarPagoNuevoPayload) {
  return await httpClient.post<OrdenCompraGenerarPagoNuevoResult>(
    "/facturacionfinanciera/oc/pago-nuevo",
    payload,
  );
}

export type OrdenCompraPagoNuevoMasivoItemResult = {
  idOc: number;
  fila: number;
  success: boolean;
  correlativo?: number | null;
  message?: string | null;
};

// Un request por lote (el backend admite hasta 100 ítems) para no agotar el rate limit del API.
export async function generarPagoNuevoMasivoOrdenCompra(items: OrdenCompraGenerarPagoNuevoPayload[]) {
  return await httpClient.post<OrdenCompraPagoNuevoMasivoItemResult[]>(
    "/facturacionfinanciera/oc/pago-nuevo-masivo",
    { items },
    { timeout: 120000 },
  );
}

export const descargarOrdenCompraPdf = (idOc: number) =>
  httpClient.get<Blob>(`/facturacionfinanciera/oc/${idOc}/pdf`, {
    responseType: "blob",
  });

export async function subirArchivoOrdenCompra(file: File, codigoReferencia = "1") {
  const data = new FormData();
  data.append("archivo", file);
  data.append("codigoReferencia", codigoReferencia);
  return await httpClient.post<{ codigo: string }>("/facturacionfinanciera/oc/archivo", data);
}

export const descargarArchivoOrdenCompra = (codigo: string) =>
  httpClient.get<Blob>(`/facturacionfinanciera/oc/archivo/${encodeURIComponent(codigo)}`, {
    responseType: "blob",
  });

