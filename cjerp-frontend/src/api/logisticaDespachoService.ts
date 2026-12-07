import httpClient from "./httpClient";
import type {
  DespachoAgencia,
  DespachoConsulta,
  DespachoEnvioLinea,
  DespachoImagenResultado,
  DespachoLinea,
  DespachoSerie,
  DespachoValidador,
  DespacharItem,
  RegistrarEnvio,
  RegistrarExcedente,
  RegistrarRecojer,
  TipoImagenDespacho,
} from "../models/logisticaDespacho";

/** Backend: CjERP.Api/Controllers/LogisticaEquiposDespachoController.cs (misma regla de negocio que la app móvil de logística). */
const BASE = "/logistica/equipos/despacho";

const params = (c: DespachoConsulta) => ({
  solicitudes: c.solicitudes?.trim() || undefined,
  idCliente: c.idCliente,
  idProyecto: c.idProyecto,
  idSite: c.idSite,
  correSite: c.correSite,
});

export const consultarPorDespachar = (c: DespachoConsulta) => httpClient.get<DespachoLinea[]>(`${BASE}/despachar`, { params: params(c) });
export const consultarPorEnviar = (c: DespachoConsulta) => httpClient.get<DespachoEnvioLinea[]>(`${BASE}/enviar`, { params: params(c) });
export const consultarExcedentes = (c: DespachoConsulta) => httpClient.get<DespachoEnvioLinea[]>(`${BASE}/excedente`, { params: params(c) });
export const consultarPorRecojer = (c: DespachoConsulta) => httpClient.get<DespachoEnvioLinea[]>(`${BASE}/recojer`, { params: params(c) });

export const listarSeriesDespacho = (codPap: string, buscar?: string) =>
  httpClient.get<DespachoSerie[]>(`${BASE}/despachar/series`, { params: { codPap, buscar: buscar?.trim() || undefined } });

export const listarValidadoresDespacho = (buscar?: string) =>
  httpClient.get<DespachoValidador[]>(`${BASE}/despachar/validadores`, { params: { buscar: buscar?.trim() || undefined } });

/** Autoriza y ejecuta el despacho (3/4 → 5). El validador debe estar en sp_ListarValidadorLogistica: el servidor lo comprueba. */
export const despacharLineas = (items: DespacharItem[], idValidador: number) =>
  httpClient.post<{ procesadas: number; conDiferencia: number }>(`${BASE}/despachar`, { items, idValidador });

export const rechazarDespacho = (items: { nroSolicitud: string; posicion: string }[], observacion: string) =>
  httpClient.post<{ procesadas: number }>(`${BASE}/despachar/rechazar`, { items, observacion });

export const listarAgenciasDespacho = () => httpClient.get<DespachoAgencia[]>(`${BASE}/agencias`);
export const crearAgenciaDespacho = (nombre: string, ruc?: string) =>
  httpClient.post<DespachoAgencia>(`${BASE}/agencias`, { nombre, ruc: ruc?.trim() || undefined });

export const registrarEnvioLineas = (payload: RegistrarEnvio) => httpClient.post<{ procesadas: number }>(`${BASE}/enviar`, payload);
export const registrarExcedenteLineas = (payload: RegistrarExcedente) => httpClient.post<{ procesadas: number }>(`${BASE}/excedente`, payload);
export const registrarRecojoLineas = (payload: RegistrarRecojer) => httpClient.post<{ procesadas: number }>(`${BASE}/recojer`, payload);

/** Sube una foto a SharePoint y devuelve su ruta (`storagePath`) para enviarla al registrar. */
export const subirImagenDespacho = (
  archivo: File,
  tipo: TipoImagenDespacho,
  datos: { nroSolicitud?: string; codPap?: string; posicion?: string; nroGuia?: string } = {},
) => {
  const form = new FormData();
  form.append("archivo", archivo);
  form.append("tipo", tipo);
  for (const [k, v] of Object.entries(datos)) if (v) form.append(k, v);
  return httpClient.post<DespachoImagenResultado>(`${BASE}/imagen`, form, { timeout: 120000 });
};
