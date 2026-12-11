import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BarChart3,
  CheckCircle2,
  Download,
  Eye,
  FilePlus2,
  History,
  Landmark,
  LoaderCircle,
  ReceiptText,
  RefreshCw,
  Printer,
  Search,
  Pencil,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import * as XLSX from "xlsx";
import AppPage from "../../../components/base/AppPage";
import {
  listarPagosTesoreriaV1 as listarPagosTesoreria,
  obtenerReporteResumenTesoreria,
  obtenerCatalogosPago,
  obtenerCuentasPago,
  obtenerHistorialEstadosPago,
  registrarPagosTesoreria, grabarPagoTesoreria,
  crearItemsTesoreria,
  ejecutarAccionTesoreria,
} from "../../../api/pagoTesoreriaService";
import type {
  PagoCatalogos,
  PagoOpcion,
  PagoTesoreriaRequest,
  PagoTesoreriaRow,
  PagoTesoreriaCambioEstado,
  PagoRevisionPermisos,
} from "../../../api/pagoTesoreriaService";
import { getHttpErrorMessage } from "../../../utils/httpError";
import "./pagartesoreria.css";
import PagoEtapaForm, { PagoEtapaActions } from "./PagoEtapaForm";
import { FacturaLink, type PagoRevisionGuardado } from "./PagoRevisionCells";
import { usePagoRevisionEditor } from "./usePagoRevisionEditor";
import RendicionOperacionCell from "./RendicionOperacionCell";
import RegularizarPanel from "./RegularizarPanel";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import { getCellValue } from "../../../components/datagrid/gridEngine";
import GastosPage, { type GastoEditorRequest } from "./gastos";

const hoy = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const inicioMesActual = () => `${hoy().slice(0, 7)}-01`;
const money = (value: number | null | undefined) =>
  new Intl.NumberFormat("es-PE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value ?? 0);
const currencySymbol = (currency: string | null | undefined) => {
  const value = (currency || "").toLocaleLowerCase();
  if (value.includes("dolar") || value.includes("dólar") || value.includes("usd")) return "$";
  if (value.includes("peso") || value.includes("dominican") || value.includes("dop")) return "RD$";
  return "S/";
};
const fecha = (value: string | null) =>
  value ? value.slice(0, 10).split("-").reverse().join("/") : "—";
// El SP puede devolver la fecha como dd/MM/yyyy; el grid filtra y ordena con ISO (yyyy-MM-dd).
const fechaIso = (value: string | null | undefined) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(value ?? "").trim());
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : value || null;
};
const normalizarTextoFiltro = (value: string | null | undefined) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleUpperCase();
const key = (r: PagoTesoreriaRow) => `${r.correlativo}:${r.idSite}`;
const sum = (
  rows: PagoTesoreriaRow[],
  field: "totalPagar" | "total" | "montoRetencion" = "totalPagar",
) => rows.reduce((s, r) => s + Math.round((r[field] ?? 0) * 100), 0) / 100;
const emptyCatalogos: PagoCatalogos = {
  clientes: [],
  anticipos: [],
  estados: [],
  ejecutores: [],
  responsables: [],
  bancos: [],
  bancosCuenta: [],
  transferencias: [],
  monedas: [],
  retenciones: [],
  comprobantes: [],
  tiposPago: [],
  rendiciones: [],
};
type ProgramadoSubtab = "recibos" | "paolo" | "chucky" | "resumen";
const programadoSubtabs: { key: ProgramadoSubtab; label: string }[] = [
  { key: "recibos", label: "Recibos" },
  { key: "paolo", label: "Gerencia" },
  { key: "chucky", label: "Bancos" },
  { key: "resumen", label: "Resumen" },
];
const tabs = [
  { estado: 0, label: "Creado", icon: FilePlus2 },
  { estado: 1, label: "Revisión", icon: ShieldCheck },
  { estado: 9, label: "Contabilidad", icon: ReceiptText },
  { estado: 5, label: "Administrativo", icon: Landmark },
  { estado: 8, label: "Programado", icon: Wallet },
  { estado: 4, label: "Rendición", icon: History },
  { estado: 101, label: "x Regularizar", icon: Wallet },
  { estado: 2, label: "Observada", icon: Eye },
  { estado: 100, label: "Búsqueda", icon: Search },
  { estado: 99, label: "Reporte", icon: BarChart3 },
];
const labelEstadoHistorial = (estado: number) =>
  estado === 7
    ? "Observada administrativa"
    : tabs.find((tab) => tab.estado === estado)?.label ?? `Estado ${estado}`;
const fechaHoraHistorial = (fechaCreacion: string | null, horaCreacion: string | null) => {
  const fechaTexto = fecha(fechaCreacion);
  const horaTexto = horaCreacion
    ? (horaCreacion.includes("T") ? horaCreacion.slice(11, 19) : horaCreacion.slice(0, 8))
    : "";
  return [fechaTexto === "—" ? "" : fechaTexto, horaTexto].filter(Boolean).join(" ") || "—";
};
const REPORT_STATES = [0, 1, 9, 8, 5, 4, 2];
const initialForm = () => ({
  idEjecutor: "",
  idTransferencia: "",
  idBanco: "",
  idMoneda2: "",
  fechaDeposito: hoy(),
  cheque: "",
  nroOperacion: "",
  comentario: "",
});

