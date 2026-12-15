import httpClient from "./httpClient";
import { getConstantesPorCampo } from "./constantesService";

const BASE_URL = "/admin/sctr/personal";

/** Cargos SCTR sobre EmpleadoCj: 50 propio, 51 externo, 52 contrata. */
export type SctrTipoPersonal = "PROPIO" | "EXTERNO" | "CONTRATA";

export type SctrPersonal = {
  idEmpleado: number;
  nombreEmpleado?: string | null;
  idTipoDocumento?: number | null;
  tipoDocumento?: string | null;
  nroDocumento?: string | null;
  fechaNacimiento?: string | null;
  idCargo: number;
  tipoPersonal?: SctrTipoPersonal | null;
  idActivo?: boolean | null;
  /** Vigente = IdActivo = 1. */
  esVigente: boolean;
  idEstado?: number | null;
  fechaIniLaboral?: string | null;
  fechaFinLaboral?: string | null;
  idEmpresaCj?: number | null;
  empresa?: string | null;
  idSctrEmpleadoContrata?: number | null;
  idContratista?: number | null;
  contratista?: string | null;
  rucContratista?: string | null;
  idClienteCj?: number | null;
  cliente?: string | null;
  idAreaCj?: number | null;
  area?: string | null;
  idUbicacionCj?: number | null;
  ubicacion?: string | null;
  idResponsableCj?: number | null;
  responsable?: string | null;
  idSexo?: number | null;
  telefono?: string | null;
  correo?: string | null;
  direccion?: string | null;
};

export type SctrResultadoDocumento =
  | "NO_EXISTE"
  | "ENCONTRADO"
  | "MULTIPLES_VIGENTES"
  | "SOLO_HISTORICO"
  | "SOLO_OTRO_CARGO";

export type SctrDocumentoEncontrado = {
  idEmpleado: number;
  nombreEmpleado?: string | null;
  idCargo: number;
  /** PROPIO | EXTERNO | CONTRATA | OTRO (cargo fuera de SCTR). */
  tipoPersonal?: string | null;
  cargoDescripcion?: string | null;
  idTipoDocumento?: number | null;
  nroDocumento?: string | null;
  idActivo?: boolean | null;
  idEstado?: number | null;
  fechaIniLaboral?: string | null;
  fechaFinLaboral?: string | null;
  empresa?: string | null;
};

export type SctrResolucionDocumento = {
  nroDocumentoNormalizado?: string | null;
  resultado: SctrResultadoDocumento;
  idEmpleadoResuelto?: number | null;
  totalFilas: number;
  vigentesSctr: number;
  historicosSctr: number;
  otrosCargos: number;
  puedeRegistrarContrata: boolean;
  mensaje?: string | null;
};

export type SctrBuscarDocumentoResultado = {
  resolucion: SctrResolucionDocumento;
  coincidencias: SctrDocumentoEncontrado[];
};

export type SctrContrataRegistrarRequest = {
  nombreEmpleado: string;
  idDocumento: number;
  nroDocumento: string;
  /** yyyy-MM-dd */
  fechaNacimiento: string;
  idContratista: number;
  idSexo?: number | null;
  telefono?: string | null;
  correo?: string | null;
  direccion?: string | null;
  /** yyyy-MM-dd; vacío = hoy. */
  fechaInicio?: string | null;
  idEmpresaCj?: number | null;
};

export type SctrContrataRegistrarResultado = {
  idEmpleado: number;
  idSctrEmpleadoContrata: number;
  idCargo: number;
  tipoPersonal?: string | null;
};

/** Fila genérica (claves camelCase) de los conjuntos de resultado de las consultas de la ficha. */
export type SctrFila = Record<string, string | number | boolean | null | undefined>;

export type SctrHistorial = { solicitudes: SctrFila[]; polizas: SctrFila[]; descuentos: SctrFila[]; incidencias: SctrFila[] };
export type SctrDocumentos = { identidad: SctrFila[]; poliza: SctrFila[] };
export type SctrAsignaciones = { laborales: SctrFila[]; contratistas: SctrFila[]; solicitudes: SctrFila[] };

