// Página /logistica/gestionequipos/despacho: x Despachar, x Enviar, Excedente y x Recojer (mismas etapas de la app móvil).

/** Línea de x Enviar / Excedente / x Recojer (el SP devuelve las mismas columnas). */
export type DespachoEnvioLinea = {
  nroSolicitud: string;
  pedidoSap?: string | null;
  correlativo?: string | null;
  posicion: string;
  codPap?: string | null;
  nombreMaterial?: string | null;
  unidadMedida?: string | null;
  esEquipo: boolean;
  /** Cantidad despachada (la que se envía). */
  cantSap: number;
  serie?: string | null;
  observacion?: string | null;
  /** Foto del despacho: código numérico del sistema antiguo o ruta de SharePoint. */
  rutaImagen?: string | null;
  idEstado: number;
  nomEstado?: string | null;
  idCliente?: number | null;
  idProyecto?: number | null;
  idSite?: string | null;
  correSite?: number | null;
  tipoTrabajo?: string | null;
  nombreSite?: string | null;
  nombreProyecto?: string | null;
  nombreCliente?: string | null;
  fechaCreacion?: string | null;
  fechaSolicitud?: string | null;
  fechaAprobar?: string | null;
  fechaDespacho?: string | null;
  solicitante?: string | null;
  esSistemaNuevo: boolean;
  /** Solo x Recojer: datos del retorno ya registrado. */
  nroGuiaExce?: string | null;
  fechaExce?: string | null;
  imagenExcedente?: string | null;
  agenciaRetorno?: string | null;
};

/** Línea de x Despachar (sin los datos de envío ni de retorno). */
export type DespachoLinea = Omit<DespachoEnvioLinea, "nroGuiaExce" | "fechaExce" | "imagenExcedente" | "agenciaRetorno" | "fechaSolicitud" | "fechaDespacho">;

export type DespachoConsulta = {
  solicitudes?: string;
  idCliente?: number;
  idProyecto?: number;
  idSite?: string;
  correSite?: number;
};

export type DespachoSerie = { serie: string; pedidoSap?: string | null; idSite?: string | null };
export type DespachoValidador = { idEmpleado: number; nombreEmpleado: string };

/** Material cuyas líneas no se cubren con el libro de stock (script Database/Logistica/43). */
export type DespachoStockFaltante = {
  codPap: string;
  nombreMaterial?: string | null;
  requerido: number;
  despachado: number;
  aprobado: number;
  disponible: number;
  faltante: number;
};
export type DespachoAgencia = { idAgencia: number; nombre: string; ruc?: string | null };

export type DespachoImagenResultado = { fileName: string; fileUrl: string; storagePath: string };

export type DespacharItem = {
  nroSolicitud: string;
  posicion: string;
  serie?: string;
  cantidad?: number;
  rutaImagen: string;
  observacion?: string;
};

export type ItemConImagen = { nroSolicitud: string; posicion: string; imagen?: string };

export type RegistrarEnvio = {
  items: ItemConImagen[];
  nroGuia: string;
  idAgencia: number;
  monto: number;
  fechaEnvio: string; // yyyy-mm-dd
  horaEnvio: string; // HH:mm
  descripcion?: string;
  imagenGuia: string;
};

export type RegistrarExcedente = {
  items: ItemConImagen[];
  nroGuia: string;
  idAgencia: number;
  imagenExcedente?: string;
};

export type RegistrarRecojer = {
  items: ItemConImagen[];
  observacion?: string;
  imagenRecojo?: string;
};

export type TipoImagenDespacho = "despacho" | "guia" | "envio" | "excedente" | "recojo";
