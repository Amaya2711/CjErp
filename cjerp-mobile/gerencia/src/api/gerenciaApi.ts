import { httpClient } from "@cjerp/shared";

/**
 * Endpoints reales del backend:
 *  - CjERP.Api/Controllers/Mobile/MobileGerenciaAccesoController.cs  (api/mobile/gerencia)
 *  - CjERP.Api/Controllers/Mobile/MobileGerenciaPagosController.cs   (api/mobile/gerencia/pagos)
 * No inventar otros. La app no calcula nada de negocio: solo muestra lo que devuelve el servidor.
 */
export type Bandeja = "aprobar" | "reaprobar" | "hormiga" | "ficticio";

export type MenusPermitidos = {
  aprobar: boolean;
  reaprobar: boolean;
  hormiga: boolean;
  ficticio: boolean;
  puedeEjecutarAprobar: boolean;
  puedeEjecutarReaprobar: boolean;
  puedeEjecutarHormiga: boolean;
  puedeEjecutarFicticio: boolean;
};

export const consultarMenusPermitidos = () => httpClient.get<MenusPermitidos>("/mobile/gerencia/menus");

/** Un recibo de Planilla (pagos_v2). Montos en la MONEDA REAL del recibo (nunca convertidos a soles). */
export type Pago = {
  correlativo: number;
  idSite: string;
  tipoMoneda: number;
  /** Planilla.Estado del recibo (6 = re-aprobar, 10 = hormiga, 0 = por aprobar). */
  estado: number;
  estadoNombre: string;
  moneda: string;
  fecha: string;
  solicitante: string;
  responsable: string;
  validador: string;
  cliente: string;
  proyecto: string;
  site: string;
  tipoTrabajo: string;
  tarea: string;
  ot: string;
  fila: string;
  idOc: string;
  documento: string;
  serie: string;
  comprobante: string;
  detalle: string;
  observacion: string;
  atp: string;
  statusPap: string;
  diasEstado: number;
  subtotal: number;
  igv: number;
  total: number;
  idCliente: number;
  idProyecto: number;
  corSite: number;
  idResponsable: number;
  idTarea: number;
  /** Estadísticas para decidir (cálculo del servidor, igual que pagos_v2). */
  totalGastado: number;
  totalSitio: number;
  totalVisible: number;
  subFicticio: number;
  pctFicticio: number;
  /** Símbolo de la moneda de las cifras de Sitio / Visible / Sub ficticio (S/ si la OT mezcla monedas). */
  monedaFicticio: string;
  consumoOcPercent: number | null;
};

export type TotalMoneda = { moneda: string; cantidad: number; subtotal: number; igv: number; total: number };

export type ListaPagos = { total: number; items: Pago[]; totales: TotalMoneda[] };

export const contarAprobar = (fechaInicio?: string, fechaFin?: string) =>
  httpClient.get<{ total: number }>("/mobile/gerencia/pagos/aprobar/contador", { params: { fechaInicio, fechaFin } });

/** Pendientes por bandeja (null = el usuario no ve esa bandeja). RE-APROBAR / HORMIGA / % FICTICIO ya traen aplicado el corte de % Ficticio. */
export type Contadores = { aprobar: number | null; reaprobar: number | null; hormiga: number | null; ficticio: number | null };

export const consultarContadores = (fechaInicio?: string, fechaFin?: string) =>
  httpClient.get<Contadores>("/mobile/gerencia/pagos/contadores", { params: { fechaInicio, fechaFin }, timeout: 120000 });

/** Estado de un pago concreto (para avisar cuando la búsqueda no lo encuentra en la bandeja actual). */
export type EstadoPago = { encontrado: boolean; correlativo: number; estado: number | null; estadoNombre: string; bandeja: Bandeja | null };

export const consultarEstadoPago = (correlativo: number) => httpClient.get<EstadoPago>(`/mobile/gerencia/pagos/estado/${correlativo}`, { timeout: 120000 });

export const listarAprobar = (fechaInicio?: string, fechaFin?: string) =>
  httpClient.get<ListaPagos>("/mobile/gerencia/pagos/aprobar", { params: { fechaInicio, fechaFin }, timeout: 120000 });

