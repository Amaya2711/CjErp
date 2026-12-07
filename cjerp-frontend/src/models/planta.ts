// Planta (migración de FrmPlanta). Backend: CjERP.Api/Controllers/PlantaController.cs · SP: CjERP.Backend/Database/Planta

export type PlantaEtapa = "ASIGNAR" | "REQUERIR" | "COMPRAR" | "RECEPCIONAR" | "FABRICAR" | "GALVANIZAR" | "DESPACHAR" | "REPORTE";

/** Campos de DetPlanta que se pueden editar (lista blanca de sp_Planta_Linea_Actualizar). */
export type PlantaCampo =
  | "IdRespReq"
  | "RutaPre"
  | "FechaRecojo"
  | "IdEstAdicional"
  | "FechaFab"
  | "FechaFinFab"
  | "IdEstadoFab"
  | "PesoDet"
  | "IdProveedorGal"
  | "FechaGal"
  | "FechaFinGal"
  | "ImgGuiaGal"
  | "ImgPckGal"
  | "FechaDespacho"
  | "ImgDespacho"
  | "IdEstadoDespacho";

export type TipoArchivoPlanta = "anexo" | "presupuesto" | "guia" | "packing" | "despacho";

export type PlantaCatalogo = { tipo: string; codigo: string; nombre?: string | null; extra?: string | null };

export type PlantaConsulta = {
  etapa: PlantaEtapa;
  nroSolicitud?: string;
  usuario?: string;
  idResponsable?: number;
  idCliente?: number;
  idProyecto?: number;
  idSite?: string;
  correSite?: number;
  desde?: string;
  hasta?: string;
};

/** Línea de DetPlanta. Clave: nroSolicitud + posicion + idOcRel (desde Recepcionar hay una fila por OC). */
export type PlantaLinea = {
  nroSolicitud: string;
  posicion: string;
  idOcRel?: string | null;
  correlativoRel?: number | null;
  codPap?: string | null;
  nombreMaterial?: string | null;
  unidadMedida?: string | null;
  cantSap: number;
  idCliente?: number | null;
  nombreCliente?: string | null;
  idProyecto?: number | null;
  nombreProyecto?: string | null;
  idSite?: string | null;
  correSite?: number | null;
  nombreSite?: string | null;
  tipoTrabajo?: string | null;
  idEstado: number;
  nomEstado?: string | null;
  fechaSolicitud?: string | null;
  fechaEntrega?: string | null;
  diasParaEntrega?: number | null;
  usuarioSolicitud?: string | null;
  observacionLinea?: string | null;
  comentario?: string | null;
  idRespReq?: number | null;
  responsable?: string | null;
  idRespAprobar?: number | null;
  validador?: string | null;
  idRespCompra?: number | null;
  comprador?: string | null;
  rutaPre?: string | null;
  cantImg: number;
  fechaRecojo?: string | null;
  idEstAdicional?: number | null;
  fechaFab?: string | null;
  fechaFinFab?: string | null;
  idEstadoFab?: number | null;
  pesoDet?: number | null;
  nroGalvanizado?: string | null;
  idProveedorGal?: number | null;
  fechaGal?: string | null;
  fechaFinGal?: string | null;
  imgGuiaGal?: string | null;
  imgPckGal?: string | null;
  fechaDespacho?: string | null;
  idEstadoDespacho?: number | null;
  imgDespacho?: string | null;
  detalleOc?: string | null;
};

export type PlantaAnexo = { nroSolicitud: string; posicion: string; imagenCarga?: string | null; usuario?: string | null; fechaCarga?: string | null };

export type PlantaOrdenCompra = {
  idOc: string;
  correlativo?: number | null;
  nombreCliente?: string | null;
  nombreProyecto?: string | null;
  idSite?: string | null;
  nombreSite?: string | null;
  tipoTrabajo?: string | null;
  /** Importes en la moneda real de la OC (`moneda`); no se convierten. */
  subtotal?: number | null;
  igv?: number | null;
  total?: number | null;
  moneda?: string | null;
  usuario?: string | null;
  formaPago?: string | null;
  comprobante?: string | null;
  fechaCreacion?: string | null;
  responsable?: string | null;
  idEstado?: number | null;
};

export type PlantaSolicitudItem = { codPap: string; cantidad: number; fechaEntrega: string; observacion?: string; anexos: string[] };

export type PlantaSolicitudRegistrar = {
  idCliente: number;
  idProyecto: number;
  idSite: string;
  correSite: number;
  tipoTrabajo: string;
  comentario?: string;
  items: PlantaSolicitudItem[];
};

export type PlantaLineaClave = { nroSolicitud: string; posicion: string; idOcRel?: string | null };

export type PlantaEtapaGrabar = {
  etapa: Exclude<PlantaEtapa, "REPORTE">;
  items: PlantaLineaClave[];
  ocs?: { idOc: string; correlativo?: number | null }[];
  idValidador?: number;
};

export type PlantaDashboardFila = { dimension: "KPI" | "ESTADO" | "TRABAJO" | "CLIENTE"; etiqueta: string; orden: number; lineas: number; unidades: number; vencidas: number };
