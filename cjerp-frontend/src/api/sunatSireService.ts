import httpClient from "./httpClient";

export type SunatSireConfig = {
  codigoJob: string;
  activo: boolean;
  horaEjecucion: string;
  timeZone: string;
  cronExpression: string;
  ultimaEjecucion?: string;
  ultimoEstado?: string;
  ultimaCantidadRegistros?: number;
  ultimaCantidadNuevos?: number;
  mensaje?: string;
  credencialesConfiguradas: boolean;
};

export type SunatSireLog = {
  id: number;
  tipoEjecucion: string;
  periodos: string;
  cantidadRegistros: number;
  cantidadNuevos: number;
  cantidadExistentes: number;
  cantidadInvalidos: number;
  estado: string;
  fechaInicioEjecucion: string;
  fechaFinEjecucion?: string;
  duracionSegundos: number;
  usuario?: string;
  mensaje?: string;
  detalleError?: string;
};

export type SunatSireMuestraFila = {
  linea: number;
  estado: string;
  carSunat: string;
  fechaEmision?: string;
  serieCp?: string;
  nroCp?: string;
  razonSocialCliente?: string;
  moneda?: string;
  totalCp: number;
};

export type SunatSirePruebaResultado = {
  periodo: string;
  numTicket: string;
  nombreArchivo: string;
  totalFilas: number;
  nuevos: number;
  yaExisten: number;
  repetidosEnArchivo: number;
  invalidos: number;
  muestra: SunatSireMuestraFila[];
};

/** Montos en la moneda REAL de los comprobantes: nunca se convierten ni se suman monedas distintas. */
export type SunatVentasMontos = {
  moneda: string;
  empresa: string;
  comprobantes: number;
  afecto: number;
  inafecto: number;
  igv: number;
  otros: number;
  total: number;
};
export type SunatVentasMes = SunatVentasMontos & { periodo: string };
export type SunatVentasCliente = SunatVentasMontos & { periodo: string; nroDocIdentidad: string; razonSocialCliente: string };
export type SunatVentasResumen = {
  anio: number;
  ultimaCarga?: string;
  meses: SunatVentasMes[];
  clientes: SunatVentasCliente[];
};

/** Comprobante ya cargado en el ERP, con montos en su moneda real (sin convertir). */
export type SunatDocumentoDetalle = {
  carSunat: string;
  periodo?: string;
  fechaEmision?: string;
  fechaVencimiento?: string;
  tipoCp?: string;
  serieCp?: string;
  nroCp?: string;
  nroDocIdentidad?: string;
  razonSocialCliente?: string;
  afecto: number;
  inafecto: number;
  igv: number;
  otros: number;
  total: number;
  moneda?: string;
  empresa?: string;
  tipoCambio?: number;
  estadoComprobante?: string;
  archivoOrigen?: string;
  fechaCarga: string;
};

export type SunatSireEmpresa = { ruc: string; completa: boolean };

const BASE_URL = "/admin/sunat-sire";

export const sunatSireService = {
  obtenerConfiguracion() {
    return httpClient.get<SunatSireConfig>(`${BASE_URL}/configuracion`);
  },
  actualizarConfiguracion(payload: { activo: boolean; horaEjecucion: string }) {
    return httpClient.put<void>(`${BASE_URL}/configuracion`, payload);
  },
  /** Encola la descarga real (graba). `periodo` yyyyMM opcional. */
  ejecutar(periodo?: string, ruc?: string) {
    return httpClient.post<{ accepted: boolean; jobId: string }>(`${BASE_URL}/ejecutar`, { periodo: periodo || null, ruc: ruc || null });
  },
  /** Empresas (RUC) con credenciales en el servidor. */
  obtenerEmpresas() {
    return httpClient.get<SunatSireEmpresa[]>(`${BASE_URL}/empresas`);
  },
  obtenerHistorial(top = 100) {
    return httpClient.get<SunatSireLog[]>(`${BASE_URL}/historial`, { params: { top } });
  },
  /** Comprobantes de un periodo (yyyyMM) ya cargados en el ERP, para cotejarlos contra el SIRE. */
  obtenerDocumentosPeriodo(periodo: string) {
    return httpClient.get<SunatDocumentoDetalle[]>(`${BASE_URL}/documentos-periodo`, { params: { periodo }, timeout: 30000 });
  },
  /** TXT de la propuesta del RVIE tal como lo entrega SUNAT (no graba nada). */
  descargarPropuestaTxt(periodo: string, libro: "ventas" | "compras" = "ventas") {
    return httpClient.get<Blob>(`${BASE_URL}/descargar-propuesta`, { params: { periodo, libro }, responseType: "blob", timeout: 180000 });
  },
  obtenerResumenVentas(anio: number) {
    return httpClient.get<SunatVentasResumen>(`${BASE_URL}/resumen-ventas`, { params: { anio }, timeout: 30000 });
  },
  /** Descarga y ANALIZA el periodo sin grabar nada. */
  probarVentas(periodo: string, ruc?: string) {
    return httpClient.post<SunatSirePruebaResultado>(`${BASE_URL}/probar-ventas`, { periodo, ruc: ruc || null }, { timeout: 300000 });
  },
};