export type SctrCatalogoOpcion = { value: number; label: string; extra?: string };

function extraerArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export async function buscarDocumentoSctr(nroDocumento: string): Promise<SctrBuscarDocumentoResultado> {
  return httpClient.get<SctrBuscarDocumentoResultado>(`${BASE_URL}/buscar-documento`, { params: { nroDocumento } });
}

export async function listarPersonalSctr(params: {
  tipoPersonal?: SctrTipoPersonal | null;
  soloVigentes: boolean;
  busqueda?: string;
}): Promise<SctrPersonal[]> {
  const response = await httpClient.get<SctrPersonal[]>(BASE_URL, {
    params: {
      tipoPersonal: params.tipoPersonal || undefined,
      soloVigentes: params.soloVigentes,
      busqueda: params.busqueda?.trim() || undefined,
    },
  });
  return extraerArray<SctrPersonal>(response);
}

export async function obtenerPersonalSctr(idEmpleado: number): Promise<SctrPersonal> {
  return httpClient.get<SctrPersonal>(`${BASE_URL}/${idEmpleado}`);
}

export async function listarDuplicadosSctr(nroDocumento?: string): Promise<SctrFila[]> {
  const response = await httpClient.get<SctrFila[]>(`${BASE_URL}/duplicados`, {
    params: { nroDocumento: nroDocumento?.trim() || undefined },
  });
  return extraerArray<SctrFila>(response);
}

export async function obtenerHistorialSctr(idEmpleado: number): Promise<SctrHistorial> {
  return httpClient.get<SctrHistorial>(`${BASE_URL}/${idEmpleado}/historial`);
}

export async function obtenerCoberturaSctr(idEmpleado: number, desde: string, hasta: string): Promise<SctrFila[]> {
  const response = await httpClient.get<SctrFila[]>(`${BASE_URL}/${idEmpleado}/cobertura`, { params: { desde, hasta } });
  return extraerArray<SctrFila>(response);
}

export async function obtenerDocumentosSctr(idEmpleado: number): Promise<SctrDocumentos> {
  return httpClient.get<SctrDocumentos>(`${BASE_URL}/${idEmpleado}/documentos`);
}

export async function obtenerAsignacionesSctr(idEmpleado: number): Promise<SctrAsignaciones> {
  return httpClient.get<SctrAsignaciones>(`${BASE_URL}/${idEmpleado}/asignaciones`);
}

export async function registrarContrataSctr(request: SctrContrataRegistrarRequest): Promise<SctrContrataRegistrarResultado> {
  return httpClient.post<SctrContrataRegistrarResultado>(`${BASE_URL}/contrata`, request);
}

export async function registrarAsignacionContrataSctr(
  idEmpleado: number,
  request: { idContratista: number; fechaInicio?: string | null }
): Promise<void> {
  await httpClient.post(`${BASE_URL}/${idEmpleado}/contrata/asignacion`, request);
}

export async function finalizarAsignacionContrataSctr(idEmpleado: number, fechaFin?: string | null): Promise<void> {
  await httpClient.post(`${BASE_URL}/${idEmpleado}/contrata/asignacion/finalizar`, { fechaFin: fechaFin || null });
}

/**
 * Catálogo de Constante identificado por su Correlativo (el SP valida contra Constante.Correlativo):
 * CONTRATISTA_SCTR (valorFin = RUC), TIPO_DOC y EMPRESA_CJ. Se reutiliza GET /lookup/constantes.
 */
export async function listarCatalogoSctr(campo: "CONTRATISTA_SCTR" | "TIPO_DOC" | "EMPRESA_CJ"): Promise<SctrCatalogoOpcion[]> {
  const data = await getConstantesPorCampo(campo);
  return data
    .map((item) => {
      const value = Number(item.correlativo ?? item.codigo);
      const label = String(item.valorIni ?? item.descripcion ?? "").trim();
      const extra = String(item.valorFin ?? "").trim();
      return { value, label, extra: extra || undefined };
    })
    .filter((item) => Number.isFinite(item.value) && item.label)
    .sort((a, b) => a.label.localeCompare(b.label));
}