function SelectField({
  label,
  value,
  options,
  onChange,
  required = false,
}: {
  label: string;
  value: string;
  options: PagoOpcion[];
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <label className="pt-field">
      <span>
        {label}
        {required && " *"}
      </span>
      <select
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Seleccionar</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.nombre}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function PagarTesoreriaV2Page() {
  const [estado, setEstado] = useState(100);
  const [programadoSubtab, setProgramadoSubtab] = useState<ProgramadoSubtab>("recibos");
  const [paoloGroupMode, setPaoloGroupMode] = useState<"cliente" | "moneda" | "solicitante">("cliente");
  const [paoloSolicitanteFilter, setPaoloSolicitanteFilter] = useState("");
  const [paoloCollapsed, setPaoloCollapsed] = useState<Set<string>>(new Set());
  const [chuckyGroupMode, setChuckyGroupMode] = useState<"banco" | "responsable" | "moneda">("banco");
  const [chuckyCollapsed, setChuckyCollapsed] = useState<Set<string>>(new Set());
  const esPago = estado === 5 || estado === 8;
  const registroPagoDisponible = estado === 8;
  const esReporte = estado === 99;
  const modoRend = estado === 4 || estado === 101; // x Regularizar reutiliza las columnas de Rendición
  const [rows, setRows] = useState<PagoTesoreriaRow[]>([]);
  const [catalogos, setCatalogos] = useState(emptyCatalogos);
  const [puedePagar, setPuedePagar] = useState(false);
  const [gastoEditorRequest, setGastoEditorRequest] = useState<GastoEditorRequest | null>(null);
  const [loading, setLoading] = useState(false);
  const [tabCounts, setTabCounts] = useState<Record<number, number>>({});
  const [tabCountsLoading, setTabCountsLoading] = useState(true);
  const [error, setError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [success, setSuccess] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [correlativoBusqueda, setCorrelativoBusqueda] = useState("");
  const [cliente, setCliente] = useState("");
  const [monedasFiltro, setMonedasFiltro] = useState<string[]>([]);
  const [comprobantesFiltro, setComprobantesFiltro] = useState<string[]>([]);
  const [bancosCtaFiltro, setBancosCtaFiltro] = useState<string[]>([]);
  const [bancosPagoFiltro, setBancosPagoFiltro] = useState<string[]>([]);
  const [responsablesFiltro, setResponsablesFiltro] = useState<string[]>([]);
  const [busquedaResponsable, setBusquedaResponsable] = useState("");
  const [solicitantesFiltro, setSolicitantesFiltro] = useState<string[]>([]);
  const [busquedaSolicitante, setBusquedaSolicitante] = useState("");
  const [rendicion, setRendicion] = useState("");
  const [estadosFiltro, setEstadosFiltro] = useState<string[]>([]);
  const [operacionFiltro, setOperacionFiltro] = useState<"" | "con" | "sin">("");
  const [estadoBusqueda, setEstadoBusqueda] = useState<string[]>([]);
  const [desde, setDesde] = useState(inicioMesActual);
  const [hasta, setHasta] = useState(hoy);
  // Rango de la última consulta de Rendición (el aviso muestra lo consultado, no lo escrito en los campos).
  const [rangoRendicionAplicado, setRangoRendicionAplicado] = useState<{ desde: string; hasta: string } | null>(null);
  const [groupBy, setGroupBy] = useState<"todos" | "comprobante" | "proyecto-site" | "responsable" | "solicitante" | "banco" | "adjunto" | "serie-view-detalle">("todos");
  const [form, setForm] = useState(initialForm);
  const [operationSaving, setSaving] = useState(false);
  // Recibos de Revisión en edición (el lápiz activa todos los seleccionados).
  const [registroPagoAbierto, setRegistroPagoAbierto] = useState(false);
  useEffect(() => {
    setRegistroPagoAbierto(esPago && selected.size > 0);
  }, [esPago, selected]);
  const [contabilidadValida, setContabilidadValida] = useState(false);
  const saving = operationSaving;
  const [permisosRevision, setPermisosRevision] = useState<PagoRevisionPermisos>({
    puedeEditar: false, puedeEditarOperacion: false, puedeEditarEstado: false,
  });
  const [confirmation, setConfirmation] = useState<PagoTesoreriaRequest | null>(
    null,
  );
  const [detail, setDetail] = useState<PagoTesoreriaRow | null>(null);
  const [historialEstados, setHistorialEstados] = useState<PagoTesoreriaCambioEstado[]>([]);
  const [historialEstadosLoading, setHistorialEstadosLoading] = useState(false);
  const [historialEstadosError, setHistorialEstadosError] = useState("");
  const coincideResponsableFiltro = useCallback((row: PagoTesoreriaRow) => {
    if (!responsablesFiltro.length) return true;

    if (row.idResponsable > 0 && responsablesFiltro.includes(String(row.idResponsable))) {
      return true;
    }

    // Compatibilidad con resultados antiguos o catálogos cuyo identificador no coincide.
    const responsable = normalizarTextoFiltro(row.responsable);
    return catalogos.responsables.some((item) =>
      responsablesFiltro.includes(String(item.id)) &&
      normalizarTextoFiltro(item.nombre) === responsable,
    );
  }, [catalogos.responsables, responsablesFiltro]);
  const [cuentas, setCuentas] = useState<
    {
      cuenta: string | null;
      cuentaInter: string | null;
      nombreCta: string | null;
      banco: string | null;
    }[]
  >([]);
  const [cuentasError, setCuentasError] = useState("");
  const [cuentasLoading, setCuentasLoading] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const detailDialog = useRef<HTMLDialogElement>(null);
  const fetchRef = useRef<AbortController | null>(null);
  const submitting = useRef(false);

  const loadCatalogos = useCallback(async (signal?: AbortSignal) => {
    setCatalogError("");
    try {
      const result = await obtenerCatalogosPago(signal);
      if (!signal?.aborted) {
        setCatalogos({ ...emptyCatalogos, ...result.catalogos });
        setPuedePagar(result.puedePagar);
        setPermisosRevision(result.permisosRevision ?? {
          puedeEditar: false, puedeEditarOperacion: false, puedeEditarEstado: false,
        });
        if (!result.permisosRevision) {
          setCatalogError("La API en ejecución todavía no incluye la edición de Revisión. Reinicie y recompile el backend; después pulse Reintentar catálogos.");
        } else if (!result.permisosRevision.puedeEditar) {
          setCatalogError("La edición de Revisión está deshabilitada porque el usuario no tiene un empleado asociado válido. Revise su vinculación en Seguridad / Usuarios.");
        }
      }
    } catch (e) {
      if (!signal?.aborted) {
        setPuedePagar(false);
        setCatalogError(
          getHttpErrorMessage(
            e,
            "No se pudieron cargar los catálogos. Verifique el permiso de acceso a esta página.",
          ),
        );
      }
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void loadCatalogos(controller.signal);
    return () => controller.abort();
  }, [loadCatalogos]);

  // El reporte ya consolida las etapas en una sola ejecución. Se usa para que
  // cada pestaña muestre su cantidad sin descargar seis listados completos.
  const loadTabCounts = useCallback(async (signal?: AbortSignal) => {
    setTabCountsLoading(true);
    try {
      const summary = await obtenerReporteResumenTesoreria(undefined, undefined, signal);
      if (signal?.aborted) return;

      const counts = summary.reduce<Record<number, number>>((result, raw) => {
        const item = raw as Record<string, unknown>;
        const estadoItem = Number(item.Estado ?? item.estado ?? 0);
        const cantidad = Number(item.CantidadRegistros ?? item.cantidadRegistros ?? 0);
        result[estadoItem] = (result[estadoItem] ?? 0) + cantidad;
        return result;
      }, {});
      // La pestaña Observada reúne ambos estados del flujo.
      counts[2] = (counts[2] ?? 0) + (counts[7] ?? 0);
      setTabCounts(counts);
    } catch {
      // Los listados siguen disponibles aunque el resumen de contadores falle.
      if (!signal?.aborted) setTabCounts({});
    } finally {
      if (!signal?.aborted) setTabCountsLoading(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void loadTabCounts(controller.signal);
    return () => controller.abort();
  }, [loadTabCounts]);

  const load = useCallback(
    async (status: number, start: string, end: string, correlativo?: number) => {
      if (status === 4 || status === 101) {
        start = start || inicioMesActual();
        end = end || hoy();
      }
      fetchRef.current?.abort();
      const controller = new AbortController();
      fetchRef.current = controller;
      if (status === 4 || status === 101) setRangoRendicionAplicado({ desde: start, hasta: end });
      setSelected(new Set());
      setRows([]);
      setError("");
      setLoading(true);
      try {
        const result = status === 100
          ? estadoBusqueda.length
            ? Array.from(
                new Map(
                  (await Promise.all(
                    estadoBusqueda.map((idEstado) =>
                      listarPagosTesoreria(100, start, end, controller.signal, correlativo, Number(idEstado), bancosPagoFiltro.length ? { idBancos: bancosPagoFiltro.map(Number) } : {}),
                    ),
                  ))
                    .flat()
                    .map((row) => [`${row.correlativo}-${row.idSite}`, row]),
                ).values(),
              ).sort((a, b) => b.correlativo - a.correlativo)
            : await listarPagosTesoreria(100, start, end, controller.signal, correlativo, undefined, bancosPagoFiltro.length ? { idBancos: bancosPagoFiltro.map(Number) } : {})
          : status === 99
          ? (await obtenerReporteResumenTesoreria(start, end, controller.signal)).map((raw) => {
              const r = raw as Record<string, unknown>;
              return { correlativo: 0, idSite: "reporte", estado: Number(r.Estado ?? r.estado ?? 0), tipoMoneda: Number(r.TipoMoneda ?? r.tipoMoneda ?? 0), idResponsable: 0, cantidadRegistros: Number(r.CantidadRegistros ?? r.cantidadRegistros ?? 0), totalPagar: Number(r.TotalPagar ?? r.totalPagar ?? 0), montoRetencion: Number(r.MontoRetencion ?? r.montoRetencion ?? 0), total: Number(r.TotalNeto ?? r.totalNeto ?? 0), moneda: String(r.Moneda ?? r.moneda ?? ""), version: "reporte" } as PagoTesoreriaRow;
            })
          : status === 101
          ? await listarPagosTesoreria(101, start, end, controller.signal) // x Regularizar: IdRegularizar = 1 en el rango de fecha de ingreso
          : status === 4
          ? await listarPagosTesoreria(4, start, end, controller.signal) // Rendición: solo documentos pagados
          : status === 2
          // Observada reúne los estados 2 y 7; el SP filtra por un solo estado, por eso se consultan ambos.
          ? (await Promise.all([2, 7].map((idEstado) => listarPagosTesoreria(idEstado, start, end, controller.signal))))
              .flat()
              .sort((a, b) => b.correlativo - a.correlativo)
          : await listarPagosTesoreria(status, start, end, controller.signal);
        if (!controller.signal.aborted) setRows(result);
      } catch (e) {
        if (!controller.signal.aborted)
          setError(
            getHttpErrorMessage(e, "No se pudieron cargar los recibos."),
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [estadoBusqueda, bancosPagoFiltro],
  );
  useEffect(() => () => fetchRef.current?.abort(), []);
  useEffect(() => {
    if (confirmation) dialog.current?.showModal();
    else dialog.current?.close();
  }, [confirmation]);
  useEffect(() => {
    if (!detail) {
      detailDialog.current?.close();
      return;
    }
    detailDialog.current?.showModal();
    const controller = new AbortController();
    setCuentas([]);
    setCuentasError("");
    setCuentasLoading(true);
    if (!detail.idResponsable) {
      setCuentasLoading(false);
      return () => controller.abort();
    }
    obtenerCuentasPago(detail.idResponsable, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setCuentas(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setCuentasError(
            getHttpErrorMessage(e, "No se pudieron consultar las cuentas."),
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setCuentasLoading(false);
      });
    return () => controller.abort();
  }, [detail]);
  useEffect(() => {
    if (!detail) {
      setHistorialEstados([]);
      setHistorialEstadosError("");
      return;
    }
    const controller = new AbortController();
    setHistorialEstados([]);
    setHistorialEstadosError("");
    setHistorialEstadosLoading(true);
    obtenerHistorialEstadosPago(detail.correlativo, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setHistorialEstados(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setHistorialEstadosError(
            getHttpErrorMessage(e, "No se pudo cargar el historial de estados."),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistorialEstadosLoading(false);
      });
    return () => controller.abort();
  }, [detail?.correlativo]);

  const visibleRows = useMemo(() => {
    if (estado === 100 && !correlativoBusqueda.trim() && !desde && !hasta && !estadoBusqueda.length) return [];
    const search = query.trim().toLocaleLowerCase();
    return rows.filter(
      (r) =>
        coincideResponsableFiltro(r) &&
        (!solicitantesFiltro.length || solicitantesFiltro.includes(r.solicitante ?? "")) &&
        (!rendicion || String(r.idRendicion) === rendicion) &&
        (!modoRend || !estadosFiltro.length || estadosFiltro.includes(String(r.estado))) &&
        (!modoRend || !operacionFiltro || Boolean(r.nroOperacion?.trim()) === (operacionFiltro === "con")) &&
        (estado !== 100 || !estadoBusqueda.length || estadoBusqueda.includes(String(r.estado))) &&
        (!cliente || r.cliente === cliente) &&
        (!monedasFiltro.length || monedasFiltro.includes(String(r.tipoMoneda))) &&
        (!comprobantesFiltro.length || comprobantesFiltro.includes(r.comprobante ?? "")) &&
        (!bancosCtaFiltro.length || bancosCtaFiltro.includes(r.bancoCta ?? "")) &&
        (!bancosPagoFiltro.length || bancosPagoFiltro.some((id) =>
          String(r.idBanco) === id ||
          catalogos.bancos.find((banco) => String(banco.id) === id)?.nombre.trim().toLocaleUpperCase() === (r.banco ?? "").trim().toLocaleUpperCase())) &&
        (groupBy !== "adjunto" || Boolean(r.imgFactura?.trim())) &&
        (!search ||
          [
            r.correlativo,
            r.responsable,
            r.solicitante,
            r.cliente,
            r.proyecto,
            r.site,
            r.idSite,
            r.ot,
            r.detalle,
            r.nroOperacion,
          ]
            .join(" ")
            .toLocaleLowerCase()
            .includes(search)),
    );
  }, [
    rows,
    query,
    cliente,
    monedasFiltro,
    comprobantesFiltro,
    bancosCtaFiltro,
    bancosPagoFiltro,
    catalogos.bancos,
    coincideResponsableFiltro,
    responsablesFiltro,
    solicitantesFiltro,
    rendicion,
    estadosFiltro,
    operacionFiltro,
    estado,
    correlativoBusqueda,
    groupBy,
  ]);
  // Filas que pasan también los filtros propios de la grilla (fila de filtros, filtro de
  // encabezado, búsqueda). Selección, totales y edición trabajan sobre ellas.
  const [gridRows, setGridRows] = useState<PagoTesoreriaRow[] | null>(null);
  const viewRows = useMemo(() => {
    if (!gridRows) return visibleRows;
    const current = new Map(visibleRows.map((row) => [key(row), row]));
    return gridRows.flatMap((row) => {
      const match = current.get(key(row));
      return match ? [match] : [];
    });
  }, [gridRows, visibleRows]);
  const handleGridRows = useCallback((gridVisible: PagoTesoreriaRow[]) => {
    setGridRows(gridVisible);
    const keys = new Set(gridVisible.map(key));
    // Lo que un filtro oculta deja de estar seleccionado (no puede entrar en una acción masiva).
    setSelected((prev) => {
      const next = new Set([...prev].filter((k) => keys.has(k)));
      return next.size === prev.size ? prev : next;
    });
  }, []);
  const requierePaginacion = visibleRows.length > 1000;
  const paoloGroups = useMemo(() => {
    const groups = new Map<string, PagoTesoreriaRow[]>();
    for (const row of rows.filter((item) => !paoloSolicitanteFilter || item.solicitante === paoloSolicitanteFilter)) {
      const label = paoloGroupMode === "moneda"
        ? row.moneda || "Sin moneda"
        : paoloGroupMode === "solicitante"
          ? row.solicitante || "Sin solicitante"
          : row.cliente || "Sin cliente";
      const currency = row.moneda || "Sin moneda";
      const groupKey = `${label}\u001f${currency}`;
      const list = groups.get(groupKey) ?? [];
      list.push(row);
      groups.set(groupKey, list);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([groupKey, items]) => ({
        cliente: groupKey.split("\u001f")[0],
        moneda: groupKey.split("\u001f")[1] || "Sin moneda",
        items: [...items.reduce((acc, item) => {
          const key = `${item.responsable || "Sin responsable"}\u001f${item.tarea || ""}\u001f${item.solicitante || ""}\u001f${item.moneda || "Sin moneda"}`;
          const current = acc.get(key);
          if (current) current.total += item.total || 0;
          else acc.set(key, { ...item });
          return acc;
        }, new Map<string, PagoTesoreriaRow>()).values()].sort((a, b) =>
          [a.responsable, a.tarea, a.solicitante, a.cuenta]
            .map((value) => value || "")
            .join(" ")
            .localeCompare([b.responsable, b.tarea, b.solicitante, b.cuenta].map((value) => value || "").join(" ")),
        ),
        total: sum(items, "total"),
      }));
  }, [rows, paoloGroupMode, paoloSolicitanteFilter]);
  const paoloSolicitantes = useMemo(
    () => [...new Set(rows.map((row) => row.solicitante).filter(Boolean))].sort((a, b) => a!.localeCompare(b!)),
    [rows],
  );
  const paoloAllCollapsed = paoloGroups.length > 0 && paoloGroups.every((group) => paoloCollapsed.has(`${group.cliente}-${group.moneda}`));
  const chuckyGroups = useMemo(() => {
    const groups = new Map<string, PagoTesoreriaRow[]>();
    for (const row of rows) {
      const primary = chuckyGroupMode === "banco" ? (row.idBancoCta == null ? "Sin banco" : String(row.idBancoCta)) : chuckyGroupMode === "responsable" ? (row.responsable || "Sin responsable") : (row.moneda || "Sin moneda");
      const key = `${primary}\u001f${row.moneda || "Sin moneda"}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    return [...groups.entries()].map(([key, items]) => {
      const responsables = new Map<string, PagoTesoreriaRow>();
      for (const item of items) {
        const responsableKey = item.responsable || "Sin responsable";
        const actual = responsables.get(responsableKey);
        if (actual) actual.total += item.total || 0;
        else responsables.set(responsableKey, { ...item });
      }
      const consolidado = [...responsables.values()];
      return { label: key.split("\u001f")[0], moneda: key.split("\u001f")[1], items: consolidado, total: sum(consolidado, "total") };
    });
  }, [rows, chuckyGroupMode]);
  const resumenBancos = useMemo(() => {
    const map = new Map<string, { banco: string; moneda: string; total: number }>();
    for (const row of rows) {
      const banco = row.idBancoCta == null ? "Sin banco" : catalogos.bancosCuenta.find((item) => item.id === row.idBancoCta)?.nombre || "Banco no encontrado";
      const moneda = row.moneda || "Sin moneda";
      const key = `${banco}\u001f${moneda}`;
      const actual = map.get(key);
      if (actual) actual.total += row.totalPagar || 0;
      else map.set(key, { banco, moneda, total: row.totalPagar || 0 });
    }
    return [...map.values()].sort((a, b) => `${a.banco} ${a.moneda}`.localeCompare(`${b.banco} ${b.moneda}`));
  }, [rows, catalogos.bancos]);
  useEffect(() => {
    if (estado !== 8 || programadoSubtab !== "paolo") return;
    setPaoloCollapsed(new Set(paoloGroups.map((group) => `${group.cliente}-${group.moneda}`)));
  }, [estado, programadoSubtab, rows, paoloGroupMode]);
  useEffect(() => {
    if (estado !== 8 || programadoSubtab !== "chucky") return;
    setChuckyCollapsed(new Set(chuckyGroups.map((group) => `${group.label}-${group.moneda}`)));
  }, [estado, programadoSubtab, rows, chuckyGroupMode]);
  const exportarChucky = () => {
    const agrupados = new Map<string, { IdBancoCta: number | string; Banco: string; Responsable: string; Cuenta: string; Moneda: string; Total: number }>();
    for (const row of rows) {
      const banco = row.idBancoCta == null ? "Sin banco" : catalogos.bancosCuenta.find((item) => item.id === row.idBancoCta)?.nombre || "Banco no encontrado";
      const key = `${row.idBancoCta ?? ""}\u001f${row.responsable || "Sin responsable"}\u001f${row.moneda || "Sin moneda"}`;
      const actual = agrupados.get(key);
      if (actual) actual.Total += row.total || 0;
      else agrupados.set(key, { IdBancoCta: row.idBancoCta ?? "", Banco: banco, Responsable: row.responsable || "Sin responsable", Cuenta: row.cuenta || "", Moneda: row.moneda || "Sin moneda", Total: row.total || 0 });
    }
    const data = [...agrupados.values()];
    const sheet = XLSX.utils.json_to_sheet(data); sheet["!cols"] = [14, 32, 24, 14, 16].map((wch) => ({ wch }));
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, "Bancos"); XLSX.writeFile(book, `programado-bancos-${hoy()}.xlsx`);
  };
  const exportarChuckyPdf = async () => {
    const [{ default: jsPDF }, autoTableModule] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const autoTable = autoTableModule.default;
    const nombreBanco = (id: number | null | undefined) => id == null ? "Sin banco" : catalogos.bancosCuenta.find((item) => item.id === id)?.nombre || "Banco no encontrado";
    const body: string[][] = [];
    for (const group of chuckyGroups) {
      const collapsed = chuckyCollapsed.has(`${group.label}-${group.moneda}`);
      body.push([`${collapsed ? "+" : "-"} ${group.label} · ${nombreBanco(group.items[0]?.idBancoCta)} · ${group.moneda}`, "", "", "", ""]);
      if (!collapsed) {
        body.push(...group.items.map((item) => [
          item.idBancoCta == null ? "Sin banco" : `${item.idBancoCta} · ${nombreBanco(item.idBancoCta)}`,
          item.responsable || "", item.cuenta || "", item.moneda || "", `${currencySymbol(item.moneda)} ${money(item.total)}`,
        ]));
      }
      body.push(["TOTAL", "", "", "", `${currencySymbol(group.moneda)} ${money(group.total)}`]);
    }
    body.push(["Total general", "", "", "", `${currencySymbol(chuckyGroups[0]?.moneda)} ${money(chuckyGroups.reduce((total, group) => total + group.total, 0))}`]);
    autoTable(doc, {
      head: [["IdBancoCta · Banco", "Responsable", "Cuenta", "Moneda", "Suma de Total"]],
      body,
      styles: { fontSize: 7, cellPadding: 2 },
      headStyles: { fillColor: [219, 234, 247], textColor: [31, 41, 55] },
      didParseCell: (data) => {
        if (data.section !== "body" || data.column.index !== 0) return;
        const label = String(data.cell.raw || "");
        if (label === "Total general") {
          Object.values(data.row.cells).forEach((cell) => { cell.styles.fillColor = [191, 219, 254]; cell.styles.fontStyle = "bold"; });
        } else if (label === "TOTAL" || label.startsWith("+ ") || label.startsWith("- ")) {
          Object.values(data.row.cells).forEach((cell) => { cell.styles.fillColor = [226, 232, 240]; cell.styles.fontStyle = "bold"; });
        }
      },
    });
    doc.save(`programado-bancos-${hoy()}.pdf`);
  };
  const exportarResumen = () => {
    const data = resumenBancos.map((item) => ({ BancoCta: item.banco, Moneda: item.moneda, SumaTotalPagar: item.total }));
    const sheet = XLSX.utils.json_to_sheet(data); sheet["!cols"] = [{ wch: 24 }, { wch: 14 }, { wch: 20 }];
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, "Resumen"); XLSX.writeFile(book, `programado-resumen-${hoy()}.xlsx`);
  };
  const exportarResumenPdf = async () => {
    const [{ default: jsPDF }, autoTableModule] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    doc.setFontSize(15); doc.text("Resumen de Programado", 14, 18);
    const horaDocumento = new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date());
    doc.setFontSize(9); doc.text(`Fecha del documento: ${fecha(hoy())}  Hora: ${horaDocumento}`, 14, 25);
    const autoTable = autoTableModule.default;
    autoTable(doc, { startY: 31, head: [["BancoCta", "Moneda", "Suma de TotalPagar"]], body: resumenBancos.map((item) => [item.banco, item.moneda, `${currencySymbol(item.moneda)} ${money(item.total)}`]), foot: [["Total general", "", `${currencySymbol(resumenBancos[0]?.moneda)} ${money(resumenBancos.reduce((total, item) => total + item.total, 0))}`]], styles: { fontSize: 9 }, headStyles: { fillColor: [219, 234, 247], textColor: [31, 41, 55] }, footStyles: { fillColor: [219, 234, 247], textColor: [31, 41, 55], fontStyle: "bold" } });
    let y = ((doc as any).lastAutoTable?.finalY ?? 31) + 12;
    doc.setFontSize(11); doc.text("Montos por banco", 14, y); y += 7;
    const max = Math.max(...resumenBancos.map((item) => item.total), 1);
    for (const item of resumenBancos) {
      doc.setFontSize(8); doc.text(`${item.banco} · ${item.moneda}`, 14, y + 3);
      doc.setFillColor(226, 232, 240); doc.rect(68, y, 95, 5, "F");
      doc.setFillColor(37, 99, 235); doc.rect(68, y, Math.max((item.total / max) * 95, 1), 5, "F");
      doc.text(`${currencySymbol(item.moneda)} ${money(item.total)}`, 166, y + 3); y += 9;
    }
    doc.save(`programado-resumen-${hoy()}.pdf`);
  };
  const rowsForFilterOption = (exclude: string) => {
    const search = query.trim().toLocaleLowerCase();
    return rows.filter((r) =>
      (exclude === "responsable" || coincideResponsableFiltro(r)) &&
      (exclude === "solicitante" || !solicitantesFiltro.length || solicitantesFiltro.includes(r.solicitante ?? "")) &&
      (exclude === "rendicion" || !rendicion || String(r.idRendicion) === rendicion) &&
      (!modoRend || exclude === "estado" || !estadosFiltro.length || estadosFiltro.includes(String(r.estado))) &&
      (!modoRend || exclude === "operacion" || !operacionFiltro || Boolean(r.nroOperacion?.trim()) === (operacionFiltro === "con")) &&
      (exclude === "cliente" || !cliente || r.cliente === cliente) &&
      (exclude === "moneda" || !monedasFiltro.length || monedasFiltro.includes(String(r.tipoMoneda))) &&
      (exclude === "comprobante" || !comprobantesFiltro.length || comprobantesFiltro.includes(r.comprobante ?? "")) &&
      (exclude === "banco" || !bancosCtaFiltro.length || bancosCtaFiltro.includes(r.bancoCta ?? "")) &&
       (exclude === "bancoPago" || !bancosPagoFiltro.length || bancosPagoFiltro.some((id) =>
         String(r.idBanco) === id ||
         catalogos.bancos.find((banco) => String(banco.id) === id)?.nombre.trim().toLocaleUpperCase() === (r.banco ?? "").trim().toLocaleUpperCase())) &&
      (!search || [r.correlativo, r.responsable, r.solicitante, r.cliente, r.proyecto, r.site, r.idSite, r.ot, r.detalle, r.nroOperacion]
        .join(" ").toLocaleLowerCase().includes(search)),
    );
  };
  // Opciones de los filtros de Rendición: solo lo que existe en los registros visibles del grid
  // (se conservan las ya marcadas para poder desmarcarlas).
  // En Contabilidad los filtros se alimentan solo con los recibos presentes en la grilla.
  const opcionesFiltroContabilidad = useMemo(() => {
    if (estado !== 9) return null;

    // Se conservan las opciones ya marcadas aunque otro filtro las deje sin registros, para poder desmarcarlas.
    const crearOpciones = (
      campo: string,
      incluye: (row: PagoTesoreriaRow, option: PagoOpcion) => boolean,
      marcada: (option: PagoOpcion) => boolean,
      source: PagoOpcion[],
    ) => {
      const registros = rowsForFilterOption(campo);
      return source.filter((option) => marcada(option) || registros.some((row) => incluye(row, option)));
    };

    return {
      monedas: crearOpciones("moneda", (row, option) => String(row.tipoMoneda) === String(option.id),
        (option) => monedasFiltro.includes(String(option.id)), catalogos.monedas),
      bancosPago: crearOpciones("bancoPago", (row, option) =>
        String(row.idBanco) === String(option.id) ||
        normalizarTextoFiltro(row.banco) === normalizarTextoFiltro(option.nombre),
        (option) => bancosPagoFiltro.includes(String(option.id)), catalogos.bancos),
      comprobantes: crearOpciones("comprobante", (row, option) =>
        normalizarTextoFiltro(row.comprobante) === normalizarTextoFiltro(option.nombre),
        (option) => comprobantesFiltro.includes(option.nombre), catalogos.comprobantes),
      bancosCuenta: crearOpciones("banco", (row, option) =>
        normalizarTextoFiltro(row.bancoCta) === normalizarTextoFiltro(option.nombre),
        (option) => bancosCtaFiltro.includes(option.nombre), catalogos.bancosCuenta),
      responsables: crearOpciones("responsable", (row, option) =>
        String(row.idResponsable) === String(option.id) ||
        normalizarTextoFiltro(row.responsable) === normalizarTextoFiltro(option.nombre),
        (option) => responsablesFiltro.includes(String(option.id)), catalogos.responsables),
    };
  }, [
    estado,
    rows,
    query,
    cliente,
    monedasFiltro,
    comprobantesFiltro,
    bancosCtaFiltro,
    bancosPagoFiltro,
    responsablesFiltro,
    solicitantesFiltro,
    rendicion,
    estadosFiltro,
    operacionFiltro,
    catalogos,
    coincideResponsableFiltro,
  ]);
  const selectedRows = useMemo(
    () => viewRows.filter((r) => selected.has(key(r))),
    [viewRows, selected],
  );
  // Un recibo se puede marcar solo si tiene correlativo, site y versión (y en Rendición, si está pagado).
  const esSeleccionable = (r: PagoTesoreriaRow) =>
    r.correlativo > 0 && Boolean(r.idSite) && Boolean(r.version) && (estado !== 4 || r.estado === 4);
  // Los KPI muestran el total de lo seleccionado; si no hay selección o están todos
  // seleccionados, muestran la totalidad de los registros.
  const kpiBaseRows = estado === 4 ? viewRows.filter((r) => r.estado === 4) : viewRows;
  const kpiSeleccionables = kpiBaseRows.filter(esSeleccionable);
  const kpiTodosSeleccionados =
    kpiSeleccionables.length > 0 && kpiSeleccionables.every((r) => selected.has(key(r)));
  const kpiPorSeleccion = selectedRows.length > 0 && !kpiTodosSeleccionados;
  const kpiRows = kpiPorSeleccion ? selectedRows : kpiBaseRows;
  const selectedCurrencies = new Set(selectedRows.map((r) => r.tipoMoneda));
  const totals = useMemo(
    () =>
      [...new Set(kpiRows.map((r) => r.tipoMoneda))].map((id) => ({
        id,
        nombre:
          kpiRows.find((r) => r.tipoMoneda === id)?.moneda ||
          `Moneda ${id}`,
        total: sum(kpiRows.filter((r) => r.tipoMoneda === id)),
      })),
    [kpiRows],
  );
  const reportMetrics = useMemo(() => {
    const stages = [
      { label: "Revisión", states: [1] },
      { label: "Contabilidad", states: [9] },
      { label: "Programado", states: [8] },
      { label: "Administrativo", states: [5] },
      { label: "Rendición", states: [4] },
      { label: "Observadas", states: [2, 7] },
    ];
    return stages.map((stage) => {
      const items = rows.filter((row) => stage.states.includes(row.estado));
      const currencies = [...new Set(items.map((item) => item.tipoMoneda))].map((currencyId) => ({
        name: items.find((item) => item.tipoMoneda === currencyId)?.moneda || `Moneda ${currencyId}`,
        amount: sum(items.filter((item) => item.tipoMoneda === currencyId)),
      }));
      return { ...stage, count: items.reduce((total, item) => total + (item.cantidadRegistros ?? 1), 0), currencies };
    });
  }, [rows]);
  const reportMaxCount = Math.max(1, ...reportMetrics.map((metric) => metric.count));
  const changeFilter = (setter: (v: string) => void, value: string) => {
    setter(value);
    setSelected(new Set());
  };
  const copiarDatoCuenta = async (value: string | null, label: string) => {
    const text = value?.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setError("");
      setSuccess(`${label} copiada al portapapeles.`);
    } catch {
      setError(`No se pudo copiar la ${label.toLowerCase()}.`);
    }
  };
  const changeTab = (next: number) => {
    if (saving) return;
    const start = next === 4 || next === 101 || next === 100 ? inicioMesActual() : "";
    const end = next === 4 || next === 101 || next === 100 ? hoy() : "";
    setEstado(next);
    setProgramadoSubtab("recibos");
    setDesde(start);
    setHasta(end);
    setQuery("");
    setCorrelativoBusqueda("");
    setEstadoBusqueda([]);
    setCliente("");
    setMonedasFiltro([]);
    setComprobantesFiltro([]);
    setBancosCtaFiltro([]);
    setBancosPagoFiltro([]);
    setResponsablesFiltro([]);
    setBusquedaResponsable("");
    setSolicitantesFiltro([]);
    setBusquedaSolicitante("");
    setRendicion("");
    setEstadosFiltro([]);
    setOperacionFiltro("");
    if (next === 4 || next === 101) setGroupBy("solicitante"); // Rendición agrupa por solicitante por defecto
    else if (next !== 1 && groupBy === "serie-view-detalle") setGroupBy("todos");
    else if (modoRend && groupBy === "solicitante") setGroupBy("todos");
    setForm(initialForm());
    setRegistroPagoAbierto(false);
    setContabilidadValida(false);
    setSuccess("");
    setRangoRendicionAplicado(null);
    // Búsqueda y Rendición no consultan al entrar: esperan el botón Buscar (Rendición queda con el mes en curso).
    if (next === 100 || next === 4) {
      fetchRef.current?.abort();
      setRows([]);
      setLoading(false);
    } else {
      void load(next, start, end);
    }
  };
  // Revisión se edita directamente en las celdas: cada guardado actualiza la fila en memoria
  // (valores y nueva versión) sin recargar la lista ni mostrar mensajes.
  const applyRevisionSaved = (row: PagoTesoreriaRow, guardado: PagoRevisionGuardado) => {
    setRows((actual) => actual.map((r) => key(r) === key(row)
      ? { ...r, ...guardado, version: guardado.version ?? r.version } : r));
  };
  const medio =
    catalogos.transferencias
      .find((o) => String(o.id) === form.idTransferencia)
      ?.nombre.toUpperCase() || "";
  const isCheque = medio.includes("CHEQUE");
  const isEfectivo = medio.includes("EFECTIVO");
  const datosRegistroPagoCompletos = Boolean(
    form.idEjecutor &&
      form.idTransferencia &&
      form.idBanco &&
      form.idMoneda2 &&
      form.fechaDeposito &&
      form.fechaDeposito <= hoy() &&
      (isCheque ? form.cheque.trim() : isEfectivo || form.nroOperacion.trim()),
  );
  // En Administrativo, enviar a Programado depende de los datos registrados
  // en el bloque Registrar pago, no de las cuentas de cada recibo.
  const review = () => {
    setError("");
    setSuccess("");
    if (!registroPagoDisponible) {
      setError("El registro de pago no está habilitado en esta etapa.");
      return;
    }
    if (!esPago || selectedRows.some((r) => r.totalPagar <= 0)) {
      setError(
        "Solo se pueden pagar recibos de Administrativo o Programado con importe neto positivo.",
      );
      return;
    }
    if (!selectedRows.length || selectedRows.length > 1000) {
      setError("Seleccione entre 1 y 1000 recibos para registrar el lote.");
      return;
    }
    if (
      selectedCurrencies.size !== 1 ||
      selectedRows.some((r) => r.tipoMoneda !== Number(form.idMoneda2))
    ) {
      setError(
        "La moneda del pago debe coincidir con todos los recibos seleccionados. Registre cada moneda en un lote separado.",
      );
      return;
    }
    if (form.fechaDeposito > hoy()) {
      setError("La fecha de depósito no puede ser futura.");
      return;
    }
    setConfirmation({
      estadoOrigen: estado,
      idEjecutor: Number(form.idEjecutor),
      idTransferencia: Number(form.idTransferencia),
      idBanco: Number(form.idBanco),
      idMoneda2: Number(form.idMoneda2),
      fechaDeposito: form.fechaDeposito,
      cheque: form.cheque.trim(),
      nroOperacion: form.nroOperacion.trim(),
      comentario: form.comentario.trim(),
      items: crearItemsTesoreria(selectedRows),
    });
  };
  const grabar = async () => {
    if (!selectedRows.length) { setError("No existen registros seleccionados"); return; }
    if (!datosRegistroPagoCompletos) { setError("Complete los datos del pago y seleccione al menos un recibo."); return; }
    setSaving(true); setError("");
    try {
      const result = await grabarPagoTesoreria({ ...form, idEjecutor: Number(form.idEjecutor), idTransferencia: Number(form.idTransferencia), idBanco: Number(form.idBanco), idMoneda2: Number(form.idMoneda2), items: crearItemsTesoreria(selectedRows) });
      setSuccess(`${result.procesados} recibo(s) guardado(s) y marcado(s) como pagado(s).`);
      await load(estado, desde, hasta);
    } catch (e) { setError(getHttpErrorMessage(e, "No se pudo grabar la información del pago.")); } finally { setSaving(false); }
  };
  const save = async () => {
    if (!confirmation || submitting.current) return;
    submitting.current = true;
    setSaving(true);
    const request = confirmation;
    try {
      const result = await registrarPagosTesoreria(request);
      setConfirmation(null);
      setForm((prev) => ({
        ...prev,
        cheque: "",
        nroOperacion: "",
        comentario: "",
      }));
      await load(estado, desde, hasta);
      setSuccess(
        `${result.procesados} recibo(s) registrado(s) como pagados. Puede consultarlos en Rendición.`,
      );
    } catch (e) {
      setConfirmation(null);
      await load(estado, desde, hasta);
      setError(
        getHttpErrorMessage(
          e,
          "No se pudo confirmar el pago. Revise la lista actualizada y el historial antes de volver a intentarlo.",
        ),
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };
  // Misma regla que el lápiz de gastos: se edita todo menos Rechazado (3); si está Pagado (4)
  // el editor restringe los campos modificables.
  const abrirModificar = () => {
    const fila = selectedRows[0];
    if (!fila || selectedRows.length !== 1) return;
    if (fila.estado === 3) { setError("Un recibo rechazado no se puede modificar."); return; }
    setGastoEditorRequest({ correlativo: Math.trunc(fila.correlativo), mode: "editar" });
  };
  useEffect(() => {
    if (!gastoEditorRequest) return;
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setGastoEditorRequest(null);
    };
    window.addEventListener("keydown", cerrarConEscape);
    return () => window.removeEventListener("keydown", cerrarConEscape);
  }, [gastoEditorRequest]);
  const exportar = () => {
    // Mismas columnas que el grid (sin las auxiliares de agrupación); "A pagar/Pagado" se separa en monto y moneda.
    const columnas = gridColumns.filter((c) => c.visible !== false && c.dataField !== "verDetalle");
    const data = viewRows.map((r) => {
      const fila: Record<string, string | number | null> = {};
      for (const c of columnas) {
        const campo = c.dataField;
        const caption = c.caption ?? campo;
        if (campo === "totalPagar") {
          fila[caption] = r.totalPagar;
          if (!columnas.some((col) => col.dataField === "monedaPagar")) fila[`${caption} - Moneda`] = r.moneda || "—";
        } else if (campo === "correlativo") {
          fila.Recibo = r.correlativo;
          fila.OT = r.ot || "—";
        } else if (campo === "imgFactura") {
          fila[caption] = r.imgFactura || "Sin factura adjunta";
        } else {
          const valor = getCellValue(r, c, campo);
          if (c.dataType === "date") fila[caption] = fecha(valor == null ? null : String(valor));
          else if (typeof valor === "number") fila[caption] = valor;
          else fila[caption] = valor == null || valor === "" ? "—" : String(valor);
        }
      }
      return fila;
    });
    const sheet = XLSX.utils.json_to_sheet(data);
    sheet["!cols"] = Object.keys(data[0] ?? {}).map((encabezado) => ({ wch: Math.min(Math.max(encabezado.length + 2, 14), 38) }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, modoRend ? "Rendicion" : "Recibos");
    XLSX.writeFile(book, `tesoreria-${estado}-${hoy()}.xlsx`);
  };
  // Campos del detalle del recibo: los usa el cuadro de detalle y su exportación a Excel.
  const camposDetalle = (d: PagoTesoreriaRow): Array<[string, string | null | undefined]> => [
    ["Responsable", d.responsable],
    ["Solicitante", d.solicitante],
    ["Cliente", d.cliente],
    ["Proyecto", d.proyecto],
    ["Site", `${d.idSite} · ${d.site || ""}`],
    ["OT", d.ot],
    ["Tipo de trabajo", d.tipoTrabajo],
    ["Tarea", d.tarea],
    ["Comprobante", d.comprobante],
    ["Serie", d.serie],
    ["RUC", d.ruc],
    ["Fecha de emisión", fecha(d.fecEmision)],
    ["Rendición", d.rendicion],
    ["Turno de revisión", d.revisionPm],
    ["Revisión de aprobación", d.revisionPmAprobar],
    ["Fecha de revisión de aprobación", fecha(d.fechaRevisionAprobar)],
    ["Fecha de revisión", fecha(d.fechaRevision)],
    ["Ingreso", fecha(d.fecha)],
    ["Depósito", fecha(d.fechaDeposito)],
    ["Banco del pago", d.banco],
    [
      "IdBancoCta",
      d.idBancoCta == null
        ? null
        : `${d.idBancoCta} · ${catalogos.bancosCuenta.find((b) => b.id === d.idBancoCta)?.nombre || "Banco no encontrado"}`,
    ],
    ["Cuenta", d.cuenta],
    ["CuentaInter", d.cuentaInter],
    ["NombreCta", d.nombreCta],
    ["Operación / Cheque", `${d.nroOperacion || "—"} / ${d.cheque || "—"}`],
    ["Observación", d.observacion],
  ];
  const exportarPaolo = () => {
    const agrupados = new Map<string, {
      Cliente: string;
      Responsable: string;
      Tarea: string;
      Solicitante: string;
      Cuenta: string;
      Banco: string;
      Moneda: string;
      "Suma de Total": number;
      "Suma de Retencion": number;
      "Suma de TotalPagar": number;
    }>();
    for (const r of viewRows) {
      const values = {
        Cliente: r.cliente || "",
        Responsable: r.responsable || "",
        Tarea: r.tarea || "",
        Solicitante: r.solicitante || "",
        Cuenta: r.cuenta || "",
        Banco: r.bancoCta?.trim() || "Sin banco",
        Moneda: r.moneda || "",
      };
      const id = [values.Cliente, values.Responsable, values.Tarea, values.Solicitante, values.Cuenta, values.Banco, values.Moneda].join("\u001f");
      const actual = agrupados.get(id);
      if (actual) {
        actual["Suma de Total"] += r.total || 0;
        actual["Suma de Retencion"] += r.montoRetencion || 0;
        actual["Suma de TotalPagar"] += r.totalPagar || 0;
      } else {
        agrupados.set(id, {
          ...values,
          "Suma de Total": r.total || 0,
          "Suma de Retencion": r.montoRetencion || 0,
          "Suma de TotalPagar": r.totalPagar || 0,
        });
      }
    }
    const data = [...agrupados.values()].sort((a, b) =>
      [a.Cliente, a.Responsable, a.Tarea, a.Solicitante, a.Cuenta, a.Banco]
        .join(" ").localeCompare([b.Cliente, b.Responsable, b.Tarea, b.Solicitante, b.Cuenta, b.Banco].join(" ")),
    );
    const exportRows: typeof data = [];
    const rowLevels: { level: number }[] = [];
    for (const cliente of [...new Set(data.map((row) => row.Cliente))]) {
      const items = data.filter((row) => row.Cliente === cliente);
      exportRows.push(...items);
      rowLevels.push(...items.map(() => ({ level: 1 })));
      exportRows.push({
        Cliente: `Total ${cliente || "sin cliente"}`,
        Responsable: "",
        Tarea: "",
        Solicitante: "",
        Cuenta: "",
        Banco: "",
        Moneda: "",
        "Suma de Total": items.reduce((total, row) => total + row["Suma de Total"], 0),
        "Suma de Retencion": items.reduce((total, row) => total + row["Suma de Retencion"], 0),
        "Suma de TotalPagar": items.reduce((total, row) => total + row["Suma de TotalPagar"], 0),
      });
      rowLevels.push({ level: 0 });
    }
    const sheet = XLSX.utils.json_to_sheet(exportRows, {
       header: ["Cliente", "Responsable", "Tarea", "Solicitante", "Cuenta", "Banco", "Moneda", "Suma de Total", "Suma de Retencion", "Suma de TotalPagar"],
    });
    const totalGeneral = {
      Cliente: "Total general",
      Responsable: "",
      Tarea: "",
      Solicitante: "",
      Cuenta: "",
      Banco: "",
      Moneda: "",
      "Suma de Total": data.reduce((total, row) => total + row["Suma de Total"], 0),
      "Suma de Retencion": data.reduce((total, row) => total + row["Suma de Retencion"], 0),
      "Suma de TotalPagar": data.reduce((total, row) => total + row["Suma de TotalPagar"], 0),
    };
    XLSX.utils.sheet_add_aoa(sheet, [[
      totalGeneral.Cliente, "", "", "", "", "", "", totalGeneral["Suma de Total"],
      totalGeneral["Suma de Retencion"], totalGeneral["Suma de TotalPagar"],
    ]], { origin: -1 });
    sheet["!rows"] = [...rowLevels, { level: 0 }];
    for (let row = 2; row <= exportRows.length + 2; row += 1) {
      for (const column of ["H", "I", "J"]) {
        const cell = sheet[`${column}${row}`];
        if (cell) cell.z = '"S/" #,##0.00';
      }
    }
    sheet["!cols"] = [13, 30, 36, 38, 18, 24, 12, 16, 20, 22].map((wch) => ({ wch }));
    sheet["!autofilter"] = { ref: `A1:J${exportRows.length + 1}` };
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Gerencia");
    XLSX.writeFile(book, `programado-gerencia-${hoy()}.xlsx`);
  };
  const exportarPaoloPdf = async () => {
    const [{ default: jsPDF }, autoTableModule] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const autoTable = autoTableModule.default;
    const body: string[][] = [];
    for (const group of paoloGroups) {
      const key = `${group.cliente}-${group.moneda}`;
      const collapsed = paoloCollapsed.has(key);
      body.push([`${collapsed ? "â–¶" : "â–¼"} ${group.cliente} · ${group.moneda} (${group.items.length})`, "", "", "", "", "", "", ""]);
      if (!collapsed) {
        body.push(...group.items.map((item) => [
          item.cliente || "", item.responsable || "", item.tarea || "", item.solicitante || "",
          item.cuenta || "", item.bancoCta?.trim() || "Sin banco", item.moneda || "", `${currencySymbol(item.moneda)} ${money(item.total)}`,
        ]));
      }
      body.push([`Total ${group.cliente}`, "", "", "", "", "", "", `${currencySymbol(group.moneda)} ${money(group.total)}`]);
    }
    body.push(["Total general", "", "", "", "", "", "", `${currencySymbol(paoloGroups[0]?.moneda)} ${money(paoloGroups.reduce((total, group) => total + group.total, 0))}`]);
    autoTable(doc, {
      head: [["Cliente", "Responsable", "Tarea", "Solicitante", "Cuenta", "Banco", "Moneda", "Suma de Total"]],
      body,
      styles: { fontSize: 7, cellPadding: 2 },
      headStyles: { fillColor: [219, 234, 247], textColor: [31, 41, 55] },
      didParseCell: (data) => {
        if (data.section !== "body" || data.column.index !== 0) return;
        const label = String(data.cell.raw || "");
        if (label === "Total general") {
          Object.values(data.row.cells).forEach((cell) => { cell.styles.fillColor = [191, 219, 254]; cell.styles.fontStyle = "bold"; });
        } else if (label.startsWith("Total ")) {
          Object.values(data.row.cells).forEach((cell) => { cell.styles.fillColor = [226, 232, 240]; cell.styles.fontStyle = "bold"; });
        }
      },
    });
    doc.save(`programado-gerencia-${hoy()}.pdf`);
  };

  const revisionEditor = usePagoRevisionEditor({
    catalogos,
    permisos: permisosRevision,
    rowKey: key,
    disabled: saving || loading || !puedePagar,
    onSaved: applyRevisionSaved,
  });

  // Rendición: actualiza solo el Nro. de operación (acción "rendicion", bloque Operación) y refresca la fila
  // para conservar la versión vigente y poder encadenar ediciones sin recargar la lista.
  const guardarOperacionRendicion = async (row: PagoTesoreriaRow, nroOperacion: string) => {
    await ejecutarAccionTesoreria({
      accion: "rendicion",
      items: crearItemsTesoreria([row]),
      observacion: "",
      aplicarOperacion: true,
      nroOperacion,
    });
    try {
      const [fresca] = await listarPagosTesoreria(100, "", "", undefined, row.correlativo, 4);
      if (!fresca) throw new Error("sin fila");
      setRows((actual) => actual.map((r) => (key(r) === key(row) ? { ...r, ...fresca } : r)));
    } catch {
      void load(estado, desde, hasta);
    }
  };

  const cellStack = { display: "block", lineHeight: 1.25 } as const;
  const cellSub = { display: "block", fontSize: 11, color: "#64748b", overflow: "hidden", textOverflow: "ellipsis" } as const;
  const nombreEstado = (r: PagoTesoreriaRow) =>
    catalogos.estados.find((item) => item.id === r.estado)?.nombre || labelEstadoHistorial(r.estado);
  const bancoCuentaNombre = (r: PagoTesoreriaRow) =>
    r.idBancoCta == null
      ? "—"
      : `${r.idBancoCta} · ${catalogos.bancosCuenta.find((b) => b.id === r.idBancoCta)?.nombre || "Banco no encontrado"}`;
  const monedaGrupo = (r: PagoTesoreriaRow) => r.moneda || `Moneda ${r.tipoMoneda}`;
  const copyButton = (text: string | null, label: string, truncate = false) =>
    text ? (
      <button
        className={`pt-copy-value${truncate ? " pt-copy-truncate" : ""}`}
        title={`Copiar ${label.toLowerCase()}`}
        onClick={(e) => {
          e.stopPropagation();
          void copiarDatoCuenta(text, label);
        }}
      >
        {text}
      </button>
    ) : (
      "—"
    );
  const groupColumn = (
    dataField: string,
    label: (r: PagoTesoreriaRow) => string,
    caption = "Grupo"
  ): GridColumn<PagoTesoreriaRow> => ({
    dataField,
    caption,
    visible: false,
    allowGrouping: true,
    allowFiltering: false,
    allowHeaderFilter: false,
    allowSearch: false,
    calculateCellValue: (r) => `${label(r)} · ${monedaGrupo(r)}`,
  });
  const noFilter = { allowFiltering: false, allowHeaderFilter: false, allowSearch: false } as const;
  const nombreComprobante = (row: PagoTesoreriaRow) =>
    catalogos.comprobantes.find((item) => item.id === row.idComprobante)?.nombre || row.comprobante || "Sin comprobante";

  const gridColumns: GridColumn<PagoTesoreriaRow>[] = [
    // Orden fijo de inicio: Recibo / OT, Cliente, Proyecto, Site, Tipo trabajo, Fecha, Solicitante, Responsable.
    {
      dataField: "correlativo",
      caption: "Recibo / OT",
      width: 120,
      fixed: true,
      cellRender: (_v, r) => (
        <span style={cellStack}>
          <button className="pt-link" onClick={(e) => { e.stopPropagation(); setDetail(r); }}>{r.correlativo}</button>
          <small style={cellSub}>OT {r.ot || "—"}</small>
        </span>
      ),
    },
    { dataField: "cliente", caption: "Cliente", width: 130, calculateCellValue: (r) => r.cliente || "—" },
    { dataField: "proyecto", caption: "Proyecto", width: 170, calculateCellValue: (r) => r.proyecto || "—" },
    { dataField: "site", caption: "Site", width: 170, calculateCellValue: (r) => r.site || r.idSite || "—" },
    { dataField: "tipoTrabajo", caption: "Tipo trabajo", width: 130, calculateCellValue: (r) => r.tipoTrabajo || "—" },
    {
      dataField: "fechaMostrada",
      caption: "Fecha",
      dataType: "date",
      width: 100,
      calculateCellValue: (r) => fechaIso(modoRend ? r.fechaDeposito : r.fecha),
      cellRender: (v) => fecha(v == null ? null : String(v)),
    },
    { dataField: "solicitante", caption: "Solicitante", width: 180, calculateCellValue: (r) => r.solicitante || "—" },
    {
      dataField: "responsable",
      caption: "Responsable",
      width: 200,
      calculateCellValue: (r) => r.responsable || "Sin responsable",
      cellRender: (_v, r) => (
        <span style={cellStack}>
          <strong style={{ fontWeight: 600 }}>{r.responsable || "Sin responsable"}</strong>
          {modoRend && <small style={cellSub}>Rendición: {r.rendicion || "Sin estado"}</small>}
          {estado === 9 && <small style={cellSub}>Revisión: {r.revisionPm || "—"} · {fecha(r.fechaRevision)}</small>}
          {estado === 2 && (
            <small style={cellSub} title={r.observacion || undefined}>
              {r.estado === 7 ? "Observado administrativo" : "Observado de aprobación"}: {r.observacion || "Sin motivo"}
            </small>
          )}
        </span>
      ),
    },
    {
      // Campo visual independiente: evita que una configuración persistida
      // anterior o el campo usado por filtros oculte el comprobante en Revisión.
      dataField: "comprobanteVista",
      caption: "Comprobante",
      width: 170,
      calculateCellValue: nombreComprobante,
      ...(estado === 1
        ? { cellRender: (_v: unknown, r: PagoTesoreriaRow) => revisionEditor.comprobante(r) }
        : null),
    },
    ...(estado === 100 || modoRend
      ? [{ dataField: "estadoNombre", caption: "Estado", width: 130, calculateCellValue: nombreEstado } as GridColumn<PagoTesoreriaRow>]
      : []),
    {
      dataField: "siteDetalle",
      caption: "Site + Detalle",
      width: 260,
      calculateCellValue: (r) => [r.idSite, r.site, r.detalle].filter(Boolean).join(" / ") || "—",
      cellRender: (v) => copyButton(String(v) === "—" ? null : String(v), "Site y detalle", true),
    },
    {
      dataField: "tipoPago",
      caption: "TipoPago",
      width: 160,
      calculateCellValue: (r: PagoTesoreriaRow) =>
        catalogos.tiposPago.find((item) => item.id === r.idTipoPago)?.nombre || "—",
      ...(estado === 1
        ? { cellRender: (_v: unknown, r: PagoTesoreriaRow) => revisionEditor.tipoPago(r) }
        : null),
    },
    ...(estado === 1 || estado === 9
      ? [{
          dataField: "revisionAprobar",
          caption: "Revisión de aprobación",
          width: 180,
          calculateCellValue: (r: PagoTesoreriaRow) => r.revisionPmAprobar?.trim() || "Sin registro",
          cellRender: (v: unknown, r: PagoTesoreriaRow) => (
            <span style={cellStack}>
              <strong style={{ fontWeight: 600 }}>{String(v)}</strong>
              <small style={cellSub}>{fecha(r.fechaRevisionAprobar)}</small>
            </span>
          ),
        } as GridColumn<PagoTesoreriaRow>]
      : []),
    // Sin Total en ninguna pestaña; Retención solo en Contabilidad (9) y Administrativo (5).
    // A pagar (Pagado en Rendición) y Moneda van en columnas separadas.
    ...(estado === 9 || estado === 5
      ? [{ dataField: "montoRetencion", caption: "Retención", dataType: "number", width: 110, cellRender: (_v: unknown, r: PagoTesoreriaRow) => money(r.montoRetencion) } as GridColumn<PagoTesoreriaRow>]
      : []),
    {
      dataField: "totalPagar",
      caption: modoRend ? "Pagado" : "A pagar",
      dataType: "number",
      width: 130,
      cellRender: (_v, r) => <span className="pt-amount">{money(r.totalPagar)}</span>,
    },
    {
      dataField: "monedaPagar",
      caption: "Moneda",
      placeAfter: "totalPagar",
      width: 100,
      calculateCellValue: (r) => r.moneda || "—",
    },
    {
      dataField: "verDetalle",
      caption: "Detalle",
      width: 80,
      alignment: "center",
      allowSorting: false,
      ...noFilter,
      calculateCellValue: () => "",
      cellRender: (_v, r) => (
        <button
          title="Ver detalle y cuentas"
          aria-label={`Ver detalle del recibo ${r.correlativo}`}
          onClick={(e) => { e.stopPropagation(); setDetail(r); }}
        >
          <Eye size={16} />
        </button>
      ),
    },
    { dataField: "serie", caption: "Serie", width: 110, calculateCellValue: (r) => r.serie || "—" },
    {
      dataField: "imgFactura",
      caption: "View factura",
      width: 100,
      alignment: "center",
      allowSorting: false,
      // El archivo se sigue abriendo desde la celda, pero para la grilla se expone
      // un valor semántico. Así el filtro permite distinguir recibos con y sin adjunto.
      calculateCellValue: (r: PagoTesoreriaRow) =>
        r.imgFactura?.trim() ? "Con adjunto" : "Sin adjunto",
      lookup: [
        { value: "con", label: "Con adjunto" },
        { value: "sin", label: "Sin adjunto" },
      ],
      cellRender: (_v, r) => (
        <span onClick={(e) => e.stopPropagation()}>
          <FacturaLink referencia={r.imgFactura} correlativo={r.correlativo} />
        </span>
      ),
    },
    ...(estado === 1 || estado === 9 || estado === 5 || estado === 2 || estado === 100
      ? [{ dataField: "banco", caption: "Banco", width: 140, calculateCellValue: (r: PagoTesoreriaRow) => r.banco || "—" } as GridColumn<PagoTesoreriaRow>]
      : []),
    { dataField: "cuenta", caption: "Cuenta", width: 170, calculateCellValue: (r) => r.cuenta || "—", cellRender: (_v, r) => copyButton(r.cuenta, "Cuenta") },
    { dataField: "cuentaInter", caption: "CuentaInter", width: 190, calculateCellValue: (r) => r.cuentaInter || "—", cellRender: (_v, r) => copyButton(r.cuentaInter, "CuentaInter") },
    { dataField: "nombreCta", caption: "NombreCta", width: 180, calculateCellValue: (r) => r.nombreCta || "—" },
    { dataField: "idBancoCta", caption: "IdBancoCta", width: 200, calculateCellValue: bancoCuentaNombre },
    ...(estado === 9 || estado === 1 || modoRend
      ? [{
          dataField: "anticipo",
          caption: "Anticipo",
          width: 160,
          calculateCellValue: (r: PagoTesoreriaRow) => catalogos.anticipos.find((item) => item.id === r.idAnticipo)?.nombre || "—",
          ...(estado === 1 ? { cellRender: (_v: unknown, r: PagoTesoreriaRow) => revisionEditor.anticipo(r) } : null),
        } as GridColumn<PagoTesoreriaRow>]
      : []),
    ...(modoRend
      ? [
          { dataField: "transferencia", caption: "Transferencia", width: 150, calculateCellValue: (r: PagoTesoreriaRow) => r.transferencia || (r.idTransferencia != null ? String(r.idTransferencia) : "—") },
          { dataField: "banco", caption: "Banco", width: 140, calculateCellValue: (r: PagoTesoreriaRow) => r.banco || (r.idBanco != null ? String(r.idBanco) : "—") },
        ] as GridColumn<PagoTesoreriaRow>[]
      : []),
    ...(modoRend || estado === 1
      ? [{
          dataField: "nroOperacion",
          caption: "NroOperacion",
          width: 160,
          calculateCellValue: (r: PagoTesoreriaRow) => r.nroOperacion || "—",
          ...(estado === 1 ? { cellRender: (_v: unknown, r: PagoTesoreriaRow) => revisionEditor.operacion(r) } : null),
          ...(modoRend
            ? {
                cellRender: (_v: unknown, r: PagoTesoreriaRow) => (
                  <RendicionOperacionCell
                    row={r}
                    disabled={saving || loading || !puedePagar || r.estado !== 4}
                    onSave={guardarOperacionRendicion}
                  />
                ),
              }
            : null),
        } as GridColumn<PagoTesoreriaRow>]
      : []),
    ...(estado === 1 || estado === 5
      ? [{ dataField: "ruc", caption: "RUC", width: 120, calculateCellValue: (r: PagoTesoreriaRow) => r.ruc || "—" } as GridColumn<PagoTesoreriaRow>]
      : []),
    // Columnas auxiliares para agrupar (equivalen a las opciones de "Agrupar recibos").
    groupColumn("grp_comprobante", (r) => `${estado === 5 ? "" : `${r.revisionPm?.trim() || "Sin revisión"} · `}${nombreComprobante(r)}`, "Comprobante"),
    groupColumn("grp_proyecto", (r) => `${r.proyecto || "Sin proyecto"} · ${r.idSite || "Sin site"}${r.site ? ` · ${r.site}` : ""}`),
    // Sin el sufijo de moneda que agrega groupColumn (evita "DOLARES · DOLARES").
    { ...groupColumn("grp_moneda", () => "", "Moneda"), calculateCellValue: (r: PagoTesoreriaRow) => monedaGrupo(r) },
    groupColumn("grp_responsable", (r) => r.responsable || "Sin responsable", "Responsable"),
    groupColumn("grp_solicitante", (r) => r.solicitante || "Sin solicitante"),
    groupColumn("grp_banco", (r) => r.banco || "Sin banco"),
    groupColumn("grp_adjunto", () => "Documentos con adjunto"),
    groupColumn("grp_serie", (r) => `${r.serie?.trim() || "Sin serie"} · ${r.imgFactura?.trim() ? "Con documento adjunto" : "Sin documento adjunto"}`),
  ];
  // Revisión inicia por comprobante y se desglosa por responsable.
  // Administrativo agrupa por Moneda por defecto.
  const groupFields: string[] = estado === 1 ? ["grp_comprobante", "grp_responsable"] : estado === 5 ? ["grp_moneda"] : [];

  return (
    <AppPage title="Pagos de tesorería" fillHeight style={{ padding: "4px 8px 0" }}>
      <div className="pt-page pt-page-compact">
        <header className="pt-hero pt-hero-compact">
          <div className="pt-heading">
            <span className="pt-kicker">
              <ReceiptText size={14} /> FINANZAS / TESORERÃA
            </span>
            
          </div>
          <div className="pt-metrics">
            <div>
              <span>{kpiPorSeleccion ? "Recibos seleccionados" : "Recibos en consulta"}</span>
              <strong>{loading ? "—" : kpiRows.length}</strong>
            </div>
            {totals.map((t) => (
              <div key={t.id}>
                <span>
                  {modoRend ? "Pagado" : "Por pagar"} · {t.nombre}
                </span>
                <strong>{money(t.total)}</strong>
              </div>
            ))}
          </div>
        </header>
        <nav className="pt-tabs" aria-label="Estado de los pagos">
          {tabs.filter((tab) => tab.estado !== 0).map((tab) => (
            <button
              key={tab.estado}
              type="button"
              aria-current={estado === tab.estado ? "page" : undefined}
              disabled={saving}
              className={estado === tab.estado ? "active" : ""}
              onClick={() => changeTab(tab.estado)}
            >
              <tab.icon size={17} />
              {tab.label}
              {tab.estado >= 0 && tab.estado !== 99 && tab.estado !== 100 && tab.estado !== 101
                ? <span>{tabCountsLoading ? "…" : (tabCounts[tab.estado] ?? 0)}</span>
                : estado === tab.estado && <span>{estado === 100 && !correlativoBusqueda.trim() ? 0 : estado === 4 ? rows.filter((r) => r.estado === 4).length : rows.length}</span>}
            </button>
          ))}
        </nav>
        {estado === 8 && (
          <nav className="pt-subtabs" aria-label="Vistas de Programado">
            {programadoSubtabs.map((subtab) => (
              <button
                key={subtab.key}
                type="button"
                className={programadoSubtab === subtab.key ? "active" : ""}
                aria-current={programadoSubtab === subtab.key ? "page" : undefined}
                onClick={() => {
                  setProgramadoSubtab(subtab.key);
                  setSelected(new Set());
                  setDetail(null);
                }}
              >
                {subtab.label}
              </button>
            ))}
          </nav>
        )}
            {(modoRend || estado === 100) && <form
          className="pt-filters"
          onSubmit={(e) => {
            e.preventDefault();
            // Rendición solo consulta al pulsar el botón Buscar (no con Enter ni al cambiar fechas).
            if (modoRend) return;
            if (desde && hasta && desde > hasta) {
              setError("La fecha inicial no puede superar la final.");
              return;
            }
            void load(estado, desde, hasta);
          }}
        >
          <fieldset disabled={saving}>
            <label className="pt-search">
              <Search size={17} />
              <input
                aria-label="Buscar recibos"
                placeholder="Recibo, OT, responsable, proyecto u operación…"
                value={query}
                onChange={(e) => changeFilter(setQuery, e.target.value)}
              />
            </label>
            <label className="pt-field">
              <span>Ingreso desde</span>
              <input
                type="date"
                value={desde}
                onChange={(e) => setDesde(e.target.value)}
              />
            </label>
            <label className="pt-field">
              <span>Hasta</span>
              <input
                type="date"
                  value={hasta}
                min={desde || undefined}
                onChange={(e) => setHasta(e.target.value)}
              />
            </label>
            {modoRend && (
              <button
                type="button"
                className="pt-primary"
                disabled={loading}
                onClick={() => {
                  if (!desde || !hasta) {
                    setError("Ingrese la fecha de inicio y la fecha fin para realizar la búsqueda.");
                    return;
                  }
                  if (desde > hasta) {
                    setError("La fecha inicial no puede superar la final.");
                    return;
                  }
                  setError("");
                  setSelected(new Set());
                  void load(estado, desde, hasta);
                }}
              >
                <Search size={15} />
                Buscar
              </button>
            )}
					<button
						type="button"
						disabled={loading}
						onClick={() => {
							// Rendición vuelve al mes en curso; Búsqueda queda sin rango
							const rangoDesde = modoRend ? inicioMesActual() : "";
							const rangoHasta = modoRend ? hoy() : "";
							setQuery("");
							setDesde(rangoDesde);
							setHasta(rangoHasta);
							setCliente("");
							setMonedasFiltro([]);
							setComprobantesFiltro([]);
							setBancosCtaFiltro([]);
							setBancosPagoFiltro([]);
							setResponsablesFiltro([]);
							setBusquedaResponsable("");
							setSolicitantesFiltro([]);
							setBusquedaSolicitante("");
							setRendicion("");
							setEstadosFiltro([]);
							setEstadoBusqueda([]);
							setOperacionFiltro("");
							setSelected(new Set());
							void load(estado, rangoDesde, rangoHasta);
						}}
						title="Limpiar filtros"
						aria-label="Limpiar filtros"
					>
						<RefreshCw size={16} />
					</button>
          </fieldset>
        </form>}
        {estado === 100 && (
          <form className="pt-filters pt-search-only" onSubmit={(e) => {
            e.preventDefault();
            if (!desde || !hasta) { setError("Ingrese la fecha de inicio y la fecha fin para realizar la búsqueda."); return; } const parsed = Number(correlativoBusqueda.trim());
            const hasFilter = (Number.isInteger(parsed) && parsed > 0) || estadoBusqueda.length > 0 || desde || hasta || cliente || monedasFiltro.length || comprobantesFiltro.length || bancosCtaFiltro.length || bancosPagoFiltro.length || responsablesFiltro.length || solicitantesFiltro.length;
            if (!hasFilter) {
              setError("Seleccione al menos un filtro para realizar la búsqueda.");
              return;
            }
            void load(100, desde, hasta, Number.isInteger(parsed) && parsed > 0 ? parsed : undefined);
          }}>
            <fieldset disabled={saving}>
              <label className="pt-field">
                
                <input
                  type="number"
                  min="1"
                  placeholder="Ingrese el correlativo"
                  value={correlativoBusqueda}
                  onChange={(e) => { setCorrelativoBusqueda(e.target.value); setRows([]); setError(""); }}
                />
              </label>
              <button className="pt-primary" type="submit" disabled={loading}>
                <Search size={15} />
                Buscar
              </button>
            </fieldset>
          </form>
        )}
        {catalogError && (
          <div className="pt-alert" role="alert">
            {catalogError}
            <button onClick={() => void loadCatalogos()}>
              Reintentar catálogos
            </button>
          </div>
        )}
        {error && (
          <div className="pt-alert" role="alert">
            {error}
            <button
              aria-label="Cerrar mensaje de error"
              onClick={() => setError("")}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {success && (
          <div className="pt-success" role="status">
            <CheckCircle2 size={18} />
            {success}
          </div>
        )}
        <div className={`pt-workspace${estado === 1 || (esPago && !registroPagoAbierto) ? " pt-workspace-review" : estado === 100 ? " pt-workspace-search" : ""}`}>
          <section className={`pt-list${estado === 8 && programadoSubtab !== "recibos" ? " pt-programado-hidden" : ""}`}>
            {esReporte && (
              <div className="pt-report" aria-label="Reporte de tesorería">
                {loading ? (
                  <div className="pt-report-loading" role="status">
                    <LoaderCircle className="pt-spin" size={24} />
                    <span>Cargando reporte…</span>
                  </div>
                ) : <>
                <div className="pt-report-heading">
                  <div>
                    <h2>Reporte de tesorería</h2>
                    <p>Consolidado de los recibos en todas las etapas del flujo.</p>
                  </div>
                  <span>Actualizado al {fecha(hoy())}</span>
                </div>
                <div className="pt-report-summary">
                <div className="pt-report-kpis">
                  {reportMetrics.map((metric) => (
                    <div key={metric.label}>
                      <span>{metric.label}</span>
                      <strong>{metric.count} registros</strong>
                      <div className="pt-report-currencies">
                        {metric.currencies.length ? metric.currencies.map((currency) => (
                          <small key={currency.name}>{currency.name}: <b>{money(currency.amount)}</b></small>
                        )) : <small>Sin registros</small>}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="pt-report-chart">
                  <div className="pt-report-chart-title">Registros por etapa</div>
                  {reportMetrics.map((metric) => (
                    <div className="pt-report-bar" key={metric.label}>
                      <span>{metric.label}</span>
                      <div><i style={{ width: `${(metric.count / reportMaxCount) * 100}%` }} /></div>
                      <strong>{metric.count}</strong>
                      <small>registros</small>
                    </div>
                  ))}
                </div>
                </div>
                </>}
              </div>
            )}
            {!esReporte && <>
            {modoRend && rangoRendicionAplicado && (
              <div className="pt-success" role="status">
                Se esta filtrando por el rango de fechas : {fecha(rangoRendicionAplicado.desde)} - {fecha(rangoRendicionAplicado.hasta)}
              </div>
            )}
            {estado === 100 && <fieldset className="pt-local-filters" disabled={saving}>
              {estado === 100 && <><label className="pt-field"><input type="number" min="1" placeholder="Ingrese el correlativo" value={correlativoBusqueda} onChange={(e) => { setCorrelativoBusqueda(e.target.value); setRows([]); }} /></label><button className="pt-primary" type="button" disabled={loading} onClick={() => { if (!desde || !hasta) { setError("Ingrese la fecha de inicio y la fecha fin para realizar la búsqueda."); return; } const parsed = Number(correlativoBusqueda.trim()); const hasFilter = (Number.isInteger(parsed) && parsed > 0) || estadoBusqueda.length > 0 || desde || hasta || cliente || monedasFiltro.length || comprobantesFiltro.length || bancosCtaFiltro.length || bancosPagoFiltro.length || responsablesFiltro.length || solicitantesFiltro.length; if (!hasFilter) { setError("Seleccione al menos un filtro para realizar la búsqueda."); return; } void load(100, desde, hasta, Number.isInteger(parsed) && parsed > 0 ? parsed : undefined); }}><Search size={15} /> Buscar</button></>}
              {estado === 100 && <details className="pt-comprobante-filter"><summary>Todos los estados{estadoBusqueda.length > 0 && ` (${estadoBusqueda.length})`}</summary><div className="pt-comprobante-options" aria-label="Filtrar por estados de búsqueda">{catalogos.estados.map((item) => <label key={item.id}><input type="checkbox" checked={estadoBusqueda.includes(String(item.id))} onChange={(e) => { setEstadoBusqueda((actual) => e.target.checked ? [...actual, String(item.id)] : actual.filter((id) => id !== String(item.id))); setRows([]); setSelected(new Set());}} />{item.nombre}</label>)}</div></details>}
              {estado === 100 && (
              <>
              <select
                aria-label="Filtrar por cliente"
                value={cliente}
                onChange={(e) => changeFilter(setCliente, e.target.value)}
              >
                <option value="">Todos los clientes</option>
                 {(estado === 100 ? catalogos.clientes.map((item) => item.nombre) : [...new Set(rowsForFilterOption("cliente").map((r) => r.cliente).filter(Boolean))])
                  .sort()
                  .map((c) => (
                    <option key={c} value={c!}>
                      {c}
                    </option>
                  ))}
              </select>
              <details className="pt-comprobante-filter">
                <summary>Todas las monedas{monedasFiltro.length > 0 && ` (${monedasFiltro.length})`}</summary>
                <div className="pt-comprobante-options" aria-label="Filtrar por monedas">
                  {(opcionesFiltroContabilidad?.monedas ?? catalogos.monedas).map((item) => (
                    <label key={item.id}>
                      <input
                        type="checkbox"
                        checked={monedasFiltro.includes(String(item.id))}
                        onChange={(e) => {
                          setMonedasFiltro((actual) => e.target.checked
                            ? [...actual, String(item.id)]
                            : actual.filter((id) => id !== String(item.id)));
                          setSelected(new Set());
                        }}
                      />
                      {item.nombre}
                    </label>
                  ))}
                </div>
              </details>
              <details className="pt-comprobante-filter">
                <summary>Todos los bancos pago{bancosPagoFiltro.length > 0 && ` (${bancosPagoFiltro.length})`}</summary>
                <div className="pt-comprobante-options" aria-label="Filtrar por bancos de pago">
                  {(opcionesFiltroContabilidad?.bancosPago ?? catalogos.bancos).map((item) => (
                    <label key={item.id}>
                      <input type="checkbox" checked={bancosPagoFiltro.includes(String(item.id))} onChange={(e) => {
                        setBancosPagoFiltro((actual) => e.target.checked ? [...actual, String(item.id)] : actual.filter((id) => id !== String(item.id)));
                        setSelected(new Set());
                      }} />
                      {item.nombre}
                    </label>
                  ))}
                </div>
              </details>
              <details className="pt-comprobante-filter">
                <summary>
                  Todos los comprobantes
                  {comprobantesFiltro.length > 0 && ` (${comprobantesFiltro.length})`}
                </summary>
                <div className="pt-comprobante-options" aria-label="Filtrar por comprobante">
                    {(opcionesFiltroContabilidad?.comprobantes ?? catalogos.comprobantes).map((item) => (
                      <label key={item.id}>
                        <input
                          type="checkbox"
                          checked={comprobantesFiltro.includes(item.nombre)}
                          onChange={(e) => {
                            setComprobantesFiltro((current) => e.target.checked
                              ? [...current, item.nombre]
                              : current.filter((value) => value !== item.nombre));
                            setSelected(new Set());
                          }}
                        />
                        {item.nombre}
                      </label>
                    ))}
                </div>
              </details>
              <details className="pt-comprobante-filter">
                <summary>
                  Todos los bancos de cuenta
                  {bancosCtaFiltro.length > 0 && ` (${bancosCtaFiltro.length})`}
                </summary>
                <div className="pt-comprobante-options" aria-label="Filtrar por banco">
                   {(opcionesFiltroContabilidad?.bancosCuenta ?? catalogos.bancosCuenta).map((item) => (
                      <label key={item.id}>
                        <input
                          type="checkbox"
                          checked={bancosCtaFiltro.includes(item.nombre)}
                          onChange={(e) => {
                            setBancosCtaFiltro((current) => e.target.checked
                              ? [...current, item.nombre]
                              : current.filter((value) => value !== item.nombre));
                            setSelected(new Set());
                          }}
                        />
                        {item.nombre}
                      </label>
                    ))}
                </div>
              </details>
              <details className="pt-comprobante-filter">
                <summary>
                  Todos los responsables
                  {responsablesFiltro.length > 0 && ` (${responsablesFiltro.length})`}
                </summary>
                <div className="pt-comprobante-options" aria-label="Filtrar por responsable">
                  <input
                    className="pt-filter-search"
                    type="search"
                    placeholder="Escriba un responsable"
                    value={busquedaResponsable}
                    onChange={(e) => setBusquedaResponsable(e.target.value)}
                  />
                   {(opcionesFiltroContabilidad?.responsables ?? catalogos.responsables)
                    .filter((item) => item.nombre.toLocaleLowerCase().includes(busquedaResponsable.trim().toLocaleLowerCase()))
                    .map((item) => (
                      <label key={item.id}>
                        <input
                          type="checkbox"
                          checked={responsablesFiltro.includes(String(item.id))}
                          onChange={(e) => {
                            const idResponsable = String(item.id);
                            setResponsablesFiltro((current) => e.target.checked
                              ? [...current, idResponsable]
                              : current.filter((value) => value !== idResponsable));
                            setSelected(new Set());
                          }}
                        />
                        {item.nombre}
                      </label>
                    ))}
                </div>
              </details>
              <details className="pt-comprobante-filter">
                <summary>
                  Todos los solicitantes
                  {solicitantesFiltro.length > 0 && ` (${solicitantesFiltro.length})`}
                </summary>
                <div className="pt-comprobante-options" aria-label="Filtrar por solicitante">
                  <input
                    className="pt-filter-search"
                    type="search"
                    placeholder="Escriba un solicitante"
                    value={busquedaSolicitante}
                    onChange={(e) => setBusquedaSolicitante(e.target.value)}
                  />
                   {[...new Set(rowsForFilterOption("solicitante").map((r) => r.solicitante).filter(Boolean))]
                    .filter((item) => item!.toLocaleLowerCase().includes(busquedaSolicitante.trim().toLocaleLowerCase()))
                    .sort((a, b) => a!.localeCompare(b!))
                    .map((item) => (
                      <label key={item}>
                        <input
                          type="checkbox"
                          checked={solicitantesFiltro.includes(item!)}
                          onChange={(e) => {
                            setSolicitantesFiltro((current) => e.target.checked
                              ? [...current, item!]
                              : current.filter((value) => value !== item));
                            setSelected(new Set());
                          }}
                        />
                        {item}
                      </label>
                    ))}
                </div>
              </details>
              </>
              )}
            </fieldset>}
            <div className="pt-table-wrap" aria-busy={loading} style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}>
              <DataGridPro<PagoTesoreriaRow>
                key={estado}
                dataSource={visibleRows}
                keyExpr={key}
                columns={gridColumns}
                height="fill"
                loading={loading}
                noDataText={
                  error
                    ? "No se pudo completar la consulta. Vuelva a consultar para actualizar los datos."
                    : rows.length
                      ? "No hay coincidencias con los filtros"
                      : modoRend
                        ? "No hay pagos en este período"
                        : "No hay recibos pendientes en esta consulta"
                }
                // Revisión conserva un orden funcional fijo: Responsable → Comprobante
                // y Moneda → Total. No se restaura un orden anterior del navegador.
                stateStoringKey={estado === 1 ? undefined : `pagartesoreria-v2-o${estado === 5 ? 3 : 2}-${estado}`}
                selection="multiple"
                selectedKeys={[...selected]}
                onSelectionChanged={(keys) => setSelected(new Set(keys))}
                isRowSelectable={esSeleccionable}
                selectionDisabled={saving || loading || (estado !== 100 && !puedePagar)}
                onVisibleRowsChange={handleGridRows}
                groupFields={groupFields}
                requiredGroupFields={estado === 1 ? ["grp_comprobante"] : undefined}
                autoExpandAll={false}
                paging={requierePaginacion ? { pageSize: 100, pageSizes: [20, 50, 100, 250] } : false}
                allowExport={false}
                rowAlternation={false}
                rowPadding="4px 8px"
                groupSummaryRender={({ rows: groupRows }) => (
                  <span style={{ marginLeft: 12, fontSize: 12, color: "#475569" }}>
                    {groupRows.length} recibos · Total <strong>{money(sum(groupRows))}</strong>
                  </span>
                )}
              />
            </div>
            {!esReporte && <div className="pt-grid-actions" role="group" aria-label={`Acciones de ${tabs.find(t => t.estado === estado)?.label}`}>
              {esPago && (
                <>
                  {estado === 5 && (
                    <button className="pt-primary" type="submit" form={`pt-stage-${estado}`}
                      value="programar"
                      disabled={saving || loading || !puedePagar || !selectedRows.length || selectedRows.length > 1000}
                      title="Enviar a Programado">
                      Enviar a Programado
                    </button>
                  )}
                </>
              )}
              <PagoEtapaActions estado={estado} formId={`pt-stage-${estado}`}
                disabled={saving || loading || !puedePagar || selectedRows.length > 1000}
                 // En Administrativo la acción se ejecuta desde Registrar pago.
                 programarDisabled={estado === 5}
                 ocultarProgramar={estado === 5}
                  contabilidadDisabled={estado === 9 && !contabilidadValida} />
              {estado === 1 && (
                <button
                  type="button"
                  disabled={saving || loading}
                  onClick={() => changeTab(100)}
                >
                  <Search size={16} />
                  Buscar
                </button>
              )}
              {estado === 100 && (
                <button
                  type="button"
                  disabled={saving || loading || selectedRows.length !== 1 || selectedRows[0].estado === 3}
                  onClick={abrirModificar}
                  title={
                    selectedRows.length !== 1
                      ? "Seleccione un único recibo para modificar"
                      : selectedRows[0].estado === 3
                        ? "Un recibo rechazado no se puede modificar"
                        : selectedRows[0].estado === 4
                          ? "Recibo pagado: solo se pueden modificar Bien, Serie, Tipo de pago y la factura"
                          : "Modificar el recibo seleccionado"
                  }
                >
                  <Pencil size={15} />
                  Modificar
                </button>
              )}
              <button
                type="button"
                disabled={!viewRows.length || saving}
                onClick={exportar}
              >
                <Download size={15} />
                Excel
              </button>
              {estado === 8 && (
                <button
                  type="button"
                  disabled={!viewRows.length || saving}
                  onClick={exportarPaolo}
                  title="Exportar formato Gerencia"
                >
                  <Download size={15} />
                  Gerencia
                </button>
              )}
            </div>}
            </>}
            {estado === 1 && (
              <PagoEtapaForm
                key={estado}
                formId={`pt-stage-${estado}`}
                estado={estado}
                rows={selectedRows}
                catalogos={catalogos}
                disabled={saving || loading || !puedePagar}
                onBusy={setSaving}
                onRefresh={() => load(estado, desde, hasta)}
                   onMessage={(message, isError) => isError ? setError(message) : setSuccess(message)}
                 />
            )}
            {esPago && !registroPagoAbierto && (
              <PagoEtapaForm
                formId={`pt-stage-${estado}`}
                estado={estado}
                rows={selectedRows}
                catalogos={catalogos}
                disabled={saving || loading || !puedePagar}
                onBusy={setSaving}
                onRefresh={() => load(estado, desde, hasta)}
                onMessage={(message, isError) => isError ? setError(message) : setSuccess(message)}
                ocultarFormulario
              />
            )}
          </section>
          {estado === 8 && programadoSubtab !== "recibos" && (
            <section className="pt-programado-view" aria-label={`Programado · ${programadoSubtabs.find((item) => item.key === programadoSubtab)?.label}`}>
              <div className="pt-list-toolbar">
                <div>
                  <h2>Programado · {programadoSubtabs.find((item) => item.key === programadoSubtab)?.label}</h2>
                  <span>{rows.length} recibos disponibles</span>
                </div>
                {programadoSubtab === "paolo" && (
                  <label className="pt-paolo-group-select">
                    <span>Modalidad de agrupamiento</span>
                    <select value={paoloGroupMode} onChange={(event) => setPaoloGroupMode(event.target.value as typeof paoloGroupMode)}>
                      <option value="cliente">Agrupar por cliente</option>
                      <option value="moneda">Agrupar por moneda</option>
                      <option value="solicitante">Agrupar por solicitante</option>
                    </select>
                  </label>
                )}
                {programadoSubtab === "paolo" && paoloGroupMode === "solicitante" && (
                  <label className="pt-paolo-group-select">
                    <span>Solicitante</span>
                    <select value={paoloSolicitanteFilter} onChange={(event) => setPaoloSolicitanteFilter(event.target.value)}>
                      <option value="">Todos los solicitantes</option>
                      {paoloSolicitantes.map((solicitante) => <option key={solicitante} value={solicitante!}>{solicitante}</option>)}
                    </select>
                  </label>
                )}
                {programadoSubtab === "paolo" && paoloGroups.length > 0 && (
                  <button type="button" className="pt-paolo-collapse" onClick={() => setPaoloCollapsed(paoloAllCollapsed ? new Set() : new Set(paoloGroups.map((group) => `${group.cliente}-${group.moneda}`)))}>
                    {paoloAllCollapsed ? "Expandir grupos" : "Comprimir grupos"}
                  </button>
                )}
                {programadoSubtab === "chucky" && <label className="pt-paolo-group-select"><span>Agrupar por</span><select value={chuckyGroupMode} onChange={(e) => setChuckyGroupMode(e.target.value as typeof chuckyGroupMode)}><option value="banco">Agrupar por banco</option><option value="responsable">Agrupar por responsable</option><option value="moneda">Agrupar por moneda</option></select></label>}
                {programadoSubtab === "chucky" && <button type="button" className="pt-paolo-collapse" onClick={() => setChuckyCollapsed(chuckyCollapsed.size ? new Set() : new Set(chuckyGroups.map((g) => `${g.label}-${g.moneda}`)))}>{chuckyCollapsed.size ? "Expandir grupos" : "Comprimir grupos"}</button>}
                {programadoSubtab === "chucky" && <button type="button" disabled={!rows.length || saving} onClick={exportarChucky}><Download size={15} /> Excel</button>}
                {programadoSubtab === "chucky" && <button type="button" disabled={!chuckyGroups.length || saving} onClick={() => void exportarChuckyPdf()} title="Exportar bancos a PDF"><Printer size={15} /> PDF</button>}
                {programadoSubtab === "resumen" && <button type="button" disabled={!rows.length || saving} onClick={exportarResumen}><Download size={15} /> Excel</button>}
                {programadoSubtab === "resumen" && <button type="button" disabled={!rows.length || saving} onClick={() => void exportarResumenPdf()} title="Exportar resumen a PDF"><Printer size={15} /> PDF</button>}
                {programadoSubtab === "paolo" && (
                  <button type="button" disabled={!visibleRows.length || saving} onClick={exportarPaolo} title="Exportar formato Paolo">
                    <Download size={15} /> Excel
                  </button>
                )}
                {programadoSubtab === "paolo" && (
                  <button type="button" disabled={!paoloGroups.length || saving} onClick={() => void exportarPaoloPdf()} title="Exportar formato Gerencia a PDF">
                    <Printer size={15} /> PDF
                  </button>
                )}
              </div>
              {programadoSubtab === "resumen" ? (
                <div className="pt-resumen-content"><div className="pt-paolo-table-wrap"><table className="pt-paolo-table pt-resumen-table"><thead><tr><th>BancoCta</th><th>Moneda</th><th>Suma de TotalPagar</th></tr></thead><tbody>{resumenBancos.map((item) => <tr key={`${item.banco}-${item.moneda}`}><td>{item.banco}</td><td>{item.moneda}</td><td className="pt-paolo-number">{currencySymbol(item.moneda)} {money(item.total)}</td></tr>)}<tr className="pt-paolo-total"><td colSpan={2}>Total general</td><td className="pt-paolo-number">{currencySymbol(resumenBancos[0]?.moneda)} {money(resumenBancos.reduce((total, item) => total + item.total, 0))}</td></tr></tbody></table></div><div className="pt-resumen-bars" aria-label="Montos por banco"><h3>Montos por banco</h3>{resumenBancos.map((item) => { const max = Math.max(...resumenBancos.map((value) => value.total), 1); return <div className="pt-resumen-bar-row" key={`bar-${item.banco}-${item.moneda}`}><span>{item.banco} · {item.moneda}</span><div><i style={{ width: `${(item.total / max) * 100}%` }} /></div><strong>{currencySymbol(item.moneda)} {money(item.total)}</strong></div>; })}</div></div>
              ) : programadoSubtab === "chucky" ? (
                <div className="pt-paolo-table-wrap"><table className="pt-paolo-table"><thead><tr><th>IdBancoCta · Banco</th><th>Responsable</th><th>Cuenta</th><th>Moneda</th><th>Suma de Total</th></tr></thead><tbody>{chuckyGroups.map((group) => { const id = `${group.label}-${group.moneda}`; const bancoGrupo = group.items[0]?.idBancoCta == null ? "Sin banco" : catalogos.bancos.find((item) => item.id === group.items[0]?.idBancoCta)?.nombre || "Banco no encontrado"; return <Fragment key={id}><tr className="pt-paolo-group-header"><td colSpan={5}><button type="button" onClick={() => setChuckyCollapsed((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; })}>{chuckyCollapsed.has(id) ? "â–¶" : "â–¼"} {group.label} · {bancoGrupo} · {group.moneda}</button></td></tr>{!chuckyCollapsed.has(id) && group.items.map((row, i) => { const banco = row.idBancoCta == null ? "Sin banco" : catalogos.bancos.find((item) => item.id === row.idBancoCta)?.nombre || "Banco no encontrado"; return <tr key={`${id}-${row.correlativo}-${i}`}><td>{row.idBancoCta == null ? "Sin banco" : `${row.idBancoCta} · ${banco}`}</td><td>{row.responsable || ""}</td><td>{row.cuenta || ""}</td><td>{row.moneda || ""}</td><td className="pt-paolo-number">{currencySymbol(row.moneda)} {money(row.total)}</td></tr>; })}<tr className="pt-paolo-subtotal"><td colSpan={4}>TOTAL</td><td className="pt-paolo-number">{currencySymbol(group.moneda)} {money(group.total)}</td></tr></Fragment>})}</tbody></table></div>
              ) : programadoSubtab === "paolo" && (
                <div className="pt-paolo-table-wrap">
                  <table className="pt-paolo-table">
                    <thead><tr><th>Cliente</th><th>Responsable</th><th>Tarea</th><th>Solicitante</th><th>Cuenta</th><th>Banco</th><th>Moneda</th><th>Suma de Total</th></tr></thead>
                    <tbody>
                      {paoloGroups.map((group) => (
                        <Fragment key={group.cliente}>
                          <tr className="pt-paolo-group-header"><td colSpan={8}><button type="button" onClick={() => setPaoloCollapsed((current) => { const next = new Set(current); if (next.has(`${group.cliente}-${group.moneda}`)) next.delete(`${group.cliente}-${group.moneda}`); else next.add(`${group.cliente}-${group.moneda}`); return next; })}>{paoloCollapsed.has(`${group.cliente}-${group.moneda}`) ? "â–¶" : "â–¼"} {group.cliente} · {group.moneda} ({group.items.length})</button></td></tr>
                          {!paoloCollapsed.has(`${group.cliente}-${group.moneda}`) && group.items.map((row, index) => (
                            <tr key={`${group.cliente}-${row.correlativo}-${row.idSite}-${index}`}>
                              <td>{index === 0 ? group.cliente : ""}</td><td>{index === 0 || group.items[index - 1]?.responsable !== row.responsable ? row.responsable || "" : ""}</td><td>{row.tarea || ""}</td><td>{row.solicitante || ""}</td><td>{row.cuenta || ""}</td><td>{row.bancoCta?.trim() || "Sin banco"}</td><td>{row.moneda || ""}</td><td className="pt-paolo-number">{currencySymbol(row.moneda)} {money(row.total)}</td>
                            </tr>
                          ))}
                          <tr className="pt-paolo-subtotal"><td colSpan={6}>Total {group.cliente}</td><td>{group.moneda}</td><td className="pt-paolo-number">{currencySymbol(group.moneda)} {money(group.total)}</td></tr>
                        </Fragment>
                      ))}
                      {!(paoloGroupMode === "solicitante" && paoloSolicitanteFilter) && <tr className="pt-paolo-total"><td colSpan={7}>Total general</td><td className="pt-paolo-number">S/ {money(sum(rows, "total"))}</td></tr>}
                    </tbody>
                  </table>
                  {!paoloGroups.length && <div className="pt-programado-view-empty"><strong>Sin registros</strong><span>No hay recibos que coincidan con los filtros.</span></div>}
                </div>
              )}
              {programadoSubtab !== "paolo" && programadoSubtab !== "chucky" && programadoSubtab !== "resumen" && <div className="pt-programado-view-empty">
                <strong>Vista {programadoSubtabs.find((item) => item.key === programadoSubtab)?.label}</strong>
                <span>Seleccione esta pestaña para consultar la información correspondiente.</span>
              </div>}
            </section>
          )}
          {estado !== 1 && estado !== 100 && !esReporte && (!esPago || registroPagoAbierto) && (estado !== 8 || programadoSubtab === "recibos") && (
            <aside className="pt-payment">
              {estado === 101 && (
                <RegularizarPanel
                  rows={selectedRows}
                  catalogos={catalogos}
                  disabled={saving || loading || !puedePagar}
                  onBusy={setSaving}
                  onRefresh={() => load(estado, desde, hasta)}
                  onMessage={(message, isError) => isError ? setError(message) : setSuccess(message)}
                />
              )}
              {!esPago && estado !== 101 && (
                <PagoEtapaForm
                  formId={`pt-stage-${estado}`}
                  key={estado}
                  estado={estado}
                  rows={selectedRows}
                  catalogos={catalogos}
                  disabled={saving || loading || !puedePagar}
                  onBusy={setSaving}
                  onRefresh={() => load(estado, desde, hasta)}
                   onMessage={(message, isError) =>
                     isError ? setError(message) : setSuccess(message)
                   }
                   onContabilidadValida={setContabilidadValida}
                 />
              )}
              {esPago && (
                <>
                  {!registroPagoAbierto && (
                    <button
                      type="button"
                      className="pt-register-payment-toggle"
                      onClick={() => setRegistroPagoAbierto(true)}
                    >
                      Registrar pago
                    </button>
                  )}
                  {registroPagoAbierto && (
                  <section className="pt-payment-register">
                  <div className="pt-payment-title">
                    <span className="pt-icon">
                      <Landmark size={21} />
                    </span>
                    <div>
                      <h2>Registrar pago</h2>
                      <span>Completa los datos del lote</span>
                    </div>
                    <button
                      type="button"
                      className="pt-register-payment-hide"
                      disabled={saving || loading || registroPagoAbierto}
                      onClick={() => setRegistroPagoAbierto(false)}
                    >
                      Ocultar
                    </button>
                    <button type="button" className="pt-register-payment-hide" disabled={saving || loading} onClick={() => void grabar()}>
                      Grabar
                    </button>
                  </div>
                  <div className="pt-payment-register-content">
                  <div className="pt-selection">
                    <span>{selectedRows.length} recibos seleccionados</span>
                    {[...selectedCurrencies].map((id) => (
                      <strong key={id}>
                        {selectedRows.find((r) => r.tipoMoneda === id)?.moneda}{" "}
                        {money(
                          sum(selectedRows.filter((r) => r.tipoMoneda === id)),
                        )}
                      </strong>
                    ))}
                    {!selectedRows.length && <strong>0.00</strong>}
                    {selectedCurrencies.size === 1 && (
                      <small>
                        Total {money(sum(selectedRows, "total"))} · Retención{" "}
                        {money(sum(selectedRows, "montoRetencion"))}
                      </small>
                    )}
                  </div>
                  {selectedCurrencies.size > 1 && (
                    <p className="pt-inline-alert">
                      Selecciona recibos de una sola moneda para continuar.
                    </p>
                  )}
                  {!puedePagar && !catalogError && (
                    <p className="pt-inline-alert">
                      Se requiere acceso a esta página en Seguridad / Menú para
                      registrar pagos.
                    </p>
                  )}
                  <form
                    id="pt-register-payment"
                    onSubmit={(e) => {
                      e.preventDefault();
                      review();
                    }}
                  >
                    <fieldset disabled={saving || !puedePagar || loading}>
                      <SelectField
                        label="Ejecutor"
                        required
                        value={form.idEjecutor}
                        options={catalogos.ejecutores}
                        onChange={(v) =>
                          setForm((p) => ({ ...p, idEjecutor: v }))
                        }
                      />
                      <SelectField
                        label="Medio de pago"
                        required
                        value={form.idTransferencia}
                        options={catalogos.transferencias}
                        onChange={(v) =>
                          setForm((p) => ({
                            ...p,
                            idTransferencia: v,
                            cheque: "",
                            nroOperacion: "",
                          }))
                        }
                      />
                      <div className="pt-form-grid">
                        <SelectField
                          label="Banco de origen"
                          required
                          value={form.idBanco}
                          options={catalogos.bancos}
                          onChange={(v) =>
                            setForm((p) => ({ ...p, idBanco: v }))
                          }
                        />
                        <SelectField
                          label="Moneda del pago"
                          required
                          value={form.idMoneda2}
                          options={catalogos.monedas}
                          onChange={(v) =>
                            setForm((p) => ({ ...p, idMoneda2: v }))
                          }
                        />
                      </div>
                      <label className="pt-field">
                        <span>Fecha de depósito *</span>
                        <input
                          type="date"
                          required
                          max={hoy()}
                          value={form.fechaDeposito}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              fechaDeposito: e.target.value,
                            }))
                          }
                        />
                      </label>
                      {isCheque && (
                        <label className="pt-field">
                          <span>Número de cheque *</span>
                          <input
                            required
                            maxLength={50}
                            value={form.cheque}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, cheque: e.target.value }))
                            }
                            placeholder="N.Âº de cheque"
                          />
                        </label>
                      )}
                      <label className="pt-field">
                        <span>
                          Número de operación
                          {!isCheque && !isEfectivo ? " *" : " (opcional)"}
                        </span>
                        <input
                          required={!isCheque && !isEfectivo}
                          maxLength={50}
                          value={form.nroOperacion}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              nroOperacion: e.target.value,
                            }))
                          }
                          placeholder="Referencia bancaria"
                        />
                      </label>
                      <label className="pt-field">
                        <span>Comentario (opcional)</span>
                        <textarea
                          rows={2}
                          maxLength={500}
                          value={form.comentario}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              comentario: e.target.value,
                            }))
                          }
                          placeholder="Observaciones del pago"
                        />
                      </label>
                    </fieldset>
                  </form>
                  <p className="pt-footnote">
                    Los datos se aplicarán a todos los recibos seleccionados.
                  </p>
                  </div>
                  </section>
                  )}
                  <div key={estado} className="pt-other-actions">
                    <h3>
                      Otras acciones de{" "}
                      {estado === 5 ? "Administrativo" : "Programado"}
                    </h3>
                    <PagoEtapaForm
                      formId={`pt-stage-${estado}`}
                      key={estado}
                      estado={estado}
                      rows={selectedRows}
                      catalogos={catalogos}
                      disabled={saving || loading || !puedePagar}
                      onBusy={setSaving}
                      onRefresh={() => load(estado, desde, hasta)}
                      onMessage={(message, isError) =>
                        isError ? setError(message) : setSuccess(message)
                      }
                    />
                  </div>
                </>
              )}
            </aside>
          )}
        </div>
        <dialog
          ref={dialog}
          className="pt-dialog"
          onCancel={(e) => {
            e.preventDefault();
            if (!saving) setConfirmation(null);
          }}
          aria-labelledby="pt-confirm-title"
        >
          <div className="pt-dialog-heading">
            <h2 id="pt-confirm-title">Confirmar registro de pago</h2>
            <button
              disabled={saving}
              aria-label="Cerrar confirmación"
              onClick={() => setConfirmation(null)}
            >
              <X size={19} />
            </button>
          </div>
          {confirmation && (
            <>
              <p>
                Se registrarán{" "}
                <strong>{confirmation.items.length} recibos</strong> como
                pagados.
              </p>
              <div className="pt-confirm-total">
                {
                  catalogos.monedas.find((o) => o.id === confirmation.idMoneda2)
                    ?.nombre
                }{" "}
                {money(
                  confirmation.items.reduce(
                    (s, i) => s + Math.round(i.totalPagar * 100),
                    0,
                  ) / 100,
                )}
              </div>
              <dl className="pt-detail-grid">
                <div>
                  <dt>Ejecutor</dt>
                  <dd>
                    {
                      catalogos.ejecutores.find(
                        (o) => o.id === confirmation.idEjecutor,
                      )?.nombre
                    }
                  </dd>
                </div>
                <div>
                  <dt>Banco de origen</dt>
                  <dd>
                    {
                      catalogos.bancos.find(
                        (o) => o.id === confirmation.idBanco,
                      )?.nombre
                    }
                  </dd>
                </div>
                <div>
                  <dt>Medio de pago</dt>
                  <dd>
                    {
                      catalogos.transferencias.find(
                        (o) => o.id === confirmation.idTransferencia,
                      )?.nombre
                    }
                  </dd>
                </div>
                <div>
                  <dt>Fecha de depósito</dt>
                  <dd>{fecha(confirmation.fechaDeposito)}</dd>
                </div>
                <div>
                  <dt>Cheque / Operación</dt>
                  <dd>
                    {confirmation.cheque || "—"} /{" "}
                    {confirmation.nroOperacion || "—"}
                  </dd>
                </div>
                <div>
                  <dt>Recibos</dt>
                  <dd>
                    {confirmation.items.map((i) => i.correlativo).join(", ")}
                  </dd>
                </div>
              </dl>
              <div className="pt-dialog-actions">
                <button disabled={saving} onClick={() => setConfirmation(null)}>
                  Volver a revisar
                </button>
                <button
                  className="pt-primary"
                  disabled={saving}
                  onClick={() => void save()}
                >
                  {saving ? "Registrando…" : "Confirmar pago"}
                </button>
              </div>
            </>
          )}
        </dialog>
        <dialog
          ref={detailDialog}
          className="pt-dialog pt-detail-dialog"
          onCancel={(e) => {
            e.preventDefault();
            setDetail(null);
          }}
          aria-labelledby="pt-detail-title"
        >
          <div className="pt-dialog-heading">
            <h2 id="pt-detail-title">Recibo {detail?.correlativo}</h2>
            <button aria-label="Cerrar detalle" onClick={() => setDetail(null)}>
              <X size={19} />
            </button>
          </div>
          {detail && (
            <>
              <span className="pt-badge">
                {detail.estado === 7
                  ? "Observada administrativa"
                  : tabs.find((t) => t.estado === detail.estado)?.label}
              </span>
              <dl className="pt-detail-grid">
                {camposDetalle(detail).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className={label === "Observación" ? "pt-preserve" : undefined}>{value || "—"}</dd>
                  </div>
                ))}
              </dl>
              <h3>Historial de estados</h3>
              {historialEstadosLoading ? (
                <p>Cargando historial de estados…</p>
              ) : historialEstadosError ? (
                <p role="alert">{historialEstadosError}</p>
              ) : !historialEstados.length ? (
                <p>No hay cambios de estado registrados para este correlativo.</p>
              ) : (
                <div className="pt-history-list">
                  {historialEstados.map((cambio, index) => (
                    <div
                      className="pt-history-item"
                      key={`${cambio.correlativo}:${cambio.estado}:${cambio.fechaCreacion}:${cambio.horaCreacion}:${index}`}
                    >
                      <strong>{labelEstadoHistorial(cambio.estado)}</strong>
                      <div className="pt-history-meta">
                        <span>Usuario: {cambio.usuario || "—"}</span>
                        <span>{fechaHoraHistorial(cambio.fechaCreacion, cambio.horaCreacion)}</span>
                      </div>
                      {cambio.observacion && <span className="pt-preserve">{cambio.observacion}</span>}
                    </div>
                  ))}
                </div>
              )}
              <h3>Detalle del recibo</h3>
              <FacturaLink referencia={detail.imgFactura} correlativo={detail.correlativo} />
              <p className="pt-preserve">{detail.detalle || "Sin detalle"}</p>
              {detail.comentarioAdicional && (
                <p className="pt-preserve">{detail.comentarioAdicional}</p>
              )}
              <div className="pt-selection">
                <span>
                  Total {money(detail.total)} · Retención{" "}
                  {money(detail.montoRetencion)}
                </span>
                <strong>
                  {detail.moneda} {money(detail.totalPagar)}
                </strong>
              </div>
              <h3>Cuentas del responsable</h3>
              {cuentasLoading ? (
                <p>Cargando cuentas…</p>
              ) : cuentasError ? (
                <p role="alert">{cuentasError}</p>
              ) : !cuentas.length ? (
                <p>No hay cuentas registradas para este responsable.</p>
              ) : (
                cuentas.map((c, i) => (
                  <div
                    className="pt-account"
                    key={`${c.cuenta}:${c.cuentaInter}:${i}`}
                  >
                    <span>
                      Banco / Titular{" "}
                      <strong>
                        {c.banco || "—"} · {c.nombreCta || "—"}
                      </strong>
                    </span>
                    <span>
                      Cuenta <strong>{c.cuenta || "—"}</strong>
                    </span>
                    <span>
                      CCI <strong>{c.cuentaInter || "—"}</strong>
                    </span>
                  </div>
                ))
              )}
            </>
          )}
        </dialog>
      </div>
      {gastoEditorRequest && (
        <GastosPage
          editorRequest={gastoEditorRequest}
          onEditorClose={() => setGastoEditorRequest(null)}
          onEditorUpdated={() => {
            const parsed = Number(correlativoBusqueda.trim());
            void load(100, desde, hasta, Number.isInteger(parsed) && parsed > 0 ? parsed : undefined);
          }}
        />
      )}
    </AppPage>
  );
}
