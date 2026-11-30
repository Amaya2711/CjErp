import httpClient from "./httpClient";

export type AntiguedadRow = {
  idEmpleado: number;
  nombreEmpleado: string;
  nroDocumento: string;
  empresa: string;
  cliente: string;
  area: string;
  ubicacion: string;
  idActivo: boolean;
  /** Inicio del último contrato firmado dentro de la misma empresa (base de la antigüedad). */
  fechaIniLaboral: string;
  /** Inicio original del registro; difiere de fechaIniLaboral si la empresa cambió. */
  fechaIniRegistro: string;
  cambioEmpresa: boolean;
  fechaCambioEmpresa: string | null;
  empresaPorCambio: string | null;
  fechaFinContrato: string;
  fechaBaja: string | null;
  ultContratoIni: string;
  ultContratoFin: string;
  nroContratos: number;
  anios: number;
  meses: number;
  dias: number;
  antiguedadTexto: string;
  antiguedadDias: number;
  hitoCumplido: number | null;
  fechaHitoCumplido: string | null;
  hitoProximo: number | null;
  fechaHitoProximo: string | null;
  diasParaHito: number | null;
  estadoHito: "POR CUMPLIR" | "CUMPLIDO" | "EN CURSO";
  saldoVacaciones: number | null;
  periodosConSaldo: number | null;
  tieneAntecedentes: boolean;
  registrosPrevios: number;
  primerIngresoHistorico: string | null;
  empresaAnterior: string | null;
  avisoAntecedente: string;
};

export type AntiguedadContrato = {
  idHistorialLaboral: number | null;
  fechaIniLaboral: string;
  fechaFinLaboral: string;
  tipoMovimiento: string;
  motivoMovimiento: string;
  observacion: string;
  usuarioCre: string;
  fechaCreacion: string;
};

export type AntiguedadRegistro = {
  idEmpleado: number;
  nombreEmpleado: string;
  empresa: string;
  fechaIniLaboral: string;
  fechaFinLaboral: string;
  fechaBaja: string | null;
  idActivo: boolean;
  esRegistroActual: boolean;
};

export type AntiguedadHistorial = {
  contratos: AntiguedadContrato[];
  registros: AntiguedadRegistro[];
};

export async function listarAntiguedad(params: {
  hitos: string;
  diasAnticipacion: number;
}): Promise<AntiguedadRow[]> {
  const response = await httpClient.get<AntiguedadRow[]>("/recursoshumanos/antiguedad", { params });
  return Array.isArray(response) ? response : [];
}

export async function obtenerHistorialAntiguedad(idEmpleado: number): Promise<AntiguedadHistorial> {
  const response = await httpClient.get<AntiguedadHistorial>(`/recursoshumanos/antiguedad/${idEmpleado}/historial`);
  return {
    contratos: Array.isArray(response?.contratos) ? response.contratos : [],
    registros: Array.isArray(response?.registros) ? response.registros : [],
  };
}
