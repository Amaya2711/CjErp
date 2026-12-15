import httpClient from "./httpClient";

const BASE = "/admin/sctr/polizas";

export type SctrCobertura = "SALUD" | "PENSION";
export type SctrTipoPersonalFiltro = "PROPIO" | "EXTERNO" | "CONTRATA";

export type SctrPoliza = {
  idSctrPoliza: number;
  tipoCobertura: SctrCobertura;
  aseguradora: string;
  nroPoliza: string;
  idEmpresaCj: number | null;
  empresa: string;
  vigenciaDesde: string;
  vigenciaHasta: string;
  /** VIGENTE | VENCIDA | ANULADA (la vencida por fecha ya viene calculada). */
  estado: string;
  totalAsegurados: number;
  usuarioCre: string;
};

export type SctrPolizaGuardar = {
  tipoCobertura: SctrCobertura;
  aseguradora: string;
  nroPoliza: string;
  idEmpresaCj: number | null;
  vigenciaDesde: string;
  vigenciaHasta: string;
};

export type SctrAsegurado = {
  idSctrPolizaEmpleado: number;
  idEmpleado: number | null;
  idContrata: number | null;
  tipoPersonal: string;
  nombre: string;
  tipoDocumento: string;
  nroDocumento: string;
  vigenciaDesde: string;
  vigenciaHasta: string;
  estado: string;
};

export type SctrAsegurable = {
  /** Clave única de fila: E<idEmpleado> o C<idContrata>. */
  clave: string;
  tipoPersonal: string;
  idEmpleado: number | null;
  idContrata: number | null;
  nombre: string;
  tipoDocumento: string;
  nroDocumento: string;
  tieneDniFrente: boolean;
  tieneDniReverso: boolean;
  puedeAsegurarse: boolean;
  motivo: string;
  /** Cobertura VIGENTE que toca el mes en curso o el anterior. */
  cobertura: "MES_ACTUAL" | "MES_ANTERIOR" | "SIN_POLIZA";
  nroPolizaVigente: string;
  vigenteHasta: string;
};

export type SctrAgregarResultado = { agregados: number; omitidos: string[] };

type Raw = Record<string, unknown>;
const texto = (v: unknown) => (v == null ? "" : String(v).trim());
const numero = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const fecha = (v: unknown) => texto(v).slice(0, 10);
const lista = (v: unknown): Raw[] => (Array.isArray(v) ? (v as Raw[]) : []);

const mapPoliza = (r: Raw): SctrPoliza => ({
  idSctrPoliza: Number(r.idSctrPoliza ?? 0),
  tipoCobertura: texto(r.tipoCobertura) as SctrCobertura,
  aseguradora: texto(r.aseguradora),
  nroPoliza: texto(r.nroPoliza),
  idEmpresaCj: numero(r.idEmpresaCj),
  empresa: texto(r.empresa),
  vigenciaDesde: fecha(r.vigenciaDesde),
  vigenciaHasta: fecha(r.vigenciaHasta),
  estado: texto(r.estado),
  totalAsegurados: Number(r.totalAsegurados ?? 0),
  usuarioCre: texto(r.usuarioCre),
});

const mapAsegurado = (r: Raw): SctrAsegurado => ({
  idSctrPolizaEmpleado: Number(r.idSctrPolizaEmpleado ?? 0),
  idEmpleado: numero(r.idEmpleado),
  idContrata: numero(r.idContrata),
  tipoPersonal: texto(r.tipoPersonal),
  nombre: texto(r.nombre),
  tipoDocumento: texto(r.tipoDocumento),
  nroDocumento: texto(r.nroDocumento),
  vigenciaDesde: fecha(r.vigenciaDesde),
  vigenciaHasta: fecha(r.vigenciaHasta),
  estado: texto(r.estado),
});

const mapAsegurable = (r: Raw): SctrAsegurable => {
  const idEmpleado = numero(r.idEmpleado);
  const idContrata = numero(r.idContrata);
  return {
    clave: idContrata != null ? `C${idContrata}` : `E${idEmpleado}`,
    tipoPersonal: texto(r.tipoPersonal),
    idEmpleado,
    idContrata,
    nombre: texto(r.nombre),
    tipoDocumento: texto(r.tipoDocumento),
    nroDocumento: texto(r.nroDocumento),
    tieneDniFrente: r.tieneDniFrente === true,
    tieneDniReverso: r.tieneDniReverso === true,
    puedeAsegurarse: r.puedeAsegurarse === true,
    motivo: texto(r.motivo),
    cobertura: (["MES_ACTUAL", "MES_ANTERIOR"].includes(texto(r.cobertura)) ? texto(r.cobertura) : "SIN_POLIZA") as SctrAsegurable["cobertura"],
    nroPolizaVigente: texto(r.nroPolizaVigente),
    vigenteHasta: fecha(r.vigenteHasta),
  };
};

export const sctrPolizaService = {
  async listar(estado?: string): Promise<SctrPoliza[]> {
    return lista(await httpClient.get<unknown>(BASE, { params: { estado: estado || undefined } })).map(mapPoliza);
  },
  async crear(payload: SctrPolizaGuardar): Promise<SctrPoliza> {
    return mapPoliza(await httpClient.post<Raw>(BASE, payload));
  },
  async actualizar(id: number, payload: SctrPolizaGuardar): Promise<SctrPoliza> {
    return mapPoliza(await httpClient.put<Raw>(`${BASE}/${id}`, payload));
  },
  async anular(id: number): Promise<void> {
    await httpClient.post(`${BASE}/${id}/anular`);
  },

  async listarAsegurados(idPoliza: number): Promise<SctrAsegurado[]> {
    return lista(await httpClient.get<unknown>(`${BASE}/${idPoliza}/asegurados`)).map(mapAsegurado);
  },
  async agregarAsegurados(
    idPoliza: number,
    personas: Array<{ idEmpleado: number | null; idContrata: number | null }>
  ): Promise<SctrAgregarResultado> {
    const r = await httpClient.post<{ agregados?: number; omitidos?: unknown[] }>(`${BASE}/${idPoliza}/asegurados`, { personas });
    return { agregados: Number(r?.agregados ?? 0), omitidos: (r?.omitidos ?? []).map((o) => texto(o)) };
  },
  async quitarAsegurado(idPoliza: number, idSctrPolizaEmpleado: number): Promise<void> {
    await httpClient.delete(`${BASE}/${idPoliza}/asegurados/${idSctrPolizaEmpleado}`);
  },

  async listarAsegurables(params: { tipoPersonal?: string; busqueda?: string; idPoliza?: number }): Promise<SctrAsegurable[]> {
    return lista(
      await httpClient.get<unknown>(`${BASE}/asegurables`, {
        params: { tipoPersonal: params.tipoPersonal || undefined, busqueda: params.busqueda || undefined, idPoliza: params.idPoliza },
      })
    ).map(mapAsegurable);
  },
};
