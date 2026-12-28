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

export type SunatSireEmpresa = { ruc: string; completa: boolean; nombre?: string | null };

export type CxpCargaFila = {
  linea: number; estado: string; motivo?: string | null; advertencia?: string | null; carSunat: string; rucComprador?: string | null;
  fechaEmision?: string | null; tipoCp?: string | null; serieCp?: string | null; nroCp?: string | null; nroDocProveedor?: string | null;
  razonSocialProveedor?: string | null; moneda?: string | null; tipoCambio?: number | null; totalCp: number;
};
export type CxpCargaTotal = { rucComprador: string; moneda: string; comprobantes: number; total: number };
export type CxpCargaResultado = {
  soloAnalizar: boolean; grabado: boolean; totalFilas: number; nuevos: number; yaExisten: number; repetidosEnArchivo: number; invalidos: number;
  insertados: number; conAdvertencia: number; periodos: string[]; rucsComprador: string[]; totales: CxpCargaTotal[]; mensaje: string; filas: CxpCargaFila[];
};
export type CxpMontos = {
  moneda: string; empresa: string; comprobantes: number; baseGravada: number; noGravado: number; igv: number; otros: number; total: number; totalSoles?: number | null;
};
export type CxpResumenMes = CxpMontos & { periodo: string };
export type CxpResumenProveedor = CxpMontos & { periodo: string; nroDocProveedor: string; razonSocialProveedor: string };
export type CxpResumen = { anio: number; ultimaCarga?: string | null; meses: CxpResumenMes[]; proveedores: CxpResumenProveedor[] };

/** Comprobante de compra cargado, con su moneda real y el equivalente en soles (TC del registro) en columna aparte. */
export type CxpDocumentoDetalle = {
  carSunat: string; periodo?: string | null; empresa?: string | null; rucComprador?: string | null; fechaEmision?: string | null; fechaVencimiento?: string | null;
  tipoCp?: string | null; serieCp?: string | null; nroCp?: string | null; nroDocProveedor?: string | null; razonSocialProveedor?: string | null;
  baseGravada: number; noGravado: number; igv: number; otros: number; total: number; moneda?: string | null; tipoCambio?: number | null;
  totalSoles?: number | null; estadoComprobante?: string | null; archivoOrigen?: string | null; fechaCarga: string;
  /** Control de declaración ante SUNAT (script Finanzas/26). */
  declarada?: boolean; periodoDeclaracion?: string | null; fechaDeclaracion?: string | null; usuarioDeclaracion?: string | null; observacionDeclaracion?: string | null;
};
export type CxpDocumentoClave = { rucComprador: string; carSunat: string };
export type CxpDeclaracionResultado = { solicitados: number; actualizados: number; sinCambio: number; mensaje: string };

export type CxpPendienteFila = {
  rucComprador: string; carSunat: string; tipoCp: string; serieCp: string; nroCp: string; nroDocProveedor: string; periodo: string; observacion: string;
};
export type CxpImportarPendientesResultado = {
  recibidas: number; encontradas: number; porCarSunat: number; porSerieNumero: number; revertidasAPendiente: number; yaPendientes: number; aDeclarar: number;
  periodoHasta?: string | null; rucEmpresas: string[]; noEncontradas: string[]; grabado: boolean; mensaje: string;
};

const BASE_URL = "/admin/sunat-sire-pt";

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
  /** Compras (RCE): descarga la propuesta del periodo por la API SIRE; con soloAnalizar no graba, si no la graba en las tablas de compras SIRE. */
  descargarCompras(periodo: string, ruc: string | undefined, soloAnalizar: boolean) {
    return httpClient.post<CxpCargaResultado>(`${BASE_URL}/compras/descargar`, { periodo, ruc: ruc || null, soloAnalizar }, { timeout: 300000 });
  },
  /** declaracion: "todas" (por defecto) | "declaradas" | "pendientes". */
  obtenerResumenCompras(anio: number, declaracion: "todas" | "declaradas" | "pendientes" = "todas") {
    return httpClient.get<CxpResumen>(`${BASE_URL}/compras/resumen`, { params: { anio, declaracion }, timeout: 30000 });
  },
  /** Comprobantes de compra de un periodo (yyyyMM) ya cargados en las tablas de compras SIRE. */
  /** Marca (declarada = true, con periodoDeclaracion yyyyMM) o desmarca documentos de compra como declarados ante SUNAT. */
  declararCompras(documentos: CxpDocumentoClave[], declarada: boolean, periodoDeclaracion?: string) {
    return httpClient.post<CxpDeclaracionResultado>(`${BASE_URL}/compras/declaracion`, { documentos, declarada, periodoDeclaracion: periodoDeclaracion || null }, { timeout: 120000 });
  },
  /** Importa la lista de pendientes de declarar (soloAnalizar = true: informe sin grabar). */
  importarPendientesDeclaracion(filas: CxpPendienteFila[], soloAnalizar: boolean, periodoHasta?: string) {
    return httpClient.post<CxpImportarPendientesResultado>(`${BASE_URL}/compras/declaracion-importar`, { filas, soloAnalizar, periodoHasta: periodoHasta || null }, { timeout: 180000 });
  },
  /** Todos los documentos de compra pendientes de declarar, de cualquier periodo. */
  obtenerDocumentosPendientes() {
    return httpClient.get<CxpDocumentoDetalle[]>(`${BASE_URL}/compras/documentos-pendientes`, { timeout: 60000 });
  },
  obtenerDocumentosCompras(periodo: string) {
    return httpClient.get<CxpDocumentoDetalle[]>(`${BASE_URL}/compras/documentos-periodo`, { params: { periodo }, timeout: 30000 });
  },
};
