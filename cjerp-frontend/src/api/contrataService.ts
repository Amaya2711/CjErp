import httpClient from "./httpClient";

const BASE = "/mantenimiento/contratas";

export type ContrataPersona = {
  idContrata: number;
  nombreContrata: string;
  idDocumento: number | null;
  tipoDoc: string;
  nroDocumento: string;
  telefono: string;
  correo: string;
  direccion: string;
  idEmpleadoCj: number | null;
  estado: boolean;
};

export type ContrataPersonaGuardar = {
  nombreContrata: string;
  idDocumento: number | null;
  nroDocumento: string;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  estado: boolean;
};

export type ContrataContratista = {
  idContratista: number;
  nombre: string;
  nroDocumento: string;
  telefono: string;
  correo: string;
  estado: boolean;
};

export type ContrataContratistaGuardar = {
  nombre: string;
  nroDocumento: string | null;
  telefono: string | null;
  correo: string | null;
  estado: boolean;
};

export type ContrataPeriodo = {
  idContrata: number;
  periodo: number;
  nombreContrata: string;
  nroDocumento: string;
  idContratista: number | null;
  contratista: string;
  idClienteCj: number | null;
  cliente: string;
  proyecto: string;
  site: string;
  observacion: string;
};

export type ContrataPeriodoGuardar = {
  idContrata: number;
  periodo: number;
  idContratista: number | null;
  idClienteCj: number | null;
  proyecto: string | null;
  site: string | null;
  observacion: string | null;
};

type Raw = Record<string, unknown>;
const texto = (v: unknown) => (v == null ? "" : String(v).trim());
const numero = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const lista = (v: unknown): Raw[] => (Array.isArray(v) ? (v as Raw[]) : []);

const mapPersona = (r: Raw): ContrataPersona => ({
  idContrata: Number(r.idContrata ?? 0),
  nombreContrata: texto(r.nombreContrata),
  idDocumento: numero(r.idDocumento),
  tipoDoc: texto(r.tipoDoc),
  nroDocumento: texto(r.nroDocumento),
  telefono: texto(r.telefono),
  correo: texto(r.correo),
  direccion: texto(r.direccion),
  idEmpleadoCj: numero(r.idEmpleadoCj),
  estado: r.estado === true,
});

const mapContratista = (r: Raw): ContrataContratista => ({
  idContratista: Number(r.idContratista ?? 0),
  nombre: texto(r.nombre),
  nroDocumento: texto(r.nroDocumento),
  telefono: texto(r.telefono),
  correo: texto(r.correo),
  estado: r.estado === true,
});

const mapPeriodo = (r: Raw): ContrataPeriodo => ({
  idContrata: Number(r.idContrata ?? 0),
  periodo: Number(r.periodo ?? 0),
  nombreContrata: texto(r.nombreContrata),
  nroDocumento: texto(r.nroDocumento),
  idContratista: numero(r.idContratista),
  contratista: texto(r.contratista),
  idClienteCj: numero(r.idClienteCj),
  cliente: texto(r.cliente),
  proyecto: texto(r.proyecto),
  site: texto(r.site),
  observacion: texto(r.observacion),
});

/** Periodo yyyyMM a partir del valor de <input type="month"> (yyyy-MM). */
export const periodoDesdeMes = (mes: string): number => Number(mes.replace("-", ""));

export const contrataService = {
  async listarPersonas(soloActivas = false): Promise<ContrataPersona[]> {
    const r = await httpClient.get<unknown>(`${BASE}/personas`, { params: { soloActivas } });
    return lista(r).map(mapPersona);
  },
  async crearPersona(payload: ContrataPersonaGuardar): Promise<ContrataPersona> {
    return mapPersona(await httpClient.post<Raw>(`${BASE}/personas`, payload));
  },
  async actualizarPersona(id: number, payload: ContrataPersonaGuardar): Promise<ContrataPersona> {
    return mapPersona(await httpClient.put<Raw>(`${BASE}/personas/${id}`, payload));
  },
  async darBajaPersona(id: number): Promise<void> {
    await httpClient.delete(`${BASE}/personas/${id}`);
  },
  async reactivarPersona(id: number): Promise<ContrataPersona> {
    return mapPersona(await httpClient.post<Raw>(`${BASE}/personas/${id}/reactivar`));
  },
  /** Alarga la vigencia hasta el periodo yyyyMM copiando el último registro mensual. Devuelve los meses agregados. */
  async ampliarVigencia(id: number, hasta: number): Promise<number> {
    const r = await httpClient.post<{ agregados?: number }>(`${BASE}/personas/${id}/ampliar-vigencia`, { hasta });
    return Number(r?.agregados ?? 0);
  },

  async listarContratistas(soloActivos = false): Promise<ContrataContratista[]> {
    const r = await httpClient.get<unknown>(`${BASE}/contratistas`, { params: { soloActivos } });
    return lista(r).map(mapContratista);
  },
  async crearContratista(payload: ContrataContratistaGuardar): Promise<ContrataContratista> {
    return mapContratista(await httpClient.post<Raw>(`${BASE}/contratistas`, payload));
  },
  async actualizarContratista(id: number, payload: ContrataContratistaGuardar): Promise<ContrataContratista> {
    return mapContratista(await httpClient.put<Raw>(`${BASE}/contratistas/${id}`, payload));
  },
  async darBajaContratista(id: number): Promise<void> {
    await httpClient.delete(`${BASE}/contratistas/${id}`);
  },

  async listarPeriodo(periodo: number): Promise<ContrataPeriodo[]> {
    return lista(await httpClient.get<unknown>(`${BASE}/periodos/${periodo}`)).map(mapPeriodo);
  },
  async guardarPeriodo(payload: ContrataPeriodoGuardar): Promise<void> {
    await httpClient.put(`${BASE}/periodos`, payload);
  },
  async quitarDelPeriodo(periodo: number, idContrata: number): Promise<void> {
    await httpClient.delete(`${BASE}/periodos/${periodo}/${idContrata}`);
  },
  async copiarPeriodo(destino: number, origen: number): Promise<number> {
    const r = await httpClient.post<{ copiados?: number }>(`${BASE}/periodos/${destino}/copiar-desde/${origen}`);
    return Number(r?.copiados ?? 0);
  },
};
