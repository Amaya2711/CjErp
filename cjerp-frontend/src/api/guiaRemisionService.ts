import httpClient from "./httpClient";

const BASE = "/logistica/guias-remision";

export type GreDetalle = {
  item: number;
  cantidad: number;
  unidadCodigo: string;
  descripcion: string;
  codigoBien?: string | null;
  codPap?: string | null;
  posicion?: number | null;
};

export type GreGuia = {
  idGuia: number;
  rucEmisor: string;
  razonSocialEmisor: string;
  serie: string;
  numero: number | null;
  numeroCompleto: string;
  fechaEmision: string | null;
  fechaTraslado: string;
  motivoCodigo: string;
  motivoDescripcion: string | null;
  modalidadCodigo: string;
  pesoBrutoTotal: number;
  unidadPeso: string;
  destinatarioTipoDoc: string;
  destinatarioNroDoc: string;
  destinatarioNombre: string;
  partidaUbigeo: string;
  partidaDireccion: string;
  llegadaUbigeo: string;
  llegadaDireccion: string;
  transportistaRuc: string | null;
  transportistaNombre: string | null;
  transportistaMtc: string | null;
  observaciones: string | null;
  nroSolicitud: number | null;
  estado: string;
  ambiente: string | null;
  ticket: string | null;
  codRespuesta: string | null;
  mensajeSunat: string | null;
  certificadoInfo: string | null;
  tieneXml: boolean;
  tieneCdr: boolean;
  usuarioCreacion: string | null;
  fechaCreacion: string;
  detalle: GreDetalle[];
};

export type GreGuardar = Omit<
  GreGuia,
  | "idGuia" | "razonSocialEmisor" | "numero" | "numeroCompleto" | "fechaEmision" | "estado" | "ambiente" | "ticket" | "codRespuesta"
  | "mensajeSunat" | "certificadoInfo" | "tieneXml" | "tieneCdr" | "usuarioCreacion" | "fechaCreacion" | "rucEmisor"
> & { idGuia?: number | null; rucEmisor: string };

export type GreConfig = {
  envioHabilitado: boolean;
  certificadoConfigurado: boolean;
  certificadoAutofirmadoPermitido: boolean;
  apiBaseUrl: string;
  emisores: { ruc: string; razonSocial: string }[];
  series: { ruc: string; serie: string; ultimo: number }[];
};

export type GreEmitirResultado = { guia: GreGuia; enviadoASunat: boolean; mensaje: string };

export const obtenerConfigGre = () => httpClient.get<GreConfig>(`${BASE}/configuracion`);

export const listarGuias = (filtro: { estado?: string; desde?: string; hasta?: string }) =>
  httpClient.get<GreGuia[]>(BASE, { params: filtro });

export const obtenerGuia = (id: number) => httpClient.get<GreGuia>(`${BASE}/${id}`);

export const guardarGuia = (dto: GreGuardar) => httpClient.post<GreGuia>(BASE, dto);

export const emitirGuia = (id: number) => httpClient.post<GreEmitirResultado>(`${BASE}/${id}/emitir`, undefined, { timeout: 180000 });

export const consultarTicketGuia = (id: number) => httpClient.post<GreEmitirResultado>(`${BASE}/${id}/consultar-ticket`, undefined, { timeout: 120000 });

export const eliminarBorradorGuia = (id: number) => httpClient.delete<boolean>(`${BASE}/${id}`);

/** Descarga un archivo (xml | cdr | pdf) con la sesion actual y lo guarda en el navegador. */
export async function descargarArchivoGuia(id: number, tipo: "xml" | "cdr" | "pdf", nombre: string): Promise<void> {
  const blob = await httpClient.get<Blob>(`${BASE}/${id}/${tipo}`, { responseType: "blob", timeout: 120000 });
  const url = URL.createObjectURL(blob);
  if (tipo === "pdf") {
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
