import axios from "axios";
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
  itf?: number | null;
  totalCargado?: number | null;
  cuentaOrigenTipo?: string | null;
  cuentaOrigenNumero?: string | null;
  destinoNombre?: string | null;
  destinoCuenta?: string | null;
  beneficiarioNombre?: string | null;
  beneficiarioTelefono?: string | null;
  canal?: string | null;
  concepto?: string | null;
  /** TRANSFERENCIA | PAGO_SERVICIO | TARJETA_CREDITO | TARJETA_DEBITO | TARJETA (sin saber si es crédito o débito). */
  medioPago?: string | null;
  /** EMPRESA | PERSONAL. */
  ambito?: string | null;
};

export type BancoPagoFiltro = {
  banco?: string;
  desde?: string;
  hasta?: string;
  tipoMoneda?: number;
  medioPago?: string;
  ambito?: string;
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

/** Se dispara cuando el servidor deja de aceptar el token (venció o se reinició): la página vuelve a pedir la clave. */
export const ACCESO_BANCO_BLOQUEADO_EVENT = "bancopagos:bloqueado";

// El token vive solo en memoria: al salir de la página o recargar se vuelve a pedir la clave.
let accesoToken: string | null = null;

function conToken() {
  return { headers: { "X-Banco-Acceso": accesoToken ?? "" } };
}

async function conAcceso<T>(llamada: () => Promise<T>): Promise<T> {
  try {
    return await llamada();
  } catch (error) {
    if (
      axios.isAxiosError(error) &&
      error.response?.status === 403 &&
      (error.response.data as { code?: string } | undefined)?.code === "CLAVE_REQUERIDA"
    ) {
      accesoToken = null;
      window.dispatchEvent(new Event(ACCESO_BANCO_BLOQUEADO_EVENT));
    }
    throw error;
  }
}

export const bancoPagosService = {
  /** Valida la clave (Constante clave_banco) en el servidor; si es correcta guarda el token para las demás llamadas. */
  async validarClave(clave: string) {
    const result = await httpClient.post<{ token: string; expiraMinutos: number }>(`${BASE_URL}/validar-clave`, { clave });
    accesoToken = result.token;
    return result;
  },
  cerrarAcceso() {
    accesoToken = null;
  },
  listarPagos(filtro: BancoPagoFiltro) {
    return conAcceso(() => httpClient.get<BancoPago[]>(`${BASE_URL}/pagos`, { params: filtro, ...conToken() }));
  },
  listarLecturas(estado?: string, top = 200) {
    return conAcceso(() => httpClient.get<BancoCorreoLectura[]>(`${BASE_URL}/lecturas`, { params: { estado, top }, ...conToken() }));
  },
  obtenerConfiguracion() {
    return conAcceso(() => httpClient.get<BancoCorreoPagosConfig>(`${BASE_URL}/configuracion`, conToken()));
  },
  actualizarConfiguracion(payload: BancoCorreoPagosConfigUpdate) {
    return conAcceso(() => httpClient.put<void>(`${BASE_URL}/configuracion`, payload, conToken()));
  },
  /** Encola la lectura. `desde`/`hasta` (yyyy-MM-dd, ambos inclusive) fijan el rango de correos; sin ellos se lee desde la ultima corrida correcta. */
  ejecutar(desde?: string, hasta?: string) {
    return conAcceso(() =>
      httpClient.post<{ accepted: boolean; jobId: string; avisoPorCorreo?: boolean }>(
        `${BASE_URL}/ejecutar`,
        { desde: desde || null, hasta: hasta || null },
        conToken(),
      ),
    );
  },
  reprocesar() {
    return conAcceso(() => httpClient.post<BancoCorreoPagosLog>(`${BASE_URL}/reprocesar`, undefined, conToken()));
  },
  obtenerHistorial(top = 100) {
    return conAcceso(() => httpClient.get<BancoCorreoPagosLog[]>(`${BASE_URL}/historial`, { params: { top }, ...conToken() }));
  },
};
