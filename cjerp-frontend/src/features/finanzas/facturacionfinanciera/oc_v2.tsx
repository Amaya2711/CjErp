import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { abrirAdjunto } from "../../../utils/adjuntos";
import {
  matchesCrudToolbarSearch,
  type CrudToolbarSearchField,
} from "../../../components/base/CrudToolbar";
import ConfirmDialog from "../../../components/base/ConfirmDialog";
import { FiltroOperativoLookup } from "../../../components/lookups/FiltroOperativoLookup";
import {
  aprobarOrdenCompra,
  actualizarOrdenCompra,
  asociarRecibosOrdenCompra,
  desasociarRecibosOrdenCompra,
  buscarOrdenCompraCabecera,
  buscarOrdenCompraDetalle,
  buscarMontoOcOrdenCompra,
  eliminarDetalleOrdenCompra,
  rechazarDetalleOrdenCompra,
  buscarRecibosAsociadosOrdenCompra,
  buscarRecibosSinAsociarOrdenCompra,
  descargarOrdenCompraPdf,
  generarPagoNuevoOrdenCompra,
  generarPagoNuevoMasivoOrdenCompra,
  insertarOrdenCompra,
  obtenerOrdenCompraEdicion,
  rechazarOrdenCompraMasivo,
  subirArchivoOrdenCompra,
  type OrdenCompraCabeceraDto,
  type OrdenCompraCabeceraOtDto,
  type OrdenCompraDetalleDto,
  type OrdenCompraGenerarPagoNuevoPayload,
  type OrdenCompraInsertPayload,
  type OrdenCompraMontoOcDto,
  type OrdenCompraReciboDto,
} from "../../../api/ordenCompraService";
import { useConstantesPorCampo } from "../../../hooks/useConstantesPorCampo";
import { listarSolicitanteOptions } from "../../../api/solicitanteService";
import { listarGestorOptions, listarGestorValidadorOptions } from "../../../api/gestorService";
import { listarEmpleadosCta } from "../../../api/empleadoService";
import { getFiltrosOperativos } from "../../../api/filtroOperativoService";
import { getAuthUser, hasFullPageActionAccess } from "../../../utils/authStorage";
import {
  seguridadPermisosAccionesService,
  type PermisoAccionDto,
} from "../../seguridad/services/seguridadPermisosAccionesService";
import type { ConstanteOption } from "../../../models/constante";
import type { EmpleadoCta } from "../../../models/empleadoCta";
import type { FiltroOperativoValue } from "../../../models/filtroOperativo";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { Eye, FileDown, FileText, SquarePen } from "lucide-react";import { buildPlanillaConsultaEstadosRequest, consultarGastosPagadosPorId, consultarPlanillaEstados } from "../../../api/planillaConsultaService";
import GastosPage, { type GastoEditorRequest } from "../tesoreria/gastos";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import OcResumenPanel from "./OcResumenPanel";
import { MultiFiltroBuscable, multiFiltroResumenStyle } from "./MultiFiltroBuscable";
import type { GridColumn } from "../../../components/datagrid/types";

// Fila se mantiene en cada registro para enlazar el pago con DetOrdenCompra,
// pero no se muestra como columna. Detalle sí debe estar disponible al usuario.
// IdResponsable se conserva en cada fila para filtros y validaciones; no se
// agrega a las columnas visibles. El nombre sí se muestra para identificar al
// beneficiario del pago.
const OC_GASTOS_COLUMNAS_INICIALES = ["IdOc", "Fila", "EstadoOcSemaforo", "FechaOc", "Cliente", "NombreProyecto", "Site", "TipoTrabajo", "Tarea", "Detalle", "ResponsableOc", "Cuenta", "CuentaInter", "NombreCta", "Banco", "Comprobante", "MonedaOc", "SubtotalOc", "SubtotalPlanilla", "AvanceOc", "DiferenciaSubtotal", "DiferenciaAvanceOc", "PagoNuevo", "CorrelativoPlanilla", "SolicitanteOc", "PrimeraValidacion", "SegundaValidacion", "TerceraValidacion"];

// Texto de una combinación cliente / proyecto / site / tipo de trabajo / tarea (omite vacíos).
const textoOt = (ot: OrdenCompraCabeceraOtDto) =>
  [ot.cliente, ot.proyecto, ot.site, ot.tipoTrabajo, ot.tarea].map((v) => (v ?? "").trim()).filter(Boolean).join(" / ");

// Resumen de todas las combinaciones de la OC (concatenadas; la celda lo trunca y el clic abre el detalle completo).
// Resumen de las posiciones de la OC con las mismas columnas de "Ver detalle" (se trunca en la celda).
const resumenDetalleOcBandeja = (item: OrdenCompraCabeceraDto) =>
  (item.detallePosiciones ?? [])
    .map((p) => [p.fila, p.cliente, p.proyecto, p.site, p.tipoTrabajo, p.ot, p.tarea, p.detalle].map((v) => String(v ?? "").trim()).filter(Boolean).join(" / "))
    .join(" | ");

const resumenOtsCabecera = (item: OrdenCompraCabeceraDto) => {
  const ots = item.ots ?? [];
  if (ots.length === 0) {
    return [item.nombreCliente, item.nombreProyecto, item.nombreSite].map((v) => (v ?? "").trim()).filter(Boolean).join(" / ") || "-";
  }
  return ots.map(textoOt).join(" | ");
};

// Valores distintos de un campo entre todas las posiciones de la OC (con respaldo al dato de la primera posición).
const valoresDistintosOts = (item: OrdenCompraCabeceraDto, campo: "cliente" | "proyecto" | "site", respaldo?: string | null) => {
  const valores = Array.from(new Set((item.ots ?? []).map((ot) => (ot[campo] ?? "").trim()).filter(Boolean)));
  return valores.length > 0 ? valores.join(" | ") : (respaldo ?? "").trim() || "-";
};
const OC_GASTOS_MAX_COLUMNAS_VISIBLES = 32;
type OcGastosGridRow = Record<string, unknown> & { __key: string };
const COLORES_ESTADO_OC: Record<string, string> = {
  R: "#D32F2F",
  A: "#2E7D32",
  "3": "#1976D2",
  "2": "#FBC02D",
  "1": "#F57C00",
  P: "#FFFFFF",
};
const ETIQUETAS_ESTADO_OC: Record<string, string> = {
  R: "Rechazada",
  A: "Aprobado",
  "3": "3era aprobación",
  "2": "2da aprobación",
  "1": "1era aprobación",
  P: "S/O",
};
const OC_GASTOS_COLUMNAS_NUMERICAS = new Set([
  "SubtotalOc",
  "PrecioUniOc",
  "CantOc",
  "MontoDetalleOc",
  "SubtotalPlanilla",
  "SaldoOcVsPlanilla",
]);
const OC_GASTOS_COLUMN_LABELS: Record<string, string> = {
  IdOc: "OC",
  Fila: "Fila",
  EstadoOcSemaforo: "Estado OC",
  FechaOc: "Fecha",
  NombreProyecto: "Proyecto",
  SolicitanteOc: "Solicitante OC",
  CorrelativoPlanilla: "Correlativo pago",
  TipoTrabajo: "Tipo trabajo",
  IdTarea: "Id tarea",
  Tarea: "Tarea",
  Detalle: "Detalle",
  IdResponsable: "Id responsable",
  ResponsableOc: "Responsable OC",
  IdCargo: "Id cargo",
  Cuenta: "Cuenta",
  CuentaInter: "Cuenta interbancaria",
  NombreCta: "Titular de cuenta",
  Banco: "Banco",
  IdComprobante: "Id comprobante",
  Comprobante: "Comprobante",
  SubtotalOc: "Subtotal OC",
  MonedaOc: "Moneda",
  SubtotalPlanilla: "Subtotal planilla",
  AvanceOc: "Avance OC",
  DiferenciaSubtotal: "Saldo subtotal",
  DiferenciaAvanceOc: "Saldo avance OC",
  PagoNuevo: "Pago nuevo",
  EstadoOc: "Estado",
  PrimeraValidacion: "1ra validación",
  SegundaValidacion: "2da validación",
  TerceraValidacion: "3ra validación",
};
const OC_APPROVAL_TAB_ACTION_KEYS = {
  2: "tab.validacion_2",
  3: "tab.validacion_3",
} as const;
type AgrupacionAprobacion = "sin-filtro" | "solicitante" | "solicitante-responsable" | "responsable";

function buildResponsableDisplay(empleado: EmpleadoCta): string {
  return [empleado.nombreEmpleado, empleado.nombreBanco, empleado.nombreCta]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(" - ");
}

function getReporteRowIdOc(row: Record<string, unknown>): string {
  const key = Object.keys(row).find((name) => name.toLowerCase() === "idoc");
  return key ? String(row[key] ?? "").trim() : "";
}

function getReporteRowIdProyecto(row: Record<string, unknown>): string {
  const key = Object.keys(row).find((name) => name.toLowerCase() === "idproyecto");
  return key ? String(row[key] ?? "").trim() : "";
}

function getReporteRowValue(row: Record<string, unknown>, column: string): unknown {
  const key = Object.keys(row).find((name) => name.toLowerCase() === column.toLowerCase());
  return key ? row[key] : undefined;
}

type ColumnFilterDropdownProps = {
  header: { key: string; label: string };
  filtroColumnaMenuRef: React.RefObject<HTMLDivElement | null>;
  filtrosColumnas: Record<string, string[]>;
  setFiltrosColumnas: React.Dispatch<React.SetStateAction<Record<string, string[]>>>;
  opcionesFiltroPorColumna: Record<string, string[]>;
  filtroBusqueda: string;
  setFiltroBusqueda: (value: string) => void;
};

function ColumnFilterDropdown({
  header,
  filtroColumnaMenuRef,
  filtrosColumnas,
  setFiltrosColumnas,
  opcionesFiltroPorColumna,
  filtroBusqueda,
  setFiltroBusqueda,
}: ColumnFilterDropdownProps) {
  const opciones = (opcionesFiltroPorColumna[header.key] ?? []).filter((opcion) =>
    (opcion || "(Vacío)").toLowerCase().includes(filtroBusqueda.toLowerCase())
  );

  return (
    <div
      ref={filtroColumnaMenuRef}
      onClick={(event) => event.stopPropagation()}
      style={styles.columnFilter}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <strong style={{ fontSize: 11, color: "#17143A" }}>{header.label}</strong>
        <button
          type="button"
          onClick={() => setFiltrosColumnas((prev) => ({ ...prev, [header.key]: [] }))}
          style={styles.clearInlineButton}
        >
          Limpiar
        </button>
      </div>
      <input
        type="text"
        placeholder="Buscar opción..."
        value={filtroBusqueda}
        onChange={(event) => setFiltroBusqueda(event.target.value)}
        style={styles.columnFilterInput}
      />
      <label style={styles.columnFilterItem}>
        <input
          type="checkbox"
          checked={(filtrosColumnas[header.key] ?? []).length === 0}
          onChange={() => setFiltrosColumnas((prev) => ({ ...prev, [header.key]: [] }))}
        />
        <span>(Todas)</span>
      </label>
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {opciones.map((opcion) => {
          const seleccionadas = filtrosColumnas[header.key] ?? [];
          const checked = seleccionadas.includes(opcion);
          return (
            <label key={`${header.key}-${opcion}`} style={styles.columnFilterItem}>
              <input
                type="checkbox"
                checked={checked}
                onChange={() =>
                  setFiltrosColumnas((prev) => {
                    const actuales = prev[header.key] ?? [];
                    return {
                      ...prev,
                      [header.key]: checked
                        ? actuales.filter((item) => item !== opcion)
                        : [...actuales, opcion],
                    };
                  })
                }
              />
              <span>{opcion || "(Vacío)"}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

type OrdenCompraDraftDetalle = {
  tempId: string;
  fila?: number | null;
  filtroOperativo: FiltroOperativoValue;
  detalle: string;
  comprobante: string;
  formaPago: string;
  moneda: string;
  diasPago: string;
  cantidad: string;
  precioUnitario: string;
  peso: string;
  tieneOcCliente: boolean;
  tienePresupuesto: boolean;
  ocClienteNombre: string;
  presupuestoNombre: string;
  ocClienteArchivo: File | null;
  presupuestoArchivo: File | null;
  imgOc: string;
  imgPresupuesto: string;
};

type OrdenCompraDraft = {
  fechaOrden: string;
  solicitante: string;
  gestor: string;
  validador: string;
  responsable: string;
  observacion: string;
  moneda: string;
  comprobante: string;
  formaPago: string;
  diasPago: string;
  detalles: OrdenCompraDraftDetalle[];
};

type EstadoVista = "todos" | "pendientes" | "aprobadas" | "rechazadas";
type VistaOc = "registro" | "aprobacion" | "reporte";
type DetalleOcTab = "detalle" | "recibosAsociados" | "recibosSinAsociar" | "montoOc";
type ReporteFiltros = {
  solicitante: string;
  responsable: string;
  cliente: string;
  proyecto: string;
  site: string;
  estado: string;
  idOc: string;
  fechaDesde: string;
  fechaHasta: string;
};

function getLimaNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "00";

  return {
    fecha: `${part("year")}-${part("month")}-${part("day")}`,
    hora: `${part("hour")}:${part("minute")}:${part("second")}`,
  };
}

function getLimaDateOffset(days: number): string {
  const [year, month, day] = getLimaNow().fecha.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function avisoBusquedaSinFechas(filtros: ReporteFiltros): string {
  if (!filtros.fechaDesde && !filtros.fechaHasta) return "La búsqueda no está limitada por fechas: se consultarán todas las órdenes de compra que cumplan los demás filtros. Puede tardar más.";
  if (!filtros.fechaDesde) return "La búsqueda no tiene fecha inicial: se incluirán las órdenes de compra desde el inicio del historial hasta la fecha final indicada.";
  if (!filtros.fechaHasta) return "La búsqueda no tiene fecha final: se incluirán las órdenes de compra desde la fecha inicial en adelante.";
  return "";
}

function createReporteFiltros(tab: string): ReporteFiltros {
  const isOcGastos = tab === "oc-gastos";
  return {
    solicitante: "",
    responsable: "",
    cliente: "",
    proyecto: "",
    site: "",
    estado: isOcGastos ? ESTADOS_OC_GASTOS_POR_DEFECTO : "",
    idOc: "",
    fechaDesde: "",
    fechaHasta: "",
  };
}

const today = getLimaNow().fecha;

// Mismo día del mes anterior (si ese mes no tiene el día, el último día de ese mes): 2026-10-20 -> 2026-09-20.
function haceUnMes(fecha: string) {
  const [anio, mes, dia] = fecha.split("-").map(Number);
  const ultimoDiaMesAnterior = new Date(anio, mes - 1, 0).getDate();
  const resultado = new Date(anio, mes - 2, Math.min(dia, ultimoDiaMesAnterior));
  return `${resultado.getFullYear()}-${String(resultado.getMonth() + 1).padStart(2, "0")}-${String(resultado.getDate()).padStart(2, "0")}`;
}
const archivoOcAccept = ".jpg,.jpeg,.png,.bmp,.gif,.pdf,.xls,.xlsx";

const createEmptyDetalle = (): OrdenCompraDraftDetalle => ({
  tempId: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
  filtroOperativo: {},
  detalle: "",
  comprobante: "",
  formaPago: "",
  moneda: "",
  diasPago: "",
  cantidad: "",
  precioUnitario: "",
  peso: "",
  tieneOcCliente: false,
  tienePresupuesto: false,
  ocClienteNombre: "",
  presupuestoNombre: "",
  ocClienteArchivo: null,
  presupuestoArchivo: null,
  imgOc: "",
  imgPresupuesto: "",
});

const createInitialDraft = (): OrdenCompraDraft => ({
  fechaOrden: today,
  solicitante: "",
  gestor: "",
  validador: "",
  responsable: "",
  observacion: "",
  moneda: "",
  comprobante: "",
  formaPago: "",
  diasPago: "",
  detalles: [],
});

const cabeceraColumns = [
  { key: "idOc", label: "OC", width: "90px" },
    { key: "fecha", label: "Fecha", width: "120px" },
  { key: "responsable", label: "Responsable", width: "150px" },
  { key: "comprobante", label: "Tipo documento", width: "86px" },
  { key: "subtotal", label: "Subtotal", width: "92px" },
  { key: "moneda", label: "Moneda", width: "75px" },
] as const;

type RelacionConsulta = { desde: string; hasta: string; idSolicitante: number; idResponsable: number; idOc: string };

function normalizeOptionValue(option: ConstanteOption): string {
  return option.codigo || option.value || option.label;
}

function getOptionLabel(options: ConstanteOption[], value: string) {
  return options.find((option) => normalizeOptionValue(option) === value)?.label ?? value;
}

function normalizeSearchText(value?: string | null): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function matchesFlexibleSearch(label: string, query: string): boolean {
  const normalizedLabel = normalizeSearchText(label);
  const normalizedQuery = normalizeSearchText(query);

  if (!normalizedQuery) {
    return true;
  }

  const compactLabel = normalizedLabel.replace(/\s+/g, "");
  const compactQuery = normalizedQuery.replace(/\s+/g, "");

  if (compactLabel.includes(compactQuery)) {
    return true;
  }

  return normalizedLabel.includes(normalizedQuery);
}

function resolveBufferedValue(bufferValue: string, stateValue: string) {
  return bufferValue !== "" ? bufferValue : stateValue;
}

function toNumber(value: string | number | null | undefined) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function tasaIgvPorComprobante(idComprobante: string | number | null | undefined) {
  switch (Number(idComprobante)) {
    case 2: // FACTURA
    case 6: // RENDICION FACTURA
      return 0.18;
    default: // HONORARIOS (5) y demás: sin IGV
      return 0;
  }
}

function sameFiltroOperativoValue(
  left?: FiltroOperativoValue,
  right?: FiltroOperativoValue,
) {
  return (
    (left?.filtro?.filtroKey ?? "") === (right?.filtro?.filtroKey ?? "") &&
    (left?.tipoTrabajo?.tipoTrabajo ?? "") === (right?.tipoTrabajo?.tipoTrabajo ?? "") &&
    (left?.ot?.ot ?? "") === (right?.ot?.ot ?? "") &&
    (left?.tarea?.correlativo ?? 0) === (right?.tarea?.correlativo ?? 0)
  );
}

function toPositiveNumber(...values: Array<string | number | null | undefined>): number {
  for (const value of values) {
    if (value == null) continue;
    const parsed = Number(String(value).trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return 0;
}

function formatMoney(value: number | null | undefined) {
  return toNumber(value).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Precio unitario: la BD guarda 4 decimales (numeric(18,4)); se muestran los reales (mínimo 2, máximo 4).
function formatPrecioUnitario(value: number | null | undefined) {
  return toNumber(value).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

// Montos de la OC (subtotal, IGV, total): se muestran con 4 decimales, como se guardan.
function formatMonto4(value: number | null | undefined) {
  return toNumber(value).toLocaleString("es-PE", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
}

function formatOcGastosNumber(value: unknown) {
  const text = String(value ?? "").trim();
  if (!text || text === "—") return "—";

  const numericValue = Number(text.replace(/,/g, ""));
  return Number.isFinite(numericValue) ? formatMoney(numericValue) : text;
}

function formatPercent(value: number | null | undefined) {
  return `${(toNumber(value) * 100).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function formatDate(value: string | Date | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("es-PE");
}

function normalizeColumnValue(value: unknown) {
  return String(value ?? "").trim();
}

function matchesColumnFilterValue(value: unknown, selectedValues: string[]) {
  if (!selectedValues.length) return true;
  return selectedValues.includes(normalizeColumnValue(value));
}

function getUniqueSorted(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).sort((left, right) =>
    left.localeCompare(right, "es", { sensitivity: "base" })
  );
}

function buildResumen(values: string[]) {
  const unique = getUniqueSorted(values);
  if (unique.length <= 2) return unique.join(" / ");
  return `${unique.slice(0, 2).join(" / ")} +${unique.length - 2}`;
}

function getNivelLabel(nivel: number) {
  if (nivel === 1) return "1Ò�a�ª validación";
  if (nivel === 2) return "2Ò�a�ª validación";
  if (nivel === 3) return "3Ò�a�ª validación";
  return `${nivel}Ò�a�ª validación`;
}

function buildCabeceraCardTitle(item: OrdenCompraCabeceraDto) {
  return item.comprobante?.trim() || "Orden de compra";
}

function getEstadoVista(item: OrdenCompraCabeceraDto): Exclude<EstadoVista, "todos"> {
  const estado = (item.estado ?? "").toLowerCase();
  if (item.idEstado === 6 || estado.includes("rechaz")) return "rechazadas";
  if (estado.includes("aprob")) return "aprobadas";
  return "pendientes";
}

type EstadoOcReporte = "ACEPTADO" | "RECHAZADO" | "EN PROCESO";
// El reporte debe iniciar sin restringir estados, igual que la ejecución directa
// de sp_OrdenCompra_Consulta_Estados.
const ESTADOS_OC_GASTOS_POR_DEFECTO = "";
const ESTADOS_OC_GASTOS = [
  "Aprobado",
  "En 3era Aprob.",
  "En 2da Aprob.",
  "RECHAZADO",
  "En 1era aprobacion",
  "en Pre Aprob.",
];

function clasificarEstadoOc(value: unknown): EstadoOcReporte | "" {
  const estadoOc = Number(value);
  if (estadoOc === 1) return "ACEPTADO";
  if (estadoOc === 3 || estadoOc === 6) return "RECHAZADO";
  if (estadoOc >= 90 && estadoOc <= 99) return "EN PROCESO";
  const texto = String(value ?? "").trim().toUpperCase();
  if (texto.includes("APROB") || texto.includes("ACEPT")) return "ACEPTADO";
  if (texto.includes("RECHAZ")) return "RECHAZADO";
  if (texto.includes("PEND") || texto.includes("PROCES")) return "EN PROCESO";
  return "";
}

function formatEstadoOcGrid(value: unknown) {
  const numericValue = Number(value);
  if (Number.isFinite(numericValue)) {
    if (numericValue === 1) return "APROBADO";
    if (numericValue === 3 || numericValue === 6) return "RECHAZADO";
    if (numericValue === 0) return "SIN ESTADO";
    return "PENDIENTE";
  }

  const text = String(value ?? "").trim();
  if (esTextoOcPorAprobar(text)) return ETIQUETA_OC_POR_APROBAR;
  return text || "SIN ESTADO";
}

const ETIQUETA_OC_POR_APROBAR = "OC x Aprobar";

// OC aún no aprobada del todo: "En 1era aprobacion", "En 2da Aprob.", "en Pre Aprob." (el texto
// "Aprobado" y "RECHAZADO" no cuentan).
function esTextoOcPorAprobar(value: unknown): boolean {
  const texto = String(value ?? "").trim();
  return /\b(pre|1era|1ra|2da)\b.*aprob/i.test(texto);
}

function esEstadoOcRechazado(value: unknown): boolean {
  const codigo = Number(value);
  return codigo === 3 || codigo === 6 || String(value ?? "").trim().toLocaleUpperCase("es-PE").includes("RECHAZ");
}

function getEstadoOcRowValue(row: Record<string, unknown>): unknown {
  const estadoStoreKey = Object.keys(row).find((key) => key.toLowerCase() === "estado");
  if (estadoStoreKey) return row[estadoStoreKey];
  const estadoKey = Object.keys(row).find((key) => key.toLowerCase() === "estadooc");
  if (estadoKey) return row[estadoKey];
  const idKey = Object.keys(row).find((key) => key.toLowerCase() === "idestadooc");
  return idKey ? row[idKey] : undefined;
}

function getEstadosOcSeleccionados(value: string): string[] {
  return value
    .split(",")
    .map((estado) => estado.trim())
    .filter(Boolean);
}

function formatValidadorNivel(value: number | null | undefined) {
  return value && value > 0 ? `Registrado (${value})` : "Pendiente";
}

function ValidacionEstadoBadge({ value }: { value: string }) {
  const registrado = value.trim().toLocaleLowerCase().startsWith("registrado");

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: 20,
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 10,
        fontWeight: 800,
        lineHeight: 1,
        whiteSpace: "nowrap",
        color: registrado ? "#047857" : "#9A6700",
        background: registrado ? "#DCFCE7" : "#FEF3C7",
      }}
    >
      {value}
    </span>
  );
}

function PorcentajeConsumidoBar({ value }: { value: number }) {
  const porcentaje = Number.isFinite(value) ? Math.max(0, value) : 0;
  const porcentajeVisible = Math.min(porcentaje, 100);
  const color = porcentaje < 50 ? "#16A34A" : porcentaje <= 70 ? "#D97706" : "#DC2626";

  return (
    <div title={`${formatMoney(porcentaje)}%`} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, minWidth: 124 }}>
      <div style={{ width: 64, height: 7, borderRadius: 999, overflow: "hidden", background: "#E2E8F0" }}>
        <div style={{ width: `${porcentajeVisible}%`, height: "100%", borderRadius: 999, background: color, transition: "width 160ms ease" }} />
      </div>
      <span style={{ minWidth: 46, fontSize: 11, fontWeight: 700, color }}>{formatMoney(porcentaje)}%</span>
    </div>
  );
}

function getNivelPendiente(item: OrdenCompraCabeceraDto) {
  if (getEstadoVista(item) === "rechazadas") return 0;
  if (!item.idAprobador1 || item.idAprobador1 <= 0) return 1;
  if (!item.idAprobador2 || item.idAprobador2 <= 0) return 2;
  if (!item.idAprobador3 || item.idAprobador3 <= 0) return 3;
  return 4;
}

function distinctCabecerasPorOc(items: OrdenCompraCabeceraDto[]) {
  const porOc = new Map<number, OrdenCompraCabeceraDto>();

  items.forEach((item) => {
    if (!porOc.has(item.idOc)) {
      porOc.set(item.idOc, item);
    }
  });

  return Array.from(porOc.values());
}
// Exporta las filas del grid OC/Gastos con TODAS las columnas devueltas por la consulta (valores sin formatear).
// `calculado` resuelve las columnas que el grid calcula en pantalla (saldos, avance) y no vienen en la consulta.
async function exportOcGastosCompleto(
  fileName: string,
  rows: Record<string, unknown>[],
  columnasGrid: string[],
  calculado: (row: Record<string, unknown>, columna: string) => string | number | undefined
) {
  const columnas = columnasGrid.filter((columna) => columna !== "PagoNuevo");
  rows.forEach((row) => {
    Object.keys(row).forEach((key) => {
      if (key.startsWith("__")) return;
      if (!columnas.some((columna) => columna.toLowerCase() === key.toLowerCase())) columnas.push(key);
    });
  });
  const valor = (row: Record<string, unknown>, columna: string): string | number => {
    const resuelto = calculado(row, columna);
    if (resuelto !== undefined) return resuelto;
    const key = Object.keys(row).find((item) => item.toLowerCase() === columna.toLowerCase());
    const raw = key ? row[key] : undefined;
    if (raw === null || raw === undefined) return "";
    if (typeof raw === "number") return raw;
    if (typeof raw === "boolean") return raw ? "Sí" : "No";
    return String(raw);
  };
  await exportToExcel(
    fileName,
    columnas.map((columna) => OC_GASTOS_COLUMN_LABELS[columna] ?? columna),
    rows.map((row) => columnas.map((columna) => valor(row, columna)))
  );
}

async function exportToExcel(fileName: string, headers: string[], rows: Array<Array<string | number>>) {
  const XLSX = await import("xlsx");
  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  worksheet["!cols"] = headers.map((header, index) => {
    const maxLength = Math.max(String(header).length, ...rows.map((row) => String(row[index] ?? "").length));
    return { wch: Math.min(Math.max(maxLength + 2, 12), 40) };
  });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "OC y gastos");
  XLSX.writeFile(workbook, fileName);
}

function getReportePlanillaColumnValue(row: Record<string, unknown>, column: string): string {
  const aliases: Record<string, string[]> = {
    EstadoOc: ["EstadoOc", "Estado", "IdEstadoOc"],
    EstadoOcSemaforo: ["EstadoOcSemaforo", "EstadoOc", "IdEstadoOc"],
    FechaOc: ["FechaOc", "FechaCreacion", "FechaOrden"],
    CorrelativoPlanilla: ["CorrelativoPlanilla"],
    EstadoPlanilla: ["EstadoPlanilla", "ValidacionResponsable", "EstadoRelacion"],
  };
  if (column.toLowerCase() === "montodetalleoc") {
    const precioKey = Object.keys(row).find((key) => key.toLowerCase() === "preciounioc");
    const cantidadKey = Object.keys(row).find((key) => key.toLowerCase() === "cantoc");
    const precio = Number(precioKey ? row[precioKey] : 0);
    const cantidad = Number(cantidadKey ? row[cantidadKey] : 0);
    return precio && cantidad ? (precio * cantidad).toFixed(2) : "—";
  }
  const names = aliases[column] ?? [column];
  const key = names
    .map((name) => Object.keys(row).find((item) => item.toLowerCase() === name.toLowerCase()))
    .find((item): item is string => Boolean(item));
  const value = key ? row[key] : undefined;
  if (column.toLowerCase() === "porcentajeconsumidooc" && value !== null && value !== undefined && value !== "") {
    const porcentaje = Number(value);
    return Number.isFinite(porcentaje) ? porcentaje.toFixed(2) : String(value);
  }
  return String(value ?? "—");
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 0);
}

export default function OcV2Page() {
  const masivoInputRef = useRef<HTMLInputElement>(null);
  const [masivoPreview, setMasivoPreview] = useState<{ nombre: string; filas: OrdenCompraDraftDetalle[] } | null>(null);
  const authUser = getAuthUser();
  const userId = toPositiveNumber(authUser?.idEmpleado, authUser?.codEmp);
  const userCargoId = toPositiveNumber(authUser?.idCargo, authUser?.idrol);
  const userName =
    authUser?.usuario ??
    authUser?.username ??
    authUser?.userName ??
    authUser?.nombreEmpleado ??
    authUser?.nombre ??
    "sistema";

  const [cabeceras, setCabeceras] = useState<OrdenCompraCabeceraDto[]>([]);
  // La bandeja de aprobación carga solo las OC pendientes de validar; el historial completo se pide recién
  // cuando otra vista (Seguimiento de pagos, exportar) lo necesita. `cabecerasCompletasRef` indica cuál se tiene.
  const cabecerasCompletasRef = useRef(false);
  const cabecerasRequestRef = useRef(0);
  const [cabecerasListas, setCabecerasListas] = useState(false);
  const [exportarOrdenesSolicitado, setExportarOrdenesSolicitado] = useState(false);
  const [detalles, setDetalles] = useState<OrdenCompraDetalleDto[]>([]);
  const [detalleSeleccionado, setDetalleSeleccionado] = useState<OrdenCompraDetalleDto | null>(null);
  const detalleOcCacheRef = useRef<Map<number, OrdenCompraDetalleDto[]>>(new Map());
  const detalleOcRequestRef = useRef(0);
  const [recibosAsociados, setRecibosAsociados] = useState<OrdenCompraReciboDto[]>([]);
  const [recibosSinAsociar, setRecibosSinAsociar] = useState<OrdenCompraReciboDto[]>([]);
  const [recibosLoading, setRecibosLoading] = useState(false);
  const [recibosSeleccionados, setRecibosSeleccionados] = useState<number[]>([]);
  // Recibos asociados marcados para desasociar de la OC (Relación > Recibos asociados).
  const [recibosADesasociar, setRecibosADesasociar] = useState<number[]>([]);
  const [confirmarDesasociar, setConfirmarDesasociar] = useState(false);
  const [desasociandoRecibos, setDesasociandoRecibos] = useState(false);
  const [asociandoRecibos, setAsociandoRecibos] = useState(false);
  const [montoOcRows, setMontoOcRows] = useState<OrdenCompraMontoOcDto[]>([]);
  const [montoOcLoading, setMontoOcLoading] = useState(false);
  const montoOcKpis = useMemo(() => {
    const montosCliente = Array.from(new Set(
      montoOcRows
        .map((row) => toNumber(row.montoOc))
        .filter((value) => value !== 0)
    ));
    return {
      montoCliente: montosCliente[0] ?? 0,
      pagadoFic: montoOcRows.reduce((total, row) => total + toNumber(row.pagadoFic), 0),
      avanceFic: montoOcRows.reduce((total, row) => total + toNumber(row.avanceFic), 0),
    };
  }, [montoOcRows]);
  const [reporteDetalles, setReporteDetalles] = useState<OrdenCompraDetalleDto[]>([]);
  const [detalleReporteOc, setDetalleReporteOc] = useState<{
    idOc: number;
    rows: OrdenCompraDetalleDto[];
    loading: boolean;
    error: string;
  } | null>(null);
  const [reportePlanillaRows, setReportePlanillaRows] = useState<Record<string, unknown>[]>([]);
  const [ocGastosSaldosEditables, setOcGastosSaldosEditables] = useState<Record<string, { subtotal?: string; avance?: string }>>({});
  const [ocGastosSaldoAlerts, setOcGastosSaldoAlerts] = useState<Record<string, string>>({});
  const [ocGastosFilaSeleccionada, setOcGastosFilaSeleccionada] = useState<string | null>(null);
  const [pagosNuevosEnProceso, setPagosNuevosEnProceso] = useState<Record<string, boolean>>({});
  const [pagoNuevoPendiente, setPagoNuevoPendiente] = useState<{
    row: Record<string, unknown>;
    saldoEditableKey: string;
    montoTexto: string;
    saldoAvanceTexto: string;
  } | null>(null);
  const [ocGastosSeleccionadas, setOcGastosSeleccionadas] = useState<string[]>([]);
  const [pagoMasivoConfirmar, setPagoMasivoConfirmar] = useState(false);
  const [pagoMasivoEnProceso, setPagoMasivoEnProceso] = useState(false);
  const [pagoMasivoProgreso, setPagoMasivoProgreso] = useState("");
  const [resultadoPagoNuevo, setResultadoPagoNuevo] = useState<{
    tipo: "exito" | "error";
    titulo: string;
    mensaje: string;
  } | null>(null);
  const [estadosOcGastosCatalogo, setEstadosOcGastosCatalogo] = useState<string[]>([]);
  const [solicitantesOcGastosCatalogo, setSolicitantesOcGastosCatalogo] = useState<Array<{ value: string; label: string }>>([]);
  // Sites del catálogo operativo (consulta liviana): los filtros de OC/Gastos no deben esperar al historial completo de OC.
  const [sitesCatalogoOcGastos, setSitesCatalogoOcGastos] = useState<Array<{ idSite: string; nombreSite: string }>>([]);
  const [clientesOcGastosCatalogo, setClientesOcGastosCatalogo] = useState<Array<{ value: string; label: string }>>([]);
  const reportePlanillaIdOcUnicos = useMemo(
    () => new Set(reportePlanillaRows.map(getReporteRowIdOc).filter(Boolean)).size,
    [reportePlanillaRows]
  );
  const reportePlanillaKpis = useMemo(() => {
    const getValue = (row: Record<string, unknown>, column: string) => {
      const key = Object.keys(row).find((item) => item.toLowerCase() === column.toLowerCase());
      return key ? row[key] : undefined;
    };
    const addAmount = (totales: Map<string, number>, moneda: unknown, monto: unknown) => {
      const monedaNombre = String(moneda ?? "").trim() || "Sin moneda";
      const montoNumerico = typeof monto === "string" || typeof monto === "number" ? monto : null;
      totales.set(monedaNombre, (totales.get(monedaNombre) ?? 0) + toNumber(montoNumerico));
    };
    const subtotalesOc = new Map<string, number>();
    const subtotalesPlanilla = new Map<string, number>();
    const idsOcProcesados = new Set<string>();

    reportePlanillaRows.forEach((row, index) => {
      const idOc = getReporteRowIdOc(row);
      const claveOc = idOc || `fila-${index}`;
      if (!idsOcProcesados.has(claveOc)) {
        idsOcProcesados.add(claveOc);
        addAmount(subtotalesOc, getValue(row, "MonedaOc"), getValue(row, "SubtotalOc"));
      }
      addAmount(subtotalesPlanilla, getValue(row, "MonedaPlanilla"), getValue(row, "SubtotalPlanilla"));
    });

    const toKpis = (totales: Map<string, number>) => Array.from(totales, ([moneda, total]) => ({ moneda, total }))
      .sort((left, right) => left.moneda.localeCompare(right.moneda));
    const subtotalesOcKpi = toKpis(subtotalesOc);
    const subtotalesPlanillaKpi = toKpis(subtotalesPlanilla);
    const totalPlanillaPorMoneda = new Map<string, number>(
      subtotalesPlanillaKpi.map((kpi): [string, number] => [kpi.moneda, kpi.total])
    );
    const avances = subtotalesOcKpi.map((kpi) => ({
      moneda: kpi.moneda,
      porcentaje: kpi.total === 0 ? 0 : (totalPlanillaPorMoneda.get(kpi.moneda) ?? 0) / kpi.total,
    }));

    return { subtotalesOc: subtotalesOcKpi, subtotalesPlanilla: subtotalesPlanillaKpi, avances };
  }, [reportePlanillaRows]);
  const [reportePlanillaColumns, setReportePlanillaColumns] = useState<string[]>([]);
  // Filas que pasan los filtros del grid OC/Gastos (base de "Exportar Excel").
  const ocGastosFilasVisiblesRef = useRef<Record<string, unknown>[] | null>(null);
  const [ocGastosAviso, setOcGastosAviso] = useState("");
  const [reporteConsultado, setReporteConsultado] = useState(false);
  const [pdfExportingOc, setPdfExportingOc] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reporteLoading, setReporteLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingOcId, setEditingOcId] = useState<number | null>(null);
  const [loadingOcForEdit, setLoadingOcForEdit] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedOcId, setSelectedOcId] = useState<number | null>(null);
  // Pestaña Relación: solo se consulta al pulsar Buscar (rango de fechas), sin cargar todo el historial.
  const [relacionRows, setRelacionRows] = useState<OrdenCompraCabeceraDto[]>([]);
  const [relacionLoading, setRelacionLoading] = useState(false);
  const [relacionBuscado, setRelacionBuscado] = useState(false);
  const [relacionError, setRelacionError] = useState("");
  const relacionRequestRef = useRef(0);
  const [relacionSolicitante, setRelacionSolicitante] = useState("");
  const [relacionResponsable, setRelacionResponsable] = useState("");
  const [relacionIdOc, setRelacionIdOc] = useState("");
  const relacionConsultaRef = useRef<RelacionConsulta | null>(null);
  const recibosAsociadosKpis = useMemo(() => {
    const cabeceraActual = cabeceras.find((item) => item.idOc === selectedOcId)
      ?? relacionRows.find((item) => item.idOc === selectedOcId);
    const subtotalesPorMoneda = new Map<string, number>();
    recibosAsociados.forEach((recibo) => {
      const moneda = recibo.moneda?.trim() || "Sin moneda";
      subtotalesPorMoneda.set(moneda, (subtotalesPorMoneda.get(moneda) ?? 0) + toNumber(recibo.subtotal));
    });

    return {
      montoOc: {
        moneda: cabeceraActual?.moneda?.trim() || "Sin moneda",
        total: toNumber(cabeceraActual?.subtotal),
      },
      recibos: Array.from(subtotalesPorMoneda, ([moneda, total]) => ({ moneda, total }))
        .sort((left, right) => left.moneda.localeCompare(right.moneda)),
    };
  }, [cabeceras, relacionRows, recibosAsociados, selectedOcId]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraft] = useState<OrdenCompraDraft>(createInitialDraft);
  const [detalleForm, setDetalleForm] = useState<OrdenCompraDraftDetalle>(createEmptyDetalle);
  const [editingDetalleId, setEditingDetalleId] = useState<string | null>(null);
  // Posición que el usuario pidió eliminar y está esperando su confirmación.
  const [detallePorEliminar, setDetallePorEliminar] = useState<OrdenCompraDraftDetalle | null>(null);
  const [eliminandoDetalle, setEliminandoDetalle] = useState(false);
  // Resultado de la última eliminación, visible junto al grid de posiciones.
  const [resultadoEliminar, setResultadoEliminar] = useState<{ tipo: "exito" | "error"; texto: string } | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [estadoVista, setEstadoVista] = useState<EstadoVista>("todos");
  const [vistaOc, setVistaOc] = useState<VistaOc>("aprobacion");
  const [reporteSubtab, setReporteSubtab] = useState<"listado" | "oc-gastos" | "resumen" | "relacion">("oc-gastos");
  // Resumen gerencial: se monta la primera vez que se abre y se conserva para no repetir sus consultas.
  const [resumenVisitado, setResumenVisitado] = useState(false);
  useEffect(() => {
    if (vistaOc === "reporte" && reporteSubtab === "resumen") setResumenVisitado(true);
  }, [reporteSubtab, vistaOc]);
  // Pestaña Relación: filtros propios de la lista de OC (independientes de la Bandeja de aprobación).
  const [relacionBusqueda, setRelacionBusqueda] = useState("");
  const [relacionDesde, setRelacionDesde] = useState(`${today.slice(0, 4)}-01-01`);
  const [relacionHasta, setRelacionHasta] = useState("");
  const [nivelAprobacion, setNivelAprobacion] = useState<1 | 2 | 3>(1);
  // Bandeja de aprobación: el detalle de la OC se muestra y se consulta solo a demanda (botón "Ver detalle").
  const [mostrarDetalleBandeja, setMostrarDetalleBandeja] = useState(false);
  // Modal con todas las combinaciones cliente/proyecto/site/tipo/tarea de una OC (una OC puede tener 50-100 posiciones).
  const [otsModal, setOtsModal] = useState<{ idOc: number; rows: Array<OrdenCompraCabeceraOtDto & { key: string }> } | null>(null);
  const [approvalTabPermissions, setApprovalTabPermissions] = useState<Record<string, boolean>>({});
  // Bandeja de aprobación: por defecto, el último mes (desde el mismo día del mes anterior hasta hoy).
  const [fechaCreacionDesde, setFechaCreacionDesde] = useState(haceUnMes(today));
  const [fechaCreacionHasta, setFechaCreacionHasta] = useState(today);
  const [filtroValidadorAprobacion, setFiltroValidadorAprobacion] = useState<string[]>([]);
  const [agrupacionAprobacion, setAgrupacionAprobacion] = useState<AgrupacionAprobacion>("solicitante");
  const [detalleOcTab, setDetalleOcTab] = useState<DetalleOcTab>("detalle");
  // OC cuyo detalle ya terminó de cargar: recibos y monto dependen de su "fila", así que esperan a este dato.
  const [detalleCargadoOcId, setDetalleCargadoOcId] = useState<number | null>(null);
  const recibosOcRequestRef = useRef(0);
  const montoOcRequestRef = useRef(0);
  const recibosCargadosKeyRef = useRef("");
  const montoCargadoKeyRef = useRef("");
  const [selectedOcIds, setSelectedOcIds] = useState<number[]>([]);
  const [filtrosColumnas, setFiltrosColumnas] = useState<Record<string, string[]>>({});
  const [columnaFiltroAbierta, setColumnaFiltroAbierta] = useState<string | null>(null);
  const [filtroBusqueda, setFiltroBusqueda] = useState("");
  const filtroColumnaMenuRef = useRef<HTMLDivElement>(null);
  // Ref para el input del filtro del lookup
  const filtroInputRef = useRef<HTMLInputElement | null>(null);
  const diasPagoInputRef = useRef("");
  const detalleInputRef = useRef("");
  const cantidadInputRef = useRef("");
  const precioUnitarioInputRef = useRef("");
  const pesoInputRef = useRef("");
  const [solicitanteOptions, setSolicitanteOptions] = useState<ConstanteOption[]>([]);
  const [gestorOptions, setGestorOptions] = useState<ConstanteOption[]>([]);
  const [validadorOptions, setValidadorOptions] = useState<ConstanteOption[]>([]);
  // Validadores del solicitante elegido (los que ofrece el combo Validador); validadorOptions es el catálogo completo para etiquetas.
  const [validadoresSolicitanteOptions, setValidadoresSolicitanteOptions] = useState<ConstanteOption[]>([]);
  const [responsableOptions, setResponsableOptions] = useState<EmpleadoCta[]>([]);
  const opcionesDependientesRequestRef = useRef(0);
  const [mostrarConfirmacionRechazo, setMostrarConfirmacionRechazo] = useState(false);
  const [mostrarMotivoRechazo, setMostrarMotivoRechazo] = useState(false);
  const [motivoRechazo, setMotivoRechazo] = useState("");
  const [detalleCompleto, setDetalleCompleto] = useState<string | null>(null);
  const [detalleOcModal, setDetalleOcModal] = useState<{ idOc: number; rows: OrdenCompraDetalleDto[]; loading: boolean } | null>(null);
  const abrirDetalleOcModal = async (idOc: number) => {
    const cached = detalleOcCacheRef.current.get(idOc);
    if (cached) {
      setDetalleOcModal({ idOc, rows: cached, loading: false });
      return;
    }
    setDetalleOcModal({ idOc, rows: [], loading: true });
    try {
      const response = await buscarOrdenCompraDetalle({ idOc: String(idOc) });
      const rows = Array.isArray(response) ? response : [];
      detalleOcCacheRef.current.set(idOc, rows);
      setDetalleOcModal((actual) => (actual?.idOc === idOc ? { idOc, rows, loading: false } : actual));
    } catch {
      setDetalleOcModal((actual) => (actual?.idOc === idOc ? { idOc, rows: [], loading: false } : actual));
    }
  };
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (detalleCompleto !== null) {
        setDetalleCompleto(null);
        return;
      }
      if (detalleReporteOc !== null) setDetalleReporteOc(null);
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [detalleCompleto, detalleReporteOc]);
  const [gastoEditorRequest, setGastoEditorRequest] = useState<GastoEditorRequest | null>(null);
  const [rechazoError, setRechazoError] = useState("");
  const [rechazando, setRechazando] = useState(false);
  const [idsOcRechazo, setIdsOcRechazo] = useState<number[]>([]);
  // Rechazo desde la pestaña Relación: el backend valida que la OC no tenga recibos asociados.
  const [rechazoSoloSinRecibos, setRechazoSoloSinRecibos] = useState(false);
  const [verificandoRechazoOc, setVerificandoRechazoOc] = useState<number | null>(null);
  // Relación > Detalle: rechazo de una o más posiciones (filas de DetOrdenCompra) sin recibos asociados.
  const [posicionesSeleccionadas, setPosicionesSeleccionadas] = useState<string[]>([]);
  const [confirmarRechazoPosiciones, setConfirmarRechazoPosiciones] = useState(false);
  const [rechazandoPosiciones, setRechazandoPosiciones] = useState(false);
  const [motivoRechazoPosiciones, setMotivoRechazoPosiciones] = useState("");
  const [errorRechazoPosiciones, setErrorRechazoPosiciones] = useState("");
  const [aprobando, setAprobando] = useState(false);
  // El Reporte abre en OC/Gastos: parte con los filtros por defecto de esa pestaña (estados incluidos).
  const [reporteFiltros, setReporteFiltros] = useState<ReporteFiltros>(() => createReporteFiltros("oc-gastos"));
  const [reporteFiltrosPorTab, setReporteFiltrosPorTab] = useState<Record<string, ReporteFiltros>>({});
  const [responsablesReporteFiltro, setResponsablesReporteFiltro] = useState<string[]>([]);
  const [busquedaResponsableReporte, setBusquedaResponsableReporte] = useState("");
  const [solicitantesReporteFiltro, setSolicitantesReporteFiltro] = useState<string[]>([]);
  const [busquedaSolicitanteReporte, setBusquedaSolicitanteReporte] = useState("");
  const [proyectosReporteFiltro, setProyectosReporteFiltro] = useState<string[]>([]);
  const [busquedaProyectoReporte, setBusquedaProyectoReporte] = useState("");
  const [proyectosOcGastosCatalogo, setProyectosOcGastosCatalogo] = useState<Array<{ value: string; label: string }>>([]);
  const [sitesReporteFiltro, setSitesReporteFiltro] = useState<string[]>([]);
  const [busquedaSiteReporte, setBusquedaSiteReporte] = useState("");
  const cambiarReporteSubtab = (tab: string) => {
    setReporteFiltrosPorTab((prev) => ({ ...prev, [String(reporteSubtab)]: reporteFiltros }));
    const guardados = reporteFiltrosPorTab[tab];
    if (guardados) setReporteFiltros(guardados);
    else setReporteFiltros(createReporteFiltros(tab));
      setReporteSubtab(tab as typeof reporteSubtab);
      setReporteConsultado(false);
      setOcGastosAviso("");
        setReportePlanillaRows([]);
      setResponsablesReporteFiltro([]);
      setBusquedaResponsableReporte("");
      setSolicitantesReporteFiltro([]);
      setBusquedaSolicitanteReporte("");
      setProyectosReporteFiltro([]);
      setBusquedaProyectoReporte("");
   };

  const camposConstantes = useMemo(
    () => ["tipo_moneda", "tipo_comprobante", "tipo_pago", "estado"],
    []
  );
  const { constantesPorCampo } = useConstantesPorCampo(camposConstantes);
  const monedaOptions = constantesPorCampo.tipo_moneda ?? [];
  const comprobanteOptions = constantesPorCampo.tipo_comprobante ?? [];
  const tipoPagoOptions = constantesPorCampo.tipo_pago ?? [];
  const estadoOptions = constantesPorCampo.estado ?? [];

  useEffect(() => {
    if (hasFullPageActionAccess(authUser)) {
      setApprovalTabPermissions({
        [OC_APPROVAL_TAB_ACTION_KEYS[2]]: true,
        [OC_APPROVAL_TAB_ACTION_KEYS[3]]: true,
      });
      return;
    }

    const employeeIds = [...new Set([authUser?.codEmp, authUser?.idEmpleado]
      .map((value) => Number(value ?? 0))
      .filter((value) => Number.isFinite(value) && value > 0)
      .map((value) => Math.trunc(value)))];
    let cancelled = false;

    const loadApprovalTabPermissions = async () => {
      if (employeeIds.length === 0) return;

      try {
        // oc_v1 y oc_v2 son dos vistas del mismo flujo. Se consultan ambas rutas para conservar
        // los permisos ya configurados en cualquiera de ellas (la pantalla de permisos guarda por ruta).
        const permissionSets = await Promise.all(
          employeeIds.flatMap((idEmpleado) =>
            ["/finanzas/facturacionfinanciera/oc_v1", "/finanzas/facturacionfinanciera/oc_v2"].map((rutaPagina) =>
              seguridadPermisosAccionesService.listar({
                rutaPagina,
                idEmpleado,
                tipoElemento: "tab",
              })
            )
          )
        );

        if (cancelled) return;

        const allowed = permissionSets.flat().reduce<Record<string, boolean>>((result, permiso: PermisoAccionDto) => {
          const key = permiso.claveAccion?.trim().toLowerCase();
          if (key) result[key] = Boolean(result[key] || (permiso.esActivo && permiso.puedeVer && permiso.puedeEjecutar));
          return result;
        }, {});
        setApprovalTabPermissions(allowed);
      } catch {
        if (!cancelled) setApprovalTabPermissions({});
      }
    };

    void loadApprovalTabPermissions();
    return () => { cancelled = true; };
  }, [authUser?.codEmp, authUser?.idEmpleado, authUser?.idperfil, authUser?.idrol]);

  const canUseApprovalTab = useCallback(
    (nivel: 1 | 2 | 3) => nivel === 1 || Boolean(approvalTabPermissions[OC_APPROVAL_TAB_ACTION_KEYS[nivel as 2 | 3]]),
    [approvalTabPermissions]
  );

  const opcionesRegistroCargadasRef = useRef(false);
  useEffect(() => {
    // En Registro y Reporte los combos se cargan de inmediato: esperar a la bandeja (consulta pesada, ~10 s) los retrasaba.
    if (!cabecerasListas && vistaOc !== "registro" && vistaOc !== "reporte") return;
    if (opcionesRegistroCargadasRef.current) return;
    opcionesRegistroCargadasRef.current = true;
    const loadOptions = async () => {
      try {
        const [solicitantes, responsables, gestores] = await Promise.allSettled([
          listarSolicitanteOptions({
            idCargo: userCargoId > 0 ? userCargoId : null,
            idEmpleado: userId > 0 ? userId : null,
          }),
          listarEmpleadosCta(),
          // El selector de validador debe permitir cambiar al gestor asignado
          // inicialmente por el solicitante. Se carga el catálogo completo desde
          // dbo.sp_ListarGestor; el valor por defecto se conserva más abajo.
          listarGestorOptions(),
        ]);
        if (solicitantes.status === "fulfilled") setSolicitanteOptions(solicitantes.value);
        if (responsables.status === "fulfilled") setResponsableOptions(responsables.value);
        if (gestores.status === "fulfilled") {
          // La respuesta puede terminar después de haber seleccionado un
          // solicitante. Conservamos el validador sugerido ya agregado para no
          // perder el valor que quedó seleccionado en el formulario.
          setValidadorOptions((prev) => {
            const existentes = new Set(gestores.value.map((option) => normalizeOptionValue(option)));
            const asignadosNoIncluidos = prev.filter((option) => !existentes.has(normalizeOptionValue(option)));
            return [...gestores.value, ...asignadosNoIncluidos];
          });
          setGestorOptions(gestores.value);
        }
      } catch {
        // No exponer información de catálogos ni errores de consulta en consola.
      }
    };

    void loadOptions();
  }, [cabecerasListas, vistaOc, userCargoId, userId]);

  const cargarOpcionesDependientesSolicitante = async (idSolicitante: number) => {
    const requestId = ++opcionesDependientesRequestRef.current;
    setGestorOptions([]);
    setValidadoresSolicitanteOptions([]);
    // validadorOptions (catálogo completo de dbo.sp_ListarGestor) no se limpia: se usa para etiquetas de la bandeja.

    try {
      const { gestores, validadores } = await listarGestorValidadorOptions(idSolicitante);

      if (requestId !== opcionesDependientesRequestRef.current) return;
      setGestorOptions(gestores);
      setValidadoresSolicitanteOptions(validadores);
      // No limitar el selector a los validadores retornados para el solicitante:
      // conserva el catálogo completo de dbo.sp_ListarGestor. Si el valor
      // asignado no viniera en ese catálogo, se agrega para que siga visible.
      setValidadorOptions((prev) => {
        const catalogo = prev.length > 0 ? prev : validadores;
        const existentes = new Set(catalogo.map((option) => normalizeOptionValue(option)));
        const faltantes = validadores.filter((option) => !existentes.has(normalizeOptionValue(option)));
        return faltantes.length > 0 ? [...catalogo, ...faltantes] : catalogo;
      });
      setDraft((prev) => {
        if (Number(prev.solicitante) !== idSolicitante) return prev;

        return {
          ...prev,
          gestor: gestores[0]
            ? normalizeOptionValue(gestores[0])
            : validadores[0]
              ? normalizeOptionValue(validadores[0])
              : prev.responsable,
          // El primer validador corresponde al valor actual definido para el
          // solicitante. El usuario puede cambiarlo con el catálogo completo.
          validador: validadores[0] ? normalizeOptionValue(validadores[0]) : "",
        };
      });
    } catch {
      if (requestId !== opcionesDependientesRequestRef.current) return;
      // No exponer detalles de gestores y validadores en consola.
    }
  };

  const loadCabeceras = async (options?: { completas?: boolean }) => {
    const completas = options?.completas ?? cabecerasCompletasRef.current;
    const requestId = ++cabecerasRequestRef.current;
    setLoading(true);
    setError("");
    try {
      const response = await buscarOrdenCompraCabecera(completas ? undefined : { soloPendientesAprobacion: true });
      // Si salió otra consulta más reciente (p. ej. se pasó a Seguimiento de pagos), esta respuesta ya no vale.
      if (requestId !== cabecerasRequestRef.current) return;
      cabecerasCompletasRef.current = completas;
      const cabecerasUnicas = distinctCabecerasPorOc(Array.isArray(response) ? response : []);
      setCabeceras(cabecerasUnicas);
      if (selectedOcId) {
        const stillExists = cabecerasUnicas.some((item) => item.idOc === selectedOcId);
        if (!stillExists) {
          setSelectedOcId(null);
          setDetalles([]);
        }
      }
    } catch (err) {
      if (requestId === cabecerasRequestRef.current) {
        setError(getHttpErrorMessage(err, "No se pudo cargar la bandeja de órdenes de compra. Intente actualizar nuevamente."));
      }
    } finally {
      if (requestId === cabecerasRequestRef.current) {
        setLoading(false);
        setCabecerasListas(true);
        // Tras acciones que recargan las OC (asociar recibos, rechazar...) se refresca la última búsqueda de Relación.
        if (relacionConsultaRef.current) void buscarRelacion(relacionConsultaRef.current);
      }
    }
  };

  const buscarRelacion = async (previa?: RelacionConsulta) => {
    const consulta = previa ?? {
      desde: relacionDesde,
      hasta: relacionHasta,
      idSolicitante: Number(relacionSolicitante) || 0,
      idResponsable: Number(relacionResponsable) || 0,
      idOc: relacionIdOc.trim(),
    };
    if (!consulta.idOc && !consulta.desde && !consulta.hasta) {
      setRelacionError("Indique un IdOc o al menos una fecha de creación (desde o hasta) para buscar.");
      return;
    }
    const requestId = ++relacionRequestRef.current;
    setRelacionLoading(true);
    setRelacionError("");
    try {
      const response = await buscarOrdenCompraCabecera({
        // Con IdOc la búsqueda es directa: no se aplica el rango de fechas.
        fechaDesde: consulta.idOc ? undefined : consulta.desde || undefined,
        fechaHasta: consulta.idOc ? undefined : consulta.hasta || undefined,
        idSolicitante: consulta.idSolicitante || undefined,
        idResponsable: consulta.idResponsable || undefined,
        idOc: consulta.idOc || undefined,
      });
      if (requestId !== relacionRequestRef.current) return;
      relacionConsultaRef.current = consulta;
      setRelacionRows(distinctCabecerasPorOc(Array.isArray(response) ? response : []));
      setRelacionBuscado(true);
    } catch (err) {
      if (requestId === relacionRequestRef.current) {
        setRelacionError(getHttpErrorMessage(err, "No se pudo cargar la relación de órdenes de compra."));
      }
    } finally {
      if (requestId === relacionRequestRef.current) setRelacionLoading(false);
    }
  };

  // Carga el historial completo de OC solo si todavía se tiene la lista de pendientes.
  const asegurarCabecerasCompletas = async () => {
    if (cabecerasCompletasRef.current) return;
    await loadCabeceras({ completas: true });
  };

  const loadDetalles = async (idOc: number, forceRefresh = false) => {
    const requestId = ++detalleOcRequestRef.current;
    const cachedRows = detalleOcCacheRef.current.get(idOc);
    if (!forceRefresh && cachedRows) {
      setDetalles(cachedRows);
      setDetalleSeleccionado(cachedRows[0] ?? null);
      setDetalleCargadoOcId(idOc);
      setDetailLoading(false);
      return;
    }

    setDetailLoading(true);
    setError("");
    try {
      const response = await buscarOrdenCompraDetalle({ idOc: String(idOc) });
      const rows = Array.isArray(response) ? response : [];
      if (requestId !== detalleOcRequestRef.current) return;
      detalleOcCacheRef.current.set(idOc, rows);
      setDetalles(rows);
      setDetalleSeleccionado(rows[0] ?? null);
      setDetalleCargadoOcId(idOc);
    } catch (err) {
      // Es una carga secundaria del panel derecho; no debe mostrar un error
      // global si la OC ya cambi� o el usuario cambi� de pesta�a.
      // No exponer detalles de la consulta de OC en consola.
      if (requestId === detalleOcRequestRef.current) {
        setDetalles([]);
        setDetalleSeleccionado(null);
        setDetalleCargadoOcId(idOc);
      }
    } finally {
      if (requestId === detalleOcRequestRef.current) {
        setDetailLoading(false);
      }
    }
  };

  const loadRecibosOc = useCallback(async (idOc: number, fila?: number | null) => {
    const requestId = ++recibosOcRequestRef.current;
    setRecibosLoading(true);
    setRecibosSeleccionados([]);
    try {
      const params = { idOc, fila: fila ?? null };
      const [asociados, sinAsociar] = await Promise.all([
        buscarRecibosAsociadosOrdenCompra(params),
        buscarRecibosSinAsociarOrdenCompra(params),
      ]);
      if (requestId !== recibosOcRequestRef.current) return;
      setRecibosAsociados(Array.isArray(asociados) ? asociados : []);
      setRecibosSinAsociar(Array.isArray(sinAsociar) ? sinAsociar : []);
    } catch (err) {
      // No exponer detalles de la consulta de recibos en consola.
      if (requestId !== recibosOcRequestRef.current) return;
      setRecibosAsociados([]);
      setRecibosSinAsociar([]);
    } finally {
      if (requestId === recibosOcRequestRef.current) setRecibosLoading(false);
    }
  }, []);

  const loadMontoOc = useCallback(async (idOc: number, fila?: number | null) => {
    const requestId = ++montoOcRequestRef.current;
    setMontoOcLoading(true);
    try {
      const data = await buscarMontoOcOrdenCompra({ idOc, fila: fila ?? null });
      if (requestId !== montoOcRequestRef.current) return;
      setMontoOcRows(Array.isArray(data) ? data : []);
    } catch (err) {
      // No exponer detalles de la consulta de monto en consola.
      if (requestId !== montoOcRequestRef.current) return;
      setMontoOcRows([]);
    } finally {
      if (requestId === montoOcRequestRef.current) setMontoOcLoading(false);
    }
  }, []);

  // Al seleccionar una OC solo se pide su detalle. Los recibos (asociados / sin asociar) y el monto se consultan
  // cuando se abre la pestaña que los muestra, una sola vez por OC y fila, y solo después de que el detalle de
  // esa OC haya cargado (antes se pedían 3 consultas extra por cada clic, repetidas con la fila de la OC anterior).
  const filaDetalleActual = detalleSeleccionado?.idOc === selectedOcId ? detalleSeleccionado?.fila ?? null : null;
  const detalleOcListo = selectedOcId !== null && detalleCargadoOcId === selectedOcId;
  useEffect(() => {
    if (!selectedOcId) {
      recibosCargadosKeyRef.current = "";
      montoCargadoKeyRef.current = "";
      setRecibosAsociados([]);
      setRecibosSinAsociar([]);
      setRecibosSeleccionados([]);
      setMontoOcRows([]);
      return;
    }
    if (!detalleOcListo) {
      // OC recién elegida: no mostrar recibos ni montos de la anterior mientras carga su detalle.
      recibosCargadosKeyRef.current = "";
      montoCargadoKeyRef.current = "";
      setRecibosAsociados([]);
      setRecibosSinAsociar([]);
      setRecibosSeleccionados([]);
      setMontoOcRows([]);
      return;
    }

    const key = `${selectedOcId}|${filaDetalleActual ?? ""}`;
    if (detalleOcTab === "recibosAsociados" || detalleOcTab === "recibosSinAsociar") {
      if (recibosCargadosKeyRef.current !== key) {
        recibosCargadosKeyRef.current = key;
        void loadRecibosOc(selectedOcId, filaDetalleActual);
      }
    } else if (detalleOcTab === "montoOc") {
      if (montoCargadoKeyRef.current !== key) {
        montoCargadoKeyRef.current = key;
        void loadMontoOc(selectedOcId, filaDetalleActual);
      }
    }
  }, [detalleOcListo, detalleOcTab, filaDetalleActual, loadMontoOc, loadRecibosOc, selectedOcId]);

  const loadReporteDetalles = async () => {
    setReporteLoading(true);
    setReporteConsultado(true);
    setError("");
    try {
      if (reporteSubtab === "oc-gastos") {
        const responsablesIds = [...new Set(
          responsablesReporteFiltro
            .map((value) => Number(value))
            .filter((value) => Number.isInteger(value) && value > 0)
        )];
        const idOcFiltro = reporteFiltros.idOc.trim();
        const buscarSoloPorIdOc = Boolean(idOcFiltro);
        const idClienteFiltro = Number(reporteFiltros.cliente);
        const estadosOcSeleccionados = getEstadosOcSeleccionados(reporteFiltros.estado);
        // El nuevo store recibe los filtros múltiples como CSV. Se usan los
        // códigos seleccionados, nunca el nombre del proyecto, para evitar que
        // la búsqueda dependa de que el listado de cabeceras esté cargado.
        const idProyectoFiltro = [...new Set(
          proyectosReporteFiltro
            .map((value) => Number(value))
            .filter((id) => Number.isInteger(id) && id > 0)
            .map(String)
        )].join(",");
        // El valor persistente del filtro es la fuente de verdad. El arreglo
        // visual solo controla los checks; así una modificación de fechas no
        // puede hacer que se omita IdSolicitante en la solicitud.
        const solicitantesFiltroCsv = reporteFiltros.solicitante || solicitantesReporteFiltro.join(",");
        const idsSolicitanteFiltro = [...new Set(
          solicitantesFiltroCsv
            .split(",")
            .map((value) => Number(value))
            .filter((id) => Number.isInteger(id) && id > 0)
            .map(String)
        )];
        const request = buildPlanillaConsultaEstadosRequest(
          buscarSoloPorIdOc
            ? [{ nombre: "Id", valor: idOcFiltro, tipo: "int" as const }]
            : [
                ...(reporteFiltros.fechaDesde ? [{ nombre: "FechaInicio", valor: reporteFiltros.fechaDesde, tipo: "date" as const }] : []),
                ...(reporteFiltros.fechaHasta ? [{ nombre: "FechaFin", valor: reporteFiltros.fechaHasta, tipo: "date" as const }] : []),
                ...(Number.isInteger(idClienteFiltro) && idClienteFiltro > 0 ? [{ nombre: "IdCliente", valor: String(idClienteFiltro), tipo: "int" as const }] : []),
                ...(idProyectoFiltro ? [{ nombre: "IdProyecto", valor: idProyectoFiltro, tipo: "string" as const }] : []),
                ...(idsSolicitanteFiltro.length ? [{ nombre: "IdSolicitante", valor: idsSolicitanteFiltro.join(","), tipo: "string" as const }] : []),
                ...(responsablesIds.length ? [{ nombre: "IdResponsable", valor: responsablesIds.join(","), tipo: "string" as const }] : []),
                ...(sitesReporteFiltro.length ? [{ nombre: "IdSite", valor: sitesReporteFiltro.join(","), tipo: "string" as const }] : []),
              ]
        );
        request.consulta = "analisis-gastos";
        const response = await consultarPlanillaEstados(request, { timeoutMs: 60000 });
        const normalizarRows = (sourceRows: unknown) => (Array.isArray(sourceRows) ? sourceRows : []).map((row) => {
          // Mantener el alias del nuevo store aunque el serializador omita valores NULL.
          // Así no se utiliza CorSite (correlativo del site) como sustituto.
          const getRowValue = (...names: string[]) => {
            const key = names
              .map((name) => Object.keys(row).find((item) => item.toLowerCase() === name.toLowerCase()))
              .find((item): item is string => Boolean(item));
            return key ? row[key] : null;
          };
          return {
            ...row,
            CorrelativoPlanilla: getRowValue("CorrelativoPlanilla"),
            // El identificador se mantiene para las validaciones y filtros,
            // aunque no figure entre las columnas visibles del grid.
            IdResponsable: getRowValue("IdResponsable", "IdResponsableOc"),
            ResponsableOc: getRowValue("ResponsableOc", "Responsable", "NomResponsable"),
          };
        });
        const getIdSolicitanteOc = (row: Record<string, unknown>) => {
          const key = Object.keys(row).find((item) => item.toLowerCase() === "idsolicitanteoc")
            ?? Object.keys(row).find((item) => item.toLowerCase() === "idsolicitante");
          return key ? String(row[key] ?? "").trim() : "";
        };
        const getIdClienteOc = (row: Record<string, unknown>) => {
          const key = Object.keys(row).find((item) => item.toLowerCase() === "idcliente");
          return key ? String(row[key] ?? "").trim() : "";
        };
        let rows = normalizarRows(response?.rows);
        if (buscarSoloPorIdOc) {
          setReportePlanillaRows(rows.filter((row) => getReporteRowIdOc(row) === idOcFiltro));
          setReportePlanillaColumns(OC_GASTOS_COLUMNAS_INICIALES);
          return;
        }
        // El catálogo de solicitantes no debe quedar limitado a la selección
        // actual. Se consulta el mismo conjunto de filtros, omitiendo solo
        // IdSolicitante, para poder elegir más de un solicitante.
        let rowsParaCatalogoSolicitantes = rows;
        if (idsSolicitanteFiltro.length > 0) {
          const requestSinSolicitante = {
            ...request,
            parametros: request.parametros.filter((parametro) => parametro.nombre.toLowerCase() !== "idsolicitante"),
          };
          const respuestaSinSolicitante = await consultarPlanillaEstados(requestSinSolicitante, { timeoutMs: 60000 });
          rowsParaCatalogoSolicitantes = normalizarRows(respuestaSinSolicitante?.rows);

          // Algunos despliegues del SP no manejan de forma consistente el CSV.
          // En ese caso se aplica el filtro múltiple localmente sobre la misma
          // consulta sin solicitante para no perder registros seleccionados.
          const idsDevueltos = new Set(rows.map(getIdSolicitanteOc));
          const faltaSolicitanteSeleccionado = idsSolicitanteFiltro.some((id) => !idsDevueltos.has(id));
          if (faltaSolicitanteSeleccionado) {
            rows = rowsParaCatalogoSolicitantes;
          }
        }
        const rowsPorIdOc = idOcFiltro
          ? rows.filter((row) => getReporteRowIdOc(row) === idOcFiltro)
          : rows;
        const rowsPorProyecto = idProyectoFiltro
          ? rowsPorIdOc.filter((row) => idProyectoFiltro.split(",").includes(getReporteRowIdProyecto(row)))
          : rowsPorIdOc;
        const rowsPorCliente = idClienteFiltro > 0
          ? rowsPorProyecto.filter((row) => getIdClienteOc(row) === String(idClienteFiltro))
          : rowsPorProyecto;
        // El SP recibe el CSV en @IdSolicitante. Se replica el filtro en el
        // cliente con IdSolicitanteOc para proteger el resultado ante filas
        // adicionales producidas por los joins de planilla.
        const idsSolicitantesSeleccionados = new Set(idsSolicitanteFiltro);
        const rowsPorSolicitante = idsSolicitantesSeleccionados.size > 0
          ? rowsPorCliente.filter((row) => idsSolicitantesSeleccionados.has(getIdSolicitanteOc(row)))
          : rowsPorCliente;
        // Las opciones de cabecera se cargan desde la consulta general y no se
        // recalculan a partir de los resultados filtrados de esta consulta.
        // Así se puede combinar o cambiar cualquier filtro general sin perder
        // opciones; los filtros por celda siguen siendo independientes.
        setClientesOcGastosCatalogo((previous) => {
          const clientes = new Map<string, string>();
          const agregarCliente = (idCliente: string, nombreCliente: string) => {
            const id = Number(idCliente);
            const label = nombreCliente.replace(/[\s\u00A0]+/g, " ").trim();
            if (!Number.isInteger(id) || id <= 0 || !label) return;
            clientes.set(String(id), label);
          };

          previous.forEach((item) => agregarCliente(item.value, item.label));
          rows.forEach((row) => {
            const getValue = (...columnas: string[]) => {
              for (const columna of columnas) {
                const key = Object.keys(row).find((item) => item.toLowerCase() === columna.toLowerCase());
                if (key) return String(row[key] ?? "").trim();
              }
              return "";
            };
            agregarCliente(getIdClienteOc(row), getValue("Cliente", "NombreCliente"));
          });

          return Array.from(clientes, ([value, label]) => ({ value, label }))
            .sort((left, right) => left.label.localeCompare(right.label, "es"));
        });
        setEstadosOcGastosCatalogo((previous) => getUniqueSorted([
          ...previous,
          ...rows.map((row) => formatEstadoOcGrid(getEstadoOcRowValue(row))).filter((estado) => estado !== "SIN ESTADO"),
        ]));
        const rowsPorEstado = estadosOcSeleccionados.length
          ? rowsPorSolicitante.filter((row) => {
            return estadosOcSeleccionados.includes(formatEstadoOcGrid(getEstadoOcRowValue(row)));
          })
          : rowsPorSolicitante;
        const rowsFiltradas = rowsPorEstado;
        setReportePlanillaRows(rowsFiltradas);
        setReportePlanillaColumns(OC_GASTOS_COLUMNAS_INICIALES);
        return;
      }
      const idOcFiltro = reporteFiltros.idOc.trim();
      const response = await buscarOrdenCompraDetalle(
        idOcFiltro ? { idOc: idOcFiltro } : undefined
      );
      setReporteDetalles(Array.isArray(response) ? response : []);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo cargar el detalle para el reporte de ordenes de compra."));
      setReporteDetalles([]);
    } finally {
      setReporteLoading(false);
    }
  };

  const registrarPagoNuevoDesdeOc = async (
    row: Record<string, unknown>,
    saldoEditableKey: string,
    montoTexto: string,
    saldoAvanceTexto: string,
  ) => {
    const monto = Number(montoTexto);
    const saldoAvance = Number(saldoAvanceTexto);
    const idOc = Number(getReporteRowValue(row, "IdOc"));
    // Fila 0 es válida (OC antiguas numeran desde 0); solo se rechaza si no viene o es negativa.
    const filaRaw = getReporteRowValue(row, "Fila");
    const fila = filaRaw === null || filaRaw === undefined || String(filaRaw).trim() === "" ? Number.NaN : Number(filaRaw);
    const idTarea = Number(getReporteRowValue(row, "IdTarea"));
    const idComprobante = Number(getReporteRowValue(row, "IdComprobante"));
    const cuenta = String(getReporteRowValue(row, "Cuenta") ?? "").trim();
    const cuentaInter = String(getReporteRowValue(row, "CuentaInter") ?? "").trim();
    const nombreCta = String(getReporteRowValue(row, "NombreCta") ?? "").trim();

    if (!Number.isFinite(monto) || monto <= 0 || !Number.isFinite(saldoAvance) || saldoAvance <= 0) {
      const mensaje = "El saldo subtotal y el saldo avance OC deben ser mayores que cero antes de crear el pago.";
      setError(mensaje);
      setResultadoPagoNuevo({ tipo: "error", titulo: "No se generó el pago", mensaje });
      return;
    }

    const camposFaltantes = [
      !Number.isInteger(idOc) || idOc <= 0 ? "OC" : null,
      !Number.isInteger(fila) || fila < 0 ? "Fila de detalle" : null,
      !Number.isInteger(idTarea) || idTarea <= 0 ? "Id tarea" : null,
      !Number.isInteger(idComprobante) || idComprobante <= 0 ? "Id comprobante" : null,
      // Basta con una de las dos cuentas (normal o interbancaria).
      !cuenta && !cuentaInter ? "Cuenta o cuenta interbancaria" : null,
      !nombreCta ? "Titular de cuenta" : null,
    ].filter((campo): campo is string => campo !== null);

    if (camposFaltantes.length > 0) {
      const mensaje = `No se generó el pago porque la fila no envía: ${camposFaltantes.join(", ")}.`;
      setError(mensaje);
      setResultadoPagoNuevo({ tipo: "error", titulo: "No se generó el pago", mensaje });
      return;
    }

    setError("");
    setMessage("Registrando pago nuevo...");
    setPagosNuevosEnProceso((actual) => ({ ...actual, [saldoEditableKey]: true }));

    try {
      const result = await generarPagoNuevoOrdenCompra({
        idOc,
        fila,
        idTarea,
        idComprobante,
        monto,
        cuenta,
        cuentaInter,
        nombreCta,
      });
      setOcGastosSaldosEditables((actual) => {
        const siguiente = { ...actual };
        delete siguiente[saldoEditableKey];
        return siguiente;
      });
      await loadReporteDetalles();
      const mensaje = `El pago se generó correctamente con correlativo ${result.correlativo}. La grilla ya fue actualizada.`;
      setMessage(mensaje);
      setResultadoPagoNuevo({ tipo: "exito", titulo: "Pago generado", mensaje });
    } catch (err) {
      const mensaje = getHttpErrorMessage(err, "No se pudo registrar el pago nuevo.");
      setError(mensaje);
      setMessage("");
      setResultadoPagoNuevo({ tipo: "error", titulo: "No se generó el pago", mensaje });
    } finally {
      setPagosNuevosEnProceso((actual) => {
        const siguiente = { ...actual };
        delete siguiente[saldoEditableKey];
        return siguiente;
      });
    }
  };

  useEffect(() => {
    // Primero la bandeja (pendientes de validar): sin competir con otras consultas por la red y la BD.
    void loadCabeceras();
  }, []);

  const catalogosOcGastosPedidosRef = useRef(false);
  useEffect(() => {
    // Catálogos de los filtros de OC/Gastos: se piden al entrar a Seguimiento de pagos, sin esperar a las
    // consultas pesadas de OC (bandeja e historial completo), que con la BD lenta dejaban los filtros vacíos.
    if (vistaOc !== "reporte" || catalogosOcGastosPedidosRef.current) return;
    catalogosOcGastosPedidosRef.current = true;
    void loadClientesOcGastos();
    void loadProyectosOcGastos();
    void getFiltrosOperativos()
      .then((items) => {
        const sites = new Map<string, string>();
        items.forEach((item) => {
          const idSite = String(item.idSite ?? "").trim();
          if (idSite && !sites.has(idSite)) sites.set(idSite, String(item.nombreSite ?? "").trim() || idSite);
        });
        setSitesCatalogoOcGastos(Array.from(sites, ([idSite, nombreSite]) => ({ idSite, nombreSite })));
      })
      .catch(() => {
        // Los sites se completan con los de las cabeceras cuando terminen de cargar.
      });
  }, [vistaOc]);

  useEffect(() => {
    // El historial completo solo se necesita en Seguimiento de pagos.
    // Relación y OC/Gastos tienen su propia consulta (botón Buscar / Aplicar filtros) y no necesitan el historial completo:
    // al entrar a OC/Gastos no se carga nada hasta que el usuario aplique filtros.
    if (vistaOc === "reporte" && reporteSubtab !== "relacion" && reporteSubtab !== "oc-gastos") void asegurarCabecerasCompletas();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo debe reaccionar al cambio de vista o subpestaña
  }, [vistaOc, reporteSubtab]);

  useEffect(() => {
    const tieneFiltro = Object.values(reporteFiltros).some((value) => value.trim().length > 0);
    if (vistaOc === "reporte" && !["oc-gastos", "listado", "relacion"].includes(String(reporteSubtab)) && tieneFiltro && !reporteConsultado && !reporteLoading) {
      void loadReporteDetalles();
    }
  }, [reporteConsultado, reporteFiltros, reporteLoading, reporteSubtab, vistaOc]);

  useEffect(() => {
    if (!columnaFiltroAbierta) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (filtroColumnaMenuRef.current && !filtroColumnaMenuRef.current.contains(event.target as Node)) {
        setColumnaFiltroAbierta(null);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [columnaFiltroAbierta]);

  const searchFields = useMemo<CrudToolbarSearchField<OrdenCompraCabeceraDto>[]>(
    () => [
      { key: "idOc", label: "OC", getValue: (item) => item.idOc },
      { key: "fecha", label: "Fecha", getValue: (item) => item.fecha ?? "" },
      { key: "solicitante", label: "Solicitante", getValue: (item) => item.solicitante },
      { key: "responsable", label: "Responsable", getValue: (item) => item.responsable },
      { key: "validador", label: "Validador", getValue: (item) => item.validador ?? "" },
      { key: "validador2", label: "Validador 2", getValue: (item) => item.validador2 ?? "" },
      { key: "validador3", label: "Validador 3", getValue: (item) => item.validador3 ?? "" },
      { key: "nombreCliente", label: "Cliente", getValue: (item) => item.nombreCliente ?? "" },
      { key: "nombreProyecto", label: "Proyecto", getValue: (item) => item.nombreProyecto ?? "" },
      { key: "idSite", label: "Id Site", getValue: (item) => item.idSite ?? "" },
      { key: "nombreSite", label: "Site", getValue: (item) => item.nombreSite ?? "" },
      { key: "comprobante", label: "Comprobante", getValue: (item) => item.comprobante },
      { key: "moneda", label: "Moneda", getValue: (item) => item.moneda },
      { key: "subtotal", label: "Subtotal", getValue: (item) => item.subtotal },
      { key: "igv", label: "IGV", getValue: (item) => item.igv },
      { key: "total", label: "Total", getValue: (item) => item.total },
      { key: "idAprobador1", label: "1er validador", getValue: (item) => formatValidadorNivel(item.idAprobador1) },
      { key: "idAprobador2", label: "2do validador", getValue: (item) => formatValidadorNivel(item.idAprobador2) },
      { key: "idAprobador3", label: "3er validador", getValue: (item) => formatValidadorNivel(item.idAprobador3) },
      { key: "estado", label: "Estado", getValue: (item) => item.estado },
    ],
    []
  );

  const getCabeceraColumnValue = (item: OrdenCompraCabeceraDto, key: string) => {
    switch (key) {
      case "fecha":
        return item.fecha ? new Date(item.fecha).toLocaleDateString("es-PE") : "";
      case "subtotal":
      case "igv":
      case "total":
        return formatMoney(item[key]);
      case "idAprobador1":
        return formatValidadorNivel(item.idAprobador1);
      case "idAprobador2":
        return formatValidadorNivel(item.idAprobador2);
      case "idAprobador3":
        return formatValidadorNivel(item.idAprobador3);
      default:
        return String((item as Record<string, unknown>)[key] ?? "");
    }
  };

  const cabecerasBaseFiltradas = useMemo(() => {
    const columnasConFiltro = searchFields.filter((field) => (filtrosColumnas[field.key] ?? []).length > 0);
    // Sin búsqueda ni filtros de columna no hay nada que evaluar (antes se recorrían N cabeceras x 18 columnas).
    if (!busqueda.trim() && columnasConFiltro.length === 0) return cabeceras;

    return cabeceras
      .filter((item) => matchesCrudToolbarSearch(item, busqueda, searchFields))
      .filter((item) =>
        columnasConFiltro.every((field) =>
          matchesColumnFilterValue(getCabeceraColumnValue(item, field.key), filtrosColumnas[field.key] ?? [])
        )
      );
  }, [busqueda, cabeceras, filtrosColumnas, searchFields]);

  const cabecerasFiltradas = useMemo(
    () =>
      cabecerasBaseFiltradas.filter((item) =>
        estadoVista === "todos" ? true : getEstadoVista(item) === estadoVista
      ),
    [cabecerasBaseFiltradas, estadoVista]
  );

  const cabecerasAprobacionFiltradas = useMemo(() =>
    cabecerasFiltradas.filter((item) => {
      const fechaCreacion = item.fecha?.slice(0, 10) ?? "";
      if (fechaCreacionDesde && (!fechaCreacion || fechaCreacion < fechaCreacionDesde)) return false;
      if (fechaCreacionHasta && (!fechaCreacion || fechaCreacion > fechaCreacionHasta)) return false;
      return true;
    }),
  [cabecerasFiltradas, fechaCreacionDesde, fechaCreacionHasta]);

  const resumenCabeceras = useMemo(() => {
    const total = cabecerasBaseFiltradas.length;
    const pendientes = cabecerasBaseFiltradas.filter((item) => getEstadoVista(item) === "pendientes").length;
    const aprobadas = cabecerasBaseFiltradas.filter((item) => getEstadoVista(item) === "aprobadas").length;
    const rechazadas = cabecerasBaseFiltradas.filter((item) => getEstadoVista(item) === "rechazadas").length;
    const monto = cabecerasFiltradas.reduce((sum, item) => sum + toNumber(item.total), 0);
    return { total, pendientes, aprobadas, rechazadas, monto };
  }, [cabecerasBaseFiltradas, cabecerasFiltradas]);

  useEffect(() => {
    // Exportar "Ordenes de compra" incluye todo el historial: se espera a tenerlo y luego se exporta.
    if (!exportarOrdenesSolicitado || !cabecerasCompletasRef.current || loading) return;
    setExportarOrdenesSolicitado(false);
    void exportToExcel(
      `ordenes_compra_v2_${today}.xlsx`,
      cabeceraColumns.map((column) => column.label),
      cabecerasFiltradas.map((item) => [
        item.idOc,
        item.fecha ? new Date(item.fecha).toLocaleDateString("es-PE") : "",
        item.responsable,
        item.comprobante,
        formatMoney(item.subtotal),
        item.moneda,
      ])
    );
  }, [cabecerasFiltradas, exportarOrdenesSolicitado, loading]);

  // Combo Validador: catálogo completo (para poder cambiarlo) + los del solicitante que no estén en él.
  // El validador asociado al solicitante se preselecciona en cargarOpcionesDependientesSolicitante.
  const validadoresRegistroOptions = useMemo(() => {
    const existentes = new Set(validadorOptions.map((option) => normalizeOptionValue(option)));
    const extras = validadoresSolicitanteOptions.filter((option) => !existentes.has(normalizeOptionValue(option)));
    return [...validadorOptions, ...extras];
  }, [validadorOptions, validadoresSolicitanteOptions]);

  const validadorLabelById = useMemo(() => {
    const result = new Map<string, string>();
    validadorOptions.forEach((option) => {
      const key = normalizeOptionValue(option);
      if (key) {
        result.set(key, option.label);
      }
    });
    return result;
  }, [validadorOptions]);

  const getValidadorAgrupacion = useCallback((item: OrdenCompraCabeceraDto) => {
    const idValidador = item.idValidador ? String(item.idValidador) : "";
    const fallbackValidador = idValidador ? validadorLabelById.get(idValidador) ?? `Validador ${idValidador}` : "";

    if (nivelAprobacion === 2) {
      return item.validador2?.trim() || "Sin validador 2";
    }

    if (nivelAprobacion === 3) {
      return item.validador3?.trim() || "Sin validador 3";
    }

    return item.validadorCabecera?.trim() || fallbackValidador || item.validador?.trim() || "Sin validador";
  }, [nivelAprobacion, validadorLabelById]);

  const conteoNiveles = useMemo(
    () => ({
      nivel1: cabecerasAprobacionFiltradas.filter((item) => getNivelPendiente(item) === 1).length,
      nivel2: cabecerasAprobacionFiltradas.filter((item) => getNivelPendiente(item) === 2).length,
      nivel3: cabecerasAprobacionFiltradas.filter((item) => getNivelPendiente(item) === 3).length,
      cerradas: cabecerasAprobacionFiltradas.filter((item) => getNivelPendiente(item) === 4).length,
    }),
    [cabecerasAprobacionFiltradas]
  );

  const validadorFiltroOptions = useMemo(
    () => Array.from(
      new Set(
        cabecerasAprobacionFiltradas
          .filter((item) => getNivelPendiente(item) === nivelAprobacion)
          .map((item) => getValidadorAgrupacion(item))
          .filter(Boolean)
      )
    ).sort((left, right) => left.localeCompare(right, "es", { sensitivity: "base" })),
    [cabecerasAprobacionFiltradas, getValidadorAgrupacion, nivelAprobacion]
  );

  useEffect(() => {
    if (filtroValidadorAprobacion.some((validador) => !validadorFiltroOptions.includes(validador))) {
      setFiltroValidadorAprobacion((prev) => prev.filter((validador) => validadorFiltroOptions.includes(validador)));
    }
  }, [filtroValidadorAprobacion, validadorFiltroOptions]);

  const cabecerasBandeja = useMemo(
    () => cabecerasAprobacionFiltradas
      .filter((item) => getNivelPendiente(item) === nivelAprobacion)
      .filter((item) => filtroValidadorAprobacion.length === 0 || filtroValidadorAprobacion.includes(getValidadorAgrupacion(item))),
    [cabecerasAprobacionFiltradas, filtroValidadorAprobacion, getValidadorAgrupacion, nivelAprobacion]
  );

  // Pestaña Relación: OC ya creadas (sin rechazadas) a las que se pueden asociar gastos pendientes de IdOc.
  const cabecerasRelacion = useMemo(
    () => relacionRows
      .filter((item) => {
        // Se usa el avance de aprobación (aprobadores registrados) y no el texto del estado: el store devuelve
        // textos como "En 2da Aprob." que contienen "aprob" y getEstadoVista los tomaría como aprobadas.
        const nivel = getNivelPendiente(item);
        if (nivel === 0) return false;
        const fechaCreacion = item.fecha?.slice(0, 10) ?? "";
        const idOcFiltro = relacionConsultaRef.current?.idOc ?? "";
        if (idOcFiltro) return String(item.idOc) === idOcFiltro;
        if (relacionDesde && (!fechaCreacion || fechaCreacion < relacionDesde)) return false;
        if (relacionHasta && (!fechaCreacion || fechaCreacion > relacionHasta)) return false;
        return true;
      })
      .filter((item) => !relacionBusqueda.trim() || matchesCrudToolbarSearch(item, relacionBusqueda, searchFields)),
    [relacionRows, relacionBusqueda, relacionDesde, relacionHasta, searchFields]
  );

  // Al entrar o salir de Relación se limpia la OC elegida y el panel derecho (es compartido con la Bandeja de
  // aprobación). En Relación se abre directamente en "Recibos sin asociar", que es para lo que se usa.
  const enRelacion = vistaOc === "reporte" && reporteSubtab === "relacion";
  useEffect(() => {
    setSelectedOcId(null);
    setDetalles([]);
    setDetalleSeleccionado(null);
    setDetalleCargadoOcId(null);
    setDetalleOcTab(enRelacion ? "recibosSinAsociar" : "detalle");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo debe reaccionar al entrar o salir de Relación
  }, [enRelacion]);

  const cabecerasBandejaIds = useMemo(
    () => cabecerasBandeja.map((item) => item.idOc),
    [cabecerasBandeja]
  );

  const seleccionadasEnBandeja = useMemo(
    () => selectedOcIds.filter((idOc) => cabecerasBandejaIds.includes(idOc)),
    [cabecerasBandejaIds, selectedOcIds]
  );

  // El grid informa las filas que realmente se ven tras sus filtros: lo que un filtro oculta deja de estar
  // seleccionado y no puede entrar en una aprobación o rechazo masivo.
  const handleBandejaVisibleRows = useCallback((rows: OrdenCompraCabeceraDto[]) => {
    const visibles = new Set(rows.map((row) => row.idOc));
    setSelectedOcIds((prev) => {
      const next = prev.filter((idOc) => visibles.has(idOc));
      return next.length === prev.length ? prev : next;
    });
  }, []);

  const cambiarNivelAprobacion = useCallback((nivel: 1 | 2 | 3) => {
    if (!canUseApprovalTab(nivel)) return;
    setNivelAprobacion(nivel);
    setFiltroValidadorAprobacion([]);
    setMessage("");
    setError("");
    // Al cambiar de nivel no conservar la OC ni la informaci�n del panel
    // derecho, ya que pertenece exclusivamente a la pesta�a anterior.
    setSelectedOcId(null);
    setSelectedOcIds([]);
    setMostrarDetalleBandeja(false);
    setDetalles([]);
    setDetalleSeleccionado(null);
    setRecibosAsociados([]);
    setRecibosSinAsociar([]);
    setRecibosSeleccionados([]);
    setMontoOcRows([]);
    setDetalleOcTab("detalle");
  }, [canUseApprovalTab]);

  const validadorFiltroLabel = nivelAprobacion === 1
    ? "Validadores"
    : nivelAprobacion === 2
      ? "2dos validadores"
      : "3ros validadores";



  const opcionesFiltroPorColumna = useMemo(() => {
    // Solo se calculan las opciones de la columna cuyo menú está abierto (antes: las 18 columnas en cada carga).
    const result: Record<string, string[]> = {};
    const field = columnaFiltroAbierta ? searchFields.find((item) => item.key === columnaFiltroAbierta) : undefined;
    if (field) {
      result[field.key] = Array.from(
        new Set(cabeceras.map((item) => normalizeColumnValue(getCabeceraColumnValue(item, field.key))))
      ).sort((left, right) => left.localeCompare(right, "es", { sensitivity: "base" }));
    }
    return result;
  }, [cabeceras, columnaFiltroAbierta, searchFields]);

  const reporteRows = useMemo(() => {
    const tieneFiltro = Object.values(reporteFiltros).some((value) => value.trim().length > 0);
    if (!tieneFiltro || !reporteConsultado) return [];

    const detallePorOc = new Map<number, OrdenCompraDetalleDto[]>();
    reporteDetalles.forEach((detalle) => {
      if (!detalle.idOc) return;
      const actuales = detallePorOc.get(detalle.idOc) ?? [];
      actuales.push(detalle);
      detallePorOc.set(detalle.idOc, actuales);
    });

    return cabecerasFiltradas.map((cabecera) => {
      const detallesOc = detallePorOc.get(cabecera.idOc) ?? [];
      const clientes = getUniqueSorted([cabecera.nombreCliente ?? "", ...detallesOc.map((item) => item.nombreCliente ?? "")]);
      const proyectos = getUniqueSorted([cabecera.nombreProyecto ?? "", ...detallesOc.map((item) => item.nombreProyecto ?? "")]);
      const sites = getUniqueSorted([cabecera.nombreSite || cabecera.idSite || "", ...detallesOc.map((item) => item.nombreSite || item.idSite || "")]);
      const tiposTrabajo = getUniqueSorted(detallesOc.map((item) => item.tipoTrabajo ?? ""));
      const tareas = getUniqueSorted(detallesOc.map((item) => item.tarea ?? ""));

      return {
        ...cabecera,
        clientes,
        proyectos,
        sites,
        clienteResumen: buildResumen(clientes),
        proyectoResumen: buildResumen(proyectos),
        siteResumen: buildResumen(sites),
        tipoTrabajoResumen: buildResumen(tiposTrabajo),
        tareaResumen: buildResumen(tareas),
      };
    });
  }, [cabecerasFiltradas, reporteConsultado, reporteDetalles, reporteFiltros]);

  const reporteOptions = useMemo(() => ({
    solicitantes: getUniqueSorted(cabeceras.map((item) => item.solicitante)),
    responsables: getUniqueSorted(cabeceras.map((item) => item.responsable)),
    clientes: getUniqueSorted(cabeceras.map((item) => item.nombreCliente ?? "")),
    proyectos: getUniqueSorted(cabeceras.map((item) => item.nombreProyecto ?? "")),
    sites: getUniqueSorted(cabeceras.map((item) => item.nombreSite || item.idSite || "")),
    estados: ["ACEPTADO", "RECHAZADO", "EN PROCESO"],
  }), [cabeceras]);

  const estadosReporteOptions = reporteSubtab === "oc-gastos"
    ? getUniqueSorted([...ESTADOS_OC_GASTOS, ...estadosOcGastosCatalogo])
    : reporteOptions.estados;

  const solicitantesOcGastosGenerales = useMemo(() => {
    const solicitantes = new Map<string, { label: string; ids: Set<string> }>();
    cabeceras.forEach((item) => {
      const id = String(item.idSolicitante ?? "").trim();
      const label = String(item.solicitante ?? "").replace(/[\s\u00A0]+/g, " ").trim();
      const key = label
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("es");
      if (!id || Number(id) <= 0 || !label) return;
      const actual = solicitantes.get(key) ?? { label, ids: new Set<string>() };
      actual.ids.add(id);
      solicitantes.set(key, actual);
    });
    return Array.from(solicitantes.values(), ({ label, ids }) => ({
      value: Array.from(ids).sort((left, right) => Number(left) - Number(right)).join(","),
      label,
    })).sort((left, right) => left.label.localeCompare(right.label, "es"));
  }, [cabeceras]);

  const solicitanteReporteOptions = useMemo(
    () => reporteSubtab === "oc-gastos"
      ? (solicitantesOcGastosCatalogo.length
        ? solicitantesOcGastosCatalogo
        : solicitantesOcGastosGenerales.length
          ? solicitantesOcGastosGenerales
          : solicitanteOptions.map((item) => ({ value: item.value, label: item.label })))
      : reporteOptions.solicitantes.map((nombre) => ({ value: nombre, label: nombre })),
    [reporteOptions.solicitantes, reporteSubtab, solicitantesOcGastosCatalogo, solicitantesOcGastosGenerales, solicitanteOptions]
  );

  const responsablesOcGastosOptions = useMemo(() => {
    const responsables = new Map<number, string>();

    cabeceras.forEach((item) => {
      const idResponsable = Number(item.idResponsable) || 0;
      if (idResponsable > 0) {
        responsables.set(idResponsable, item.responsable?.trim() || `Responsable ${idResponsable}`);
      }
    });

    // Mientras llegan las cabeceras (consulta pesada) se usa el catálogo de empleados ya cargado.
    responsableOptions.forEach((item) => {
      const idResponsable = Number(item.idEmpleado) || 0;
      if (idResponsable > 0 && !responsables.has(idResponsable)) {
        responsables.set(idResponsable, item.nombreEmpleado?.trim() || `Responsable ${idResponsable}`);
      }
    });

    return Array.from(responsables, ([id, nombre]) => ({
      value: String(id),
      label: `${nombre} (${id})`,
    })).sort((left, right) => left.label.localeCompare(right.label, "es"));
  }, [cabeceras, responsableOptions]);

  const proyectosOcGastosOptions = useMemo(() => {
    if (proyectosOcGastosCatalogo.length > 0) {
      return proyectosOcGastosCatalogo;
    }

    const proyectos = new Map<number, string>();

    cabeceras.forEach((item) => {
      const idProyecto = Number(item.idProyecto ?? 0);
      const nombreProyecto = String(item.nombreProyecto ?? "").trim();
      if (idProyecto > 0 && nombreProyecto) proyectos.set(idProyecto, nombreProyecto);
    });

    return Array.from(proyectos, ([idProyecto, nombreProyecto]) => ({
      value: String(idProyecto),
      label: nombreProyecto,
    })).sort((left, right) => left.label.localeCompare(right.label, "es"));
  }, [cabeceras, proyectosOcGastosCatalogo]);

  const proyectoReporteOptions = useMemo(
    () => reporteSubtab === "oc-gastos"
      ? proyectosOcGastosOptions
      : reporteOptions.proyectos.map((nombreProyecto) => ({ value: nombreProyecto, label: nombreProyecto })),
    [proyectosOcGastosOptions, reporteOptions.proyectos, reporteSubtab],
  );

  const responsableReporteOptions = useMemo(
    () => reporteSubtab === "oc-gastos"
      ? responsablesOcGastosOptions
      : reporteOptions.responsables.map((nombre) => ({ value: nombre, label: nombre })),
    [reporteOptions.responsables, reporteSubtab, responsablesOcGastosOptions]
  );

  const clienteReporteOptions = useMemo(
    () => reporteSubtab === "oc-gastos"
      ? clientesOcGastosCatalogo
      : reporteOptions.clientes.map((nombre) => ({ value: nombre, label: nombre })),
    [clientesOcGastosCatalogo, reporteOptions.clientes, reporteSubtab],
  );

  const reporteSiteOptions = useMemo(() => {
    const sites = new Map<string, string>();
    cabeceras.forEach((item) => {
      const idSite = String(item.idSite ?? "").trim();
      if (idSite) sites.set(idSite, item.nombreSite?.trim() || idSite);
    });
    sitesCatalogoOcGastos.forEach(({ idSite, nombreSite }) => {
      if (!sites.has(idSite)) sites.set(idSite, nombreSite);
    });
    return Array.from(sites, ([idSite, nombreSite]) => ({ idSite, nombreSite }))
      .sort((left, right) => left.nombreSite.localeCompare(right.nombreSite));
  }, [cabeceras, sitesCatalogoOcGastos]);

  const reporteRowsFiltradas = useMemo(() => {
    const idOcFiltro = reporteFiltros.idOc.trim();
    const estadosOcSeleccionados = getEstadosOcSeleccionados(reporteFiltros.estado);
    return reporteRows.filter((item) => {
      if (solicitantesReporteFiltro.length && !solicitantesReporteFiltro.includes(item.solicitante)) return false;
      if (responsablesReporteFiltro.length && !responsablesReporteFiltro.includes(item.responsable)) return false;
      if (reporteFiltros.cliente && !item.clientes.includes(reporteFiltros.cliente)) return false;
      if (reporteFiltros.proyecto && !item.proyectos.includes(reporteFiltros.proyecto)) return false;
      if (sitesReporteFiltro.length) {
        const nombresSitesSeleccionados = reporteSiteOptions
          .filter((site) => sitesReporteFiltro.includes(site.idSite))
          .map((site) => site.nombreSite);
        if (!item.sites.some((site) => nombresSitesSeleccionados.includes(site))) return false;
      }
      if (estadosOcSeleccionados.length && !estadosOcSeleccionados.includes(clasificarEstadoOc(item.estadoOc ?? item.idEstado) as EstadoOcReporte)) return false;
      if (idOcFiltro && !String(item.idOc).includes(idOcFiltro)) return false;
      const fechaItem = item.fecha ? item.fecha.slice(0, 10) : "";
      if (reporteFiltros.fechaDesde && (!fechaItem || fechaItem < reporteFiltros.fechaDesde)) return false;
      if (reporteFiltros.fechaHasta && (!fechaItem || fechaItem > reporteFiltros.fechaHasta)) return false;
      return true;
    });
  }, [reporteFiltros, reporteRows, responsablesReporteFiltro, solicitantesReporteFiltro, sitesReporteFiltro, reporteSiteOptions]);

  const exportReporteOcPdf = useCallback(async (item: (typeof reporteRows)[number]) => {
    setPdfExportingOc(item.idOc);
    setError("");

    try {
      const blob = await descargarOrdenCompraPdf(item.idOc);
      if (!blob || blob.size === 0) {
        throw new Error("El PDF generado no contiene datos.");
      }

      const year = item.fecha ? new Date(item.fecha).getFullYear() : new Date().getFullYear();
      downloadBlob(blob, `OC_${item.idOc}_${Number.isFinite(year) ? year : new Date().getFullYear()}.pdf`);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo exportar el PDF de la orden de compra."));
    } finally {
      setPdfExportingOc(null);
    }
  }, []);

  const visualizarReporteOcPdf = useCallback(async (idOc: number) => {
    const previewWindow = window.open("", "_blank");
    setPdfExportingOc(idOc);
    setError("");

    try {
      const blob = await descargarOrdenCompraPdf(idOc);
      if (!blob || blob.size === 0) {
        throw new Error("El PDF generado no contiene datos.");
      }

      const url = URL.createObjectURL(blob);
      if (previewWindow) {
        previewWindow.location.href = url;
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        downloadBlob(blob, `OC_${idOc}.pdf`);
      }
    } catch (err) {
      previewWindow?.close();
      setError(getHttpErrorMessage(err, "No se pudo visualizar el PDF de la orden de compra."));
    } finally {
      setPdfExportingOc(null);
    }
  }, []);

  const visualizarDetalleReporteOc = useCallback(async (idOc: number) => {
    if (!Number.isInteger(idOc) || idOc <= 0) return;
    setDetalleReporteOc({ idOc, rows: [], loading: true, error: "" });
    try {
      // La ruta de detalle ejecuta dbo.sp_OrdenCompra_BuscarDetalle con @IdOc.
      const response = await buscarOrdenCompraDetalle({ idOc: String(idOc) });
      const rows = (Array.isArray(response) ? response : []).map((item) => {
        // Compatibilidad con APIs que serializan los aliases del SP en PascalCase.
        const raw = item as unknown as Record<string, unknown>;
        const read = (...names: string[]) => {
          const key = Object.keys(raw).find((candidate) => names.some((name) => candidate.toLowerCase() === name.toLowerCase()));
          return key ? raw[key] : undefined;
        };
        const text = (...names: string[]) => String(read(...names) ?? "").trim();
        return {
          ...item,
          solicitante: text("Solicitante", "SolicitanteOc") || item.solicitante,
          responsable: text("Responsable", "ResponsableOc") || item.responsable,
          moneda: text("Moneda", "MonedaOc") || item.moneda,
          gestor: text("Gestor", "NombreGestor") || item.gestor,
        };
      });
      setDetalleReporteOc({
        idOc,
        rows,
        loading: false,
        error: "",
      });
    } catch (err) {
      setDetalleReporteOc({
        idOc,
        rows: [],
        loading: false,
        error: getHttpErrorMessage(err, "No se pudo obtener el detalle de la orden de compra."),
      });
    }
  }, []);

  const visualizarGastoPorCorrelativo = useCallback(async (correlativo: number, estadoOcLabel?: string) => {
    if (!Number.isInteger(correlativo) || correlativo <= 0) return;

    setError("");
    try {
      // Pagos v1 entrega la fila de Planilla al visor. OC/Gastos debe hacer la
      // misma carga explícita para que GastosPage no dispare una segunda
      // consulta extensa que puede quedar pendiente.
      const response = await consultarGastosPagadosPorId(correlativo, { timeoutMs: 60000 });
      const planillaRow = Array.isArray(response?.rows) ? response.rows[0] : null;
      if (!planillaRow) {
        throw new Error("No se encontró información para el gasto seleccionado.");
      }

      const row = planillaRow as Record<string, unknown>;
      const correlativoKey = Object.keys(row).find((key) =>
        ["CorrelativoPlanilla", "Correlativo", "Corre"].some((name) => key.toLowerCase() === name.toLowerCase())
      );

      setGastoEditorRequest({
        correlativo,
        mode: "ver",
        estadoOcLabel,
        // El mapper de GastosPage usa CorrelativoPlanilla; el store puede
        // devolver el mismo valor con el alias Correlativo o Corre.
        planillaRow: {
          ...row,
          CorrelativoPlanilla: correlativoKey ? row[correlativoKey] : correlativo,
        },
      });
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo cargar la información del gasto."));
    }
  }, []);

  const selectedCabecera = useMemo(
    () => cabeceras.find((item) => item.idOc === selectedOcId)
      ?? relacionRows.find((item) => item.idOc === selectedOcId) ?? null,
    [cabeceras, relacionRows, selectedOcId]
  );

  const detalleMontoResumen = useMemo(
    () => detalles.reduce(
      (acc, item) => ({
        subtotal: acc.subtotal + toNumber(item.subtotalD),
        igv: acc.igv + toNumber(item.igvD),
        total: acc.total + toNumber(item.totalD),
      }),
      { subtotal: 0, igv: 0, total: 0 }
    ),
    [detalles]
  );

  const isAccepted = (selectedCabecera?.estado ?? "").toLowerCase().includes("aprobado");

  useEffect(() => {
    setSelectedOcIds((prev) => prev.filter((idOc) => cabeceras.some((item) => item.idOc === idOc)));
  }, [cabeceras]);

  const draftTotals = useMemo(() => {
    let subtotal = 0;
    let igv = 0;
    let total = 0;
    let peso = 0;
    draft.detalles.forEach((item) => {
      const sub = toNumber(item.cantidad) * toNumber(item.precioUnitario);
      const igvItem = sub * tasaIgvPorComprobante(item.comprobante);
      subtotal += sub;
      igv += igvItem;
      total += sub + igvItem;
      peso += toNumber(item.peso);
    });
    return { subtotal, igv, total, peso };
  }, [draft.detalles]);

  const handleFiltroOperativoChange = useCallback((value: FiltroOperativoValue) => {
    setDetalleForm((prev) =>
      sameFiltroOperativoValue(prev.filtroOperativo, value)
        ? prev
        : { ...prev, filtroOperativo: value },
    );
  }, []);

  const handleDetalleInputChange = useCallback((value: string) => {
    detalleInputRef.current = value;
  }, []);

  const handleDiasPagoInputChange = useCallback((value: string) => {
    diasPagoInputRef.current = value;
  }, []);

  const handleCantidadInputChange = useCallback((value: string) => {
    cantidadInputRef.current = value;
  }, []);

  const handlePrecioUnitarioInputChange = useCallback((value: string) => {
    precioUnitarioInputRef.current = value;
  }, []);

  const handlePesoInputChange = useCallback((value: string) => {
    pesoInputRef.current = value;
  }, []);

  const syncDraftBuffer = useCallback(() => {
    setDraft((prev) => {
      const diasPago = resolveBufferedValue(diasPagoInputRef.current, prev.diasPago);
      return diasPago === prev.diasPago
        ? prev
        : { ...prev, diasPago, detalles: prev.detalles.map((item) => ({ ...item, diasPago })) };
    });
  }, []);

  // Comprobante, tipo de pago, moneda y días de pago son de la cabecera: al cambiarlos se replican en todas las posiciones.
  const cambiarCondicionCabecera = (campo: "comprobante" | "formaPago" | "moneda", valor: string) =>
    setDraft((prev) => ({
      ...prev,
      [campo]: valor,
      detalles: prev.detalles.map((item) => ({ ...item, [campo]: valor })),
    }));

  const syncDetalleBuffer = useCallback(() => {
    setDetalleForm((prev) => ({
      ...prev,
      detalle: resolveBufferedValue(detalleInputRef.current, prev.detalle),
      cantidad: resolveBufferedValue(cantidadInputRef.current, prev.cantidad),
      precioUnitario: resolveBufferedValue(precioUnitarioInputRef.current, prev.precioUnitario),
      peso: resolveBufferedValue(pesoInputRef.current, prev.peso),
    }));
  }, []);

  const openNuevo = () => {
    const solicitanteDefault = userId > 0 ? String(userId) : "";
    // El validador depende del solicitante: se completa al cargar sus opciones (cargarOpcionesDependientesSolicitante).
    const validadorDefault = "";
    setValidadoresSolicitanteOptions([]);
    const responsableDefault =
      responsableOptions.find((item) => item.idEmpleado === userId)?.idEmpleado ??
      responsableOptions[0]?.idEmpleado ??
      "";

    setDraft({
      ...createInitialDraft(),
      fechaOrden: today, // Siempre la fecha actual
      solicitante: solicitanteDefault,
      gestor: gestorOptions[0]
        ? normalizeOptionValue(gestorOptions[0])
        : validadorDefault || (responsableDefault ? String(responsableDefault) : ""),
      validador: validadorDefault,
      responsable: responsableDefault ? String(responsableDefault) : "",
    });
    diasPagoInputRef.current = "";
    setDetalleForm(createEmptyDetalle());
    detalleInputRef.current = "";
    cantidadInputRef.current = "";
    precioUnitarioInputRef.current = "";
    pesoInputRef.current = "";
    setEditingDetalleId(null);
    setEditingOcId(null);
    setMessage("");
    setError("");
    setPanelOpen(true);
    if (userId > 0) void cargarOpcionesDependientesSolicitante(userId);
  };

  const closePanel = () => {
    setPanelOpen(false);
    setDraft(createInitialDraft());
    diasPagoInputRef.current = "";
    setDetalleForm(createEmptyDetalle());
    detalleInputRef.current = "";
    cantidadInputRef.current = "";
    precioUnitarioInputRef.current = "";
    pesoInputRef.current = "";
    setEditingDetalleId(null);
    setEditingOcId(null);
  };

  // `idOcParam` permite abrir la edición desde una fila (pestaña Relación) sin depender de la OC seleccionada.
  const abrirEdicionOc = async (idOcParam?: number) => {
    const idOcEdicion = idOcParam ?? selectedCabecera?.idOc;
    if (!idOcEdicion || loadingOcForEdit) return;

    setLoadingOcForEdit(true);
    setError("");
    try {
      const [oc, gestores] = await Promise.all([
        obtenerOrdenCompraEdicion(idOcEdicion),
        listarGestorOptions(),
      ]);
      setGestorOptions(gestores);
      // Validadores del solicitante de la OC; si el validador guardado no viene en la lista, se agrega para que siga visible.
      const validadoresOc = await listarGestorValidadorOptions(oc.idSolicitante)
        .then((resultado) => resultado.validadores)
        .catch(() => [] as ConstanteOption[]);
      const idValidadorOc = String(oc.idValidador ?? "");
      const incluyeValidador = validadoresOc.some((option) => normalizeOptionValue(option) === idValidadorOc);
      // Nombres de la cabecera ya cargada (bandeja/Relación) para mostrar solicitante y validador aunque no estén en los combos.
      const cabeceraOc = [...cabeceras, ...relacionRows].find((item) => item.idOc === oc.idOc);
      const opcionDeRespaldo = (id: number, nombre: string | null | undefined, campo: string): ConstanteOption => ({
        value: String(id),
        codigo: String(id),
        label: (nombre ?? "").trim() || `${campo} ${id}`,
        valor: String(id),
        campo,
        orden: 0,
        responsableCj: "",
      });
      let validadorGuardado = incluyeValidador || !idValidadorOc
        ? []
        : [...gestores, ...validadorOptions].filter((option) => normalizeOptionValue(option) === idValidadorOc).slice(0, 1);
      if (!incluyeValidador && idValidadorOc && Number(idValidadorOc) > 0 && validadorGuardado.length === 0) {
        validadorGuardado = [opcionDeRespaldo(oc.idValidador, cabeceraOc?.validador ?? cabeceraOc?.validadorCabecera, "validador")];
      }
      setValidadoresSolicitanteOptions([...validadoresOc, ...validadorGuardado]);
      // El solicitante guardado debe existir en el combo (la lista depende del cargo del usuario o de otro catálogo).
      if (oc.idSolicitante > 0) {
        setSolicitanteOptions((prev) => prev.some((option) => normalizeOptionValue(option) === String(oc.idSolicitante))
          ? prev
          : [...prev, opcionDeRespaldo(oc.idSolicitante, cabeceraOc?.solicitante ?? cabeceraOc?.solicitanteCabecera, "solicitante")]);
      }
      const fechaOrden = oc.fechaOrden ? oc.fechaOrden.slice(0, 10) : today;
      const detallesCargados: OrdenCompraDraftDetalle[] = oc.detalle.map((item, index) => ({
        ...createEmptyDetalle(),
        tempId: `oc-${oc.idOc}-${item.fila ?? index + 1}`,
        fila: item.fila ?? null,
        filtroOperativo: {
          filtro: {
            filtroKey: `${item.idCliente ?? 0}-${item.idProyecto ?? 0}-${item.idSite ?? ""}-${item.correlativo ?? 0}`,
            idCliente: Number(item.idCliente ?? 0),
            idProyecto: Number(item.idProyecto ?? 0),
            idSite: item.idSite ?? "",
            correlativo: Number(item.correlativo ?? 0),
            nroInterno: 0,
            nombreCliente: item.nombreCliente ?? "",
            nombreProyecto: item.nombreProyecto ?? "",
            nombreSite: item.nombreSite ?? "",
            tipoTrabajo: item.tipoTrabajo ?? "",
            ot: item.ot ?? "",
            fecAsignacion: null,
          },
          tipoTrabajo: { tipoTrabajo: item.tipoTrabajo ?? "" },
          ot: { ot: item.ot ?? "", fecAsignacion: null },
          tarea: { correlativo: Number(item.idTarea ?? 0), tarea: item.tarea ?? "" },
        },
        detalle: item.detalle ?? "",
        comprobante: String(item.idComprobante ?? oc.idComprobante ?? ""),
        formaPago: String(oc.idFormaPago ?? ""),
        moneda: String(item.idMoneda ?? oc.idMoneda ?? ""),
        diasPago: String(oc.diasPago ?? ""),
        cantidad: String(item.cantidad ?? ""),
        precioUnitario: String(item.precioUnitario ?? ""),
        peso: "",
        tieneOcCliente: Boolean(item.imgOc),
        tienePresupuesto: Boolean(item.imgPresupuesto),
        ocClienteNombre: item.imgOc ?? "",
        presupuestoNombre: item.imgPresupuesto ?? "",
        imgOc: item.imgOc ?? "",
        imgPresupuesto: item.imgPresupuesto ?? "",
      }));

      setDraft({
        fechaOrden,
        solicitante: String(oc.idSolicitante),
        gestor: String(oc.idGestor),
        validador: String(oc.idValidador),
        responsable: String(oc.idResponsable),
        observacion: oc.observacion ?? "",
        moneda: String(oc.idMoneda),
        comprobante: String(oc.idComprobante),
        formaPago: String(oc.idFormaPago),
        diasPago: String(oc.diasPago ?? ""),
        detalles: detallesCargados,
      });
      diasPagoInputRef.current = String(oc.diasPago ?? "");
      setDetalleForm(createEmptyDetalle());
      setEditingDetalleId(null);
      setEditingOcId(oc.idOc);
      setVistaOc("registro");
      setPanelOpen(true);
      setMessage("");
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo cargar la orden de compra para editar."));
    } finally {
      setLoadingOcForEdit(false);
    }
  };

  const loadProyectosOcGastos = async () => {
    try {
      const response = await consultarPlanillaEstados(
        { consulta: "proyectos-activos", parametros: [] },
        { timeoutMs: 60000 },
      );
      const proyectos = new Map<number, string>();

      (response.rows ?? []).forEach((row) => {
        const idKey = Object.keys(row).find((key) => key.toLowerCase() === "idproyecto");
        const nombreKey = Object.keys(row).find((key) =>
          ["nombreproyecto", "proyecto"].includes(key.toLowerCase()),
        );
        const idProyecto = Number(idKey ? row[idKey] : 0);
        const nombreProyecto = String(nombreKey ? row[nombreKey] ?? "" : "").trim();
        if (Number.isInteger(idProyecto) && idProyecto > 0 && nombreProyecto) {
          proyectos.set(idProyecto, nombreProyecto);
        }
      });

      setProyectosOcGastosCatalogo(
        Array.from(proyectos, ([idProyecto, nombreProyecto]) => ({
          value: String(idProyecto),
          label: nombreProyecto,
        })).sort((left, right) => left.label.localeCompare(right.label, "es")),
      );
    } catch {
      // Como respaldo se usarán los proyectos presentes en las cabeceras.
      setProyectosOcGastosCatalogo([]);
    }
  };

  const loadClientesOcGastos = async () => {
    try {
      const response = await consultarPlanillaEstados(
        { consulta: "clientes-activos", parametros: [] },
        { timeoutMs: 60000 },
      );
      const clientes = new Map<number, string>();

      (response.rows ?? []).forEach((row) => {
        const idKey = Object.keys(row).find((key) => key.toLowerCase() === "idcliente");
        const nombreKey = Object.keys(row).find((key) =>
          ["nombrecliente", "cliente"].includes(key.toLowerCase()),
        );
        const idCliente = Number(idKey ? row[idKey] : 0);
        const nombreCliente = String(nombreKey ? row[nombreKey] ?? "" : "").trim();
        if (Number.isInteger(idCliente) && idCliente > 0 && nombreCliente) {
          clientes.set(idCliente, nombreCliente);
        }
      });

      setClientesOcGastosCatalogo(
        Array.from(clientes, ([idCliente, nombreCliente]) => ({
          value: String(idCliente),
          label: nombreCliente,
        })).sort((left, right) => left.label.localeCompare(right.label, "es")),
      );
    } catch {
      // Como respaldo se conservarán los clientes recibidos desde OC/Gastos.
    }
  };

  const loadSolicitantesOcGastosGeneral = async () => {
    try {
      const request = buildPlanillaConsultaEstadosRequest([]);
      request.consulta = "analisis-gastos";
      const response = await consultarPlanillaEstados(request, { timeoutMs: 60000 });
      const solicitantes = new Map<string, { label: string; ids: Set<string> }>();

      (response.rows ?? []).forEach((row) => {
        const getValue = (...columnas: string[]) => {
          for (const columna of columnas) {
            const key = Object.keys(row).find((item) => item.toLowerCase() === columna.toLowerCase());
            if (key) return String(row[key] ?? "").trim();
          }
          return "";
        };
        const idSolicitante = getValue("IdSolicitanteOc", "IdSolicitante");
        const label = getValue("SolicitanteOc", "Solicitante").replace(/[\s\u00A0]+/g, " ").trim();
        const key = label
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLocaleLowerCase("es");
        if (!idSolicitante || Number(idSolicitante) <= 0 || !label) return;
        const actual = solicitantes.get(key) ?? { label, ids: new Set<string>() };
        actual.ids.add(idSolicitante);
        solicitantes.set(key, actual);
      });

      setSolicitantesOcGastosCatalogo(
        Array.from(solicitantes.values(), ({ label, ids }) => ({
          value: Array.from(ids).sort((left, right) => Number(left) - Number(right)).join(","),
          label,
        })).sort((left, right) => left.label.localeCompare(right.label, "es")),
      );
    } catch {
      // El filtro seguirá actualizándose con la respuesta de Aplicar filtros.
    }
  };

  // El catálogo de solicitantes ya no se arma al entrar a OC/Gastos (consulta general sin filtros, muy pesada):
  // el combo usa el catálogo liviano `solicitanteOptions`. `loadSolicitantesOcGastosGeneral` queda sin disparo automático.

  const validateDetalleForm = (detalleActual: OrdenCompraDraftDetalle) => {
    return (
      detalleActual.filtroOperativo.filtro?.idCliente &&
      detalleActual.filtroOperativo.filtro?.idProyecto &&
      detalleActual.filtroOperativo.filtro?.idSite &&
      (detalleActual.filtroOperativo.tipoTrabajo?.tipoTrabajo || detalleActual.filtroOperativo.filtro?.tipoTrabajo) &&
      detalleActual.filtroOperativo.tarea?.correlativo &&
      draft.comprobante &&
      draft.formaPago &&
      draft.moneda &&
      detalleActual.detalle.trim().length > 0 &&
      toNumber(detalleActual.cantidad) > 0 &&
      toNumber(detalleActual.precioUnitario) > 0
    );
  };

  const upsertDetalle = () => {
    const nextItem = {
      ...detalleForm,
      detalle: resolveBufferedValue(detalleInputRef.current, detalleForm.detalle),
      cantidad: resolveBufferedValue(cantidadInputRef.current, detalleForm.cantidad),
      precioUnitario: resolveBufferedValue(precioUnitarioInputRef.current, detalleForm.precioUnitario),
      peso: resolveBufferedValue(pesoInputRef.current, detalleForm.peso),
      comprobante: draft.comprobante,
      formaPago: draft.formaPago,
      moneda: draft.moneda,
      diasPago: resolveBufferedValue(diasPagoInputRef.current, draft.diasPago),
    };

    if (!validateDetalleForm(nextItem)) {
      setError("Complete todos los campos obligatorios de la posición: cliente, proyecto, site, tipo de trabajo, tarea, comprobante, tipo de pago, moneda, detalle, cantidad y precio unitario.");
      return;
    }

    setError("");
    setDraft((prev) => {
      if (editingDetalleId) {
        return {
          ...prev,
          detalles: prev.detalles.map((item) => (item.tempId === editingDetalleId ? nextItem : item)),
        };
      }

      return {
        ...prev,
        detalles: [...prev.detalles, nextItem],
      };
    });
    setDetalleForm(createEmptyDetalle());
    detalleInputRef.current = "";
    cantidadInputRef.current = "";
    precioUnitarioInputRef.current = "";
    pesoInputRef.current = "";
    setEditingDetalleId(null);
    // Enfocar el input del filtro del lookup
    setTimeout(() => {
      filtroInputRef.current?.focus();
    }, 0);
  };

  // Carga masiva: cada fila del Excel (detalle, cantidad, precio) crea una posición con el resto de datos del formulario actual.
  const cargarDetalleMasivo = async (file: File) => {
    if (editingDetalleId) {
      setError("Termine o cancele la edición de la posición antes de usar Masivo.");
      return;
    }

    const base = {
      ...detalleForm,
      peso: resolveBufferedValue(pesoInputRef.current, detalleForm.peso),
      comprobante: draft.comprobante,
      formaPago: draft.formaPago,
      moneda: draft.moneda,
      diasPago: resolveBufferedValue(diasPagoInputRef.current, draft.diasPago),
    };
    // Valida los datos comunes con valores de ejemplo para detalle/cantidad/precio.
    if (!validateDetalleForm({ ...base, detalle: "x", cantidad: "1", precioUnitario: "1" })) {
      setError("Complete cliente, proyecto, site, tipo de trabajo, tarea, comprobante, tipo de pago y moneda antes de cargar el Excel masivo.");
      return;
    }

    try {
      const XLSX = await import("xlsx");
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const filas = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", blankrows: false });
      const normalizar = (valor: unknown) => String(valor ?? "").trim().toLowerCase();
      const encabezadoValido =
        normalizar(filas[0]?.[0]) === "detalle" &&
        normalizar(filas[0]?.[1]) === "cantidad" &&
        ["precio", "preciounitario", "precio unitario"].includes(normalizar(filas[0]?.[2]));
      if (!encabezadoValido) {
        setError("Formato excel incorrecto");
        return;
      }
      const tieneEncabezado = true;
      const datos = filas.slice(1);

      const nuevos: OrdenCompraDraftDetalle[] = [];
      const invalidas: number[] = [];
      datos.forEach((fila, index) => {
        const detalle = String(fila[0] ?? "").trim();
        const cantidad = String(fila[1] ?? "").trim();
        const precioUnitario = String(fila[2] ?? "").trim();
        if (!detalle && !cantidad && !precioUnitario) return;
        if (!detalle || !(toNumber(cantidad) > 0) || !(toNumber(precioUnitario) > 0)) {
          invalidas.push(index + (tieneEncabezado ? 2 : 1));
          return;
        }
        nuevos.push({
          ...base,
          tempId: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          fila: null,
          filtroOperativo: { ...base.filtroOperativo },
          detalle,
          cantidad,
          precioUnitario,
        });
      });

      if (invalidas.length > 0) {
        setError(`El Excel tiene filas inválidas (detalle, cantidad y precio deben ser válidos y mayores a 0): fila(s) ${invalidas.slice(0, 15).join(", ")}${invalidas.length > 15 ? "…" : ""}. No se cargó ninguna.`);
        return;
      }
      if (nuevos.length === 0) {
        setError("Formato excel incorrecto");
        return;
      }

      setError("");
      setMasivoPreview({ nombre: file.name, filas: nuevos });
    } catch {
      setError("Formato excel incorrecto");
    }
  };

  // Confirmado por el usuario: recién aquí se agregan las posiciones al borrador.
  const confirmarCargaMasiva = () => {
    const filas = masivoPreview?.filas ?? [];
    setMasivoPreview(null);
    if (filas.length === 0) return;
    setDraft((prev) => ({ ...prev, detalles: [...prev.detalles, ...filas] }));
    setDetalleForm(createEmptyDetalle());
    detalleInputRef.current = "";
    cantidadInputRef.current = "";
    precioUnitarioInputRef.current = "";
    pesoInputRef.current = "";
  };

  const masivoPreviewColumns: GridColumn<OrdenCompraDraftDetalle>[] = [
    { dataField: "nro", caption: "N°", dataType: "number", width: 60, alignment: "left", calculateCellValue: (item) => (masivoPreview?.filas.indexOf(item) ?? -1) + 1 },
    { dataField: "detalle", caption: "Detalle", width: 380, calculateCellValue: (item) => item.detalle },
    { dataField: "cantidad", caption: "Cantidad", dataType: "number", width: 100, calculateCellValue: (item) => toNumber(item.cantidad), cellRender: (_value, item) => formatMoney(toNumber(item.cantidad)) },
    { dataField: "precioUnitario", caption: "Precio unit.", dataType: "number", width: 110, calculateCellValue: (item) => toNumber(item.precioUnitario), cellRender: (_value, item) => formatPrecioUnitario(toNumber(item.precioUnitario)) },
    { dataField: "subtotal", caption: "Subtotal", dataType: "number", width: 110, calculateCellValue: (item) => toNumber(item.cantidad) * toNumber(item.precioUnitario), cellRender: (_value, item) => formatMonto4(toNumber(item.cantidad) * toNumber(item.precioUnitario)) },
  ];

  const editDetalle = useCallback((item: OrdenCompraDraftDetalle) => {
    setDetalleForm({ ...item, filtroOperativo: { ...item.filtroOperativo } });
    detalleInputRef.current = item.detalle;
    cantidadInputRef.current = item.cantidad;
    precioUnitarioInputRef.current = item.precioUnitario;
    pesoInputRef.current = item.peso;
    diasPagoInputRef.current = item.diasPago;
    setDraft((prev) => ({
      ...prev,
      comprobante: item.comprobante,
      formaPago: item.formaPago,
      moneda: item.moneda,
      diasPago: item.diasPago,
    }));
    setEditingDetalleId(item.tempId);
  }, []);

  // Paso 1: el botón Eliminar solo pide confirmación; no cambia nada todavía.
  const solicitarEliminarDetalle = useCallback((tempId: string) => {
    if (isAccepted) {
      setError("No se puede eliminar una posición de una orden de compra aprobada.");
      return;
    }

    const detalle = draft.detalles.find((item) => item.tempId === tempId);
    if (!detalle) {
      setError("No se encontró la posición que desea eliminar.");
      return;
    }

    setError("");
    setResultadoEliminar(null);
    setDetallePorEliminar(detalle);
  }, [draft.detalles, isAccepted]);

  // Paso 2: confirmado. Si la posición ya existe en la OC se elimina de inmediato de DetOrdenCompra (sin pasar por
  // "Actualizar" ni guardar el resto del formulario); luego se quita del grid y se refrescan la bandeja y el detalle.
  // Si el servidor no lo permite (p. ej. tiene recibos asociados) la posición se queda y se muestra el motivo.
  const confirmarEliminarDetalle = async () => {
    const detalle = detallePorEliminar;
    setDetallePorEliminar(null);
    if (!detalle) return;

    // Fila real de DetOrdenCompra (la misma que muestra la grilla y que valida el backend); sin fila = posición nueva.
    const posicion = detalle.fila ?? draft.detalles.findIndex((item) => item.tempId === detalle.tempId) + 1;
    const quitarDelBorrador = () => {
      setDraft((prev) => ({ ...prev, detalles: prev.detalles.filter((item) => item.tempId !== detalle.tempId) }));
      if (editingDetalleId === detalle.tempId) {
        setDetalleForm(createEmptyDetalle());
        detalleInputRef.current = "";
        cantidadInputRef.current = "";
        precioUnitarioInputRef.current = "";
        pesoInputRef.current = "";
        setEditingDetalleId(null);
      }
    };

    setError("");
    setResultadoEliminar(null);

    // Posición que todavía no existe en la OC (OC nueva o posición agregada sin guardar): solo se quita de la lista.
    if (!editingOcId || detalle.fila == null) {
      quitarDelBorrador();
      setResultadoEliminar({ tipo: "exito", texto: `La posición ${posicion} fue quitada de la lista.` });
      return;
    }

    setEliminandoDetalle(true);
    try {
      await eliminarDetalleOrdenCompra(editingOcId, detalle.fila);
      quitarDelBorrador();
      setResultadoEliminar({
        tipo: "exito",
        texto: `La posición ${posicion} fue eliminada de la orden de compra ${editingOcId}.`,
      });
      try {
        await loadCabeceras();
        setSelectedOcId(editingOcId);
        await loadDetalles(editingOcId, true);
      } catch {
        // La posición ya se eliminó; el listado se actualizará en la próxima carga.
      }
    } catch (err) {
      setResultadoEliminar({ tipo: "error", texto: getHttpErrorMessage(err, "No se pudo eliminar la posición.") });
    } finally {
      setEliminandoDetalle(false);
    }
  };

  const validateDraft = () => {
    const gestorEfectivo = draft.gestor || draft.validador || draft.responsable;
    if (!draft.solicitante || !gestorEfectivo || !draft.validador || !draft.responsable) {
      const faltantes = [
        !draft.solicitante ? "solicitante" : "",
        !gestorEfectivo ? "gestor" : "",
        !draft.validador ? "validador" : "",
        !draft.responsable ? "responsable (elija una opción de la lista)" : "",
      ].filter(Boolean);
      setError(`Complete: ${faltantes.join(", ")}.`);
      return false;
    }

    if (!draft.moneda || !draft.comprobante || !draft.formaPago) {
      setError("Complete moneda, comprobante y tipo de pago.");
      return false;
    }

    if (draft.detalles.length === 0) {
      setError("Debe registrar al menos una posiciÃ³n.");
      return false;
    }

    return true;
  };

  const saveDraft = async () => {
    if (!validateDraft()) {
      return;
    }

    const uploadDetalleArchivo = async (file: File | null, currentCode: string) => {
      if (!file) {
        return currentCode.trim();
      }

      const response = await subirArchivoOrdenCompra(file, "1");
      return response.codigo?.trim() ?? "";
    };

    setSaving(true);
    setError("");
    try {
      const detallesConArchivos = await Promise.all(
        draft.detalles.map(async (item) => ({
          ...item,
          imgOc: await uploadDetalleArchivo(item.ocClienteArchivo, item.imgOc),
          imgPresupuesto: await uploadDetalleArchivo(item.presupuestoArchivo, item.imgPresupuesto),
        }))
      );

    const limaNow = getLimaNow();
    const payload: OrdenCompraInsertPayload = {
      idSolicitante: Number(draft.solicitante),
      idResponsable: Number(draft.responsable),
      idWeb: 1,
      fechaOrden: draft.fechaOrden,
      observacion: draft.observacion.trim(),
      usuarioCreacion: userName,
      fechaCreacion: limaNow.fecha,
      horaCreacion: limaNow.hora,
      idMoneda: Number(draft.moneda),
      idComprobante: Number(draft.comprobante),
      idEstado: 1,
      idValidador: Number(draft.validador),
      idGestor: Number(draft.gestor || draft.validador || draft.responsable),
      idFormaPago: Number(draft.formaPago),
      diasPago: Number(resolveBufferedValue(diasPagoInputRef.current, draft.diasPago) || 0),
      peso: draftTotals.peso,
      detalle: detallesConArchivos.map((item) => ({
        fila: item.fila ?? null,
        idCliente: Number(item.filtroOperativo.filtro?.idCliente ?? 0),
        idProyecto: Number(item.filtroOperativo.filtro?.idProyecto ?? 0),
        idSite: String(item.filtroOperativo.filtro?.idSite ?? ""),
        correlativo: Number(item.filtroOperativo.filtro?.correlativo ?? 0),
        tipoTrabajo: String(item.filtroOperativo.tipoTrabajo?.tipoTrabajo ?? item.filtroOperativo.filtro?.tipoTrabajo ?? ""),
        idTarea: Number(item.filtroOperativo.tarea?.correlativo ?? 0),
        ot: String(item.filtroOperativo.ot?.ot ?? item.filtroOperativo.filtro?.ot ?? ""),
        detalle: item.detalle.trim(),
        cantidad: toNumber(item.cantidad),
        precioUnitario: toNumber(item.precioUnitario),
        idComprobante: Number(item.comprobante || draft.comprobante || 0),
        imgOc: item.imgOc,
        imgPresupuesto: item.imgPresupuesto,
        peso: toNumber(item.peso),
      })),
    };

      // No exponer el payload de inserción de OC en consola.
      const response = editingOcId
        ? await actualizarOrdenCompra({ ...payload, idOc: editingOcId })
        : await insertarOrdenCompra(payload);
      setMessage(`Orden de compra ${response.idOc} ${editingOcId ? "actualizada" : "creada"} correctamente.`);
      // Mantiene la confirmación en Registro junto con el formulario y sus
      // catálogos, para permitir revisar o crear otra OC.
      setVistaOc("registro");
      setPanelOpen(true);
      setSaving(false);

      // La OC ya fue confirmada por el servidor. La recarga del listado puede
      // tardar más que la inserción; no debe mantener el formulario bloqueado.
      void (async () => {
        try {
          await loadCabeceras();
          if (response.idOc) {
            setSelectedOcId(response.idOc);
            await loadDetalles(response.idOc, true);
          }
        } catch (refreshError) {
          setError(getHttpErrorMessage(refreshError, "La OC fue guardada, pero no se pudo actualizar el listado."));
        }
      })();
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo registrar la orden de compra."));
    } finally {
      setSaving(false);
    }
  };

  const abrirRechazo = useCallback((idsOc: number[]) => {
    const idsValidos = Array.from(new Set(idsOc.filter((id) => id > 0)));
    if (idsValidos.length === 0) {
      setError("Seleccione al menos una orden de compra para rechazar.");
      setRechazoError("Seleccione al menos una orden de compra para rechazar.");
      return;
    }

    setError("");
    setRechazoError("");
    setIdsOcRechazo(idsValidos);
    setRechazoSoloSinRecibos(false);
    setMostrarConfirmacionRechazo(false);
    setMostrarMotivoRechazo(true);
    setMotivoRechazo("");
  }, []);

  const cancelarRechazo = useCallback(() => {
    setMostrarConfirmacionRechazo(false);
    setMostrarMotivoRechazo(false);
    setMotivoRechazo("");
    setRechazoError("");
    setIdsOcRechazo([]);
    setRechazoSoloSinRecibos(false);
  }, []);

  // Pestaña Relación: solo se puede rechazar una OC sin recibos asociados, o cuyos recibos estén todos rechazados
  // (Planilla.Estado 3). La verificación definitiva (por Estado numérico) la hace el backend con `soloSinRecibos`.
  const solicitarRechazoRelacion = useCallback(async (item: OrdenCompraCabeceraDto) => {
    if (getEstadoVista(item) === "rechazadas") {
      setError(`La OC ${item.idOc} ya está rechazada.`);
      return;
    }

    try {
      setVerificandoRechazoOc(item.idOc);
      setError("");
      setMessage("");
      const recibos = await buscarRecibosAsociadosOrdenCompra({ idOc: item.idOc });
      // El listado trae el estado como texto (Constante ESTADO), no el código: se reconoce "Rechazado".
      const noRechazados = (Array.isArray(recibos) ? recibos : [])
        .filter((recibo) => !(recibo.estado ?? "").toLowerCase().includes("rechaz"));
      const total = noRechazados.length;
      if (total > 0) {
        setError(`No se puede rechazar la OC ${item.idOc}: tiene ${total} recibo${total === 1 ? "" : "s"} asociado${total === 1 ? "" : "s"} sin rechazar.`);
        return;
      }
      abrirRechazo([item.idOc]);
      setRechazoSoloSinRecibos(true);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo verificar los recibos asociados de la orden de compra."));
    } finally {
      setVerificandoRechazoOc(null);
    }
  }, [abrirRechazo]);

  // Relación > Detalle: rechaza (IdEstado = 6, sin eliminar) las posiciones marcadas; siguen visibles con estado
  // "Rechazada". Todo o nada: el backend rechaza el lote completo si alguna tiene recibos asociados no rechazados.
  const posicionesRechazables = detalles.filter(
    (item) => posicionesSeleccionadas.includes(`${item.idOc}-${item.fila}-${item.idCliente}-${item.idProyecto}`)
      && item.fila != null && item.idEstadoDetalle !== 6,
  );
  const cerrarRechazoPosiciones = () => {
    setConfirmarRechazoPosiciones(false);
    setMotivoRechazoPosiciones("");
    setErrorRechazoPosiciones("");
  };
  const rechazarPosicionesSeleccionadas = async () => {
    const idOc = selectedOcId;
    if (!idOc || posicionesRechazables.length === 0) return;
    if (!motivoRechazoPosiciones.trim()) {
      setErrorRechazoPosiciones("Debe ingresar el motivo del rechazo.");
      return;
    }

    setRechazandoPosiciones(true);
    setErrorRechazoPosiciones("");
    try {
      const filas = posicionesRechazables.map((item) => item.fila as number);
      const resultado = await rechazarDetalleOrdenCompra(idOc, filas, motivoRechazoPosiciones.trim());
      cerrarRechazoPosiciones();
      setError("");
      setMessage(
        `Posición(es) rechazada(s) en la OC ${idOc}: ${filas.sort((a, b) => a - b).join(", ")}.${resultado?.ocRechazada ? " La OC quedó rechazada por no tener posiciones vigentes." : ""}`,
      );
      setPosicionesSeleccionadas([]);
      try {
        await loadDetalles(idOc, true);
        await loadCabeceras();
      } catch {
        // Las posiciones ya se rechazaron; el listado se actualizará en la próxima carga.
      }
    } catch (err) {
      setErrorRechazoPosiciones(getHttpErrorMessage(err, "No se pudo rechazar las posiciones."));
    } finally {
      setRechazandoPosiciones(false);
    }
  };

  const abrirPopupMotivoRechazo = useCallback(() => {
    setMostrarConfirmacionRechazo(false);
    setMostrarMotivoRechazo(true);
    setMotivoRechazo("");
    setRechazoError("");
  }, []);

  const rechazarOrdenesCompra = useCallback(async () => {
    if (idsOcRechazo.length === 0) {
      setRechazoError("Seleccione al menos una orden de compra para rechazar.");
      return;
    }

    if (!motivoRechazo.trim()) {
      setRechazoError("Debe ingresar el motivo del rechazo.");
      return;
    }

    try {
      setRechazando(true);
      setRechazoError("");
      setError("");
      setMessage("");

      const params = {
        idsOc: idsOcRechazo,
        observacion: motivoRechazo.trim(),
        idAprobador: userId > 0 ? userId : undefined,
        ...(rechazoSoloSinRecibos ? { soloSinRecibos: true } : {}),
      };
      // No exponer parámetros de rechazo masivo en consola.
      await rechazarOrdenCompraMasivo(params);

      const totalRechazadas = idsOcRechazo.length;
      cancelarRechazo();
      setSelectedOcId(null);
      setSelectedOcIds((prev) => prev.filter((idOc) => !idsOcRechazo.includes(idOc)));
      setDetalles([]);
      setMessage(
        totalRechazadas === 1
          ? "Orden de compra rechazada correctamente."
          : `${totalRechazadas} ordenes de compra rechazadas correctamente.`
      );
      await loadCabeceras();
    } catch (err) {
      setRechazoError(getHttpErrorMessage(err, "No se pudo rechazar la orden de compra."));
    } finally {
      setRechazando(false);
    }
  }, [cancelarRechazo, idsOcRechazo, motivoRechazo, rechazoSoloSinRecibos, userId]);

  const aprobarOrdenSeleccionada = useCallback(async () => {
    const idsAprobar = seleccionadasEnBandeja.length > 0
      ? seleccionadasEnBandeja
      : selectedCabecera?.idOc
        ? [selectedCabecera.idOc]
        : [];

    if (idsAprobar.length === 0) {
      setError("Seleccione al menos una orden de compra para aprobar.");
      return;
    }

    try {
      setAprobando(true);
      setError("");
      setMessage("");
      const respuestaAprobacion = await aprobarOrdenCompra({
        idsOc: idsAprobar,
        nivel: nivelAprobacion,
        idAprobador: userId > 0 ? userId : undefined,
        observacion: `Aprobacion desde OC v1 - nivel ${nivelAprobacion}`,
      });
      setSelectedOcIds((prev) => prev.filter((idOc) => !idsAprobar.includes(idOc)));
      // Usuarios con permiso_oc: el backend aprueba los tres niveles de una vez (responde nivel 3 aunque se presionó otro).
      const aprobacionDirecta = nivelAprobacion !== 3
        && (respuestaAprobacion.aprobaciones ?? []).length > 0
        && (respuestaAprobacion.aprobaciones ?? []).every((item) => item.nivel === 3);
      const nivelAprobado = aprobacionDirecta ? 3 : nivelAprobacion;
      const mensajeAprobacion =
        idsAprobar.length === 1
          ? `Orden de compra ${idsAprobar[0]} aprobada en nivel ${nivelAprobado}${aprobacionDirecta ? " (aprobación directa)" : ""}.`
          : `${idsAprobar.length} ordenes de compra aprobadas en nivel ${nivelAprobado}${aprobacionDirecta ? " (aprobación directa)" : ""}.`;
      const correosNivelFinal = respuestaAprobacion.correos ?? [];
      const correosNoEnviados = correosNivelFinal.filter((correo) => !correo.enviado);
      const mensajeCorreo = correosNivelFinal.length === 0
        ? (nivelAprobado === 3 ? " El correo de aprobación final se envía en segundo plano." : "")
        : correosNoEnviados.length === 0
          ? ` Correo enviado a ${correosNivelFinal.reduce((total, correo) => total + correo.destinatarios, 0)} destinatario(s).`
          : ` ${correosNoEnviados.map((correo) => correo.mensaje).join(" ")}`;
      setMessage(`${mensajeAprobacion}${mensajeCorreo}`);
      await loadCabeceras();
      if (selectedCabecera?.idOc) {
        await loadDetalles(selectedCabecera.idOc, true);
      }
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo aprobar la orden de compra."));
    } finally {
      setAprobando(false);
    }
  }, [nivelAprobacion, seleccionadasEnBandeja, selectedCabecera?.idOc, userId]);

  // Nivel con el que el backend valida la asociación (1 = cualquier recibo; 2 y 3 = solo recibos pagados).
  // En la Bandeja es el nivel que se está revisando; en Relación se usa la misma regla según el avance de la OC
  // elegida (OC en 1ra validación acepta cualquier recibo; en 2da/3ra o aprobada, solo pagados).
  const nivelAsociacion = vistaOc === "reporte" && selectedCabecera
    ? Math.min(Math.max(getNivelPendiente(selectedCabecera), 1), 3)
    : nivelAprobacion;

  const asociarRecibosSeleccionados = useCallback(async () => {
    if (!selectedOcId) {
      setError("Seleccione una orden de compra para asociar recibos.");
      return;
    }

    if (recibosSeleccionados.length === 0) {
      setError("Seleccione al menos un recibo sin asociar.");
      return;
    }

    setAsociandoRecibos(true);
    setError("");
    setMessage("");
    try {
      const result = await asociarRecibosOrdenCompra({
        idOc: selectedOcId,
        fila: detalleSeleccionado?.fila ?? null,
        nivel: nivelAsociacion,
        correlativos: recibosSeleccionados,
      });
      await loadRecibosOc(selectedOcId, detalleSeleccionado?.fila ?? null);
      setMessage(`${result.asociados} recibo(s) asociado(s) correctamente.`);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo asociar los recibos seleccionados."));
    } finally {
      setAsociandoRecibos(false);
    }
  }, [detalleSeleccionado?.fila, loadRecibosOc, nivelAsociacion, recibosSeleccionados, selectedOcId]);

  // Relación > Recibos asociados: Planilla.IdOc y Fila pasan a NULL para los correlativos marcados.
  const desasociarRecibosSeleccionados = async () => {
    setConfirmarDesasociar(false);
    if (!selectedOcId || recibosADesasociar.length === 0) return;

    setDesasociandoRecibos(true);
    setError("");
    setMessage("");
    try {
      const result = await desasociarRecibosOrdenCompra({ idOc: selectedOcId, correlativos: recibosADesasociar });
      setRecibosADesasociar([]);
      setMessage(`${result.desasociados} recibo(s) desasociado(s) correctamente.`);
      await loadRecibosOc(selectedOcId, detalleSeleccionado?.fila ?? null);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo desasociar los recibos seleccionados."));
    } finally {
      setDesasociandoRecibos(false);
    }
  };

  const normalizarTexto = (value: string | null | undefined) => value?.trim() ?? "";
  const solicitanteBandeja = (item: OrdenCompraCabeceraDto) =>
    item.solicitanteCabecera?.trim() || item.solicitante?.trim() || "Sin solicitante";

  const bandejaColumns: GridColumn<OrdenCompraCabeceraDto>[] = [
    {
      dataField: "verDetalle",
      caption: "Detalle",
      width: 90,
      alignment: "center",
      allowHeaderFilter: false,
      calculateCellValue: () => null,
      cellRender: (_value, item) => {
        const abierto = mostrarDetalleBandeja && selectedOcId === item.idOc;
        return (
          <button
            type="button"
            style={abierto ? styles.linkButton : styles.primaryButton}
            title={abierto ? "Ocultar el detalle de esta OC" : "Ver las posiciones de esta OC"}
            onClick={(event) => {
              event.stopPropagation();
              if (abierto) {
                setMostrarDetalleBandeja(false);
                return;
              }
              setSelectedOcId(item.idOc);
              setMostrarDetalleBandeja(true);
              void loadDetalles(item.idOc);
            }}
          >
            {abierto ? "Ocultar" : "Ver detalle"}
          </button>
        );
      },
    },
    {
      dataField: "idOc",
      caption: "OC",
      dataType: "number",
      width: 100,
      alignment: "left",
      sortOrder: "asc",
      cellRender: (_value, item) => <span style={styles.approvalOc}>OC-{item.idOc}</span>,
    },
    { dataField: "fecha", caption: "Fecha", dataType: "date", width: 100, calculateCellValue: (item) => item.fecha ?? null },
    { dataField: "solicitanteBandeja", caption: "Solicitante", width: 190, calculateCellValue: solicitanteBandeja },
    { dataField: "responsable", caption: "Responsable", width: 190, calculateCellValue: (item) => normalizarTexto(item.responsable) || "-" },
    {
      dataField: "solicitanteResponsableBandeja",
      caption: "Solicitante / Responsable",
      width: 330,
      calculateCellValue: (item) => [
        solicitanteBandeja(item),
        normalizarTexto(item.responsable) || "-",
      ].join(" - "),
    },
    {
      dataField: "otsResumen",
      caption: "Cliente / Proyecto / Site / Tipo trabajo / Tarea",
      width: 330,
      calculateCellValue: (item) => resumenOtsCabecera(item),
      cellRender: (_value, item) => {
        const ots = item.ots ?? [];
        const texto = resumenOtsCabecera(item);
        return (
          <button
            type="button"
            title={ots.length > 0 ? `${ots.length} combinación(es). Clic para ver todo.` : "Sin posiciones"}
            disabled={ots.length === 0}
            style={{ all: "unset", cursor: ots.length > 0 ? "pointer" : "default", display: "block", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#1D4ED8" }}
            onClick={(event) => {
              event.stopPropagation();
              setOtsModal({ idOc: item.idOc, rows: ots.map((ot, index) => ({ ...ot, key: String(index) })) });
            }}
          >
            {texto}{ots.length > 1 ? ` (+${ots.length - 1})` : ""}
          </button>
        );
      },
    },
    {
      dataField: "detalleTextoBandeja",
      caption: "Detalle",
      width: 260,
      visible: false,
      calculateCellValue: (item) => (item.detallePosiciones ?? []).map((p) => p.detalle).filter(Boolean).join(" | "),
      cellRender: (_value, item) => {
        const posiciones = (item.detallePosiciones ?? []).filter((p) => p.detalle);
        if (posiciones.length === 0) return "-";
        const completo = posiciones.map((p) => (posiciones.length > 1 ? `Posición ${p.fila}: ${p.detalle}` : p.detalle)).join("\n\n");
        return (
          <button
            type="button"
            style={styles.truncatedCellButton}
            title="Clic para ver el detalle completo"
            onClick={(event) => {
              event.stopPropagation();
              setDetalleCompleto(completo);
            }}
          >
            {posiciones.map((p) => p.detalle).join(" | ")}
          </button>
        );
      },
    },
    {
      dataField: "detalleOcBandeja",
      caption: "Detalle OC",
      width: 320,
      calculateCellValue: (item) => resumenDetalleOcBandeja(item),
      cellRender: (_value, item) => {
        const texto = resumenDetalleOcBandeja(item);
        if (!texto) return "-";
        return (
          <button
            type="button"
            style={styles.truncatedCellButton}
            title="Clic para ver el detalle completo de la OC"
            onClick={(event) => {
              event.stopPropagation();
              void abrirDetalleOcModal(item.idOc);
            }}
          >
            {texto}
          </button>
        );
      },
    },
    { dataField: "comprobante", caption: "Comprobante", width: 150, calculateCellValue: (item) => normalizarTexto(item.comprobante) || "-" },
    {
      dataField: "subtotal",
      caption: "Subtotal",
      dataType: "number",
      width: 110,
      calculateCellValue: (item) => toNumber(item.subtotal),
      cellRender: (_value, item) => <span style={styles.approvalAmount}>{formatMoney(item.subtotal)}</span>,
    },
    { dataField: "moneda", caption: "Moneda", width: 90, calculateCellValue: (item) => normalizarTexto(item.moneda) || "-" },
    // Columnas opcionales (selector de columnas).
    { dataField: "validadorBandeja", caption: "Validador", width: 180, visible: false, calculateCellValue: (item) => getValidadorAgrupacion(item) },
    { dataField: "nombreCliente", caption: "Cliente", width: 170, visible: false, calculateCellValue: (item) => valoresDistintosOts(item, "cliente", item.nombreCliente) },
    { dataField: "nombreProyecto", caption: "Proyecto", width: 170, visible: false, calculateCellValue: (item) => valoresDistintosOts(item, "proyecto", item.nombreProyecto) },
    { dataField: "nombreSite", caption: "Site", width: 170, visible: false, calculateCellValue: (item) => valoresDistintosOts(item, "site", item.nombreSite) },
    { dataField: "igv", caption: "IGV", dataType: "number", width: 100, visible: false, calculateCellValue: (item) => toNumber(item.igv), cellRender: (_value, item) => formatMoney(item.igv) },
    { dataField: "total", caption: "Total", dataType: "number", width: 110, visible: false, calculateCellValue: (item) => toNumber(item.total), cellRender: (_value, item) => formatMoney(item.total) },
    // Agrupaciones de la bandeja (las elige el selector "Agrupar por").
    {
      dataField: "grpSolicitante",
      caption: "Solicitante",
      visible: false,
      allowFiltering: false,
      allowHeaderFilter: false,
      allowSearch: false,
      calculateCellValue: solicitanteBandeja,
    },
    {
      dataField: "grpSolicitanteResponsable",
      caption: "Solicitante - responsable",
      visible: false,
      allowFiltering: false,
      allowHeaderFilter: false,
      allowSearch: false,
      calculateCellValue: (item) => `${solicitanteBandeja(item)} - ${getValidadorAgrupacion(item)}`,
    },
    {
      dataField: "grpResponsable",
      caption: "Responsable",
      visible: false,
      allowFiltering: false,
      allowHeaderFilter: false,
      allowSearch: false,
      calculateCellValue: (item) => getValidadorAgrupacion(item),
    },
  ];
  // Pestaña Relación: mismas columnas de la bandeja más el estado de la OC.
  const relacionColumns: GridColumn<OrdenCompraCabeceraDto>[] = [
    ...bandejaColumns.filter((column) => !String(column.dataField).startsWith("grp")),
    { dataField: "estadoRelacion", caption: "Estado OC", width: 150, calculateCellValue: (item) => normalizarTexto(item.estado) || "-" },
    {
      dataField: "accionesRelacion",
      caption: "Acciones",
      width: 120,
      alignment: "center",
      allowFiltering: false,
      allowHeaderFilter: false,
      allowSearch: false,
      allowSorting: false,
      allowGrouping: false,
      calculateCellValue: () => "",
      cellRender: (_value, item) => (
        <span style={{ display: "inline-flex", gap: 6 }}>
          <button
            type="button"
            style={styles.smallSecondaryButton}
            disabled={getEstadoVista(item) === "rechazadas" || loadingOcForEdit || rechazando || verificandoRechazoOc !== null}
            title="Modificar la orden de compra"
            aria-label={`Modificar OC ${item.idOc}`}
            onClick={(event) => {
              event.stopPropagation();
              void abrirEdicionOc(item.idOc);
            }}
          >
            {loadingOcForEdit ? "…" : <SquarePen size={14} aria-hidden="true" style={{ display: "block" }} />}
          </button>
          <button
            type="button"
            style={styles.smallDangerButton}
            disabled={getEstadoVista(item) === "rechazadas" || rechazando || verificandoRechazoOc !== null}
            title="Rechazar la OC (solo si no tiene recibos asociados)"
            aria-label={`Rechazar OC ${item.idOc}`}
            onClick={(event) => {
              event.stopPropagation();
              void solicitarRechazoRelacion(item);
            }}
          >
            {verificandoRechazoOc === item.idOc ? "…" : "🗑"}
          </button>
        </span>
      ),
    },
  ];
  const groupFieldsBandeja = agrupacionAprobacion === "responsable"
    ? ["grpResponsable"]
    : agrupacionAprobacion === "solicitante"
      ? ["grpSolicitante"]
      : agrupacionAprobacion === "solicitante-responsable"
      ? ["grpSolicitanteResponsable"]
      : [];

  // Al cambiar de OC o salir de Relación se limpia la selección de posiciones.
  useEffect(() => {
    setPosicionesSeleccionadas([]);
  }, [selectedOcId, enRelacion]);

  // Los recibos marcados para desasociar pertenecen a la OC/posición mostrada: se limpian al cambiarla.
  useEffect(() => {
    setRecibosADesasociar([]);
  }, [selectedOcId, detalleSeleccionado?.fila, enRelacion]);

  const detalleKey = (item: OrdenCompraDetalleDto) => `${item.idOc}-${item.fila}-${item.idCliente}-${item.idProyecto}`;
  const detalleGridColumns: GridColumn<OrdenCompraDetalleDto>[] = [
    { dataField: "fila", caption: "Fila", dataType: "number", width: 70, alignment: "left", calculateCellValue: (item) => item.fila ?? null },
    {
      dataField: "estadoPosicion",
      caption: "Estado pos.",
      width: 110,
      calculateCellValue: (item) => (item.idEstadoDetalle === 6 ? "Rechazada" : ""),
      cellRender: (_value, item) => item.idEstadoDetalle === 6
        ? <span style={{ color: "#B91C1C", background: "#FEE2E2", borderRadius: 999, padding: "1px 8px", fontWeight: 600, fontSize: 12 }}>Rechazada</span>
        : null,
    },
    { dataField: "nombreCliente", caption: "Cliente", width: 180, calculateCellValue: (item) => item.nombreCliente ?? "" },
    { dataField: "nombreProyecto", caption: "Proyecto", width: 180, calculateCellValue: (item) => item.nombreProyecto ?? "" },
    { dataField: "idSite", caption: "Id Site", width: 100, calculateCellValue: (item) => item.idSite ?? "" },
    { dataField: "nombreSite", caption: "Site", width: 180, calculateCellValue: (item) => item.nombreSite ?? "" },
    { dataField: "tipoTrabajo", caption: "Tipo trabajo", width: 140, calculateCellValue: (item) => item.tipoTrabajo ?? "" },
    { dataField: "ot", caption: "OT", width: 110, calculateCellValue: (item) => item.ot ?? "" },
    { dataField: "tarea", caption: "Tarea", width: 140, calculateCellValue: (item) => item.tarea ?? "" },
    {
      dataField: "detalle",
      caption: "Detalle",
      width: 260,
      calculateCellValue: (item) => item.detalle ?? "",
      cellRender: (_value, item) => (
        <button
          type="button"
          style={styles.truncatedCellButton}
          title={item.detalle ?? ""}
          onClick={(event) => {
            event.stopPropagation();
            setDetalleCompleto(item.detalle ?? "");
          }}
        >
          {item.detalle ?? ""}
        </button>
      ),
    },
    { dataField: "cantidad", caption: "Cantidad", dataType: "number", width: 90, calculateCellValue: (item) => toNumber(item.cantidad), cellRender: (_value, item) => formatMoney(item.cantidad) },
    { dataField: "precioUnitario", caption: "Precio unit.", dataType: "number", width: 100, calculateCellValue: (item) => toNumber(item.precioUnitario), cellRender: (_value, item) => formatPrecioUnitario(toNumber(item.precioUnitario)) },
    { dataField: "subtotalD", caption: "Subtotal", dataType: "number", width: 100, calculateCellValue: (item) => toNumber(item.subtotalD), cellRender: (_value, item) => formatMoney(item.subtotalD) },
    { dataField: "igvD", caption: "IGV", dataType: "number", width: 90, calculateCellValue: (item) => toNumber(item.igvD), cellRender: (_value, item) => formatMoney(item.igvD) },
    { dataField: "totalD", caption: "Total", dataType: "number", width: 100, calculateCellValue: (item) => toNumber(item.totalD), cellRender: (_value, item) => formatMoney(item.totalD) },
    {
      dataField: "adjuntos",
      caption: "Adjuntos",
      width: 150,
      allowSorting: false,
      allowFiltering: false,
      allowHeaderFilter: false,
      allowSearch: false,
      calculateCellValue: () => "",
      cellRender: (_value, item) => (
        <span onClick={(event) => event.stopPropagation()}>
          <ArchivoButton codigo={item.imgOc} label="Ver OC cliente" />
          <ArchivoButton codigo={item.imgPresupuesto} label="Ver presupuesto" />
        </span>
      ),
    },
  ];

  const montoOcGridColumns: GridColumn<OrdenCompraMontoOcDto & { __key: string }>[] = [
    { dataField: "idOc", caption: "IdOC", dataType: "number", width: 80, alignment: "left", calculateCellValue: (item) => item.idOc ?? null },
    { dataField: "fechaOc", caption: "Fecha OC", dataType: "date", width: 105, calculateCellValue: (item) => item.fechaOc ?? null },
    { dataField: "idSite", caption: "IdSite", width: 90, calculateCellValue: (item) => item.idSite || "-" },
    { dataField: "tipoTrabajo", caption: "Tipo Trabajo", width: 130, calculateCellValue: (item) => item.tipoTrabajo || "-" },
    { dataField: "montoOc", caption: "Monto Cliente", dataType: "number", width: 120, calculateCellValue: (item) => toNumber(item.montoOc), cellRender: (_value, item) => formatMoney(item.montoOc) },
    { dataField: "nombreSite", caption: "Site", width: 150, calculateCellValue: (item) => item.nombreSite || "-" },
    { dataField: "pagadoFic", caption: "Pagado Fic", dataType: "number", width: 110, calculateCellValue: (item) => toNumber(item.pagadoFic), cellRender: (_value, item) => formatMoney(item.pagadoFic) },
    { dataField: "avanceFic", caption: "Avance Fic", dataType: "number", width: 100, calculateCellValue: (item) => toNumber(item.avanceFic), cellRender: (_value, item) => formatPercent(item.avanceFic) },
    {
      dataField: "detalle",
      caption: "Detalle",
      width: 320,
      calculateCellValue: (item) => item.detalle || "-",
      cellRender: (_value, item) => (
        <button
          type="button"
          style={styles.truncatedCellButton}
          title={item.detalle || ""}
          onClick={(event) => {
            event.stopPropagation();
            setDetalleCompleto(item.detalle || "");
          }}
        >
          {item.detalle || "-"}
        </button>
      ),
    },
    { dataField: "estado", caption: "Estado", width: 120, calculateCellValue: (item) => item.estado || "-" },
    { dataField: "fila", caption: "Fila", dataType: "number", width: 70, calculateCellValue: (item) => item.fila ?? null },
    { dataField: "solicitante", caption: "Solicitante", width: 180, calculateCellValue: (item) => item.solicitante || "-" },
  ];

  const leerOcGastos = (row: Record<string, unknown>, column: string): string => {
    const aliases: Record<string, string[]> = {
      EstadoOc: ["EstadoOc", "Estado", "IdEstadoOc"],
      EstadoOcSemaforo: ["EstadoOcSemaforo", "EstadoOc", "IdEstadoOc"],
      FechaOc: ["FechaOc", "FechaCreacion", "FechaOrden"],
      PrimeraValidacion: ["PrimeraValidacion", "IdAprobador1"],
      SegundaValidacion: ["SegundaValidacion", "IdAprobador2"],
      TerceraValidacion: ["TerceraValidacion", "IdAprobador3"],
      CorrelativoPlanilla: ["CorrelativoPlanilla"],
      MonedaOc: ["MonedaOc", "MonedaPlanilla", "Moneda"],
      EstadoPlanilla: ["EstadoPlanilla", "ValidacionResponsable", "EstadoRelacion"],
    };
    const names = aliases[column] || [column];
    if (column.toLowerCase() === "montodetalleoc") {
      const precio = Number(row[Object.keys(row).find((key) => key.toLowerCase() === "preciounioc") ?? ""] ?? 0);
      const cantidad = Number(row[Object.keys(row).find((key) => key.toLowerCase() === "cantoc") ?? ""] ?? 0);
      return precio && cantidad ? (precio * cantidad).toFixed(2) : "—";
    }
    if (column === "AvanceOc") {
      const getMonto = (nombre: string) => {
        const key = Object.keys(row).find((item) => item.toLowerCase() === nombre.toLowerCase());
        return key ? toNumber(row[key] as string | number | null | undefined) : 0;
      };
      const subtotalOc = getMonto("SubtotalOc");
      return subtotalOc > 0 ? String(getMonto("SubtotalPlanilla") / subtotalOc) : "0";
    }
    const found = names
      .map((name) => Object.keys(row).find((key) => key.toLowerCase() === name.toLowerCase()))
      .find((key): key is string => Boolean(key));
    const rawValue = found ? row[found] : null;
    if (column === "EstadoOc") return formatEstadoOcGrid(rawValue);
    if (["PrimeraValidacion", "SegundaValidacion", "TerceraValidacion"].includes(column)) {
      const text = String(rawValue ?? "").trim();
      const registrado = /^registrado/i.test(text) || Number(rawValue) > 0;
      if (!registrado) return "Pendiente";
      const validadorPorNivel: Record<string, string> = {
        PrimeraValidacion: "validadoraprobador1oc",
        SegundaValidacion: "validadoraprobador2oc",
        TerceraValidacion: "validadoraprobador3oc",
      };
      const validadorKey = Object.keys(row).find((key) => key.toLowerCase() === validadorPorNivel[column]);
      const validador = String(validadorKey ? row[validadorKey] ?? "" : "").trim();
      return validador ? `Registrado (${validador})` : (text && !/^\d+$/.test(text) ? text : formatValidadorNivel(Number(rawValue) || null));
    }
    return String(rawValue ?? "—");
  };

  const ocGastosGridRows = useMemo<OcGastosGridRow[]>(
    () => reportePlanillaRows.map((row, index) => ({ ...row, __key: String(index) })),
    [reportePlanillaRows]
  );
  const filaOcGastosRechazada = (row: OcGastosGridRow) =>
    esEstadoOcRechazado(leerOcGastos(row, "EstadoOc")) || esEstadoOcRechazado(leerOcGastos(row, "IdEstadoOc"));
  const claveSaldoOcGastos = (row: OcGastosGridRow) =>
    [leerOcGastos(row, "IdOc"), leerOcGastos(row, "CorrelativoPlanilla"), leerOcGastos(row, "IdSite"), row.__key].join("|");
  const limpiarAlertaSaldo = (clave: string, campo: "subtotal" | "avance") =>
    setOcGastosSaldoAlerts((actual) => {
      const siguiente = { ...actual };
      delete siguiente[`${clave}:${campo}`];
      return siguiente;
    });
  const saldosOcGastos = (row: OcGastosGridRow) => {
    const subtotalOcFila = Math.max(0, toNumber(leerOcGastos(row, "SubtotalOc")));
    const saldoSubtotalFila = Math.max(0, subtotalOcFila - Math.max(0, toNumber(leerOcGastos(row, "SubtotalPlanilla"))));
    const avanceOcFila = Math.min(1, Math.max(0, toNumber(leerOcGastos(row, "AvanceOc"))));
    const saldoAvanceOcFila = subtotalOcFila > 0 ? Math.max(0, (1 - avanceOcFila) * 100) : 0;
    return { subtotalOcFila, saldoSubtotalFila, saldoAvanceOcFila };
  };

  // Valores que el grid muestra y que no vienen tal cual en la consulta (para "Exportar Excel (todo)").
  const valorExportOcGastos = (row: Record<string, unknown>, columna: string): string | number | undefined => {
    const fila = row as OcGastosGridRow;
    if (columna === "SubtotalOc" || columna === "SubtotalPlanilla") {
      return toNumber(String(leerOcGastos(fila, columna) ?? "").replace(/,/g, ""));
    }
    if (columna === "AvanceOc") {
      return Math.round(toNumber(leerOcGastos(fila, "AvanceOc")) * 10000) / 100;
    }
    if (columna === "DiferenciaSubtotal" || columna === "DiferenciaAvanceOc") {
      const campo = columna === "DiferenciaSubtotal" ? "subtotal" : "avance";
      const { saldoSubtotalFila, saldoAvanceOcFila } = saldosOcGastos(fila);
      const editado = ocGastosSaldosEditables[claveSaldoOcGastos(fila)]?.[campo];
      const numero = editado !== undefined && editado !== "" ? Number(editado) : campo === "subtotal" ? saldoSubtotalFila : saldoAvanceOcFila;
      return Number.isFinite(numero) ? numero : "";
    }
    // Columnas con alias (estado, fecha, validaciones, moneda): mismo valor que muestra el grid.
    if (["EstadoOc", "EstadoOcSemaforo", "FechaOc", "MonedaOc", "EstadoPlanilla", "PrimeraValidacion", "SegundaValidacion", "TerceraValidacion"].includes(columna)) {
      const texto = leerOcGastos(fila, columna);
      return texto === "—" ? "" : texto;
    }
    return undefined;
  };

  const renderSaldoOcGastos = (row: OcGastosGridRow, campo: "subtotal" | "avance") => {
    const clave = claveSaldoOcGastos(row);
    const { subtotalOcFila, saldoSubtotalFila, saldoAvanceOcFila } = saldosOcGastos(row);
    const limite = campo === "subtotal" ? saldoSubtotalFila : saldoAvanceOcFila;
    const valorActual = ocGastosSaldosEditables[clave]?.[campo] ?? limite.toFixed(campo === "subtotal" ? 4 : 2);
    const alerta = ocGastosSaldoAlerts[`${clave}:${campo}`];
    // OC rechazada: los saldos no se pueden editar (el botón Pago nuevo también queda inactivo).
    const ocRechazada = filaOcGastosRechazada(row);

    const registrarEdicion = (valor: string) => {
      const numero = Number(valor);
      if (valor === "" || (Number.isFinite(numero) && numero >= 0 && numero <= limite)) limpiarAlertaSaldo(clave, campo);
      setOcGastosSaldosEditables((actual) => ({ ...actual, [clave]: { ...actual[clave], [campo]: valor } }));
    };
    const confirmar = (valor: string) => {
      if (valor !== "" && (!Number.isFinite(Number(valor)) || Number(valor) < 0)) return;
      if (valor === "") {
        limpiarAlertaSaldo(clave, campo);
        setOcGastosSaldosEditables((actual) => ({ ...actual, [clave]: { ...actual[clave], [campo]: "" } }));
        return;
      }
      const numero = Number(valor);
      if (numero > limite) {
        const mensaje = campo === "subtotal"
          ? `No se puede registrar ${formatMonto4(numero)}. El saldo subtotal disponible es ${formatMonto4(saldoSubtotalFila)}.`
          : `No se puede registrar ${numero.toFixed(2)}%. El saldo de avance disponible es ${saldoAvanceOcFila.toFixed(2)}%.`;
        setOcGastosSaldoAlerts((actual) => ({ ...actual, [`${clave}:${campo}`]: mensaje }));
      } else {
        limpiarAlertaSaldo(clave, campo);
      }
      const saldoSubtotal = campo === "subtotal"
        ? Math.min(numero, saldoSubtotalFila)
        : Math.min((numero * subtotalOcFila) / 100, saldoSubtotalFila);
      const saldoAvance = subtotalOcFila > 0 ? Math.min((saldoSubtotal * 100) / subtotalOcFila, saldoAvanceOcFila) : 0;
      setOcGastosSaldosEditables((actual) => ({
        ...actual,
        [clave]: { ...actual[clave], subtotal: saldoSubtotal.toFixed(4), avance: saldoAvance.toFixed(2) },
      }));
    };

    return (
      <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 116 }}>
        <input
          type="number"
          min="0"
          max={limite}
          step={campo === "subtotal" ? "0.0001" : "0.01"}
          value={valorActual}
          disabled={ocRechazada}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => registrarEdicion(event.target.value)}
          onBlur={(event) => confirmar(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          title={ocRechazada
            ? "Orden de compra rechazada: no se puede editar."
            : campo === "subtotal" ? `Máximo disponible: ${formatMonto4(saldoSubtotalFila)}` : `Máximo disponible: ${saldoAvanceOcFila.toFixed(2)}%`}
          style={{
            width: "100%",
            minWidth: 96,
            height: 30,
            border: "1px solid #CBD5E1",
            borderRadius: 6,
            padding: "0 6px",
            boxSizing: "border-box",
            fontSize: 12,
            ...(ocRechazada ? { background: "#F1F5F9", color: "#94A3B8", cursor: "not-allowed" } : {}),
          }}
        />
        {alerta ? <span role="alert" title={alerta} onClick={(event) => event.stopPropagation()} style={{ color: "#D97706", fontSize: 16, lineHeight: 1, cursor: "help" }}>⚠</span> : null}
      </div>
    );
  };

  const renderPagoNuevoOcGastos = (row: OcGastosGridRow) => {
    const clave = claveSaldoOcGastos(row);
    const enProceso = Boolean(pagosNuevosEnProceso[clave]);
    const { saldoSubtotalFila, saldoAvanceOcFila } = saldosOcGastos(row);
    const saldoSubtotalValue = ocGastosSaldosEditables[clave]?.subtotal ?? saldoSubtotalFila.toFixed(4);
    const saldoAvanceValue = ocGastosSaldosEditables[clave]?.avance ?? saldoAvanceOcFila.toFixed(2);
    const saldosDisponibles = Number(saldoSubtotalValue) > 0 && Number(saldoAvanceValue) > 0;
    // OC rechazada (columna Estado OC): no se genera un pago nuevo.
    const ocRechazada = filaOcGastosRechazada(row);
    const disponible = saldosDisponibles && !enProceso && !ocRechazada;
    return (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          if (ocRechazada) return;
          const original = reportePlanillaRows[Number(row.__key)];
          if (!original) return;
          setPagoNuevoPendiente({ row: original, saldoEditableKey: clave, montoTexto: saldoSubtotalValue, saldoAvanceTexto: saldoAvanceValue });
        }}
        disabled={!disponible}
        title={ocRechazada
          ? "Pago nuevo no disponible: la orden de compra está rechazada."
          : !saldosDisponibles
          ? "Pago nuevo requiere saldo subtotal y saldo avance OC mayores que cero."
          : enProceso
            ? "Proceso en ejecución..."
            : `Registrar ${formatMonto4(Number(saldoSubtotalValue) || 0)} como nuevo pago.`}
        aria-label={`Pago nuevo para OC ${leerOcGastos(row, "IdOc")}`}
        style={{
          border: "1px solid #0F766E",
          background: disponible ? "#ECFDF5" : "#F1F5F9",
          color: disponible ? "#0F766E" : "#94A3B8",
          borderRadius: 6,
          padding: "6px 8px",
          fontSize: 11,
          fontWeight: 700,
          cursor: disponible ? "pointer" : "not-allowed",
          whiteSpace: "nowrap",
          opacity: disponible ? 1 : 0.8,
        }}
      >
        {enProceso ? "Registrando..." : "Pago nuevo"}
      </button>
    );
  };

  // Datos de pago de una fila (monto = saldo subtotal vigente/editado). Devuelve el motivo si no se puede pagar.
  const armarPagoDesdeFila = (row: OcGastosGridRow) => {
    const original = reportePlanillaRows[Number(row.__key)] as Record<string, unknown> | undefined;
    const idOc = leerOcGastos(row, "IdOc");
    if (!original) return { idOc, error: "no se encontró la fila" };
    if (filaOcGastosRechazada(row)) return { idOc, error: "OC rechazada" };

    const clave = claveSaldoOcGastos(row);
    const { saldoSubtotalFila, saldoAvanceOcFila } = saldosOcGastos(row);
    const monto = Number(ocGastosSaldosEditables[clave]?.subtotal ?? saldoSubtotalFila.toFixed(4));
    const saldoAvance = Number(ocGastosSaldosEditables[clave]?.avance ?? saldoAvanceOcFila.toFixed(2));
    if (!Number.isFinite(monto) || monto <= 0 || !Number.isFinite(saldoAvance) || saldoAvance <= 0) {
      return { idOc, error: "saldo subtotal o saldo avance en cero" };
    }

    const filaRaw = getReporteRowValue(original, "Fila");
    const fila = filaRaw === null || filaRaw === undefined || String(filaRaw).trim() === "" ? Number.NaN : Number(filaRaw);
    const idTarea = Number(getReporteRowValue(original, "IdTarea"));
    const idComprobante = Number(getReporteRowValue(original, "IdComprobante"));
    const cuenta = String(getReporteRowValue(original, "Cuenta") ?? "").trim();
    const cuentaInter = String(getReporteRowValue(original, "CuentaInter") ?? "").trim();
    const nombreCta = String(getReporteRowValue(original, "NombreCta") ?? "").trim();
    const idOcNum = Number(getReporteRowValue(original, "IdOc"));
    if (
      !Number.isInteger(idOcNum) || idOcNum <= 0 || !Number.isInteger(fila) || fila < 0 ||
      !Number.isInteger(idTarea) || idTarea <= 0 || !Number.isInteger(idComprobante) || idComprobante <= 0 ||
      (!cuenta && !cuentaInter) || !nombreCta
    ) {
      return { idOc, error: "faltan datos de la fila (fila, tarea, comprobante o cuenta)" };
    }
    return { idOc, clave, params: { idOc: idOcNum, fila, idTarea, idComprobante, monto, cuenta, cuentaInter, nombreCta } };
  };

  const filaOcGastosPagable = (row: OcGastosGridRow) => {
    const { saldoSubtotalFila, saldoAvanceOcFila } = saldosOcGastos(row);
    return !filaOcGastosRechazada(row) && saldoSubtotalFila > 0 && saldoAvanceOcFila > 0;
  };

  // Pago masivo: un pago individual (generarPagoNuevoOrdenCompra) por cada fila seleccionada, por su monto registrado.
  const ejecutarPagoMasivo = async () => {
    const claves = new Set(ocGastosSeleccionadas);
    const filas = ocGastosGridRows.filter((row) => claves.has(row.__key));
    if (filas.length === 0) return;

    setError("");
    setPagoMasivoEnProceso(true);
    const generados: string[] = [];
    const fallidos: string[] = [];
    try {
      const pagos: OrdenCompraGenerarPagoNuevoPayload[] = [];
      for (const row of filas) {
        const armado = armarPagoDesdeFila(row);
        if (armado.params) pagos.push(armado.params);
        else fallidos.push(`OC ${armado.idOc}: ${armado.error}`);
      }

      // Lotes chicos: cada pago tarda varios segundos en producción y un request largo vence por timeout (120 s) con el
      // servidor aún procesando. Dentro del lote los pagos se validan uno tras otro contra el saldo actualizado.
      const TAMANO_LOTE = 5;
      for (let inicio = 0; inicio < pagos.length; inicio += TAMANO_LOTE) {
        const lote = pagos.slice(inicio, inicio + TAMANO_LOTE);
        setPagoMasivoProgreso(`${Math.min(inicio + lote.length, pagos.length)}/${pagos.length}`);
        try {
          const resultados = await generarPagoNuevoMasivoOrdenCompra(lote);
          resultados.forEach((resultado) => {
            if (resultado.success) generados.push(String(resultado.correlativo ?? ""));
            else fallidos.push(`OC ${resultado.idOc}: ${resultado.message ?? "no se pudo registrar el pago"}`);
          });
        } catch (err) {
          const motivo = `${getHttpErrorMessage(err, "no se pudo registrar el pago")} (verifique en la grilla si se generó antes de reintentar)`;
          lote.forEach((pago) => fallidos.push(`OC ${pago.idOc}: ${motivo}`));
        }
      }
      setOcGastosSeleccionadas([]);
      setOcGastosSaldosEditables({});
      await loadReporteDetalles();
    } finally {
      setPagoMasivoEnProceso(false);
      setPagoMasivoProgreso("");
    }

    const resumen = `Pagos generados: ${generados.length} de ${filas.length}.`;
    const detalleFallos = fallidos.length > 0
      ? ` No se generaron ${fallidos.length}: ${fallidos.slice(0, 5).join(" | ")}${fallidos.length > 5 ? " …" : ""}`
      : "";
    setResultadoPagoNuevo({
      tipo: fallidos.length === 0 ? "exito" : "error",
      titulo: fallidos.length === 0 ? "Pago masivo generado" : "Pago masivo con observaciones",
      mensaje: resumen + detalleFallos,
    });
  };

  const sinOpcionesDeColumna = {
    allowSorting: false,
    allowFiltering: false,
    allowHeaderFilter: false,
    allowSearch: false,
    allowGrouping: false,
  } as const;
  type ReporteListadoRow = (typeof reporteRows)[number];
  const reporteListadoColumns: GridColumn<ReporteListadoRow>[] = [
    {
      dataField: "__acciones",
      caption: "Acciones",
      width: 80,
      fixed: true,
      allowFiltering: false,
      allowSorting: false,
      allowHeaderFilter: false,
      allowSearch: false,
      allowGrouping: false,
      calculateCellValue: () => "",
      cellRender: (_value, item) => (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }} onClick={(event) => event.stopPropagation()}>
          <button
            type="button"
            style={{ ...(pdfExportingOc === item.idOc ? styles.pdfIconButtonDisabled : styles.pdfIconButton), width: 22, height: 22, borderRadius: 6 }}
            onClick={() => void exportReporteOcPdf(item)}
            disabled={pdfExportingOc === item.idOc}
            title="Exportar PDF de la OC"
            aria-label={`Exportar PDF de la OC ${item.idOc}`}
          >
            <FileDown size={15} strokeWidth={2.3} />
          </button>
          <button
            type="button"
            style={{ ...styles.pdfIconButton, width: 22, height: 22, borderRadius: 6 }}
            onClick={() => void visualizarDetalleReporteOc(item.idOc)}
            title={`Mostrar detalle de la OC ${item.idOc}`}
            aria-label={`Mostrar detalle de la OC ${item.idOc}`}
          >
            <FileText size={14} strokeWidth={2.3} />
          </button>
        </span>
      ),
    },
    { dataField: "idOc", caption: "OC", dataType: "number", width: 90, alignment: "left" },
    { dataField: "fecha", caption: "Fecha", width: 110, calculateCellValue: (item) => (item.fecha ? item.fecha.slice(0, 10) : ""), cellRender: (_v, item) => formatDate(item.fecha) },
    { dataField: "clienteResumen", caption: "Cliente", width: 180, calculateCellValue: (item) => item.clienteResumen || "-" },
    { dataField: "proyectoResumen", caption: "Proyecto", width: 180, calculateCellValue: (item) => item.proyectoResumen || "-" },
    { dataField: "siteResumen", caption: "Site", width: 180, calculateCellValue: (item) => item.siteResumen || "-" },
    { dataField: "tipoTrabajoResumen", caption: "Tipo trabajo", width: 140, calculateCellValue: (item) => item.tipoTrabajoResumen || "-" },
    { dataField: "tareaResumen", caption: "Tarea", width: 140, calculateCellValue: (item) => item.tareaResumen || "-" },
    { dataField: "solicitante", caption: "Solicitante", width: 180 },
    { dataField: "comprobante", caption: "Comprobante", width: 120 },
    { dataField: "subtotal", caption: "Subtotal", dataType: "number", width: 120, alignment: "right", calculateCellValue: (item) => toNumber(item.subtotal), cellRender: (_v, item) => formatMonto4(item.subtotal) },
    { dataField: "estado", caption: "Estado", width: 130 },
    { dataField: "idAprobador1", caption: "1ra validación", width: 110, alignment: "center", allowHeaderFilter: false, calculateCellValue: (item) => item.idAprobador1 ?? null, cellRender: (_v, item) => <ValidationBadge value={item.idAprobador1} /> },
    { dataField: "idAprobador2", caption: "2da validación", width: 110, alignment: "center", allowHeaderFilter: false, calculateCellValue: (item) => item.idAprobador2 ?? null, cellRender: (_v, item) => <ValidationBadge value={item.idAprobador2} /> },
    { dataField: "idAprobador3", caption: "3ra validación", width: 110, alignment: "center", allowHeaderFilter: false, calculateCellValue: (item) => item.idAprobador3 ?? null, cellRender: (_v, item) => <ValidationBadge value={item.idAprobador3} /> },
  ];
  const ocGastosGridColumns: GridColumn<OcGastosGridRow>[] = [
    {
      dataField: "__acciones",
      caption: "",
      width: 70,
      fixed: true,
      ...sinOpcionesDeColumna,
      calculateCellValue: () => "",
      cellRender: (_value, row) => {
        const idOc = Number(leerOcGastos(row, "IdOc"));
        return (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }} onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              style={{ ...(pdfExportingOc === idOc ? styles.pdfIconButtonDisabled : styles.pdfIconButton), width: 22, height: 22, borderRadius: 6 }}
              onClick={() => void visualizarReporteOcPdf(idOc)}
              disabled={pdfExportingOc === idOc || !idOc}
              title={`Visualizar PDF de la OC ${idOc}`}
              aria-label={`Visualizar PDF de la OC ${idOc}`}
            >
              <Eye size={15} strokeWidth={2.3} />
            </button>
            <button
              type="button"
              style={{ ...styles.pdfIconButton, width: 22, height: 22, borderRadius: 6 }}
              onClick={() => void visualizarDetalleReporteOc(idOc)}
              disabled={!idOc}
              title={`Mostrar detalle de la OC ${idOc}`}
              aria-label={`Mostrar detalle de la OC ${idOc}`}
            >
              <FileText size={14} strokeWidth={2.3} />
            </button>
          </span>
        );
      },
    },
    ...reportePlanillaColumns.map((column, index): GridColumn<OcGastosGridRow> => {
      const numerica = OC_GASTOS_COLUMNAS_NUMERICAS.has(column) || column === "AvanceOc";
      const base: GridColumn<OcGastosGridRow> = {
        dataField: column,
        caption: OC_GASTOS_COLUMN_LABELS[column] ?? column,
        width: 130,
        fixed: index < 3,
        ...(numerica ? { dataType: "number" as const, alignment: "right" as const } : {}),
        calculateCellValue: (row) => {
          const valor = leerOcGastos(row, column);
          return numerica ? toNumber(valor) : valor;
        },
      };
      // placeAfter: con el orden de columnas ya guardado en el navegador, una columna nueva iria al final.
      if (column === "Fila") return { ...base, width: 70, placeAfter: "IdOc" };
      if (column === "EstadoOcSemaforo") {
        return {
          ...base,
          width: 110,
          alignment: "center",
          cellRender: (value, row) => {
            const codigo = String(value ?? "").trim().toUpperCase();
            const rechazada = filaOcGastosRechazada(row);
            if (!rechazada && (esTextoOcPorAprobar(codigo) || ["1", "2"].includes(codigo))) {
              return <span title={ETIQUETAS_ESTADO_OC[codigo] ?? codigo}>{ETIQUETA_OC_POR_APROBAR}</span>;
            }
            return <span title={rechazada ? "Rechazada" : ETIQUETAS_ESTADO_OC[codigo] ?? codigo}>{rechazada ? "RECHAZADA" : codigo === "P" ? "S/O" : codigo}</span>;
          },
          cellStyle: (value, row) => {
            const codigo = String(value ?? "").trim().toUpperCase();
            const rechazada = filaOcGastosRechazada(row);
            const color = rechazada ? "#D32F2F" : COLORES_ESTADO_OC[codigo];
            if (!color) return undefined;
            return { background: color, color: rechazada || !["2", "P"].includes(codigo) ? "#fff" : "#1F2937", textAlign: "center", fontWeight: 700 };
          },
        };
      }
      if (column === "DiferenciaSubtotal" || column === "DiferenciaAvanceOc") {
        return {
          ...base,
          width: 150,
          ...sinOpcionesDeColumna,
          calculateCellValue: () => "",
          cellRender: (_value, row) => renderSaldoOcGastos(row, column === "DiferenciaSubtotal" ? "subtotal" : "avance"),
        };
      }
      if (column === "PagoNuevo") {
        return {
          ...base,
          width: 120,
          ...sinOpcionesDeColumna,
          calculateCellValue: () => "",
          cellRender: (_value, row) => renderPagoNuevoOcGastos(row),
        };
      }
      if (column === "AvanceOc") {
        return { ...base, cellRender: (value) => formatPercent(Number(value)) };
      }
      if (column === "SubtotalOc" || column === "SubtotalPlanilla") {
        return { ...base, cellRender: (value) => formatMonto4(toNumber(String(value ?? "").replace(/,/g, ""))) };
      }
      if (OC_GASTOS_COLUMNAS_NUMERICAS.has(column)) {
        return { ...base, cellRender: (value) => formatOcGastosNumber(value) };
      }
      if (["PrimeraValidacion", "SegundaValidacion", "TerceraValidacion"].includes(column)) {
        return { ...base, width: 160, cellRender: (value) => <ValidacionEstadoBadge value={String(value ?? "")} /> };
      }
      if (column === "PorcentajeConsumidoOc") {
        return {
          ...base,
          cellRender: (value) => {
            const n = Number(value);
            return Number.isFinite(n) ? <PorcentajeConsumidoBar value={n} /> : String(value ?? "");
          },
        };
      }
      if (column === "CorrelativoPlanilla") {
        return {
          ...base,
          width: 150,
          cellRender: (value, row) => {
            const estadoOcRaw = leerOcGastos(row, "EstadoOcSemaforo");
            const estadoOcTexto = leerOcGastos(row, "EstadoOc");
            const ocPorAprobar =
              !filaOcGastosRechazada(row) &&
              (["1", "2"].includes(estadoOcRaw.trim()) || esTextoOcPorAprobar(estadoOcRaw) || estadoOcTexto === ETIQUETA_OC_POR_APROBAR);
            const correlativos = String(value ?? "").split(",").map((item) => Number(item.trim())).filter((item) => Number.isInteger(item) && item > 0);
            if (!correlativos.length) return String(value ?? "");
            return (
              <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 5 }} onClick={(event) => event.stopPropagation()}>
                {correlativos.map((correlativo) => (
                  <a
                    key={correlativo}
                    href={`#gasto-${correlativo}`}
                    style={styles.correlativoLink}
                    onClick={(event) => { event.preventDefault(); void visualizarGastoPorCorrelativo(correlativo, ocPorAprobar ? ETIQUETA_OC_POR_APROBAR : undefined); }}
                    aria-label={`Visualizar gasto ${correlativo}`}
                  >
                    {correlativo}
                  </a>
                ))}
              </span>
            );
          },
        };
      }
      return base;
    }),
  ];

  // Panel derecho compartido (detalle, recibos asociados, recibos sin asociar y monto de la OC):
  // lo usan la Bandeja de aprobación y la pestaña Relación de Seguimiento de pagos.
  const detalleOcPanel = (
      <section style={{ ...styles.card, ...styles.detailCard }}>
        <div style={styles.sectionHeader}>
          <div>
            <h2 style={styles.sectionTitle}>Detalle</h2>
            <p style={styles.sectionText}>
              {selectedCabecera?.idOc
                ? `OC ${selectedCabecera?.idOc} seleccionada.`
                : "Seleccione una cabecera para ver las posiciones."}
            </p>
          </div>
          {selectedCabecera ? (
            detalleOcTab === "montoOc" ? (
              <div style={{ ...styles.summaryInline, gap: 8 }}>
                <SummaryCard label="Monto cliente" value={formatMoney(montoOcKpis.montoCliente)} />
                <SummaryCard label="Pagado Fic" value={formatMoney(montoOcKpis.pagadoFic)} />
                <SummaryCard label="Avance Fic" value={formatPercent(montoOcKpis.avanceFic)} />
              </div>
            ) : detalleOcTab === "recibosAsociados" ? (
              <div style={{ ...styles.summaryInline, gap: 8 }}>
                <SummaryCard
                  label={`Monto de la OC · ${recibosAsociadosKpis.montoOc.moneda}`}
                  value={formatMoney(recibosAsociadosKpis.montoOc.total)}
                />
                {recibosAsociadosKpis.recibos.map((kpi) => (
                  <SummaryCard
                    key={`recibos-asociados-${kpi.moneda}`}
                    label={`Suma de recibos · ${kpi.moneda}`}
                    value={formatMoney(kpi.total)}
                  />
                ))}
              </div>
            ) : (
              <div style={styles.summaryInline}>
                <span>Subtotal: {formatMoney(selectedCabecera?.subtotal)}</span>
                <span>IGV: {formatMoney(selectedCabecera?.igv)}</span>
                <span>Total: {formatMoney(selectedCabecera?.total)}</span>
              </div>
            )
          ) : null}
          {selectedCabecera && enRelacion && detalleOcTab === "detalle" ? (
            <button
              type="button"
              style={styles.rejectButton}
              disabled={posicionesRechazables.length === 0 || rechazandoPosiciones || getEstadoVista(selectedCabecera) === "rechazadas"}
              title="Rechazar las posiciones marcadas (solo si no tienen recibos asociados)"
              onClick={() => setConfirmarRechazoPosiciones(true)}
            >
              {rechazandoPosiciones ? "Rechazando..." : `Rechazar posiciones${posicionesRechazables.length ? ` (${posicionesRechazables.length})` : ""}`}
            </button>
          ) : null}
          {selectedCabecera ? (
            <button
              type="button"
              style={styles.secondaryButton}
              onClick={() => void abrirEdicionOc()}
              disabled={loadingOcForEdit}
            >
              {loadingOcForEdit ? "Cargando..." : "Modificar OC"}
            </button>
          ) : null}
          {vistaOc === "aprobacion" ? (
            <button
              type="button"
              style={styles.linkButton}
              title="Ocultar el detalle y devolver todo el ancho a la grilla"
              onClick={() => setMostrarDetalleBandeja(false)}
            >
              Ocultar detalle
            </button>
          ) : null}
        </div>
        <div style={styles.detailTabs}>
          {[
            { key: "detalle", label: "Detalle" },
            { key: "recibosAsociados", label: "Recibos asociados" },
            { key: "recibosSinAsociar", label: "Recibos sin asociar" },
            { key: "montoOc", label: "Monto de la OC" },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              style={{
                ...styles.detailTab,
                ...(detalleOcTab === tab.key ? styles.detailTabActive : {}),
              }}
              onClick={() => setDetalleOcTab(tab.key as DetalleOcTab)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {detalleOcTab === "detalle" ? (
          <DataGridPro<OrdenCompraDetalleDto>
            dataSource={detalles}
            keyExpr={detalleKey}
            columns={detalleGridColumns}
            height="calc(var(--app-vh) - 520px)"
            loading={detailLoading}
            noDataText="Sin posiciones para mostrar."
            focusedRowKey={detalleSeleccionado ? detalleKey(detalleSeleccionado) : null}
            onRowClick={(item) => setDetalleSeleccionado(item)}
            {...(enRelacion
              ? { selection: "multiple" as const, selectedKeys: posicionesSeleccionadas, onSelectionChanged: (keys: string[]) => setPosicionesSeleccionadas(keys) }
              : {})}
            paging={false}
            allowExport={false}
            showGroupPanel={false}
            showSearchPanel={false}
            showFilterRow={false}
            rowAlternation={false}
            rowPadding="4px 8px"
          />
        ) : null}

        {detalleOcTab === "recibosAsociados" ? (
          <div>
            <div style={styles.receiptToolbar}>
              <strong>Recibos asociados</strong>
              <div style={styles.actionRow}>
                <span style={styles.counterPill}>{recibosLoading ? "Cargando..." : `${recibosAsociados.length} recibos`}</span>
                {enRelacion ? (
                  <button
                    type="button"
                    style={styles.rejectButton}
                    disabled={desasociandoRecibos || recibosADesasociar.length === 0}
                    title="Quita el recibo de la OC (IdOc y Fila quedan en NULL)"
                    onClick={() => setConfirmarDesasociar(true)}
                  >
                    {desasociandoRecibos ? "Desasociando..." : `Desasociar ${recibosADesasociar.length || ""}`.trim()}
                  </button>
                ) : null}
              </div>
            </div>
            <RecibosOrdenCompraTable
              rows={recibosAsociados}
              loading={recibosLoading}
              emptyText={selectedCabecera ? "No hay recibos asociados para la posición seleccionada." : "Seleccione una cabecera para visualizar los recibos asociados."}
              selectable={enRelacion}
              hideIgvAndTotal
              selectedIds={enRelacion ? recibosADesasociar : []}
              onToggle={(correlativo, checked) => setRecibosADesasociar((prev) =>
                checked
                  ? Array.from(new Set([...prev, correlativo]))
                  : prev.filter((item) => item !== correlativo)
              )}
              onDetalleClick={setDetalleCompleto}
              onCorrelativoClick={(recibo) => visualizarGastoPorCorrelativo(recibo.correlativo)}
            />
          </div>
        ) : null}

        {detalleOcTab === "recibosSinAsociar" ? (
          <div>
            <div style={styles.receiptToolbar}>
              <div>
                <strong>Recibos sin asociar</strong>
                <p style={{ ...styles.sectionText, margin: "2px 0 0" }}>
                  Se muestran recibos compatibles con la posición seleccionada.
                </p>
              </div>
              <div style={styles.actionRow}>
                <span style={styles.counterPill}>{recibosLoading ? "Cargando..." : `${recibosSinAsociar.length} recibos`}</span>
                <button
                  type="button"
                  style={styles.primaryButton}
                  disabled={asociandoRecibos || recibosSeleccionados.length === 0}
                  onClick={asociarRecibosSeleccionados}
                >
                  {asociandoRecibos ? "Asociando..." : `Asociar ${recibosSeleccionados.length || ""}`.trim()}
                </button>
              </div>
            </div>
            <RecibosOrdenCompraTable
              rows={recibosSinAsociar}
              loading={recibosLoading}
              emptyText={selectedCabecera ? "No hay recibos sin asociar para la posición seleccionada." : "Seleccione una cabecera para visualizar los recibos sin asociar."}
              selectable
              selectedIds={recibosSeleccionados}
              onToggle={(correlativo, checked) => setRecibosSeleccionados((prev) =>
                checked
                  ? Array.from(new Set([...prev, correlativo]))
                  : prev.filter((item) => item !== correlativo)
              )}
              onDetalleClick={setDetalleCompleto}
            />
          </div>
        ) : null}

        {detalleOcTab === "montoOc" ? (
          <div style={styles.detailTabPanel}>
            <DataGridPro<OrdenCompraMontoOcDto & { __key: string }>
              dataSource={montoOcRows.map((row, index) => ({ ...row, __key: String(index) }))}
              keyExpr="__key"
              columns={montoOcGridColumns}
              height="calc(var(--app-vh) - 520px)"
              loading={montoOcLoading}
              noDataText="Sin información de monto OC para la posición seleccionada."
              paging={false}
              allowExport={false}
              showGroupPanel={false}
              showSearchPanel={false}
              showFilterRow={false}
              rowAlternation={false}
              rowPadding="4px 8px"
            />
          </div>
        ) : null}
      </section>
  );

  return (
    <div style={styles.page}>
      <section style={ocV1Styles.topbar}>
        <div style={ocV1Styles.crumbs}>Finanzas <b>/</b> Facturación financiera <b>/</b> <b>Ordenes de compra</b></div>
        <div style={ocV1Styles.titleRow}>
          <div>
            <h1 style={ocV1Styles.title}>Ordenes de compra <span style={ocV1Styles.docId}>{selectedCabecera ? `#OC-${selectedCabecera.idOc}` : "Bandeja"}</span></h1>
            <p style={ocV1Styles.subtitle}>Registro, aprobación por niveles, adjuntos y trazabilidad de OC.</p>
          </div>
          <div style={ocV1Styles.actions}>
            <button type="button" style={styles.secondaryButton} onClick={() => { setVistaOc("reporte"); setPanelOpen(false); }}>Reporte</button>
            <button type="button" style={styles.secondaryButton} onClick={() => {
              if (vistaOc === "reporte" && reporteSubtab === "oc-gastos") {
                // Todas las columnas (incluye subtotal, saldo subtotal y saldo avance OC) de las filas filtradas del grid.
                void exportOcGastosCompleto(
                  `oc_gastos_${today}.xlsx`,
                  ocGastosFilasVisiblesRef.current ?? reportePlanillaRows,
                  reportePlanillaColumns,
                  valorExportOcGastos
                );
                return;
              }
              if (vistaOc === "reporte" && reporteSubtab === "listado") {
                // Todas las filas filtradas del Listado y todas sus columnas de datos (sin la de acciones).
                const columnasExcel = reporteListadoColumns.filter((column) => column.dataField !== "__acciones");
                const validacion = (valor?: number | null) => (valor && valor > 0 ? `Registrado (${valor})` : "Pendiente");
                const filasExcel = reporteRowsFiltradas.map((item) => [
                  item.idOc,
                  item.fecha ? item.fecha.slice(0, 10) : "",
                  item.clienteResumen || "",
                  item.proyectoResumen || "",
                  item.siteResumen || "",
                  item.tipoTrabajoResumen || "",
                  item.tareaResumen || "",
                  item.solicitante ?? "",
                  item.comprobante ?? "",
                  toNumber(item.subtotal),
                  item.estado ?? "",
                  validacion(item.idAprobador1),
                  validacion(item.idAprobador2),
                  validacion(item.idAprobador3),
                ]);
                void exportToExcel(
                  `oc_seguimiento_pagos_${today}.xlsx`,
                  columnasExcel.map((column) => column.caption ?? column.dataField),
                  filasExcel
                ).then(() => setMessage(`Excel exportado: ${filasExcel.length} registros y ${columnasExcel.length} columnas.`));
                return;
              }
              // Si el historial no llega (error), se cancela la exportación pendiente para que no se dispare después.
              setExportarOrdenesSolicitado(true);
              void asegurarCabecerasCompletas().finally(() => {
                if (!cabecerasCompletasRef.current) setExportarOrdenesSolicitado(false);
              });
            }}>Exportar Excel</button>
          </div>
        </div>
      </section>
      <div style={ocV1Styles.viewTabs}>
        <button type="button" style={{ ...ocV1Styles.viewTab, ...(vistaOc === "registro" ? ocV1Styles.viewTabActive : {}) }} onClick={() => { setVistaOc("registro"); openNuevo(); }}>Registro</button>
        <button type="button" style={{ ...ocV1Styles.viewTab, ...(vistaOc === "aprobacion" ? ocV1Styles.viewTabActive : {}) }} onClick={() => { setVistaOc("aprobacion"); setPanelOpen(false); }}>Bandeja de aprobación</button>
        <button type="button" style={{ ...ocV1Styles.viewTab, ...(vistaOc === "reporte" ? ocV1Styles.viewTabActive : {}) }} onClick={() => { setVistaOc("reporte"); setPanelOpen(false); }}>Seguimiento de pagos</button>
      </div>
      {message ? <div style={styles.successBanner}>{message}</div> : null}
      {vistaOc === "registro" ? (
        <section style={ocV1Styles.view}>
          <div style={styles.workspaceGrid}>
            <section style={{ ...styles.card, display: "none" }}>
              <div style={styles.sectionHeader}>
                <div>
                  <h2 style={styles.sectionTitle}>Registro de orden de compra</h2>
                  <p style={styles.sectionText}>Cree la cabecera, el beneficiario de pago, los adjuntos y los items.</p>
                </div>
                <button type="button" style={styles.primaryButton} onClick={openNuevo}>Nueva orden</button>
              </div>
              <div style={styles.detailResume}>
                <div><span style={styles.resumeLabel}>Flujo</span><strong>Solicitante / Gestor / Validador</strong></div>
                <div><span style={styles.resumeLabel}>Beneficiario</span><strong>Responsable, banco y cuentas</strong></div>
                <div><span style={styles.resumeLabel}>Adjuntos</span><strong>OC cliente y presupuesto</strong></div>
                <div><span style={styles.resumeLabel}>Detalle</span><strong>Cliente, proyecto, site, OT, tarea e importes</strong></div>
              </div>
            </section>
            <section style={{ ...styles.card, display: "none" }}>
              <div style={styles.sectionHeader}>
                <div>
                  <h2 style={styles.sectionTitle}>Resumen de registro</h2>
                  <p style={styles.sectionText}>Datos acumulados del borrador abierto.</p>
                </div>
              </div>
              <div style={styles.summaryBoard}>
                <SummaryCard label="Items" value={String(draft.detalles.length)} />
                <SummaryCard label="Subtotal" value={formatMonto4(draftTotals.subtotal)} />
                <SummaryCard label="IGV" value={formatMonto4(draftTotals.igv)} />
                <SummaryCard label="Total" value={formatMonto4(draftTotals.total)} />
              </div>
            </section>
          </div>
        </section>
      ) : null}

      {vistaOc === "aprobacion" ? (
      <>
      <div style={ocV1Styles.stageToolbar}>
        <div style={ocV1Styles.stageSwitch}>
          <button type="button" style={{ ...ocV1Styles.stageButton, ...(nivelAprobacion === 1 ? ocV1Styles.stageButtonActive : {}) }} onClick={() => cambiarNivelAprobacion(1)}>
            1ra validación <span style={ocV1Styles.stageCount}>{conteoNiveles.nivel1}</span>
          </button>
          <button type="button" disabled={!canUseApprovalTab(2)} style={{ ...ocV1Styles.stageButton, ...(!canUseApprovalTab(2) ? ocV1Styles.stageButtonDisabled : {}), ...(nivelAprobacion === 2 ? ocV1Styles.stageButtonActive : {}) }} onClick={() => cambiarNivelAprobacion(2)}>
            2da validación <span style={ocV1Styles.stageCount}>{conteoNiveles.nivel2}</span>
          </button>
          <button type="button" disabled={!canUseApprovalTab(3)} style={{ ...ocV1Styles.stageButton, ...(!canUseApprovalTab(3) ? ocV1Styles.stageButtonDisabled : {}), ...(nivelAprobacion === 3 ? ocV1Styles.stageButtonActive : {}) }} onClick={() => cambiarNivelAprobacion(3)}>
            3ra validación <span style={ocV1Styles.stageCount}>{conteoNiveles.nivel3}</span>
          </button>
        </div>
        <div style={ocV1Styles.stageSearchActions}>
          <label style={ocV1Styles.stageDateFilter}>
            <span>Fecha creación desde</span>
            <input
              type="date"
              value={fechaCreacionDesde}
              max={fechaCreacionHasta || undefined}
              onChange={(event) => setFechaCreacionDesde(event.target.value)}
              style={ocV1Styles.stageDateInput}
            />
          </label>
          <label style={ocV1Styles.stageDateFilter}>
            <span>Fecha creación hasta</span>
            <input
              type="date"
              value={fechaCreacionHasta}
              min={fechaCreacionDesde || undefined}
              onChange={(event) => setFechaCreacionHasta(event.target.value)}
              style={ocV1Styles.stageDateInput}
            />
          </label>
          <ApprovalQuickSearch
            value={busqueda}
            onChange={setBusqueda}
            placeholder="Búsqueda rápida de OC, responsable, validador..."
          />
          <ApprovalValidatorMultiFilter
            label={validadorFiltroLabel}
            options={validadorFiltroOptions}
            selected={filtroValidadorAprobacion}
            onChange={setFiltroValidadorAprobacion}
          />
          <label style={{ ...ocV1Styles.stageDateFilter, width: 180 }}>
            <span>Agrupar por</span>
            <select
              value={agrupacionAprobacion}
              onChange={(event) => setAgrupacionAprobacion(event.target.value as AgrupacionAprobacion)}
              style={{ ...ocV1Styles.stageDateInput, width: "100%" }}
            >
              <option value="sin-filtro">Sin agrupar</option>
              <option value="solicitante">Solicitante</option>
              <option value="solicitante-responsable">Solicitante - responsable</option>
              <option value="responsable">Responsable</option>
            </select>
          </label>
          <div style={styles.actionRow}>
            <button
              type="button"
              style={styles.rejectButton}
              disabled={rechazando || aprobando || (!selectedCabecera && seleccionadasEnBandeja.length === 0)}
              onClick={() => abrirRechazo(
                seleccionadasEnBandeja.length > 0
                  ? seleccionadasEnBandeja
                  : selectedCabecera?.idOc
                    ? [selectedCabecera.idOc]
                    : []
              )}
            >
              {seleccionadasEnBandeja.length > 1 ? `Rechazar ${seleccionadasEnBandeja.length}` : "Rechazar"}
            </button>
            <button
              type="button"
              style={styles.primaryButton}
              disabled={aprobando || rechazando || (!selectedCabecera && seleccionadasEnBandeja.length === 0)}
              onClick={aprobarOrdenSeleccionada}
            >
              {aprobando
                ? "Aprobando..."
                : seleccionadasEnBandeja.length > 1
                  ? `Aprobar ${seleccionadasEnBandeja.length} - nivel ${nivelAprobacion}`
                  : `Aprobar nivel ${nivelAprobacion}`}
            </button>
          </div>
        </div>
      </div>


      {/* Solo mostrar error general si NO estÒ�� �"Ò�a�¡ abierto el panel de nueva orden */}
      {!panelOpen && error ? <div style={styles.errorBanner}>{error}</div> : null}
      <div style={mostrarDetalleBandeja ? styles.workspaceGrid : { display: "block" }}>
      <section style={{ ...styles.card, ...styles.masterCard }}>

        {/* El scroll lo maneja el grid: el contenedor no debe agregar uno propio. */}
        <div style={{ ...styles.approvalListWrap, maxHeight: "none", overflow: "visible" }}>
          <div style={styles.approvalSelectionBar}>
            <span style={styles.approvalSelectionCount}>
              {seleccionadasEnBandeja.length} seleccionada{seleccionadasEnBandeja.length === 1 ? "" : "s"}
            </span>
            {seleccionadasEnBandeja.length > 0 ? (
              <button type="button" style={styles.linkButton} onClick={() => setSelectedOcIds([])}>
                Limpiar
              </button>
            ) : null}
            {mostrarDetalleBandeja ? (
              <button type="button" style={styles.linkButton} onClick={() => setMostrarDetalleBandeja(false)}>
                Ocultar detalle
              </button>
            ) : null}
          </div>
          <DataGridPro<OrdenCompraCabeceraDto>
            key={nivelAprobacion}
            dataSource={cabecerasBandeja}
            keyExpr="idOc"
            columns={bandejaColumns.filter((column) => column.dataField !== "verDetalle")}
            height="calc(var(--app-vh) - 520px)"
            loading={loading}
            noDataText="No hay ordenes pendientes para este nivel."
            stateStoringKey={`oc-v2-bandeja-${nivelAprobacion}`}
            selection="multiple"
            selectedKeys={selectedOcIds.map(String)}
            onSelectionChanged={(keys) => {
              const nuevas = keys.map(Number);
              const igual = nuevas.length === selectedOcIds.length && nuevas.every((id) => selectedOcIds.includes(id));
              // Un cambio real de selección descarta el resultado de la aprobación/rechazo anterior.
              if (!igual) {
                setMessage("");
                setError("");
              }
              setSelectedOcIds(nuevas);
            }}
            onVisibleRowsChange={handleBandejaVisibleRows}
            focusedRowKey={selectedOcId ? String(selectedOcId) : null}
            onRowClick={(item) => {
              setSelectedOcId(item.idOc);
              // Detalle a demanda: solo se recarga si ya está abierto; si no, espera al botón "Ver detalle".
              if (mostrarDetalleBandeja) void loadDetalles(item.idOc);
            }}
            groupFields={groupFieldsBandeja}
            autoExpandAll={false}
            paging={{ pageSize: 100, pageSizes: [50, 100, 250, 500] }}
            allowExport={false}
            showSearchPanel={false}
            rowAlternation={false}
            rowPadding="3px 8px"
            groupSummaryRender={({ rows: grupoRows }) => {
              const totales = new Map<string, number>();
              grupoRows.forEach((item) => {
                const moneda = item.moneda?.trim() || "Sin moneda";
                totales.set(moneda, (totales.get(moneda) ?? 0) + toNumber(item.subtotal));
              });
              return (
                <span style={{ marginLeft: 12, fontSize: 12, color: "#475569" }}>
                  Subtotal:{" "}
                  {Array.from(totales.entries())
                    .sort(([a], [b]) => a.localeCompare(b, "es", { sensitivity: "base" }))
                    .map(([moneda, total]) => `${moneda} ${formatMoney(total)}`)
                    .join(" · ")}
                </span>
              );
            }}
          />
        </div>      </section>

      {mostrarDetalleBandeja ? detalleOcPanel : null}
      </div>
      </>
      ) : null}

      {vistaOc === "reporte" ? (
        <section style={ocV1Styles.view}>
          <nav style={{ display: "flex", gap: 6, marginBottom: 12, borderBottom: "1px solid #DDE3E1" }} aria-label="Vistas de reporte">
            {[{ key: "listado", label: "Listado" }, { key: "oc-gastos", label: "OC/Gastos" }, { key: "relacion", label: "Relación" }, { key: "resumen", label: "Resumen" }].map((tab) => (
              <button key={tab.key} type="button" onClick={() => cambiarReporteSubtab(tab.key)} style={{ ...ocV1Styles.viewTab, ...(reporteSubtab === tab.key ? ocV1Styles.viewTabActive : {}) }}>{tab.label}</button>
            ))}
          </nav>
          <div style={{
            ...styles.card,
            display: reporteSubtab === "listado" || reporteSubtab === "oc-gastos" ? "flex" : "none",
            flexDirection: "column",
            height: "calc(var(--app-vh) - 255px)",
            minHeight: 420,
            overflow: "hidden",
          }}>
            <div style={styles.sectionHeader}>
              <div>
                <h2 style={styles.sectionTitle}>Seguimiento de pagos</h2>
              </div>
              {reporteSubtab === "oc-gastos" ? (
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button
                    type="button"
                    style={{ ...styles.primaryButton, height: 30, padding: "0 12px", fontSize: 12, whiteSpace: "nowrap", background: "#0F766E", opacity: ocGastosSeleccionadas.length === 0 || pagoMasivoEnProceso ? 0.6 : 1 }}
                    disabled={ocGastosSeleccionadas.length === 0 || pagoMasivoEnProceso || reporteLoading}
                    title="Genera un pago individual por cada registro seleccionado, por el monto de su saldo subtotal."
                    onClick={() => setPagoMasivoConfirmar(true)}
                  >
                    {pagoMasivoEnProceso ? `Pagando ${pagoMasivoProgreso}...` : `Pago masivo (${ocGastosSeleccionadas.length})`}
                  </button>
                  <span style={styles.counterPill}>
                    {reporteLoading ? "Cargando detalle..." : reporteConsultado ? `${reportePlanillaRows.length} registros` : "Seleccione filtros"}
                  </span>
                  {reporteConsultado && !reporteLoading && (
                    <span style={styles.counterPill}>{reportePlanillaIdOcUnicos} IdOc únicos</span>
                  )}
                </div>
              ) : (
                <span style={styles.counterPill}>
                  {reporteLoading ? "Cargando detalle..." : reporteConsultado ? `${reporteRowsFiltradas.length} registros` : "Seleccione filtros"}
                </span>
              )}
            </div>
            {reporteSubtab === "oc-gastos" && reporteConsultado && !reporteLoading && (
              <div style={{ ...styles.summaryInline, marginBottom: 12, gap: 8 }}>
                {reportePlanillaKpis.subtotalesOc.map((kpi) => (
                  <SummaryCard key={`subtotal-oc-${kpi.moneda}`} label={`Subtotal OC · ${kpi.moneda}`} value={formatMoney(kpi.total)} />
                ))}
                {reportePlanillaKpis.subtotalesPlanilla.map((kpi) => (
                  <SummaryCard key={`subtotal-planilla-${kpi.moneda}`} label={`Subtotal planilla · ${kpi.moneda}`} value={formatMoney(kpi.total)} />
                ))}
                {reportePlanillaKpis.avances.map((kpi) => (
                  <SummaryCard key={`avance-oc-${kpi.moneda}`} label={`Avance OC · ${kpi.moneda}`} value={formatPercent(kpi.porcentaje)} />
                ))}
              </div>
            )}
            <div style={styles.reportFilters}>
              <Field>
                <Label>Nro OC</Label>
                <input
                  value={reporteFiltros.idOc}
                  onChange={(event) => setReporteFiltros((prev) => ({ ...prev, idOc: event.target.value }))}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !reporteLoading && reporteFiltros.idOc.trim()) {
                      event.preventDefault();
                      setReportePlanillaRows([]);
                      void loadReporteDetalles();
                    }
                  }}
                  placeholder="IdOC"
                  style={styles.input}
                />
              </Field>
              <Field>
                <Label>Fecha desde</Label>
                <input
                  type="date"
                  value={reporteFiltros.fechaDesde}
                  onChange={(event) => setReporteFiltros((prev) => ({ ...prev, fechaDesde: event.target.value }))}
                  style={styles.input}
                />
              </Field>
              <Field>
                <Label>Fecha hasta</Label>
                <input
                  type="date"
                  value={reporteFiltros.fechaHasta}
                  onChange={(event) => setReporteFiltros((prev) => ({ ...prev, fechaHasta: event.target.value }))}
                  style={styles.input}
                />
              </Field>
              <Field>
                <Label>Solicitante</Label>
                <MultiFiltroBuscable
                  options={solicitanteReporteOptions}
                  selected={solicitantesReporteFiltro}
                  onChange={(values) => { setSolicitantesReporteFiltro(values); setReporteFiltros((prev) => ({ ...prev, solicitante: values.join(",") })); }}
                  query={busquedaSolicitanteReporte}
                  onQuery={setBusquedaSolicitanteReporte}
                  placeholder="Escriba para filtrar..."
                  allowSelectAll={true}
                />
              </Field>
              <Field>
                <Label>Responsable</Label>
                <MultiFiltroBuscable
                  options={responsableReporteOptions}
                  selected={responsablesReporteFiltro}
                  onChange={(values) => { setResponsablesReporteFiltro(values); setReporteFiltros((prev) => ({ ...prev, responsable: values.join(",") })); }}
                  query={busquedaResponsableReporte}
                  onQuery={setBusquedaResponsableReporte}
                  placeholder="Escriba para filtrar..."
                  allowSelectAll={reporteSubtab !== "oc-gastos"}
                />
              </Field>
              <Field>
                <Label>Cliente</Label>
                <select
                  value={reporteFiltros.cliente}
                  onChange={(event) => setReporteFiltros((prev) => ({ ...prev, cliente: event.target.value }))}
                  style={styles.input}
                >
                  <option value="">Todos</option>
                  {clienteReporteOptions.map((item) => <option key={`rep-cli-${item.value}`} value={item.value}>{item.label}</option>)}
                </select>
              </Field>
              <Field>
                <Label>Proyecto</Label>
                <MultiFiltroBuscable
                  options={proyectoReporteOptions}
                  selected={proyectosReporteFiltro}
                  onChange={(values) => { setProyectosReporteFiltro(values); setReporteFiltros((prev) => ({ ...prev, proyecto: values.join(",") })); }}
                  query={busquedaProyectoReporte}
                  onQuery={setBusquedaProyectoReporte}
                  placeholder="Escriba para filtrar..."
                  allowSelectAll={true}
                />
              </Field>
              <Field>
                <Label>Site</Label>
                <MultiFiltroBuscable
                  options={reporteSiteOptions.map((site) => ({ value: site.idSite, label: `${site.nombreSite} (${site.idSite})` }))}
                  selected={sitesReporteFiltro}
                  onChange={(values) => { setSitesReporteFiltro(values); setReporteFiltros((prev) => ({ ...prev, site: values.join(",") })); }}
                  query={busquedaSiteReporte}
                  onQuery={setBusquedaSiteReporte}
                  placeholder="Escriba para filtrar..."
                  allowSelectAll={true}
                />
              </Field>
              <Field>
                <Label>Estado</Label>
                <details style={{ position: "relative" }}>
                  <summary style={multiFiltroResumenStyle}>
                    {getEstadosOcSeleccionados(reporteFiltros.estado).length
                      ? `Estados (${getEstadosOcSeleccionados(reporteFiltros.estado).length})`
                      : "Todos los estados"}
                  </summary>
                  <div style={{ position: "absolute", zIndex: 20, top: "100%", left: 0, right: 0, padding: 8, background: "#fff", border: "1px solid #D1D5DB", borderRadius: 8 }}>
                    <label style={{ display: "flex", gap: 6, padding: "4px 2px", fontSize: 12, fontWeight: 700, borderBottom: "1px solid #E5E7EB", marginBottom: 4 }}>
                      <input
                        type="radio"
                        name="estado-oc-gastos"
                        checked={getEstadosOcSeleccionados(reporteFiltros.estado).length === 0}
                        onChange={() => setReporteFiltros((prev) => ({ ...prev, estado: "" }))}
                      />
                      Todos los estados
                    </label>
                    {estadosReporteOptions.map((item) => {
                      const selected = getEstadosOcSeleccionados(reporteFiltros.estado);
                      return <label key={`rep-est-${item}`} style={{ display: "flex", gap: 6, padding: "4px 2px", fontSize: 12 }}>
                        <input
                          type="checkbox"
                          checked={selected.includes(item)}
                          onChange={(event) => {
                            const values = event.target.checked ? [...selected, item] : selected.filter((value) => value !== item);
                            setReporteFiltros((prev) => ({ ...prev, estado: values.join(",") }));
                          }}
                        />
                        {item}
                      </label>;
                    })}
                  </div>
                </details>
              </Field>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 6, alignSelf: "end", justifySelf: "start" }}>
                <button
                  type="button"
                  style={{ ...styles.secondaryButton, height: 34, minWidth: 76, padding: "0 10px", fontSize: 11, lineHeight: 1.2, whiteSpace: "normal" }}
                  onClick={() => {
                    setReporteFiltros(createReporteFiltros(reporteSubtab)); setOcGastosAviso(""); setResponsablesReporteFiltro([]); setBusquedaResponsableReporte(""); setSolicitantesReporteFiltro([]); setBusquedaSolicitanteReporte(""); setProyectosReporteFiltro([]); setBusquedaProyectoReporte(""); setSitesReporteFiltro([]); setBusquedaSiteReporte("");
                    setReporteDetalles([]);
                    setReporteConsultado(false);
                  }}
                >
                  Limpiar filtros
                </button>
                {reporteSubtab === "listado" && <button type="button" style={{ ...styles.primaryButton, height: 34, minWidth: 76, padding: "0 10px", fontSize: 11, lineHeight: 1.2, whiteSpace: "normal" }} disabled={reporteLoading} onClick={() => { setReporteConsultado(false); void loadReporteDetalles(); }}>Aplicar filtros</button>}
                {reporteSubtab === "oc-gastos" && <button type="button" style={{ ...styles.primaryButton, height: 34, minWidth: 76, padding: "0 10px", fontSize: 11, lineHeight: 1.2, whiteSpace: "normal" }} disabled={reporteLoading} onClick={() => { setReportePlanillaRows([]); setOcGastosSeleccionadas([]); setOcGastosAviso(avisoBusquedaSinFechas(reporteFiltros)); void loadReporteDetalles(); }}>Aplicar filtros</button>}
              </div>
            </div>
            {reporteSubtab === "oc-gastos" && ocGastosAviso ? (
              <div role="status" style={{ margin: "0 0 8px", padding: "8px 12px", borderRadius: 8, background: "#EFF6FF", border: "1px solid #BFDBFE", color: "#1E40AF", fontSize: 12 }}>
                ℹ {ocGastosAviso}
              </div>
            ) : null}
            {reporteSubtab === "oc-gastos" ? (
              <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
                <DataGridPro<OcGastosGridRow>
                  key="oc-gastos-grid"
                  dataSource={ocGastosGridRows}
                  keyExpr="__key"
                  columns={ocGastosGridColumns}
                  height="fill"
                  loading={reporteLoading}
                  noDataText={!reporteConsultado ? "Ingrese un filtro y presione Aplicar filtros o Enter en Nro OC." : "No hay registros de Planilla."}
                  stateStoringKey="oc-v2-oc-gastos"
                  focusedRowKey={ocGastosFilaSeleccionada}
                  selection="multiple"
                  selectedKeys={ocGastosSeleccionadas}
                  onSelectionChanged={(keys) => setOcGastosSeleccionadas(keys)}
                  isRowSelectable={filaOcGastosPagable}
                  selectionDisabled={pagoMasivoEnProceso}
                  onVisibleRowsChange={(rows) => { ocGastosFilasVisiblesRef.current = rows; }}
                  onRowClick={(item) => setOcGastosFilaSeleccionada(item.__key)}
                  rowStyle={(item) => (filaOcGastosRechazada(item) ? { background: "#FEF2F2" } : undefined)}
                  paging={{ pageSize: 100, pageSizes: [50, 100, 250, 500] }}
                  allowExport={false}
                  showSearchPanel={false}
                  rowAlternation={false}
                  rowPadding="3px 8px"
                />
              </div>
            ) : (
              <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
                <DataGridPro<ReporteListadoRow>
                  key="reporte-listado-grid"
                  dataSource={reporteRowsFiltradas}
                  keyExpr="idOc"
                  columns={reporteListadoColumns}
                  height="fill"
                  loading={reporteLoading}
                  noDataText={!reporteConsultado ? "Seleccione al menos un filtro para consultar la trazabilidad." : "No hay ordenes de compra para los filtros seleccionados."}
                  stateStoringKey="oc-v2-reporte-listado"
                  paging={{ pageSize: 100, pageSizes: [50, 100, 250, 500] }}
                  allowExport={false}
                  showSearchPanel={false}
                  rowAlternation={false}
                  rowPadding="3px 8px"
                />
              </div>
            )}
          </div>
          {resumenVisitado ? (
            <div style={{ display: reporteSubtab === "resumen" ? "block" : "none" }}>
              <OcResumenPanel
                active={reporteSubtab === "resumen"}
                cabeceras={cabeceras}
                cabecerasListas={cabecerasCompletasRef.current && !loading}
                nivelDe={getNivelPendiente}
              />
            </div>
          ) : null}
          {reporteSubtab === "relacion" ? (
            <>
              <div style={ocV1Styles.stageToolbar}>
                <div>
                  <h2 style={styles.sectionTitle}>Relación de gastos con órdenes de compra</h2>
                  <p style={styles.sectionText}>
                    Elija una OC y, en "Recibos sin asociar", marque los gastos pendientes de IdOc para asociarlos.
                  </p>
                </div>
                <div style={ocV1Styles.stageSearchActions}>
                  <label style={ocV1Styles.stageDateFilter}>
                    <span>Fecha creación desde</span>
                    <input
                      type="date"
                      value={relacionDesde}
                      max={relacionHasta || undefined}
                      onChange={(event) => setRelacionDesde(event.target.value)}
                      style={ocV1Styles.stageDateInput}
                    />
                  </label>
                  <label style={ocV1Styles.stageDateFilter}>
                    <span>Fecha creación hasta</span>
                    <input
                      type="date"
                      value={relacionHasta}
                      min={relacionDesde || undefined}
                      onChange={(event) => setRelacionHasta(event.target.value)}
                      style={ocV1Styles.stageDateInput}
                    />
                  </label>
                  <label style={{ ...ocV1Styles.stageDateFilter, width: 100 }}>
                    <span>IdOc</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={relacionIdOc}
                      onChange={(event) => setRelacionIdOc(event.target.value.replace(/\D/g, ""))}
                      onKeyDown={(event) => { if (event.key === "Enter") void buscarRelacion(); }}
                      placeholder="Todos"
                      style={ocV1Styles.stageDateInput}
                    />
                  </label>
                  <div style={{ ...ocV1Styles.stageDateFilter, width: 200, position: "relative" }}>
                    <span>Solicitante</span>
                    <SolicitanteTypeahead
                      options={solicitanteOptions}
                      selectedValue={relacionSolicitante}
                      onSelect={setRelacionSolicitante}
                      placeholder="Todos"
                      clearable
                    />
                  </div>
                  <div style={{ ...ocV1Styles.stageDateFilter, width: 200, position: "relative" }}>
                    <span>Responsable</span>
                    <ResponsableTypeahead
                      options={responsableOptions}
                      selectedId={relacionResponsable}
                      onSelect={setRelacionResponsable}
                      placeholder="Todos"
                    />
                  </div>
                  <ApprovalQuickSearch
                    value={relacionBusqueda}
                    onChange={setRelacionBusqueda}
                    placeholder="Búsqueda rápida de OC, responsable, validador..."
                  />
                  <button
                    type="button"
                    style={{ ...styles.primaryButton, height: 34, alignSelf: "flex-end" }}
                    disabled={relacionLoading}
                    onClick={() => void buscarRelacion()}
                  >
                    {relacionLoading ? "Buscando..." : "Buscar"}
                  </button>
                </div>
              </div>
              {!panelOpen && (relacionError || error) ? <div style={styles.errorBanner}>{relacionError || error}</div> : null}
              <div style={styles.workspaceGrid}>
                <section style={{ ...styles.card, ...styles.masterCard }}>
                  <div style={{ ...styles.approvalListWrap, maxHeight: "none", overflow: "visible" }}>
                    <DataGridPro<OrdenCompraCabeceraDto>
                      dataSource={cabecerasRelacion}
                      keyExpr="idOc"
                      columns={relacionColumns}
                      height="calc(var(--app-vh) - 470px)"
                      loading={relacionLoading}
                      noDataText={relacionBuscado ? "No hay órdenes de compra para los filtros indicados." : "Indique el rango de fechas y pulse Buscar."}
                      stateStoringKey="oc-v2-relacion"
                      focusedRowKey={selectedOcId ? String(selectedOcId) : null}
                      onRowClick={(item) => {
                        setSelectedOcId(item.idOc);
                        void loadDetalles(item.idOc);
                      }}
                      autoExpandAll={false}
                      paging={{ pageSize: 100, pageSizes: [50, 100, 250, 500] }}
                      allowExport={false}
                      showSearchPanel={false}
                      rowAlternation={false}
                      rowPadding="3px 8px"
                    />
                  </div>
                </section>
                {detalleOcPanel}
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmarDesasociar}
        title="Desasociar recibos"
        destructive
        message={
          <>
            ¿Desea desasociar {recibosADesasociar.length === 1 ? "el recibo" : <>los <strong>{recibosADesasociar.length}</strong> recibos</>}{" "}
            ({recibosADesasociar.join(", ")}) de la OC <strong>{selectedOcId}</strong>?
            <br />
            Quedarán sin OC ni fila y podrán asociarse de nuevo.
          </>
        }
        confirmLabel="Desasociar"
        cancelLabel="Cancelar"
        onCancel={() => setConfirmarDesasociar(false)}
        onConfirm={() => void desasociarRecibosSeleccionados()}
      />

      {confirmarRechazoPosiciones ? (
        <div style={styles.modalOverlay}>
          <div style={styles.modalCardSmall}>
            <h3 style={{ marginTop: 0, marginBottom: 12, color: "#17143A" }}>Rechazar posiciones</h3>
            <p style={{ marginTop: 0, color: "#4B5563", lineHeight: 1.6 }}>
              ¿Desea rechazar {posicionesRechazables.length === 1 ? "la posición" : <>las <strong>{posicionesRechazables.length}</strong> posiciones</>}{" "}
              (fila {posicionesRechazables.map((item) => item.fila).join(", ")}) de la OC <strong>{selectedOcId}</strong>?
              Seguirán visibles con estado Rechazada. Solo se permite si no tienen recibos asociados.
            </p>
            <textarea
              value={motivoRechazoPosiciones}
              onChange={(event) => setMotivoRechazoPosiciones(event.target.value)}
              placeholder="Motivo del rechazo"
              rows={3}
              style={{ width: "100%", boxSizing: "border-box", padding: 8, border: "1px solid #CBD5E1", borderRadius: 8, fontFamily: "inherit" }}
            />
            {errorRechazoPosiciones ? <div style={{ ...styles.errorBanner, marginTop: 8 }}>{errorRechazoPosiciones}</div> : null}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
              <button type="button" style={styles.secondaryButton} onClick={cerrarRechazoPosiciones} disabled={rechazandoPosiciones}>
                Cancelar
              </button>
              <button type="button" style={styles.rejectButton} onClick={() => void rechazarPosicionesSeleccionadas()} disabled={rechazandoPosiciones}>
                {rechazandoPosiciones ? "Rechazando..." : "Rechazar"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={detallePorEliminar !== null}
        title="Eliminar posición"
        destructive
        message={detallePorEliminar ? (
          <>
            ¿Desea eliminar la posición{" "}
            <strong>{detallePorEliminar.fila ?? draft.detalles.findIndex((item) => item.tempId === detallePorEliminar.tempId) + 1}</strong>
            {detallePorEliminar.detalle ? <> ({detallePorEliminar.detalle.slice(0, 80)})</> : null}?
            <br />
            {editingOcId && detallePorEliminar.fila != null
              ? `Se eliminará de la orden de compra ${editingOcId} y no se podrá deshacer.`
              : "Se quitará de la lista de posiciones."}
          </>
        ) : null}
        confirmLabel="Eliminar"
        cancelLabel="Cancelar"
        onCancel={() => setDetallePorEliminar(null)}
        onConfirm={() => void confirmarEliminarDetalle()}
      />

      <ConfirmDialog
        open={pagoNuevoPendiente !== null}
        title="Generar pago nuevo"
        message={pagoNuevoPendiente ? (
          <>
            ¿Desea generar el pago por <strong>{formatMoney(Number(pagoNuevoPendiente.montoTexto) || 0)}</strong>
            {" "}para la OC <strong>{String(getReporteRowValue(pagoNuevoPendiente.row, "IdOc") ?? "")}</strong>?
          </>
        ) : null}
        confirmLabel="Generar pago"
        cancelLabel="Cancelar"
        onCancel={() => setPagoNuevoPendiente(null)}
        onConfirm={() => {
          const pago = pagoNuevoPendiente;
          setPagoNuevoPendiente(null);
          if (pago) void registrarPagoNuevoDesdeOc(pago.row, pago.saldoEditableKey, pago.montoTexto, pago.saldoAvanceTexto);
        }}
      />

      <ConfirmDialog
        open={pagoMasivoConfirmar}
        title="Pago masivo"
        message={(
          <>
            ¿Desea generar <strong>{ocGastosSeleccionadas.length}</strong> pago(s) individual(es), uno por cada registro seleccionado,
            {" "}por el monto registrado en su saldo subtotal?
          </>
        )}
        confirmLabel="Generar pagos"
        cancelLabel="Cancelar"
        onCancel={() => setPagoMasivoConfirmar(false)}
        onConfirm={() => {
          setPagoMasivoConfirmar(false);
          void ejecutarPagoMasivo();
        }}
      />

      {resultadoPagoNuevo ? (
        <div style={styles.modalOverlay} role="dialog" aria-modal="true" aria-labelledby="resultado-pago-nuevo-titulo">
          <div style={styles.modalCardSmall}>
            <h3 id="resultado-pago-nuevo-titulo" style={{ marginTop: 0, marginBottom: 12, color: "#17143A" }}>
              {resultadoPagoNuevo.titulo}
            </h3>
            <div style={resultadoPagoNuevo.tipo === "exito" ? styles.successBanner : styles.errorBanner}>
              {resultadoPagoNuevo.mensaje}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 24 }}>
              <button type="button" style={styles.primaryButton} onClick={() => setResultadoPagoNuevo(null)}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {masivoPreview ? (
        <div style={styles.modalOverlay}>
          <div style={{ ...styles.modalCard, width: "min(820px, 96vw)", maxWidth: "none" }}>
            <h3 style={{ marginTop: 0, marginBottom: 8, color: "#17143A" }}>Carga masiva de posiciones</h3>
            <p style={{ marginTop: 0, color: "#4B5563", lineHeight: 1.6 }}>
              Archivo <strong>{masivoPreview.nombre}</strong>: <strong>{masivoPreview.filas.length}</strong> registro(s) a cargar.
              Se agregarán a la OC con los datos ya ingresados (cliente, proyecto, site, tarea, comprobante, moneda, etc.).
            </p>
            <DataGridPro<OrdenCompraDraftDetalle>
              dataSource={masivoPreview.filas}
              keyExpr={(item) => item.tempId}
              columns={masivoPreviewColumns}
              height={320}
              noDataText="Sin registros."
              paging={false}
              allowExport={false}
              showGroupPanel={false}
              showSearchPanel={false}
              showFilterRow={false}
            />
            <p style={{ margin: "12px 0 0", color: "#17143A", fontWeight: 600 }}>
              Total de registros: {masivoPreview.filas.length}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
              <button type="button" style={styles.secondaryButton} onClick={() => setMasivoPreview(null)}>
                Cancelar
              </button>
              <button type="button" style={styles.primaryButton} onClick={confirmarCargaMasiva}>
                Cargar {masivoPreview.filas.length} registro(s)
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {mostrarConfirmacionRechazo && idsOcRechazo.length > 0 ? (
        <div style={styles.modalOverlay}>
          <div style={styles.modalCardSmall}>
            <h3 style={{ marginTop: 0, marginBottom: 12, color: "#17143A" }}>
              Confirmar rechazo
            </h3>
            <p style={{ marginTop: 0, color: "#4B5563", lineHeight: 1.6 }}>
              {idsOcRechazo.length === 1
                ? <>Desea rechazar la OC <strong>{idsOcRechazo[0]}</strong>?</>
                : <>Desea rechazar las <strong>{idsOcRechazo.length}</strong> ordenes de compra seleccionadas?</>}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 24 }}>
              <button type="button" style={styles.secondaryButton} onClick={cancelarRechazo}>
                Cancelar
              </button>
              <button type="button" style={styles.rejectButton} onClick={abrirPopupMotivoRechazo}>
                Rechazar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {detalleReporteOc !== null ? (
        <div style={styles.modalOverlay} onMouseDown={() => setDetalleReporteOc(null)}>
          <div style={{ ...styles.modalCard, width: "min(1500px, 96vw)", maxWidth: "none", maxHeight: "88vh", overflow: "auto" }} onMouseDown={(event) => event.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0, color: "#17143A" }}>Detalle de OC {detalleReporteOc.idOc}</h3>
                <p style={{ margin: "5px 0 0", color: "#64748B", fontSize: 12 }}>
                  Datos obtenidos desde <strong>sp_OrdenCompra_BuscarDetalle</strong>.
                </p>
              </div>
              <button type="button" style={styles.secondaryButton} onClick={() => setDetalleReporteOc(null)}>Cerrar</button>
            </div>
            {detalleReporteOc.loading ? (
              <div style={styles.approvalEmpty}>Cargando detalle...</div>
            ) : detalleReporteOc.error ? (
              <div style={styles.errorBanner}>{detalleReporteOc.error}</div>
            ) : detalleReporteOc.rows.length === 0 ? (
              <div style={styles.approvalEmpty}>La OC no tiene líneas de detalle.</div>
            ) : (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginBottom: 14 }}>
                  {[
                    ["Solicitante", detalleReporteOc.rows[0].solicitante],
                    ["Responsable", detalleReporteOc.rows[0].responsable],
                    ["Moneda", detalleReporteOc.rows[0].moneda],
                    ["Gestor", detalleReporteOc.rows[0].gestor],
                  ].map(([label, value]) => (
                    <div key={label} style={{ padding: 10, border: "1px solid #E2E8F0", borderRadius: 8, background: "#F8FAFC" }}>
                      <div style={{ fontSize: 10, fontWeight: 800, color: "#64748B", textTransform: "uppercase" }}>{label}</div>
                      <div style={{ marginTop: 4, fontSize: 12, color: "#1E293B" }}>{value || '-'}</div>
                    </div>
                  ))}
                </div>
                <div style={{ ...styles.tableWrap, maxHeight: "52vh", overflow: "auto" }}>
                  <table style={{ ...styles.table, minWidth: 1120 }}>
                    <thead>
                      <tr>
                        {['Fila', 'Cliente', 'Proyecto', 'Site', 'Tipo trabajo', 'Tarea', 'Detalle', 'Cantidad', 'P.U.', 'Subtotal', 'IGV', 'Total'].map((header) => <th key={header} style={styles.th}>{header}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {detalleReporteOc.rows.map((row, index) => (
                        <tr key={`${row.idOc}-${row.fila ?? row.correlativo ?? index}`} style={styles.tr}>
                          <td style={styles.td}>{row.fila ?? row.correlativo ?? '-'}</td>
                          <td style={{ ...styles.td, maxWidth: 150, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={row.nombreCliente || ''}>{row.nombreCliente || '-'}</td>
                          <td style={{ ...styles.td, maxWidth: 150, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={row.nombreProyecto || ''}>{row.nombreProyecto || '-'}</td>
                          <td style={{ ...styles.td, maxWidth: 150, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={row.nombreSite || row.idSite || ''}>{row.nombreSite || row.idSite || '-'}</td>
                          <td style={{ ...styles.td, maxWidth: 130, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={row.tipoTrabajo || ''}>{row.tipoTrabajo || '-'}</td>
                          <td style={{ ...styles.td, maxWidth: 140, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={row.tarea || ''}>{row.tarea || '-'}</td>
                          <td
                            style={{ ...styles.td, minWidth: 250, maxWidth: 360, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", cursor: row.detalle ? "pointer" : "default" }}
                            title={row.detalle || ''}
                            onClick={() => { if (row.detalle) setDetalleCompleto(row.detalle); }}
                          >
                            {row.detalle || '-'}
                          </td>
                          <td style={styles.td}>{row.cantidad ?? 0}</td>
                          <td style={styles.td}>{formatMoney(row.precioUnitario)}</td>
                          <td style={styles.td}>{formatMonto4(row.subtotalD)}</td>
                          <td style={styles.td}>{formatMonto4(row.igvD)}</td>
                          <td style={styles.td}>{formatMonto4(row.totalD)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}

      {detalleOcModal ? (
        <div style={styles.modalOverlay}>
          <div style={{ ...styles.modalCard, width: "min(1300px, 96vw)", maxWidth: "96vw" }}>
            <h3 style={{ marginTop: 0, marginBottom: 12, color: "#17143A" }}>OC-{detalleOcModal.idOc} · Detalle</h3>
            <DataGridPro<OrdenCompraDetalleDto>
              dataSource={detalleOcModal.rows}
              keyExpr={detalleKey}
              columns={detalleGridColumns}
              height={360}
              loading={detalleOcModal.loading}
              noDataText="Sin posiciones para mostrar."
              paging={false}
              allowExport={false}
              showGroupPanel={false}
              showSearchPanel={false}
              showFilterRow={false}
              rowAlternation={false}
              rowPadding="4px 8px"
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
              <button type="button" style={styles.secondaryButton} onClick={() => setDetalleOcModal(null)}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {otsModal ? (
        <div style={styles.modalOverlay}>
          <div style={{ ...styles.modalCard, width: "min(1000px, 94vw)", maxWidth: "94vw" }}>
            <h3 style={{ marginTop: 0, marginBottom: 12, color: "#17143A" }}>
              OC-{otsModal.idOc} · Cliente / Proyecto / Site / Tipo de trabajo / Tarea ({otsModal.rows.length})
            </h3>
            <DataGridPro<OrdenCompraCabeceraOtDto & { key: string }>
              dataSource={otsModal.rows}
              keyExpr="key"
              columns={[
                { dataField: "cliente", caption: "Cliente", width: 200 },
                { dataField: "proyecto", caption: "Proyecto", width: 200 },
                { dataField: "site", caption: "Site", width: 180 },
                { dataField: "tipoTrabajo", caption: "Tipo trabajo", width: 160 },
                { dataField: "tarea", caption: "Tarea", width: 160 },
              ]}
              height={360}
              paging={{ pageSize: 100, pageSizes: [50, 100, 250] }}
              allowExport={false}
              rowAlternation={false}
              rowPadding="3px 8px"
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
              <button type="button" style={styles.secondaryButton} onClick={() => setOtsModal(null)}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {detalleCompleto !== null ? (
        <div style={styles.modalOverlay}>
          <div style={styles.modalCard}>
            <h3 style={{ marginTop: 0, marginBottom: 12, color: "#17143A" }}>
              Detalle
            </h3>
            <div style={styles.detailFullText}>
              {detalleCompleto || "Sin detalle registrado."}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 24 }}>
              <button type="button" style={styles.secondaryButton} onClick={() => setDetalleCompleto(null)}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {gastoEditorRequest ? (
        <GastosPage
          editorRequest={gastoEditorRequest}
          onEditorClose={() => setGastoEditorRequest(null)}
          onEditorUpdated={() => setGastoEditorRequest(null)}
        />
      ) : null}

      {mostrarMotivoRechazo && idsOcRechazo.length > 0 ? (
        <div style={styles.modalOverlay}>
          <div style={styles.modalCard}>
            <h3 style={{ marginTop: 0, marginBottom: 12, color: "#17143A" }}>
              Motivo del rechazo
            </h3>
            <p style={{ marginTop: 0, color: "#4B5563", lineHeight: 1.6 }}>
              Ingrese la observacion que se enviara al rechazo del registro seleccionado.
            </p>
            <textarea
              value={motivoRechazo}
              onChange={(event) => {
                setMotivoRechazo(event.target.value);
                if (rechazoError) {
                  setRechazoError("");
                }
              }}
              placeholder="Ingrese el motivo del rechazo"
              rows={5}
              style={styles.textarea}
            />
            {rechazoError ? <div style={{ ...styles.errorBanner, marginTop: 12 }}>{rechazoError}</div> : null}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 24 }}>
              <button type="button" style={styles.secondaryButton} onClick={cancelarRechazo} disabled={rechazando}>
                Cancelar
              </button>
              <button type="button" style={styles.rejectButton} onClick={rechazarOrdenesCompra} disabled={rechazando}>
                {rechazando ? "Rechazando..." : "Rechazar"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {panelOpen && vistaOc === "registro" ? (
        <div>
          <div style={styles.registrationInline}>
            <section style={{ ...styles.card, ...styles.registrationPanel }}>
              {/* Mostrar error SOLO dentro del panel de nueva orden de compra */}
              {error ? <div style={styles.errorBanner}>{error}</div> : null}
          <div style={styles.sectionHeader}>
            <div>
              <h2 style={styles.sectionTitle}>{editingOcId ? `Modificar orden de compra ${editingOcId}` : "Nueva orden de compra"}</h2>
              <p style={styles.sectionText}>{editingOcId ? "Actualice la cabecera y las posiciones registradas." : "Registre la cabecera y las posiciones antes de guardar."}</p>
              <p style={{ ...styles.sectionText, fontSize: 12, color: "#475569" }}>
                El sistema registra auditoria automatica de cabecera y posiciones al guardar cambios.
              </p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
              <div style={{ display: "flex", gap: 12 }}>
                <SummaryCard label="Subtotal" value={formatMonto4(draftTotals.subtotal)} />
                <SummaryCard label="IGV" value={formatMonto4(draftTotals.igv)} />
                <SummaryCard label="Total" value={formatMonto4(draftTotals.total)} />
                <SummaryCard label="Peso" value={formatMoney(draftTotals.peso)} />
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button type="button" onClick={saveDraft} disabled={saving} style={styles.primaryButton}>
                  {saving ? "Guardando..." : editingOcId ? "Actualizar" : "Guardar"}
                </button>
              </div>
            </div>
          </div>


          {/* Nueva disposiciÒ�� �"Ò�a�³n de campos de cabecera */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4, marginBottom: 0 }}>
            <Field>
              <Label>Solicitante</Label>
              <SolicitanteTypeahead
                options={solicitanteOptions}
                selectedValue={draft.solicitante}
                onSelect={(value) => {
                  setDraft((prev) => ({
                    ...prev,
                    solicitante: value,
                    gestor: "",
                    validador: "",
                  }));
                  const idSolicitante = Number(value);
                  if (Number.isFinite(idSolicitante) && idSolicitante > 0) {
                    void cargarOpcionesDependientesSolicitante(idSolicitante);
                  }
                }}
                placeholder="Seleccione..."
              />
            </Field>
            <Field style={{ display: "none" }}>
              <Label>Gestor</Label>
              <select
                disabled={!draft.solicitante}
                value={draft.gestor}
                onChange={(event) => setDraft((prev) => ({ ...prev, gestor: event.target.value }))}
                style={styles.input}
              >
                <option value="">Seleccione...</option>
                {gestorOptions.map((option) => (
                  <option key={`gest-${normalizeOptionValue(option)}`} value={normalizeOptionValue(option)}>{option.label}</option>
                ))}
              </select>
            </Field>
            <Field>
              <Label>Validador</Label>
              <select disabled={!draft.solicitante} value={draft.validador} onChange={(event) => setDraft((prev) => ({ ...prev, validador: event.target.value }))} style={styles.input}>
                <option value="">Seleccione...</option>
                {validadoresRegistroOptions.map((option) => (
                  <option key={`val-${normalizeOptionValue(option)}`} value={normalizeOptionValue(option)}>{option.label}</option>
                ))}
              </select>
            </Field>
            <Field style={{ position: "relative" }}>
              <Label>Responsable</Label>
              <ResponsableTypeahead
                options={responsableOptions}
                selectedId={draft.responsable}
                onSelect={(id) => setDraft((prev) => ({ ...prev, responsable: id }))}
                placeholder="Seleccione..."
              />
            </Field>
          </div>

          {/* ObservaciÒ�� �"Ò�a�³n oculta, pero el valor se mantiene en draft.observacion */}
          <Field style={{ display: "none" }}>
            <Label>ObservaciÒ�� �"Ò�a�³n</Label>
            <textarea value={draft.observacion} readOnly style={styles.textarea} />
          </Field>


          <div style={styles.segmentHeader}>
            <h3 style={styles.subTitle}>Detalle de la orden de compra</h3>
            <span style={styles.sectionText}>
              {(() => {
                const responsable = responsableOptions.find(r => String(r.idEmpleado) === draft.responsable);
                if (!responsable) return "";
                // Concatenar informaciÒ�� �"Ò�a�³n relevante de la cuenta
                let info = `Banco: ${responsable.nombreBanco || ""}`;
                if (responsable.nombreCta) info += `, Tipo Cta: ${responsable.nombreCta}`;
                if (responsable.cuenta) info += `, Cta: ${responsable.cuenta}`;
                if (responsable.cuentaInter) info += `, CCI: ${responsable.cuentaInter}`;
                if (responsable.nroDocumento) info += `, Nro Doc: ${responsable.nroDocumento}`;
                return info;
              })()}
            </span>
          </div>


          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 0 }}>
            <div style={{ flex: 3, minWidth: 0 }}>
              <MemoFiltroOperativoLookup value={detalleForm.filtroOperativo} onChange={handleFiltroOperativoChange} filtroInputRef={filtroInputRef} />
            </div>
            <Field style={{ flex: 1, minWidth: 220, marginTop: 0 }}>
              <Label>Detalle</Label>
              <BufferedTextArea
                value={detalleForm.detalle}
                onBlur={syncDetalleBuffer}
                onValueChange={handleDetalleInputChange}
                style={{ ...styles.textarea, minHeight: 60, height: 60, resize: 'vertical', width: '100%' }}
              />
            </Field>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8, marginTop: 6 }}>
            <Field>
              <Label>Comprobante</Label>
              <select value={draft.comprobante} onChange={(event) => cambiarCondicionCabecera("comprobante", event.target.value)} style={styles.input}>
                <option value="">Seleccione...</option>
                {comprobanteOptions.map((option) => (
                  <option key={`comp-${normalizeOptionValue(option)}`} value={normalizeOptionValue(option)}>{option.label}</option>
                ))}
              </select>
            </Field>
            <Field>
              <Label>Tipo de pago</Label>
              <select value={draft.formaPago} onChange={(event) => cambiarCondicionCabecera("formaPago", event.target.value)} style={styles.input}>
                <option value="">Seleccione...</option>
                {tipoPagoOptions.map((option) => (
                  <option key={`pago-${normalizeOptionValue(option)}`} value={normalizeOptionValue(option)}>{option.label}</option>
                ))}
              </select>
            </Field>
            <Field>
              <Label>Moneda</Label>
              <select value={draft.moneda} onChange={(event) => cambiarCondicionCabecera("moneda", event.target.value)} style={styles.input}>
                <option value="">Seleccione...</option>
                {monedaOptions.map((option) => (
                  <option key={`mon-${normalizeOptionValue(option)}`} value={normalizeOptionValue(option)}>{option.label}</option>
                ))}
              </select>
            </Field>
            <Field>
              <Label>Dias de pago</Label>
              <BufferedNumberInput
                type="number"
                min="0"
                value={draft.diasPago}
                onBlur={syncDraftBuffer}
                onValueChange={handleDiasPagoInputChange}
                style={styles.input}
              />
            </Field>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr) auto", gap: 4, alignItems: "start", marginTop: 0 }}>
            <Field>
              <Label>Cantidad</Label>
              <BufferedNumberInput
                type="number"
                min="0"
                step="0.01"
                value={detalleForm.cantidad}
                onBlur={syncDetalleBuffer}
                onValueChange={handleCantidadInputChange}
                style={styles.input2}
              />
            </Field>
            <Field>
              <Label>Precio unitario</Label>
              <BufferedNumberInput
                type="number"
                min="0"
                step="0.0001"
                value={detalleForm.precioUnitario}
                onBlur={syncDetalleBuffer}
                onValueChange={handlePrecioUnitarioInputChange}
                style={styles.input2}
              />
            </Field>
            <Field>
              <Label>Subtotal</Label>
              <input type="text" readOnly value={formatMonto4(toNumber(cantidadInputRef.current) * toNumber(precioUnitarioInputRef.current))} style={{ ...styles.input2, background: "#F8FAFC" }} />
            </Field>
            <Field>
              <Label>IGV</Label>
              {(() => {
                const subtotal = toNumber(cantidadInputRef.current) * toNumber(precioUnitarioInputRef.current);
                const igv = subtotal * tasaIgvPorComprobante(draft.comprobante);
                return (
                  <input type="text" readOnly value={formatMonto4(igv)} style={{ ...styles.input2, background: "#F8FAFC" }} />
                );
              })()}
            </Field>
            <Field>
              <Label>Peso</Label>
              <BufferedNumberInput
                type="number"
                min="0"
                step="0.01"
                value={detalleForm.peso}
                onBlur={syncDetalleBuffer}
                onValueChange={handlePesoInputChange}
                style={styles.input2}
              />
            </Field>
            {/* OC cliente */}
            <Field style={{ minWidth: 180, maxWidth: 300, width: '100%' }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Label>OC cliente</Label>
                <input
                  type="checkbox"
                  checked={detalleForm.tieneOcCliente}
                  onChange={(event) => setDetalleForm((prev) => ({
                    ...prev,
                    tieneOcCliente: event.target.checked,
                    ocClienteArchivo: event.target.checked ? prev.ocClienteArchivo : null,
                    ocClienteNombre: event.target.checked ? prev.ocClienteNombre : "",
                    imgOc: event.target.checked ? prev.imgOc : "",
                  }))}
                />
              </div>
              <div style={{ ...styles.fileBox, minWidth: 180, maxWidth: 220, width: '100%' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <label htmlFor="ocClienteFileInput" style={{ display: 'inline-flex', alignItems: 'center', cursor: detalleForm.tieneOcCliente ? 'pointer' : 'not-allowed', opacity: detalleForm.tieneOcCliente ? 1 : 0.5 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: '50%', background: '#E0E7FF', color: '#4338CA', fontSize: 20, border: '1px solid #CBD5E1' }}>
                      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24"><path fill="currentColor" d="M16.5 6.5l-1.71-1.79A.996.996 0 0 0 14 4H6c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8c0-.26-.1-.52-.29-.71L16.5 6.5zM12 17c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4zm0-6.5A2.5 2.5 0 1 0 14.5 13 2.5 2.5 0 0 0 12 10.5z"/></svg>
                    </span>
                    <input
                      id="ocClienteFileInput"
                      type="file"
                      accept={archivoOcAccept}
                      disabled={!detalleForm.tieneOcCliente}
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null;
                        setDetalleForm((prev) => ({
                          ...prev,
                          ocClienteArchivo: file,
                          ocClienteNombre: file?.name ?? "",
                          imgOc: file ? "" : prev.imgOc,
                        }));
                      }}
                      style={{ display: 'none' }}
                    />
                  </label>
                  {detalleForm.ocClienteNombre ? (
                    <span style={styles.fileName}>{detalleForm.ocClienteNombre}</span>
                  ) : null}
                </div>
              </div>
            </Field>
            {/* Presupuesto */}
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, minWidth: 180, maxWidth: 300, width: '100%' }}>
              <Field style={{ flex: 1, marginBottom: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Label>Presupuesto</Label>
                  <input
                    type="checkbox"
                    checked={detalleForm.tienePresupuesto}
                    onChange={(event) => setDetalleForm((prev) => ({
                      ...prev,
                      tienePresupuesto: event.target.checked,
                      presupuestoArchivo: event.target.checked ? prev.presupuestoArchivo : null,
                      presupuestoNombre: event.target.checked ? prev.presupuestoNombre : "",
                      imgPresupuesto: event.target.checked ? prev.imgPresupuesto : "",
                    }))}
                  />
                </div>
                <div style={{ ...styles.fileBox, minWidth: 0, maxWidth: '100%', width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <label htmlFor="presupuestoFileInput" style={{ display: 'inline-flex', alignItems: 'center', cursor: detalleForm.tienePresupuesto ? 'pointer' : 'not-allowed', opacity: detalleForm.tienePresupuesto ? 1 : 0.5 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: '50%', background: '#E0E7FF', color: '#4338CA', fontSize: 20, border: '1px solid #CBD5E1' }}>
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24"><path fill="currentColor" d="M16.5 6.5l-1.71-1.79A.996.996 0 0 0 14 4H6c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8c0-.26-.1-.52-.29-.71L16.5 6.5zM12 17c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4zm0-6.5A2.5 2.5 0 1 0 14.5 13 2.5 2.5 0 0 0 12 10.5z"/></svg>
                      </span>
                      <input
                        id="presupuestoFileInput"
                        type="file"
                        accept={archivoOcAccept}
                        disabled={!detalleForm.tienePresupuesto}
                        onChange={(event) => {
                          const file = event.target.files?.[0] ?? null;
                          setDetalleForm((prev) => ({
                            ...prev,
                            presupuestoArchivo: file,
                            presupuestoNombre: file?.name ?? "",
                            imgPresupuesto: file ? "" : prev.imgPresupuesto,
                          }));
                        }}
                        style={{ display: 'none' }}
                      />
                    </label>
                    {detalleForm.presupuestoNombre ? (
                      <span style={styles.fileName}>{detalleForm.presupuestoNombre}</span>
                    ) : null}
                  </div>
                </div>
              </Field>
              <button type="button" onClick={upsertDetalle} style={styles.primaryButton}>
                {editingDetalleId ? "Actualizar posiciÃ³n" : "Agregar"}
              </button>
              <button
                type="button"
                onClick={() => masivoInputRef.current?.click()}
                style={styles.secondaryButton}
              >
                Masivo
              </button>
              <input
                ref={masivoInputRef}
                type="file"
                accept=".xlsx,.xls"
                style={{ display: "none" }}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void cargarDetalleMasivo(file);
                }}
              />
            </div>
          </div>

                  

          {false ? (
          <div style={styles.tableWrap}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Acciones</th>
                  <th style={styles.th}>Fila</th>
                  <th style={styles.th}>Cliente</th>
                  <th style={styles.th}>Proyecto</th>
                  <th style={styles.th}>Site</th>
                  <th style={styles.th}>Tipo trabajo</th>
                  <th style={styles.th}>OT</th>
                  <th style={styles.th}>Tarea</th>
                  <th style={styles.th}>Detalle</th>
                  <th style={styles.th}>Comprobante</th>
                  <th style={styles.th}>Tipo de pago</th>
                  <th style={styles.th}>Moneda</th>
                  <th style={styles.th}>Dias de pago</th>
                  <th style={styles.th}>Cantidad</th>
                  <th style={styles.th}>Precio unit.</th>
                  <th style={styles.th}>Subtotal</th>
                  <th style={styles.th}>IGV</th>
                  <th style={styles.th}>Total</th>
                  <th style={styles.th}>Estado</th>
                </tr>
              </thead>
              <tbody>
                {draft.detalles.length === 0 ? (
                  <tr>
                    <td style={styles.td} colSpan={19}>No hay posiciones registradas.</td>
                  </tr>
                ) : (
                  draft.detalles.map((item, index) => {
                    const subtotal = toNumber(item.cantidad) * toNumber(item.precioUnitario);
                    const igv = subtotal * tasaIgvPorComprobante(item.comprobante);
                    const total = subtotal + igv;

                    return (
                      <tr key={`top-${item.tempId}`} style={styles.tr}>
                        <td style={styles.td}>
                          <div style={{ display: "flex", gap: 8 }}>
                            <button type="button" style={styles.smallActionButton} onClick={() => editDetalle(item)}>Editar</button>
                            <button type="button" style={styles.smallDangerButton} disabled={isAccepted || Boolean(editingOcId)} onClick={() => solicitarEliminarDetalle(item.tempId)}>Rechazar</button>
                          </div>
                        </td>
                        <td style={styles.td}>{index + 1}</td>
                        <td style={styles.td}>{item.filtroOperativo.filtro?.nombreCliente ?? ""}</td>
                        <td style={styles.td}>{item.filtroOperativo.filtro?.nombreProyecto ?? ""}</td>
                        <td style={styles.td}>{item.filtroOperativo.filtro?.nombreSite ?? ""}</td>
                        <td style={styles.td}>{item.filtroOperativo.tipoTrabajo?.tipoTrabajo ?? item.filtroOperativo.filtro?.tipoTrabajo ?? ""}</td>
                        <td style={styles.td}>{item.filtroOperativo.ot?.ot ?? item.filtroOperativo.filtro?.ot ?? ""}</td>
                        <td style={styles.td}>{item.filtroOperativo.tarea?.tarea ?? ""}</td>
                        <td style={styles.td}>{item.detalle}</td>
                        <td style={styles.td}>{getOptionLabel(comprobanteOptions, item.comprobante)}</td>
                        <td style={styles.td}>{getOptionLabel(tipoPagoOptions, item.formaPago)}</td>
                        <td style={styles.td}>{getOptionLabel(monedaOptions, item.moneda)}</td>
                        <td style={styles.td}>{item.diasPago}</td>
                        <td style={styles.td}>{formatMoney(toNumber(item.cantidad))}</td>
                        <td style={styles.td}>{formatPrecioUnitario(toNumber(item.precioUnitario))}</td>
                        <td style={styles.td}>{formatMonto4(subtotal)}</td>
                        <td style={styles.td}>{formatMonto4(igv)}</td>
                        <td style={styles.td}>{formatMonto4(total)}</td>
                        <td style={styles.td}>{[item.ocClienteNombre || item.imgOc ? "OC cliente" : "", item.presupuestoNombre || item.imgPresupuesto ? "Presupuesto" : ""].filter(Boolean).join(" / ")}</td>
                    <td style={styles.td}>{editingDetalleId === item.tempId ? "En ediciÃ³n" : "Pendiente"}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          ) : null}
          {resultadoEliminar ? (
            <div role="status" style={resultadoEliminar.tipo === "exito" ? styles.successBanner : styles.errorBanner}>
              {resultadoEliminar.texto}
            </div>
          ) : null}
          <DraftDetalleTable
            detalles={draft.detalles}
            editingDetalleId={editingDetalleId}
            isAccepted={isAccepted || eliminandoDetalle}
            comprobanteOptions={comprobanteOptions}
            tipoPagoOptions={tipoPagoOptions}
            monedaOptions={monedaOptions}
            onEdit={editDetalle}
            onRemove={solicitarEliminarDetalle}
            onDetalleClick={setDetalleCompleto}
          />

          {/* Resumen de montos movido a la cabecera */}

          {/* Segmento duplicado eliminado */}

          {false ? (
          <div style={styles.tableWrap}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Acciones</th>
                  <th style={styles.th}>Fila</th>
                  <th style={styles.th}>Cliente</th>
                  <th style={styles.th}>Proyecto</th>
                  <th style={styles.th}>Site</th>
                  <th style={styles.th}>Trabajo</th>
                  <th style={styles.th}>OT</th>
                  <th style={styles.th}>Tarea</th>
                  <th style={styles.th}>Detalle</th>
                  <th style={styles.th}>Cantidad</th>
                  <th style={styles.th}>Precio unit.</th>
                  <th style={styles.th}>Subtotal</th>
                  <th style={styles.th}>IGV</th>
                  <th style={styles.th}>Total</th>
                  <th style={styles.th}>Peso</th>
                  <th style={styles.th}>Estado</th>
                </tr>
              </thead>
              <tbody>
                {draft.detalles.length === 0 ? (
                  <tr><td style={styles.td} colSpan={12}>No hay posiciones registradas.</td></tr>
                ) : (
                  draft.detalles.map((item) => (
                    <tr key={item.tempId} style={styles.tr}>
                      <td style={styles.td}>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button type="button" style={styles.smallActionButton} onClick={() => editDetalle(item)}>Editar</button>
                          <button type="button" style={styles.smallDangerButton} disabled={isAccepted} onClick={() => solicitarEliminarDetalle(item.tempId)}>Rechazar</button>
                        </div>
                      </td>
                      <td style={styles.td}>{item.filtroOperativo.filtro?.nombreCliente ?? ""}</td>
                      <td style={styles.td}>{item.filtroOperativo.filtro?.nombreProyecto ?? ""}</td>
                      <td style={styles.td}>{item.filtroOperativo.filtro?.nombreSite ?? ""}</td>
                      <td style={styles.td}>{item.filtroOperativo.tipoTrabajo?.tipoTrabajo ?? item.filtroOperativo.filtro?.tipoTrabajo ?? ""}</td>
                      <td style={styles.td}>{item.filtroOperativo.ot?.ot ?? item.filtroOperativo.filtro?.ot ?? ""}</td>
                      <td style={styles.td}>{item.filtroOperativo.tarea?.tarea ?? ""}</td>
                      <td style={styles.td}>{item.detalle}</td>
                      <td style={styles.td}>{formatMoney(toNumber(item.cantidad))}</td>
                      <td style={styles.td}>{formatPrecioUnitario(toNumber(item.precioUnitario))}</td>
                      <td style={styles.td}>{formatMonto4(toNumber(item.cantidad) * toNumber(item.precioUnitario))}</td>
                      <td style={styles.td}>{formatMoney(toNumber(item.peso))}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          ) : null}

          {/* Grid duplicado eliminado */}
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function RecibosOrdenCompraTable({
  rows,
  loading,
  emptyText,
  selectable,
  hideIgvAndTotal = false,
  selectedIds,
  onToggle,
  onDetalleClick,
  onCorrelativoClick,
}: {
  rows: OrdenCompraReciboDto[];
  loading: boolean;
  emptyText: string;
  selectable: boolean;
  hideIgvAndTotal?: boolean;
  selectedIds: number[];
  onToggle: (correlativo: number, checked: boolean) => void;
  onDetalleClick: (detalle: string) => void;
  onCorrelativoClick?: (recibo: OrdenCompraReciboDto) => void;
}) {
  const columns: GridColumn<OrdenCompraReciboDto>[] = [
    {
      dataField: "correlativo",
      caption: "Correlativo",
      dataType: "number",
      width: 100,
      alignment: "left",
      cellRender: (_value, item) =>
        onCorrelativoClick ? (
          <a
            href={`#recibo-${item.correlativo}`}
            style={styles.correlativoLink}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onCorrelativoClick(item);
            }}
            aria-label={`Visualizar gasto ${item.correlativo}`}
          >
            {item.correlativo}
          </a>
        ) : (
          item.correlativo
        ),
    },
    { dataField: "fecIngreso", caption: "Fecha", dataType: "date", width: 100 },
    { dataField: "subtotal", caption: "Subtotal", dataType: "number", width: 100, cellRender: (_value, item) => formatMoney(item.subtotal) },
    ...(hideIgvAndTotal
      ? []
      : [
          { dataField: "igv", caption: "IGV", dataType: "number", width: 90, cellRender: (_value: unknown, item: OrdenCompraReciboDto) => formatMoney(item.igv) },
          { dataField: "total", caption: "Total", dataType: "number", width: 100, cellRender: (_value: unknown, item: OrdenCompraReciboDto) => formatMoney(item.total) },
        ] as GridColumn<OrdenCompraReciboDto>[]),
    { dataField: "moneda", caption: "Moneda", width: 90, calculateCellValue: (item) => item.moneda || "-" },
    {
      dataField: "detalle",
      caption: "Detalle",
      width: 240,
      calculateCellValue: (item) => item.detalle ?? "",
      cellRender: (_value, item) => (
        <button
          type="button"
          style={styles.truncatedCellButton}
          title={item.detalle ?? ""}
          onClick={(event) => {
            event.stopPropagation();
            onDetalleClick(item.detalle ?? "");
          }}
        >
          {item.detalle ?? ""}
        </button>
      ),
    },
    { dataField: "comprobante", caption: "Comprobante", width: 130, calculateCellValue: (item) => item.comprobante ?? "" },
    { dataField: "responsable", caption: "Responsable", width: 180, calculateCellValue: (item) => item.responsable ?? "" },
    { dataField: "nroDocumento", caption: "Nro. documento", width: 130, calculateCellValue: (item) => item.nroDocumento ?? "" },
    { dataField: "estado", caption: "Estado", width: 110, calculateCellValue: (item) => item.estado ?? "" },
    { dataField: "tarea", caption: "Tarea", width: 140, calculateCellValue: (item) => item.tarea ?? "" },
  ];

  return (
    <DataGridPro<OrdenCompraReciboDto>
      dataSource={rows}
      keyExpr="correlativo"
      columns={columns}
      height="calc(var(--app-vh) - 540px)"
      loading={loading}
      noDataText={emptyText}
      selection={selectable ? "multiple" : "none"}
      selectedKeys={selectedIds.map(String)}
      onSelectionChanged={(keys) => {
        // El grid informa el conjunto completo; la pantalla trabaja con altas y bajas por recibo.
        const siguiente = new Set(keys.map(Number));
        const anterior = new Set(selectedIds);
        siguiente.forEach((correlativo) => {
          if (!anterior.has(correlativo)) onToggle(correlativo, true);
        });
        anterior.forEach((correlativo) => {
          if (!siguiente.has(correlativo)) onToggle(correlativo, false);
        });
      }}
      paging={{ pageSize: 100, pageSizes: [50, 100, 250, 500] }}
      allowExport={false}
      showGroupPanel={false}
      showFilterRow={false}
      rowAlternation={false}
      rowPadding="4px 8px"
    />
  );
}

function ReciboDetallePanel({
  recibo,
  onClose,
}: {
  recibo: OrdenCompraReciboDto;
  onClose: () => void;
}) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const [activeTab, setActiveTab] = useState<"principal" | "detalle-sitio">("detalle-sitio");
  const inputStyle: React.CSSProperties = { width: "100%", height: 38, padding: "0 10px", border: "1px solid #D1D5DB", borderRadius: 8, background: "#F8FAFC", color: "#334155", boxSizing: "border-box", fontSize: 11 };
  const labelStyle: React.CSSProperties = { display: "block", marginBottom: 4, fontSize: 10, fontWeight: 800, color: "#475569" };
  const valueOrDash = (value?: string | null) => value?.trim() || "-";
  const filterLabel = [recibo.cliente, recibo.proyecto, recibo.site].filter(Boolean).join(" · ") || "-";

  return (
    <div style={styles.sidePanelOverlay} onMouseDown={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="recibo-detalle-title"
        style={{ width: "min(1280px, 94vw)", maxWidth: "100%", height: "100%", padding: 24, background: "#FFFFFF", boxSizing: "border-box", overflowY: "auto", boxShadow: "-8px 0 24px rgba(0,0,0,0.12)" }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 20 }}>
          <div>
            <h2 id="recibo-detalle-title" style={{ margin: 0, fontSize: 24, color: "#17143A" }}>Visualizar gasto · ID: {recibo.correlativo}</h2>
            <p style={{ margin: "8px 0 0", color: "#6B7280", fontSize: 13 }}>Complete la información del gasto.</p>
            <p style={{ margin: "6px 0 0", color: "#475569", fontSize: 12 }}>El sistema registra auditoría automática por sección al guardar o rechazar cambios.</p>
          </div>
          <button type="button" style={{ border: "none", background: "#F3F4F6", color: "#17143A", width: 34, height: 34, borderRadius: 8, cursor: "pointer", fontSize: 22, lineHeight: "22px" }} onClick={onClose} aria-label="Cerrar">×</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "minmax(280px, 1.4fr) minmax(130px, .45fr) minmax(130px, .45fr)", gap: 10, alignItems: "end" }}>
          <label><span style={labelStyle}>Filtro</span><input readOnly value={filterLabel} style={inputStyle} /></label>
          <label><span style={labelStyle}>Trabajo</span><input readOnly value={valueOrDash(recibo.tipoTrabajo)} style={inputStyle} /></label>
          <label><span style={labelStyle}>OT</span><input readOnly value={valueOrDash(recibo.ot)} style={inputStyle} /></label>
          <label style={{ gridColumn: "1 / span 2" }}><span style={labelStyle}>Tarea</span><input readOnly value={valueOrDash(recibo.tarea)} style={inputStyle} /></label>
        </div>

        <nav aria-label="Secciones del gasto" style={{ display: "flex", gap: 8, borderBottom: "1px solid #E2E8F0", marginTop: 16, marginBottom: 16 }}>
          {[{ key: "principal" as const, label: "Datos principales" }, { key: "detalle-sitio" as const, label: "Detalle del sitio" }].map((tab) => {
            const active = activeTab === tab.key;
            return <button key={tab.key} type="button" onClick={() => setActiveTab(tab.key)} style={{ border: "none", borderBottom: `2px solid ${active ? "#6E4CCB" : "transparent"}`, background: "transparent", color: active ? "#5B35B5" : "#64748B", padding: "10px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>{tab.label}</button>;
          })}
        </nav>

        {activeTab === "principal" ? (
          <section style={{ border: "1px solid #E2E8F0", borderRadius: 12, background: "#F8FAFC", padding: 16 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 14, color: "#17143A" }}>Datos principales</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
              {[["Cliente", recibo.cliente], ["Proyecto", recibo.proyecto], ["Site", recibo.site], ["Fecha de ingreso", formatDate(recibo.fecIngreso)], ["Estado", recibo.estado], ["Nro. documento", recibo.nroDocumento]].map(([label, value]) => (
                <div key={label}><span style={labelStyle}>{label}</span><strong style={{ fontSize: 12, color: "#1E293B" }}>{valueOrDash(value)}</strong></div>
              ))}
            </div>
          </section>
        ) : (
          <section style={{ display: "grid", gap: 12 }}>
            <label><span style={labelStyle}>Responsable</span><input readOnly value={valueOrDash(recibo.responsable)} style={inputStyle} /></label>
            <label><span style={labelStyle}>Cuenta</span><input readOnly value={valueOrDash(recibo.cuenta)} style={inputStyle} /></label>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 12 }}>
              <label><span style={labelStyle}>Detalle</span><textarea readOnly value={valueOrDash(recibo.detalle)} style={{ ...inputStyle, height: 110, padding: 10, resize: "none" }} /></label>
              <label><span style={labelStyle}>Comentario</span><textarea readOnly value={valueOrDash(recibo.comentario)} style={{ ...inputStyle, height: 110, padding: 10, resize: "none" }} /></label>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
              <label><span style={labelStyle}>Bien</span><input readOnly value={valueOrDash(recibo.bien)} style={inputStyle} /></label>
              <label><span style={labelStyle}>Comprobante</span><input readOnly value={valueOrDash(recibo.comprobante)} style={inputStyle} /></label>
              <label><span style={labelStyle}>Serie</span><input readOnly value={valueOrDash(recibo.serie)} style={inputStyle} /></label>
              <label><span style={labelStyle}>Tipo de pago</span><input readOnly value={valueOrDash(recibo.tipoPago)} style={inputStyle} /></label>
              <label><span style={labelStyle}>Subtotal</span><input readOnly value={formatMoney(recibo.subtotal)} style={inputStyle} /></label>
              <label><span style={labelStyle}>IGV</span><input readOnly value={formatMoney(recibo.igv)} style={inputStyle} /></label>
              <label><span style={labelStyle}>Total</span><input readOnly value={formatMoney(recibo.total)} style={inputStyle} /></label>
              <label><span style={labelStyle}>Moneda</span><input readOnly value={valueOrDash(recibo.moneda)} style={inputStyle} /></label>
              <label><span style={labelStyle}>Estado</span><input readOnly value={valueOrDash(recibo.estado)} style={inputStyle} /></label>
              <label><span style={labelStyle}>Fecha emisión</span><input readOnly value={formatDate(recibo.fechaEmision || recibo.fecIngreso)} style={inputStyle} /></label>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
              <label><span style={labelStyle}>Solicitante</span><input readOnly value={valueOrDash(recibo.solicitante)} style={inputStyle} /></label>
              <label><span style={labelStyle}>Gestor</span><input readOnly value={valueOrDash(recibo.gestor)} style={inputStyle} /></label>
              <label><span style={labelStyle}>Validador</span><input readOnly value={valueOrDash(recibo.validador)} style={inputStyle} /></label>
            </div>
          </section>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}><button type="button" style={styles.secondaryButton} onClick={onClose}>Cerrar</button></div>
      </aside>
    </div>
  );
}

function Field({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return <div style={{ display: "flex", flexDirection: "column", gap: 3, ...style }}>{children}</div>;
}

function ArchivoButton({ codigo, label }: { codigo?: string | null; label: string }) {
  const codigoLimpio = codigo?.trim();
  const [loading, setLoading] = useState(false);

  return (
    <button
      type="button"
      disabled={!codigoLimpio || loading}
      style={codigoLimpio ? styles.smallActionButton : styles.smallDisabledButton}
      onClick={async () => {
        if (!codigoLimpio) return;
        setLoading(true);
        try {
          // Primero SharePoint (ruta); si es un código numérico, gestor del sistema antiguo.
          await abrirAdjunto(codigoLimpio);
        } catch {
          window.alert("No se pudo abrir el archivo adjunto.");
        } finally {
          setLoading(false);
        }
      }}
    >
      {loading ? "Abriendo..." : label}
    </button>
  );
}

function AttachmentButton({ codigo, archivo, label }: { codigo?: string | null; archivo?: File | null; label: string }) {
  if (codigo) return <ArchivoButton codigo={codigo} label={label} />;
  return (
    <button
      type="button"
      style={styles.smallActionButton}
      title={label}
      aria-label={label}
      onClick={() => { if (archivo) window.open(URL.createObjectURL(archivo), "_blank", "noopener,noreferrer"); }}
    >
      📎
    </button>
  );
}

function ValidationBadge({ value }: { value?: number | null }) {
  const registrado = Boolean(value && value > 0);
  return (
    <span style={registrado ? styles.validationBadgeOk : styles.validationBadgePending}>
      {registrado ? `Registrado (${value})` : "Pendiente"}
    </span>
  );
}

function StepItem({ label, value, status }: { label: string; value: string; status: "done" | "current" | "open" }) {
  const dotStyle =
    status === "done"
      ? ocV1Styles.stepDotDone
      : status === "current"
        ? ocV1Styles.stepDotCurrent
        : ocV1Styles.stepDot;

  return (
    <div style={{ ...ocV1Styles.step, ...(status === "current" ? ocV1Styles.stepCurrent : {}) }}>
      <span style={dotStyle}>{value}</span>
      {label}
    </div>
  );
}

function OcHistoryFooter({ cabecera }: { cabecera: OrdenCompraCabeceraDto }) {
  const nivelPendiente = getNivelPendiente(cabecera);
  const cerrada = nivelPendiente >= 4 || (cabecera.estado ?? "").toLowerCase().includes("aprobado");

  return (
    <div style={ocV1Styles.historyFooter}>
      <div style={ocV1Styles.stepper}>
        <StepItem label="Registro" status="done" value="Ò¢�&�Sâ���" />
        <div style={ocV1Styles.stepLine} />
        <StepItem label="1ra validación" status={cabecera.idAprobador1 ? "done" : nivelPendiente === 1 ? "current" : "open"} value="1" />
        <div style={ocV1Styles.stepLine} />
        <StepItem label="2da validación" status={cabecera.idAprobador2 ? "done" : nivelPendiente === 2 ? "current" : "open"} value="2" />
        <div style={ocV1Styles.stepLine} />
        <StepItem label="3ra validación" status={cabecera.idAprobador3 ? "done" : nivelPendiente === 3 ? "current" : "open"} value="3" />
        <div style={ocV1Styles.stepLine} />
        <StepItem label="Cerrada" status={cerrada ? "done" : "open"} value="Ò¢�&�Sâ���" />
      </div>
    </div>
  );
}


type ApprovalValidatorMultiFilterProps = {
  label: string;
  options: string[];
  selected: string[];
  onChange: React.Dispatch<React.SetStateAction<string[]>>;
};

const ApprovalValidatorMultiFilter = React.memo(function ApprovalValidatorMultiFilter({
  label,
  options,
  selected,
  onChange,
}: ApprovalValidatorMultiFilterProps) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open]);

  const visibleOptions = useMemo(
    () => options.filter((option) => option.toLowerCase().includes(filter.trim().toLowerCase())),
    [filter, options]
  );

  const caption = selected.length === 0
    ? `Todos los ${label.toLowerCase()}`
    : selected.length === 1
      ? selected[0]
      : `${selected.length} ${label.toLowerCase()}`;

  return (
    <div ref={ref} style={ocV1Styles.stageValidatorFilter}>
      <button type="button" style={ocV1Styles.stageValidatorFilterButton} onClick={() => setOpen((prev) => !prev)} title={caption}>
        <span style={ocV1Styles.stageValidatorFilterText}>{caption}</span>
        <span aria-hidden="true">��</span>
      </button>
      {open ? (
        <div style={ocV1Styles.stageValidatorDropdown}>
          <div style={ocV1Styles.stageValidatorDropdownHeader}>
            <strong>{label}</strong>
            <button type="button" style={styles.clearInlineButton} onClick={() => onChange([])}>Limpiar</button>
          </div>
          <input
            type="text"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Buscar opciÃ³n..."
            style={styles.columnFilterInput}
          />
          <label style={styles.columnFilterItem}>
            <input type="checkbox" checked={selected.length === 0} onChange={() => onChange([])} />
            <span>Todos</span>
          </label>
          <div style={ocV1Styles.stageValidatorOptions}>
            {visibleOptions.map((option) => {
              const checked = selected.includes(option);
              return (
                <label key={option} style={styles.columnFilterItem} title={option}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onChange((prev) => checked ? prev.filter((item) => item !== option) : [...prev, option])}
                  />
                  <span>{option}</span>
                </label>
              );
            })}
            {visibleOptions.length === 0 ? <div style={ocV1Styles.stageValidatorEmpty}>Sin opciones</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
});

const ApprovalQuickSearch = React.memo(function ApprovalQuickSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (inputRef.current && inputRef.current.value !== value) {
      inputRef.current.value = value;
    }
  }, [value]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    []
  );

  return (
    <input
      ref={inputRef}
      type="search"
      defaultValue={value}
      onChange={(event) => {
        const nextValue = event.currentTarget.value;
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
        }
        timerRef.current = window.setTimeout(() => {
          onChange(nextValue);
        }, 250);
      }}
      placeholder={placeholder}
      style={ocV1Styles.stageSearch}
    />
  );
});

const BufferedTextArea = React.memo(function BufferedTextArea({
  value,
  onValueChange,
  onBlur,
  style,
}: {
  value: string;
  onValueChange: (value: string) => void;
  onBlur?: () => void;
  style?: React.CSSProperties;
}) {
  const [localValue, setLocalValue] = useState(value);

  useEffect(() => {
    setLocalValue(value);
    onValueChange(value);
  }, [value]);

  return (
    <textarea
      value={localValue}
      onBlur={onBlur}
      onChange={(event) => {
        const nextValue = event.target.value;
        setLocalValue(nextValue);
        onValueChange(nextValue);
      }}
      style={style}
    />
  );
});

const BufferedNumberInput = React.memo(function BufferedNumberInput({
  value,
  onValueChange,
  onBlur,
  style,
  ...props
}: {
  value: string;
  onValueChange: (value: string) => void;
  onBlur?: () => void;
  style?: React.CSSProperties;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "style">) {
  const [localValue, setLocalValue] = useState(value);

  useEffect(() => {
    setLocalValue(value);
    onValueChange(value);
  }, [value]);

  return (
    <input
      {...props}
      value={localValue}
      onBlur={onBlur}
      onChange={(event) => {
        const nextValue = event.target.value;
        setLocalValue(nextValue);
        onValueChange(nextValue);
      }}
      style={style}
    />
  );
});

const SolicitanteTypeahead = React.memo(function SolicitanteTypeahead({
  options,
  selectedValue,
  onSelect,
  placeholder,
  clearable = false,
}: {
  options: ConstanteOption[];
  selectedValue: string;
  onSelect: (value: string) => void;
  placeholder?: string;
  /** Al vaciar el texto se limpia la selección (filtros opcionales). */
  clearable?: boolean;
}) {
  const [inputValue, setInputValue] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);

  const selectedOption = useMemo(
    () => options.find((option) => normalizeOptionValue(option) === selectedValue) ?? null,
    [options, selectedValue]
  );

  useEffect(() => {
    setInputValue(selectedOption?.label ?? "");
  }, [selectedOption]);

  const filteredOptions = useMemo(() => {
    if (inputValue.trim() === "") {
      return options;
    }

    return options.filter((option) => matchesFlexibleSearch(option.label, inputValue));
  }, [inputValue, options]);

  const applySelection = useCallback((option: ConstanteOption) => {
    onSelect(normalizeOptionValue(option));
    setInputValue(option.label);
    setShowDropdown(false);
    setHighlightedIdx(-1);
  }, [onSelect]);

  return (
    <div style={{ position: "relative", width: "100%" }}>
      <input
        type="text"
        value={inputValue}
        onChange={(event) => {
          setInputValue(event.target.value);
          setShowDropdown(true);
          setHighlightedIdx(-1);
          if (clearable && event.target.value === "" && selectedValue) onSelect("");
        }}
        onFocus={() => {
          if (filteredOptions.length > 0) {
            setShowDropdown(true);
          }
        }}
        onBlur={() => setTimeout(() => setShowDropdown(false), 120)}
        onKeyDown={(event) => {
          if (filteredOptions.length === 0) return;

          if (event.key === "ArrowDown") {
            event.preventDefault();
            setHighlightedIdx((idx) => Math.min(idx + 1, filteredOptions.length - 1));
            setShowDropdown(true);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setHighlightedIdx((idx) => Math.max(idx - 1, 0));
            setShowDropdown(true);
          } else if (event.key === "Enter") {
            event.preventDefault();
            const option = highlightedIdx >= 0 ? filteredOptions[highlightedIdx] : filteredOptions[0];
            if (option) {
              applySelection(option);
            }
          }
        }}
        placeholder={placeholder}
        autoComplete="off"
        style={styles.input}
      />
      {showDropdown && filteredOptions.length > 0 ? (
        <div
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            right: 0,
            background: "#fff",
            border: "1px solid #ccc",
            zIndex: 1002,
            maxHeight: 180,
            overflowY: "auto",
          }}
        >
          {filteredOptions.map((option, idx) => (
            <div
              key={`solicitante-${normalizeOptionValue(option)}-${idx}`}
              style={{
                padding: 6,
                cursor: "pointer",
                background: idx === highlightedIdx ? "#e6f7ff" : undefined,
                fontSize: 11,
                lineHeight: 1.1,
              }}
              onMouseDown={() => applySelection(option)}
            >
              {option.label}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
});

const ResponsableTypeahead = React.memo(function ResponsableTypeahead({
  options,
  selectedId,
  onSelect,
  placeholder,
}: {
  options: EmpleadoCta[];
  selectedId: string;
  onSelect: (value: string) => void;
  placeholder?: string;
}) {
  const [inputValue, setInputValue] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  // Opción elegida por el usuario (fila exacta: un mismo empleado puede tener varias cuentas) y último id que
  // el propio componente envió al padre, para no reaccionar a sus propios cambios.
  const pickedRef = useRef<EmpleadoCta | null>(null);
  const lastEmittedRef = useRef<string | null>(null);

  const selectedOption = useMemo(
    () => options.find((emp) => String(emp.idEmpleado) === selectedId) ?? null,
    [options, selectedId]
  );

  // Sincroniza el texto solo cuando el valor cambia desde afuera (p. ej. al cargar una OC para editar). Los cambios
  // originados aquí (escribir, elegir) no deben reescribir ni vaciar lo que el usuario está viendo.
  useEffect(() => {
    if (lastEmittedRef.current === selectedId) return;
    lastEmittedRef.current = selectedId;
    const picked = pickedRef.current;
    if (picked && String(picked.idEmpleado) === selectedId) {
      setInputValue(buildResponsableDisplay(picked));
      return;
    }
    pickedRef.current = null;
    setInputValue(selectedOption ? buildResponsableDisplay(selectedOption) : "");
  }, [selectedId, selectedOption]);

  const filteredOptions = useMemo(() => {
    const query = inputValue.trim().toLowerCase();
    if (!query) return options;
    return options.filter((emp) => buildResponsableDisplay(emp).toLowerCase().includes(query));
  }, [inputValue, options]);

  const applySelection = useCallback((emp: EmpleadoCta) => {
    const id = String(emp.idEmpleado);
    pickedRef.current = emp;
    lastEmittedRef.current = id;
    onSelect(id);
    setInputValue(buildResponsableDisplay(emp));
    setShowDropdown(false);
    setHighlightedIdx(-1);
  }, [onSelect]);

  return (
    <>
      <input
        type="text"
        value={inputValue}
        onChange={(event) => {
          setInputValue(event.target.value);
          setShowDropdown(true);
          setHighlightedIdx(-1);
          if (selectedId) {
            pickedRef.current = null;
            lastEmittedRef.current = "";
            onSelect("");
          }
        }}
        onFocus={() => setShowDropdown(true)}
        onBlur={() => setTimeout(() => setShowDropdown(false), 120)}
        onKeyDown={(event) => {
          if (filteredOptions.length === 0) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setShowDropdown(true);
            setHighlightedIdx((idx) => Math.min(idx + 1, filteredOptions.length - 1));
            return;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setShowDropdown(true);
            setHighlightedIdx((idx) => Math.max(idx - 1, 0));
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            const targetOption =
              highlightedIdx >= 0 ? filteredOptions[highlightedIdx] : filteredOptions[0];
            if (targetOption) {
              applySelection(targetOption);
            }
          }
        }}
        placeholder={placeholder}
        autoComplete="off"
        style={{
          width: "100%",
          height: 42,
          borderRadius: 10,
          border: "1px solid #D1D5DB",
          padding: "0 12px",
          fontSize: 11,
          boxSizing: "border-box",
        }}
      />
      {showDropdown && filteredOptions.length > 0 ? (
        <div
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            right: 0,
            background: "#fff",
            border: "1px solid #ccc",
            zIndex: 1002,
            maxHeight: 180,
            overflowY: "auto",
          }}
        >
          {filteredOptions.map((emp, idx) => (
            <div
              key={`responsable-${emp.idEmpleado || emp.nombreEmpleado || idx}-${idx}`}
              style={{
                padding: 4,
                cursor: "pointer",
                background: idx === highlightedIdx ? "#e6f7ff" : undefined,
                fontSize: 11,
                lineHeight: 1.1,
                fontFamily: "inherit",
                color: "#17143A",
                fontWeight: 500,
              }}
              onMouseDown={() => applySelection(emp)}
            >
              {buildResponsableDisplay(emp)}
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
});

const MemoFiltroOperativoLookup = React.memo(function MemoFiltroOperativoLookup({
  value,
  onChange,
  filtroInputRef,
}: {
  value: FiltroOperativoValue;
  onChange: (value: FiltroOperativoValue) => void;
  filtroInputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  return <FiltroOperativoLookup value={value} onChange={onChange} filtroInputRef={filtroInputRef} />;
});

const DraftDetalleTable = React.memo(function DraftDetalleTable({
  detalles,
  editingDetalleId,
  isAccepted,
  comprobanteOptions,
  tipoPagoOptions,
  monedaOptions,
  onEdit,
  onRemove,
  onDetalleClick,
}: {
  detalles: OrdenCompraDraftDetalle[];
  editingDetalleId: string | null;
  isAccepted: boolean;
  comprobanteOptions: ConstanteOption[];
  tipoPagoOptions: ConstanteOption[];
  monedaOptions: ConstanteOption[];
  onEdit: (item: OrdenCompraDraftDetalle) => void;
  onRemove: (tempId: string) => void;
  onDetalleClick: (detalle: string) => void;
}) {
  const textoBoton = (texto: string) => (
    <button type="button" style={styles.truncatedCellButton} title={texto} onClick={(event) => { event.stopPropagation(); onDetalleClick(texto); }}>{texto}</button>
  );
  const calcular = (item: OrdenCompraDraftDetalle) => {
    const subtotal = toNumber(item.cantidad) * toNumber(item.precioUnitario);
    const igv = subtotal * tasaIgvPorComprobante(item.comprobante);
    return { subtotal, igv, total: subtotal + igv };
  };
  // Fila real de DetOrdenCompra (coincide con los mensajes del backend); posiciones nuevas aún sin fila: su orden en la lista.
  const indiceDe = (item: OrdenCompraDraftDetalle) => item.fila ?? detalles.indexOf(item) + 1;
  const tipoTrabajoDe = (item: OrdenCompraDraftDetalle) => item.filtroOperativo.tipoTrabajo?.tipoTrabajo ?? item.filtroOperativo.filtro?.tipoTrabajo ?? "";

  const columns: GridColumn<OrdenCompraDraftDetalle>[] = [
    {
      dataField: "acciones",
      caption: "Acciones",
      width: 90,
      allowSorting: false,
      allowFiltering: false,
      allowHeaderFilter: false,
      allowSearch: false,
      calculateCellValue: () => "",
      cellRender: (_value, item) => (
        <div style={{ display: "flex", gap: 8 }} onClick={(event) => event.stopPropagation()}>
          <button type="button" style={styles.smallActionButton} title="Editar posición" aria-label="Editar posición" onClick={() => onEdit(item)}>✎</button>
          <button type="button" style={styles.smallDangerButton} title="Eliminar posición" aria-label="Eliminar posición" disabled={isAccepted} onClick={() => onRemove(item.tempId)}>🗑</button>
        </div>
      ),
    },
    { dataField: "fila", caption: "Fila", dataType: "number", width: 70, alignment: "left", calculateCellValue: indiceDe },
    { dataField: "cliente", caption: "Cliente", width: 180, calculateCellValue: (item) => item.filtroOperativo.filtro?.nombreCliente ?? "", cellRender: (value) => textoBoton(String(value ?? "")) },
    { dataField: "proyecto", caption: "Proyecto", width: 180, calculateCellValue: (item) => item.filtroOperativo.filtro?.nombreProyecto ?? "", cellRender: (value) => textoBoton(String(value ?? "")) },
    { dataField: "site", caption: "Site", width: 180, calculateCellValue: (item) => item.filtroOperativo.filtro?.nombreSite ?? "", cellRender: (value) => textoBoton(String(value ?? "")) },
    { dataField: "tipoTrabajo", caption: "Tipo trabajo", width: 140, calculateCellValue: tipoTrabajoDe, cellRender: (value) => textoBoton(String(value ?? "")) },
    { dataField: "ot", caption: "OT", width: 110, calculateCellValue: (item) => item.filtroOperativo.ot?.ot ?? item.filtroOperativo.filtro?.ot ?? "" },
    { dataField: "tarea", caption: "Tarea", width: 140, calculateCellValue: (item) => item.filtroOperativo.tarea?.tarea ?? "", cellRender: (value) => textoBoton(String(value ?? "")) },
    { dataField: "detalle", caption: "Detalle", width: 260, calculateCellValue: (item) => item.detalle ?? "", cellRender: (value) => textoBoton(String(value || "-")) },
    { dataField: "comprobante", caption: "Comprobante", width: 120, calculateCellValue: (item) => getOptionLabel(comprobanteOptions, item.comprobante) },
    { dataField: "formaPago", caption: "Tipo de pago", width: 120, calculateCellValue: (item) => getOptionLabel(tipoPagoOptions, item.formaPago) },
    { dataField: "moneda", caption: "Moneda", width: 100, calculateCellValue: (item) => getOptionLabel(monedaOptions, item.moneda) },
    { dataField: "diasPago", caption: "Días de pago", width: 100, calculateCellValue: (item) => item.diasPago },
    { dataField: "cantidad", caption: "Cantidad", dataType: "number", width: 90, calculateCellValue: (item) => toNumber(item.cantidad), cellRender: (_value, item) => formatMoney(toNumber(item.cantidad)) },
    { dataField: "precioUnitario", caption: "Precio unit.", dataType: "number", width: 100, calculateCellValue: (item) => toNumber(item.precioUnitario), cellRender: (_value, item) => formatPrecioUnitario(toNumber(item.precioUnitario)) },
    { dataField: "subtotal", caption: "Subtotal", dataType: "number", width: 100, calculateCellValue: (item) => calcular(item).subtotal, cellRender: (_value, item) => formatMonto4(calcular(item).subtotal) },
    { dataField: "igv", caption: "IGV", dataType: "number", width: 90, calculateCellValue: (item) => calcular(item).igv, cellRender: (_value, item) => formatMonto4(calcular(item).igv) },
    { dataField: "total", caption: "Total", dataType: "number", width: 100, calculateCellValue: (item) => calcular(item).total, cellRender: (_value, item) => formatMonto4(calcular(item).total) },
    {
      dataField: "adjuntos",
      caption: "Adjuntos",
      width: 150,
      allowSorting: false,
      allowFiltering: false,
      allowHeaderFilter: false,
      allowSearch: false,
      calculateCellValue: () => "",
      cellRender: (_value, item) => {
        const tieneOc = Boolean(item.imgOc || item.ocClienteArchivo || item.ocClienteNombre);
        const tienePresupuesto = Boolean(item.imgPresupuesto || item.presupuestoArchivo || item.presupuestoNombre);
        return (
          <div style={{ display: "flex", gap: 6 }} onClick={(event) => event.stopPropagation()}>
            {tieneOc ? <AttachmentButton codigo={item.imgOc} archivo={item.ocClienteArchivo} label="Ver OC cliente" /> : null}
            {tienePresupuesto ? <AttachmentButton codigo={item.imgPresupuesto} archivo={item.presupuestoArchivo} label="Ver presupuesto" /> : null}
            {!tieneOc && !tienePresupuesto ? "-" : null}
          </div>
        );
      },
    },
    { dataField: "estado", caption: "Estado", width: 100, calculateCellValue: (item) => (editingDetalleId === item.tempId ? "En edición" : "Pendiente") },
  ];

  return (
    <DataGridPro<OrdenCompraDraftDetalle>
      dataSource={detalles}
      keyExpr={(item) => item.tempId}
      columns={columns}
      height={detalles.length > 8 ? "50vh" : undefined}
      noDataText="No hay posiciones registradas."
      focusedRowKey={editingDetalleId}
      onRowClick={onEdit}
      paging={false}
      allowExport={false}
      showGroupPanel={false}
      showSearchPanel={false}
      showFilterRow={false}
    />
  );
});

function Label({ children }: { children: React.ReactNode }) {
  return <label style={{ fontSize: 12, fontWeight: 700, color: "#334155" }}>{children}</label>;
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div style={styles.summaryCard}>
      <span style={styles.summaryLabel}>{label}</span>
      <strong style={styles.summaryValue}>{value}</strong>
    </div>
  );
}

const ocV1Styles: Record<string, React.CSSProperties> = {
  topbar: {
    background: "#FFFFFF",
    border: "1px solid #DDE3E1",
    borderRadius: 6,
    padding: "16px 28px",
    display: "flex",
    flexDirection: "column",
    gap: 8,
    boxShadow: "0 8px 18px rgba(23, 33, 43, 0.04)",
  },
  crumbs: {
    color: "#7A8A97",
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: ".04em",
    textTransform: "uppercase",
  },
  titleRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 18,
    flexWrap: "wrap",
  },
  title: {
    margin: 0,
    color: "#17212B",
    fontSize: 20,
    lineHeight: 1.2,
    fontWeight: 700,
  },
  docId: {
    marginLeft: 10,
    color: "#7A8A97",
    fontSize: 13,
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    fontWeight: 600,
  },
  subtitle: {
    margin: "4px 0 0",
    color: "#5B6B77",
    fontSize: 13,
  },
  actions: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
    alignItems: "center",
  },
  historyFooter: {
    borderTop: "1px solid #E2E8F0",
    marginTop: 12,
    paddingTop: 12,
    overflowX: "auto",
  },
  stepper: {
    display: "flex",
    alignItems: "center",
    gap: 0,
    flexWrap: "wrap",
    paddingTop: 2,
  },
  step: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "6px 12px 6px 0",
    color: "#7A8A97",
    fontSize: 12,
    fontWeight: 700,
  },
  stepCurrent: {
    color: "#17212B",
  },
  stepDot: {
    width: 22,
    height: 22,
    borderRadius: "50%",
    background: "#EEF1F3",
    color: "#5B6B77",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 11,
    fontWeight: 800,
  },
  stepDotDone: {
    background: "#DCEEE9",
    color: "#0E6E5C",
  },
  stepDotCurrent: {
    background: "#0E6E5C",
    color: "#FFFFFF",
  },
  stepLine: {
    width: 30,
    height: 1,
    background: "#C3CBC9",
    marginRight: 12,
  },
  viewTabs: {
    display: "flex",
    gap: 2,
    background: "#FFFFFF",
    border: "1px solid #DDE3E1",
    borderRadius: 6,
    padding: "0 16px",
    overflowX: "auto",
  },
  viewTab: {
    border: "none",
    background: "transparent",
    padding: "11px 16px",
    color: "#7A8A97",
    borderBottom: "2px solid transparent",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  viewTabActive: {
    color: "#0E6E5C",
    borderBottom: "2px solid #0E6E5C",
  },
  view: {
    display: "block",
    paddingTop: 2,
  },
  stageToolbar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    margin: "0 0 12px",
    flexWrap: "wrap",
  },
  stageSwitch: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
    flex: "1 1 auto",
  },
  stageButton: {
    border: "1px solid #DDE3E1",
    background: "#FFFFFF",
    color: "#5B6B77",
    padding: "8px 12px",
    borderRadius: 6,
    fontWeight: 700,
    cursor: "pointer",
  },
  stageButtonActive: {
    background: "#E4F0EC",
    borderColor: "#0E6E5C",
    color: "#0E6E5C",
  },
  stageButtonDisabled: {
    cursor: "not-allowed",
    opacity: 0.55,
  },
  stageCount: {
    display: "inline-flex",
    marginLeft: 8,
    padding: "2px 7px",
    borderRadius: 999,
    background: "#FFFFFF",
    color: "inherit",
    fontSize: 11,
    fontWeight: 800,
  },
  stageSearchActions: {
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "flex-end",
    gap: 8,
    flex: "0 0 auto",
    flexWrap: "nowrap",
    whiteSpace: "nowrap",
  },
  stageDateFilter: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    color: "#475569",
    fontSize: 10,
    fontWeight: 700,
  },
  stageDateInput: {
    width: 132,
    height: 28,
    borderRadius: 7,
    border: "1px solid #D1D5DB",
    padding: "0 7px",
    color: "#0F172A",
    background: "#FFFFFF",
    boxSizing: "border-box",
    fontSize: 11,
  },
  stageSearch: {
    width: 300,
    maxWidth: "300px",
    height: 36,
    borderRadius: 8,
    border: "1px solid #D1D5DB",
    padding: "0 12px",
    fontSize: 12,
    color: "#0F172A",
    background: "#FFFFFF",
    boxSizing: "border-box",
    flex: "0 0 300px",
  },
  stageValidatorFilter: {
    position: "relative",
    width: 230,
    maxWidth: "230px",
    height: 36,
    flex: "0 0 230px",
  },
  stageValidatorFilterButton: {
    width: "100%",
    height: 36,
    borderRadius: 8,
    border: "1px solid #D1D5DB",
    padding: "0 10px",
    fontSize: 12,
    color: "#0F172A",
    background: "#FFFFFF",
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    cursor: "pointer",
  },
  stageValidatorFilterText: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  stageValidatorDropdown: {
    position: "absolute",
    top: "calc(100% + 4px)",
    right: 0,
    width: 310,
    maxWidth: "calc(var(--app-vw) - 24px)",
    background: "#FFFFFF",
    border: "1px solid #D1D5DB",
    borderRadius: 10,
    boxShadow: "0 12px 30px rgba(15, 23, 42, 0.16)",
    padding: 10,
    zIndex: 30,
  },
  stageValidatorDropdownHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 8,
    fontSize: 11,
    color: "#17143A",
  },
  stageValidatorOptions: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    maxHeight: 220,
    overflowY: "auto",
  },
  stageValidatorEmpty: {
    padding: "8px 4px",
    fontSize: 11,
    color: "#64748B",
  },
  metrics: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
  },
  metric: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    minWidth: 126,
    padding: "10px 13px",
    border: "1px solid #DDE3E1",
    borderRadius: 6,
    background: "#FFFFFF",
    color: "#5B6B77",
    fontSize: 11,
    textAlign: "left",
    cursor: "pointer",
  },
  metricActive: {
    border: "1px solid #0E6E5C",
    background: "#E4F0EC",
    color: "#0E6E5C",
    boxShadow: "0 8px 18px rgba(14, 110, 92, 0.10)",
  },
};
const styles: Record<string, React.CSSProperties> = {
  page: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    width: "100%",
  },
  card: {
    background: "#FFFFFF",
    border: "1px solid #DDE3E1",
    borderRadius: 6,
    padding: 12,
    boxShadow: "0 8px 18px rgba(23, 33, 43, 0.04)",
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  workspaceGrid: {
    display: "grid",
    gridTemplateColumns: "minmax(520px, 0.85fr) minmax(680px, 1.15fr)",
    gap: 8,
    alignItems: "start",
  },
  masterCard: {
    minWidth: 0,
  },
  detailCard: {
    minWidth: 0,
    position: "sticky",
    top: 12,
  },
  sidePanelOverlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(15, 23, 42, 0.35)",
    display: "flex",
    justifyContent: "flex-end",
    zIndex: 3000,
  },
  modalOverlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(15, 23, 42, 0.35)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 3101,
  },
  modalCard: {
    width: 480,
    maxWidth: "calc(100% - 24px)",
    background: "#FFFFFF",
    borderRadius: 16,
    padding: 24,
    boxShadow: "0 12px 28px rgba(0,0,0,0.16)",
  },
  detailFullText: {
    maxHeight: "55vh",
    overflowY: "auto",
    whiteSpace: "pre-wrap",
    lineHeight: 1.6,
    color: "#17212B",
    border: "1px solid #E5E7EB",
    borderRadius: 10,
    padding: 12,
    background: "#F8FAFC",
  },
  modalCardSmall: {
    width: 420,
    maxWidth: "calc(100% - 24px)",
    background: "#FFFFFF",
    borderRadius: 16,
    padding: 24,
    boxShadow: "0 12px 28px rgba(0,0,0,0.16)",
  },
  sidePanel: {
    width: 1200,
    maxWidth: "100%",
    height: "100%",
    borderRadius: 0,
    boxShadow: "-8px 0 24px rgba(0,0,0,0.12)",
    overflowY: "auto",
  },
  receiptDetailPanel: {
    width: 640,
    maxWidth: "100%",
    height: "100%",
    borderRadius: 0,
    overflowY: "auto",
    padding: 24,
  },
  receiptDetailGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: 12,
  },
  receiptDetailField: {
    display: "flex",
    flexDirection: "column",
    gap: 5,
    padding: 12,
    border: "1px solid #DDE3E1",
    borderRadius: 8,
    background: "#F8FAFC",
  },
  receiptDetailValue: {
    color: "#17212B",
    fontSize: 13,
    overflowWrap: "anywhere",
  },
  receiptDetailDescription: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
    padding: 12,
    border: "1px solid #DDE3E1",
    borderRadius: 8,
    background: "#F8FAFC",
  },
  registrationInline: {
    width: "100%",
    marginTop: 12,
  },
  registrationPanel: {
    position: "relative",
    width: "100%",
    maxHeight: "none",
    overflow: "visible",
  },
  innerSection: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  sectionHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
    flexWrap: "wrap",
  },
  sectionTitle: {
    margin: 0,
    fontSize: 20,
    color: "#0F172A",
  },
  sectionText: {
    margin: "4px 0 0",
    fontSize: 12,
    color: "#64748B",
  },
  toolbarTitle: {
    fontSize: 18,
    fontWeight: 800,
    color: "#17143A",
  },
  toolbarCaption: {
    fontSize: 12,
    color: "#64748B",
  },
  counterPill: {
    padding: "8px 12px",
    borderRadius: 999,
    background: "#F1F5F9",
    fontSize: 12,
    color: "#334155",
    fontWeight: 700,
  },
  approvalListWrap: {
    border: "1px solid #DDE3E1",
    borderRadius: 6,
    background: "#FFFFFF",
    maxHeight: "calc(var(--app-vh) - 390px)",
    overflow: "auto",
    scrollbarGutter: "stable",
  },
  approvalSelectionBar: {
    display: "flex",
    minWidth: 760,
    alignItems: "center",
    gap: 8,
    padding: "10px 18px",
    borderBottom: "1px solid #DDE3E1",
    background: "#F8FAFC",
    color: "#334155",
    fontSize: 12,
    fontWeight: 700,
  },
  approvalColumnHeader: {
    display: "grid",
    gridTemplateColumns: "20px 90px 110px minmax(130px, 0.65fr) minmax(150px, 0.8fr) 86px 92px 75px",
    minWidth: 730,
    alignItems: "center",
    columnGap: 4,
    padding: "8px 18px",
    boxSizing: "border-box",
    borderBottom: "1px solid #DDE3E1",
    background: "#F8FAFC",
  },
  approvalColumnSortButton: {
    border: "none",
    background: "transparent",
    padding: 0,
    color: "#64748B",
    cursor: "pointer",
    fontSize: 11,
    fontWeight: 800,
    textAlign: "left",
    whiteSpace: "nowrap",
  },
  approvalColumnSortButtonActive: {
    color: "#0E6E5C",
  },
  approvalCheckLabel: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    cursor: "pointer",
  },
  approvalSelectionCount: {
    color: "#64748B",
    fontWeight: 700,
  },
  approvalListTitle: {
    padding: "14px 20px",
    borderBottom: "1px solid #DDE3E1",
    color: "#44546A",
    fontSize: 15,
    fontWeight: 800,
    background: "#FFFFFF",
  },
  approvalGroup: {
    borderBottom: "1px solid #DDE3E1",
    minWidth: 760,
  },
  approvalGroupHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    padding: "12px 18px",
    background: "#F2F4F3",
    color: "#00172D",
    fontSize: 14,
  },
  approvalGroupSummary: {
    display: "flex",
    flexDirection: "column",
    gap: 3,
    minWidth: 0,
  },
  approvalGroupIdentity: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 10,
    minWidth: 0,
    textAlign: "left",
  },
  approvalGroupSubtotal: {
    color: "#52667A",
    fontSize: 11,
    fontWeight: 700,
  },
  approvalGroupActions: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  approvalGroupToggle: {
    border: "1px solid #B9C6C1",
    borderRadius: 5,
    background: "#FFFFFF",
    color: "#005C4B",
    width: 28,
    height: 26,
    padding: 0,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
  },
  approvalCard: {
    display: "block",
    width: "100%",
    border: "none",
    borderBottom: "1px solid #E7ECEA",
    background: "#FFFFFF",
    padding: "12px 18px",
    textAlign: "left",
    cursor: "pointer",
    boxSizing: "border-box",
  },
  approvalCardActive: {
    background: "#E4F0EC",
    boxShadow: "inset 4px 0 0 #0E6E5C",
  },
  approvalCardTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 14,
    marginBottom: 8,
  },
  approvalCardLine: {
    display: "grid",
    gridTemplateColumns: "20px 90px 110px minmax(130px, 0.65fr) minmax(150px, 0.8fr) 86px 92px 75px",
    alignItems: "center",
    columnGap: 4,
    rowGap: 8,
    minWidth: 730,
  },
  approvalCheckbox: {
    width: 16,
    height: 16,
    cursor: "pointer",
  },
  approvalOc: {
    color: "#7A8A97",
    fontSize: 13,
    letterSpacing: ".02em",
    whiteSpace: "nowrap",
  },
  approvalAmount: {
    color: "#00172D",
    fontSize: 15,
    fontWeight: 400,
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    whiteSpace: "nowrap",
    textAlign: "left",
  },
  approvalCardTitle: {
    color: "#00172D",
    fontSize: 15,
    fontWeight: 400,
    lineHeight: 1.35,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  approvalCardMeta: {
    color: "#7A8A97",
    fontSize: 13,
    lineHeight: 1.35,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  approvalEmpty: {
    padding: 24,
    color: "#7A8A97",
    fontSize: 13,
    textAlign: "center",
  },
  linkButton: {
    border: "none",
    background: "transparent",
    color: "#0E6E5C",
    fontSize: 12,
    fontWeight: 800,
    cursor: "pointer",
    padding: 0,
  },
  correlativoLink: {
    color: "#0E6E5C",
    fontSize: 12,
    fontWeight: 800,
    textDecoration: "underline",
    cursor: "pointer",
  },
  tableWrap: {
    overflowX: "auto",
    border: "1px solid #DDE3E1",
    borderRadius: 6,
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    minWidth: 1100,
    tableLayout: "fixed",
  },
  receiptTable: {
    width: "100%",
    borderCollapse: "collapse",
    minWidth: 1350,
    tableLayout: "fixed",
  },
  montoOcTable: {
    width: "100%",
    borderCollapse: "collapse",
    minWidth: 1350,
    tableLayout: "fixed",
  },
  th: {
    position: "relative",
    textAlign: "left",
    padding: "7px 10px",
    borderBottom: "1px solid #DDE3E1",
    background: "#F2F4F3",
    fontSize: 12,
    color: "#5B6B77",
    whiteSpace: "nowrap",
  },
  td: {
    padding: "7px 10px",
    borderBottom: "1px solid #E7ECEA",
    fontSize: 12,
    color: "#17212B",
    verticalAlign: "middle",
  },
  tdRight: {
    padding: "7px 10px",
    borderBottom: "1px solid #E7ECEA",
    fontSize: 12,
    color: "#17212B",
    verticalAlign: "middle",
    textAlign: "right",
    whiteSpace: "nowrap",
  },
  truncatedCellButton: {
    display: "block",
    width: "100%",
    border: "none",
    background: "transparent",
    color: "#17212B",
    padding: 0,
    margin: 0,
    textAlign: "left",
    fontSize: 12,
    lineHeight: 1.35,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  tr: {
    cursor: "pointer",
  },
  trActive: {
    background: "#E4F0EC",
    boxShadow: "inset 3px 0 0 #0E6E5C",
  },
  thContent: {
    display: "flex",
    alignItems: "center",
    gap: 8,
  },
  filterButton: {
    border: "1px solid #CBD5E1",
    borderRadius: 999,
    padding: "3px 8px",
    fontSize: 10,
    cursor: "pointer",
  },
  columnFilter: {
    position: "absolute",
    top: "calc(100% + 6px)",
    left: 0,
    width: 230,
    maxHeight: 280,
    overflow: "auto",
    background: "#FFFFFF",
    border: "1px solid #E5E7EB",
    borderRadius: 12,
    boxShadow: "0 10px 28px rgba(15, 23, 42, 0.14)",
    padding: 10,
    zIndex: 20,
  },
  columnFilterInput: {
    width: "100%",
    marginBottom: 8,
    padding: "6px 8px",
    fontSize: 11,
    border: "1px solid #E5E7EB",
    borderRadius: 8,
  },
  columnFilterItem: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "6px 4px",
    fontSize: 11,
    color: "#374151",
    cursor: "pointer",
  },
  clearInlineButton: {
    border: "none",
    background: "transparent",
    color: "#4338CA",
    fontSize: 10,
    fontWeight: 700,
    cursor: "pointer",
  },
  errorBanner: {
    background: "#FEF2F2",
    border: "1px solid #FECACA",
    color: "#B91C1C",
    borderRadius: 14,
    padding: 14,
    fontSize: 13,
    fontWeight: 700,
  },
  successBanner: {
    background: "#ECFDF5",
    border: "1px solid #A7F3D0",
    color: "#047857",
    borderRadius: 14,
    padding: 14,
    fontSize: 13,
    fontWeight: 700,
  },
  summaryInline: {
    display: "flex",
    gap: 14,
    flexWrap: "wrap",
    fontSize: 12,
    fontWeight: 700,
    color: "#334155",
  },
  detailTabs: {
    display: "flex",
    gap: 6,
    borderBottom: "1px solid #DDE3E1",
    marginBottom: 10,
    overflowX: "auto",
  },
  detailTab: {
    border: "none",
    background: "transparent",
    color: "#64748B",
    padding: "9px 12px",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer",
    borderBottom: "2px solid transparent",
    whiteSpace: "nowrap",
  },
  detailTabActive: {
    color: "#0E6E5C",
    borderBottom: "2px solid #0E6E5C",
  },
  detailTabPanel: {
    border: "1px solid #DDE3E1",
    borderRadius: 6,
    padding: 14,
    minHeight: 120,
    background: "#FFFFFF",
    color: "#0F172A",
  },
  amountSummaryGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
    gap: 10,
  },
  amountSummaryItem: {
    border: "1px solid #DDE3E1",
    borderRadius: 8,
    padding: 12,
    background: "#F8FAFC",
    color: "#0F172A",
  },
  receiptToolbar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 10,
    flexWrap: "wrap",
  },
  detailResume: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: 10,
    padding: 12,
    border: "1px solid #DDE3E1",
    borderRadius: 6,
    background: "#F7F9F8",
    fontSize: 12,
  },
  resumeLabel: {
    display: "block",
    marginBottom: 3,
    color: "#64748B",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: ".03em",
  },
  validationFlow: {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    gap: 8,
  },
  validationStep: {
    border: "1px solid #DDE3E1",
    borderRadius: 6,
    padding: 10,
    background: "#FFFFFF",
  },
  actionRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    flexWrap: "nowrap",
  },
  validationBadgeOk: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 24,
    padding: "3px 9px",
    borderRadius: 999,
    background: "#DCFCE7",
    color: "#166534",
    fontSize: 11,
    fontWeight: 800,
  },
  validationBadgePending: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 24,
    padding: "3px 9px",
    borderRadius: 999,
    background: "#FEF3C7",
    color: "#92400E",
    fontSize: 11,
    fontWeight: 800,
  },
  formGrid: {
    display: "grid", 
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: 14,
  },
  reportFilters: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: 10,
    padding: 12,
    border: "1px solid #DDE3E1",
    borderRadius: 6,
    background: "#F7F9F8",
  },
  input: {
    width: "100%",
    height: 34,
    borderRadius: 8,
    border: "1px solid #D1D5DB",
    padding: "0 10px",
    fontSize: 12,
    background: "#FFFFFF",
    boxSizing: "border-box",
  },
  input2: {
    width: "100%",
    height: 34,
    borderRadius: 8,
    border: "1px solid #D1D5DB",
    padding: "0 10px",
    fontSize: 12,
    background: "#FFFFFF",
    boxSizing: "border-box",
  },
  textarea: {
    width: "100%",
    minHeight: 52,
    borderRadius: 8,
    border: "1px solid #D1D5DB",
    padding: 8,
    fontSize: 12,
    resize: "vertical",
    boxSizing: "border-box",
  },
  primaryButton: {
    border: "none",
    background: "#0E6E5C",
    color: "#FFFFFF",
    borderRadius: 6,
    padding: "10px 16px",
    fontWeight: 700,
    cursor: "pointer",
  },
  secondaryButton: {
    border: "1px solid #C3CBC9",
    background: "#FFFFFF",
    color: "#17212B",
    borderRadius: 6,
    padding: "10px 16px",
    fontWeight: 700,
    cursor: "pointer",
  },
  smallActionButton: {
    border: "1px solid #BFDBFE",
    background: "#EFF6FF",
    color: "#1D4ED8",
    borderRadius: 8,
    padding: "6px 10px",
    fontSize: 11,
    fontWeight: 700,
    cursor: "pointer",
  },
  pdfIconButton: {
    width: 30,
    height: 30,
    border: "1px solid #FCA5A5",
    background: "#FEF2F2",
    color: "#B91C1C",
    borderRadius: 8,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    padding: 0,
  },
  pdfIconButtonDisabled: {
    width: 30,
    height: 30,
    border: "1px solid #E2E8F0",
    background: "#F8FAFC",
    color: "#94A3B8",
    borderRadius: 8,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "wait",
    padding: 0,
  },
  smallDisabledButton: {
    border: "1px solid #E2E8F0",
    background: "#F8FAFC",
    color: "#94A3B8",
    borderRadius: 8,
    padding: "6px 10px",
    fontSize: 11,
    fontWeight: 700,
    cursor: "not-allowed",
  },
  smallSecondaryButton: {
    border: "1px solid #D1D5DB",
    background: "#fff",
    color: "#1F2937",
    borderRadius: 8,
    padding: "6px 10px",
    fontSize: 11,
    fontWeight: 700,
    cursor: "pointer",
  },
  smallDangerButton: {
    border: "1px solid #FECACA",
    background: "#FEF2F2",
    color: "#B91C1C",
    borderRadius: 8,
    padding: "6px 10px",
    fontSize: 11,
    fontWeight: 700,
    cursor: "pointer",
  },
  rejectButton: {
    border: "none",
    background: "#B0362E",
    color: "#FFFFFF",
    borderRadius: 6,
    padding: "10px 16px",
    fontWeight: 700,
    cursor: "pointer",
  },
  segmentHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  subTitle: {
    margin: 0,
    fontSize: 16,
    color: "#0F172A",
  },
  detailActions: {
    display: "flex",
    justifyContent: "flex-end",
    gap: 10,
    flexWrap: "wrap",
  },
  summaryBoard: {
    display: "grid",
    gridTemplateColumns: `
        90px   /* Cantidad */
        110px  /* Precio */
        100px  /* Subtotal */
        100px  /* IGV */
        100px  /* Peso */
        220px  /* OC cliente */
        260px  /* Presupuesto */
      `,
  gap: 6,
  alignItems: "start",
  marginTop: 0
    //gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
    //gap: 12,
  },
  summaryCard: {
    background: "linear-gradient(135deg, #E0F2FE 0%, #F8FAFC 100%)",
    borderRadius: 12,
    padding: 10,
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  summaryLabel: {
    fontSize: 12,
    color: "#475569",
  },
  summaryValue: {
    fontSize: 22,
    color: "#0F172A",
  },
  fileBox: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    border: "1px dashed #CBD5E1",
    borderRadius: 10,
    padding: 6,
  },
  checkLabel: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 12,
    color: "#334155",
  },
  fileName: {
    fontSize: 11,
    color: "#64748B",
  },
};
