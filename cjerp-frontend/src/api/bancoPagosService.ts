import httpClient from "./httpClient";

export type BancoPago = {
  id: number;
  banco: string;
  fechaPago: string;
  fechaCorreo: string;
  fechaOperacion?: string | null;
  nroOperacion?: string | null;
  tipoOperacion?: string | null;
  tipoMoneda?: number | null;
  moneda?: string | null;
  monto: number;
  comision?: number | null;
  totalCargado?: number | null;
  cuentaOrigenTipo?: string | null;
  cuentaOrigenNumero?: string | null;
  destinoNombre?: string | null;
  destinoCuenta?: string | null;
  beneficiarioNombre?: string | null;
  beneficiarioTelefono?: string | null;
  canal?: string | null;
  concepto?: string | null;
};

export type BancoPagoFiltro = {
  banco?: string;
  desde?: string;
  hasta?: string;
  tipoMoneda?: number;
};

export type BancoCorreoLectura = {
  id: number;
  messageId: string;
  banco: string;
  fechaCorreo: string;
  asunto?: string | null;
  estado: string;
  detalle?: string | null;
  idLog?: number | null;
  fechaLectura: string;
};

export type BancoCorreoPagosConfig = {
  codigoJob: string;
  activo: boolean;
  horaEjecucion: string;
  timeZone: string;
  cronExpression: string;
  diasIniciales: number;
  ultimaEjecucion?: string | null;
  ultimoEstado?: string | null;
  mensaje?: string | null;
  credencialesConfiguradas: boolean;
};

export type BancoCorreoPagosConfigUpdate = Pick<BancoCorreoPagosConfig, "activo" | "horaEjecucion" | "diasIniciales">;

export type BancoCorreoPagosLog = {
  id: number;
  tipoEjecucion: string;
  estado: string;
  desdeFecha?: string | null;
  correosLeidos: number;
  pagosNuevos: number;
  duplicados: number;
  noReconocidos: number;
  fechaInicioEjecucion: string;
  fechaFinEjecucion?: string | null;
  duracionSegundos: number;
  usuario?: string | null;
  mensaje?: string | null;
  detalleError?: string | null;
};

const BASE_URL = "/admin/banco-pagos";

export const bancoPagosService = {
  listarPagos(filtro: BancoPagoFiltro) {
    return httpClient.get<BancoPago[]>(`${BASE_URL}/pagos`, { params: filtro });
  },
  listarLecturas(estado?: string, top = 200) {
    return httpClient.get<BancoCorreoLectura[]>(`${BASE_URL}/lecturas`, { params: { estado, top } });
  },
  obtenerConfiguracion() {
    return httpClient.get<BancoCorreoPagosConfig>(`${BASE_URL}/configuracion`);
  },
  actualizarConfiguracion(payload: BancoCorreoPagosConfigUpdate) {
    return httpClient.put<void>(`${BASE_URL}/configuracion`, payload);
  },
  /** Encola la lectura. `desde` (yyyy-MM-dd) fuerza la ventana de correos; sin él se lee desde la última corrida correcta. */
  ejecutar(desde?: string) {
    return httpClient.post<{ accepted: boolean; jobId: string }>(`${BASE_URL}/ejecutar`, { desde: desde || null });
  },
  reprocesar() {
    return httpClient.post<BancoCorreoPagosLog>(`${BASE_URL}/reprocesar`);
  },
  obtenerHistorial(top = 100) {
    return httpClient.get<BancoCorreoPagosLog[]>(`${BASE_URL}/historial`, { params: { top } });
  },
};