export const listarReaprobar = () => httpClient.get<ListaPagos>("/mobile/gerencia/pagos/reaprobar", { timeout: 120000 });
export const listarHormiga = () => httpClient.get<ListaPagos>("/mobile/gerencia/pagos/hormiga", { timeout: 120000 });
export const listarFicticio = () => httpClient.get<ListaPagos>("/mobile/gerencia/pagos/ficticio", { timeout: 120000 });

// ── Pestañas del detalle ──

/** Clave con la que el servidor vuelve a armar los parámetros de cada pestaña. */
export type ClaveDetalle = {
  idCliente: number;
  idProyecto: number;
  idSite: string;
  corSite: number;
  tipoTrabajo: string;
  ot: string;
  idOc: string;
  fila: string;
  idResponsable: number;
  idTarea: number;
};

export const claveDetalle = (p: Pago): ClaveDetalle => ({
  idCliente: p.idCliente,
  idProyecto: p.idProyecto,
  idSite: p.idSite,
  corSite: p.corSite,
  tipoTrabajo: p.tipoTrabajo,
  ot: p.ot,
  idOc: p.idOc,
  fila: p.fila,
  idResponsable: p.idResponsable,
  idTarea: p.idTarea,
});

export type ResumenOt = {
  ot: string;
  moneda: string;
  montoOt: number;
  acumulado: number;
  disponible: number;
  porcentaje: number;
  montoPlanilla: number | null;
};

export type ResumenOc = {
  idOc: string;
  moneda: string;
  solicitado: number | null;
  pagado: number | null;
  disponible: number | null;
  total: number | null;
};

export type ResumenDetalle = { ot: ResumenOt | null; oc: ResumenOc | null };

export type Recibo = {
  correlativo: number;
  fecha: string;
  estado: number;
  estadoNombre: string;
  tipoMoneda: number;
  moneda: string;
  solicitante: string;
  responsable: string;
  tarea: string;
  ot: string;
  detalle: string;
  subtotal: number;
  total: number;
};

export type TotalReciboMoneda = { moneda: string; cantidad: number; subtotal: number };
export type ListaRecibos = { total: number; items: Recibo[]; totales: TotalReciboMoneda[] };

const DET = "/mobile/gerencia/pagos/detalle";

export const consultarResumen = (c: ClaveDetalle) => httpClient.get<ResumenDetalle>(`${DET}/resumen`, { params: c, timeout: 120000 });
export const consultarSumaResponsable = (c: ClaveDetalle) => httpClient.get<ListaRecibos>(`${DET}/suma-responsable`, { params: c, timeout: 120000 });
export const consultarHistorialSitio = (c: ClaveDetalle) => httpClient.get<ListaRecibos>(`${DET}/historial-sitio`, { params: c, timeout: 120000 });
export const consultarHistorialOc = (c: ClaveDetalle) => httpClient.get<ListaRecibos>(`${DET}/historial-oc`, { params: c, timeout: 120000 });

// ── Acciones (el servidor decide el código de estado de cada una) ──

export type Accion = "aprobar" | "reaprobar" | "regularizar" | "rechazar" | "observar";

export type ResultadoAccion = {
  resumen: { totalSeleccionados: number; procesados: number; noProcesados: number; enviadosSegundaAprobacion: number };
  detalle?: { exito: boolean; correlativo: number; idSite: string; mensaje?: string | null }[];
};

/** Acción positiva: «aprobar» en APROBAR y HORMIGA; «reaprobar» en RE-APROBAR y % FICTICIO. Además observar, rechazar y regularizar (no en HORMIGA). */
export function ejecutarAccion(bandeja: Bandeja, accion: Accion, pagos: Pago[], observacion?: string) {
  return httpClient.post<ResultadoAccion>(
    `/mobile/gerencia/pagos/${bandeja}/${accion}`,
    {
      observacion: observacion?.trim() || null,
      registros: pagos.map((p) => ({ correlativo: p.correlativo, idSite: p.idSite, tipoMoneda: p.tipoMoneda, estado: p.estado })),
    },
    { timeout: 120000 },
  );
}
