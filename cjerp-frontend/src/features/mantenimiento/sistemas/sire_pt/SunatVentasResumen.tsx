import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import DataGridPro from "../../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../../components/datagrid/types";
import { sunatSireService, type SunatDocumentoDetalle, type SunatVentasResumen } from "../../../../api/sunatSirePtService";
import { getHttpErrorMessage } from "../../../../utils/httpError";
import SunatVentasDashboard from "./SunatVentasDashboard";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];
const MESES_CORTO = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Set", "Oct", "Nov", "Dic"];

// Los importes del RVIE ya vienen en SOLES aunque la moneda de origen sea USD/EUR: se muestran tal cual (sin multiplicar por el tipo de cambio) y con S/.
// La moneda solo agrupa/identifica el origen del comprobante.
const simbolo = (_moneda: string) => "S/";
const money = (n: number) => n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TODAS = "TODOS"; // opción del filtro Moneda: muestra todas las monedas, siempre por separado (nunca sumadas)
const COLORES_MONEDA = ["#1f6f8b", "#e08a1e", "#5b8c3a", "#8a4fa3", "#c0392b", "#64748b"];

type IgvModo = "ambos" | "con" | "sin"; // filtro de valores: con IGV, sin IGV o ambos (por defecto)

type FilaMes = { clave: string; moneda?: string; mes: string; totalSinIgv: number; comprobantes: number; afecto: number; inafecto: number; igv: number; otros: number; total: number };
type FilaDoc = SunatDocumentoDetalle & { mes: string; totalSinIgv: number; totalOrigen: number | null; totalOrigenSinIgv: number | null };
type FilaCliente = FilaMes & { ruc: string; cliente: string; participacion: number };

const sumar = <T extends { comprobantes: number; afecto: number; inafecto: number; igv: number; otros: number; total: number }>(filas: T[]) =>
  filas.reduce(
    (acc, f) => ({
      comprobantes: acc.comprobantes + f.comprobantes,
      afecto: acc.afecto + f.afecto,
      inafecto: acc.inafecto + f.inafecto,
      igv: acc.igv + f.igv,
      otros: acc.otros + f.otros,
      total: acc.total + f.total,
    }),
    { comprobantes: 0, afecto: 0, inafecto: 0, igv: 0, otros: 0, total: 0 },
  );

/** Columnas IGV y totales según el filtro: ambos (por defecto) = Total con IGV y Total sin IGV; con = solo con IGV; sin = solo sin IGV (sin la columna IGV). */
/** Valor en la moneda de origen (USD, EUR…) = importe en soles / tipo de cambio del registro. Solo informativo; vacío para PEN o sin tipo de cambio. */
const origen = (d: { moneda?: string; tipoCambio?: number; total: number; igv: number }) => {
  const m = (d.moneda ?? "").trim().toUpperCase();
  const tc = d.tipoCambio ?? 0;
  const aplica = m !== "" && m !== "PEN" && tc > 0;
  return { totalOrigen: aplica ? d.total / tc : null, totalOrigenSinIgv: aplica ? (d.total - d.igv) / tc : null };
};

const colsIgv = (modo: IgvModo, ancho = 130) => [
  ...(modo === "sin" ? [] : [montoCol("igv", "IGV", ancho - 20)]),
];
const colsTotal = (modo: IgvModo, ancho = 150) => [
  ...(modo === "sin" ? [] : [montoCol("total", modo === "ambos" ? "Total con IGV" : "Total", ancho)]),
  ...(modo === "con" ? [] : [montoCol("totalSinIgv", modo === "ambos" ? "Total sin IGV" : "Total", ancho)]),
];

const montoCol = (dataField: string, caption: string, width = 130) => ({
  dataField,
  caption,
  dataType: "number" as const,
  format: { type: "fixedPoint" as const, precision: 2 },
  width,
  alignment: "right" as const,
});

/**
 * Resumen de ventas (RVIE) del año, equivalente a las hojas Resumen_Mensual y Resumen_Por cliente del consolidado de ventas.
 * Se calcula en el servidor sobre las tablas de ventas SIRE. Cada moneda se muestra por separado: nunca se convierte ni se suman monedas distintas.
 */
export default function SunatVentasResumen() {
  const anioActual = new Date().getFullYear();
  const [anio, setAnio] = useState(anioActual);
  const [data, setData] = useState<SunatVentasResumen | null>(null);
  const [monedaSel, setMonedaSel] = useState("");
  const [empresa, setEmpresa] = useState("");   // "" = todas
  const [igvModo, setIgvModo] = useState<IgvModo>("sin");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const cargar = useCallback(async (year: number) => {
    setLoading(true);
    setError("");
    try {
      const result = await sunatSireService.obtenerResumenVentas(year);
      setData(result);
      const lista = Array.from(new Set(result.meses.map((m) => m.moneda || "SIN MONEDA")));
      setMonedaSel((actual) => actual || TODAS);
    } catch (e) {
      setData(null);
      setError(getHttpErrorMessage(e, "No se pudo cargar el resumen de ventas."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void cargar(anio);
  }, [anio, cargar]);

  // Mes elegido (yyyyMM; "" = todo el año): filtra KPIs, resumen por cliente, consolidado y Top 5.
  const [mesesSel, setMesesSel] = useState<string[]>([]); // periodos yyyyMM elegidos; vacío = todo el año
  const textoMeses = mesesSel.length > 3 ? `${mesesSel.length} meses` : [...mesesSel].sort().map((p) => MESES[Number(p.slice(4)) - 1]).join(", ");

  const monedas = useMemo(() => {
    const lista = Array.from(new Set((data?.meses ?? []).filter((m) => !empresa || (m.empresa || "SIN CLASIFICAR") === empresa).map((m) => m.moneda || "SIN MONEDA")));
    return lista.sort((a, b) => (a === "PEN" ? -1 : b === "PEN" ? 1 : a.localeCompare(b)));
  }, [data, empresa]);

  const normaliza = (m: string) => m || "SIN MONEDA";
  // Moneda efectiva: si la elegida no existe para la empresa filtrada, pasa a TODOS (varias) o a la única disponible.
  const moneda = monedas.includes(monedaSel) || (monedaSel === TODAS && monedas.length > 1) ? monedaSel : monedas.length > 1 ? TODAS : monedas[0] ?? "";
  const todas = moneda === TODAS;
  const monedasSel = useMemo(() => (todas ? monedas : moneda ? [moneda] : []), [todas, monedas, moneda]);
  const colorMoneda = (mon: string) => COLORES_MONEDA[Math.max(0, monedas.indexOf(mon)) % COLORES_MONEDA.length];

  const empresas = useMemo(() => {
    const set = new Set<string>();
    for (const m of data?.meses ?? []) set.add(m.empresa || "SIN CLASIFICAR");
    return Array.from(set).sort();
  }, [data]);

  // Meses y clientes ya filtrados por empresa; el servidor los entrega por empresa y se vuelven a sumar aquí.
  const mesesEmp = useMemo(() => (data?.meses ?? []).filter((m) => !empresa || (m.empresa || "SIN CLASIFICAR") === empresa), [data, empresa]);
  const clientesEmp = useMemo(() => (data?.clientes ?? []).filter((c) => !empresa || (c.empresa || "SIN CLASIFICAR") === empresa), [data, empresa]);

  const totalesPorMoneda = useMemo(
    () => monedasSel.map((mon) => ({ mon, ...sumar(mesesEmp.filter((m) => normaliza(m.moneda) === mon && (mesesSel.length === 0 || mesesSel.includes(m.periodo)))) })),
    [monedasSel, mesesEmp, mesesSel],
  );

  // Una fila por mes y moneda (con "TODOS" cada moneda va en su propia fila; nunca se suman monedas distintas).
  const filasMes = useMemo<FilaMes[]>(
    () =>
      monedasSel.flatMap((mon) => {
        const delAnio = mesesEmp.filter((m) => normaliza(m.moneda) === mon);
        return MESES.map((nombre, i) => {
          const periodo = `${data?.anio ?? anio}${String(i + 1).padStart(2, "0")}`;
          const m = sumar(delAnio.filter((x) => x.periodo === periodo));
          return { clave: `${periodo}|${mon}`, moneda: mon, mes: nombre, comprobantes: m.comprobantes, afecto: m.afecto, inafecto: m.inafecto, igv: m.igv, otros: m.otros, total: m.total, totalSinIgv: m.total - m.igv };
        });
      }),
    [data, mesesEmp, monedasSel, anio],
  );


  // Datos del gráfico mensual: una columna por moneda en cada mes.
  const mensualMoneda = useMemo(
    () => MESES_CORTO.map((nombre, i) => {
      const fila: Record<string, number | string> = { mes: nombre };
      for (const mon of monedasSel) fila[mon] = filasMes.find((f) => f.moneda === mon && f.clave.startsWith(`${data?.anio ?? anio}${String(i + 1).padStart(2, "0")}`))?.[igvModo === "sin" ? "totalSinIgv" : "total"] ?? 0;
      return fila;
    }),
    [monedasSel, filasMes, data, anio, igvModo],
  );

  type Vista = "ventas" | "clientes" | "consolidado" | "dashboard";
  const [vista, setVista] = useState<Vista>("ventas");

  const [docs, setDocs] = useState<SunatDocumentoDetalle[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState("");

  useEffect(() => {
    setMesesSel([]);
  }, [anio]);

  // Consolidado del año: se piden los comprobantes de cada periodo con datos (mismo endpoint documentos-periodo).
  useEffect(() => {
    if ((vista !== "consolidado" && vista !== "dashboard") || !data) return;
    const periodos = Array.from(new Set(data.meses.map((m) => m.periodo))).sort();
    let vigente = true;
    setDocsLoading(true);
    setDocsError("");
    Promise.all(periodos.map((p) => sunatSireService.obtenerDocumentosPeriodo(p)))
      .then((r) => vigente && setDocs(r.flat()))
      .catch((e) => {
        if (!vigente) return;
        setDocs([]);
        setDocsError(getHttpErrorMessage(e, "No se pudo cargar el consolidado del año."));
      })
      .finally(() => vigente && setDocsLoading(false));
    return () => {
      vigente = false;
    };
  }, [vista, data]);

  const docsMoneda = useMemo(
    () =>
      docs
        .filter((d) => (mesesSel.length === 0 || mesesSel.includes(d.periodo ?? "")) && (!empresa || (d.empresa || "SIN CLASIFICAR") === empresa))
        .map((d) => ({ ...d, mes: MESES[Number((d.periodo ?? "").slice(4)) - 1] ?? "", totalSinIgv: d.total - d.igv, ...origen(d) })),
    [docs, mesesSel, empresa],
  );

  const filasCliente = useMemo<FilaCliente[]>(() => {
    const filtrados = clientesEmp.filter((c) => monedasSel.includes(normaliza(c.moneda)) && (mesesSel.length === 0 || mesesSel.includes(c.periodo)));
    // El servidor entrega cliente x periodo: se agrupa por RUC para el mes elegido o para todo el año.
    const porRuc = new Map<string, (typeof filtrados)[number]>();
    for (const c of filtrados) {
      const claveRuc = `${c.nroDocIdentidad}|${normaliza(c.moneda)}`;
      const previo = porRuc.get(claveRuc);
      porRuc.set(
        claveRuc,
        previo
          ? {
              ...previo,
              comprobantes: previo.comprobantes + c.comprobantes,
              afecto: previo.afecto + c.afecto,
              inafecto: previo.inafecto + c.inafecto,
              igv: previo.igv + c.igv,
              otros: previo.otros + c.otros,
              total: previo.total + c.total,
            }
          : c,
      );
    }

    const delAnio = Array.from(porRuc.values()).sort((a, b) => b.total - a.total);
    // % del total dentro de la misma moneda (no se mezclan monedas).
    const totalPorMoneda = new Map<string, number>();
    for (const c of delAnio) totalPorMoneda.set(normaliza(c.moneda), (totalPorMoneda.get(normaliza(c.moneda)) ?? 0) + c.total);
    return delAnio.map((c) => ({
      clave: `${c.nroDocIdentidad}|${c.moneda}`,
      moneda: normaliza(c.moneda),
      mes: "",
      ruc: c.nroDocIdentidad,
      cliente: c.razonSocialCliente || "(sin nombre)",
      comprobantes: c.comprobantes,
      afecto: c.afecto,
      inafecto: c.inafecto,
      igv: c.igv,
      otros: c.otros,
      total: c.total,
      totalSinIgv: c.total - c.igv,
      participacion: (totalPorMoneda.get(normaliza(c.moneda)) ?? 0) !== 0 ? (c.total / (totalPorMoneda.get(normaliza(c.moneda)) ?? 1)) * 100 : 0,
    }));
  }, [clientesEmp, monedasSel, mesesSel]);

  // Gráficos del consolidado: solo la moneda elegida (no se suman monedas) y la empresa elegida; el mes no filtra el gráfico mensual.
  const COLORES_EMPRESA = ["#1f6f8b", "#e08a1e", "#5b8c3a", "#8a4fa3", "#c0392b", "#64748b"];
  const docsGrafico = useMemo(
    () => docs.filter((d) => monedasSel.includes(normaliza(d.moneda ?? "")) && (!empresa || (d.empresa || "SIN CLASIFICAR") === empresa)),
    [docs, monedasSel, empresa],
  );
  const empresasGrafico = useMemo(() => Array.from(new Set(docsGrafico.map((d) => d.empresa || "SIN CLASIFICAR"))).sort(), [docsGrafico]);
  // Series del gráfico mensual: con "TODOS" una por moneda (barras agrupadas); con una moneda, una por empresa (apiladas).
  const seriesMensual = todas ? monedasSel : empresasGrafico;
  const mensualEmpresa = useMemo(() => {
    return MESES_CORTO.map((nombre, i) => {
      const periodo = `${data?.anio ?? anio}${String(i + 1).padStart(2, "0")}`;
      if (mesesSel.length > 0 && !mesesSel.includes(periodo)) return null; // solo se muestran los meses elegidos
      const fila: Record<string, number | string> = { mes: nombre };
      for (const k of seriesMensual) fila[k] = 0;
      for (const d of docsGrafico) {
        if (d.periodo !== periodo) continue;
        const k = todas ? normaliza(d.moneda ?? "") : d.empresa || "SIN CLASIFICAR";
        fila[k] = Number(fila[k] ?? 0) + (igvModo === "sin" ? d.total - d.igv : d.total);
      }
      return fila;
    }).filter((f): f is Record<string, number | string> => f !== null);
  }, [docsGrafico, seriesMensual, todas, data, anio, igvModo, mesesSel]);

  // Top 5 clientes de cada moneda (nunca se suman monedas): una lista por moneda, para mostrarlas una frente a otra.
  const topClientes = useMemo(() => {
    const porMoneda = new Map<string, Map<string, number>>();
    for (const mon of monedasSel) porMoneda.set(mon, new Map());
    for (const d of docsGrafico) {
      if (mesesSel.length > 0 && !mesesSel.includes(d.periodo ?? "")) continue;
      const m = porMoneda.get(normaliza(d.moneda ?? ""));
      if (!m) continue;
      const k = d.razonSocialCliente || "(sin nombre)";
      m.set(k, (m.get(k) ?? 0) + (igvModo === "sin" ? d.total - d.igv : d.total));
    }

    return monedasSel.map((mon) => ({
      mon,
      filas: Array.from(porMoneda.get(mon)!.entries())
        .sort((x, y) => y[1] - x[1])
        .slice(0, 5)
        .map(([cliente, total]) => ({ cliente: cliente.length > 24 ? `${cliente.slice(0, 23)}…` : cliente, total })),
    }));
  }, [docsGrafico, mesesSel, monedasSel, igvModo]);
  const fmtTip = (v: unknown, name: unknown) => `${simbolo(monedasSel.includes(String(name)) ? String(name) : moneda)} ${money(Number(v))}`;
  const abrevia = (v: number) => (Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v)}`);
  // Etiqueta de valor sobre cada barra de una moneda (vacía si es 0).
  const etiqueta = (mon: string) => (v: unknown) => (Number(v) ? `${simbolo(mon)} ${abrevia(Number(v))}` : "");

  const columnasDoc = useMemo<GridColumn<FilaDoc>[]>(
    () => [
      { dataField: "mes", caption: "Mes", width: 100 },
      { dataField: "empresa", caption: "Empresa", width: 130 },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      { dataField: "fechaEmision", caption: "Emisión", dataType: "date", width: 100 },
      { dataField: "tipoCp", caption: "Tipo", width: 60 },
      { dataField: "serieCp", caption: "Serie", width: 80 },
      { dataField: "nroCp", caption: "Número", width: 90 },
      { dataField: "nroDocIdentidad", caption: "RUC cliente", width: 120 },
      { dataField: "razonSocialCliente", caption: "Cliente", minWidth: 240 },
      montoCol("afecto", "Afecto", 120),
      montoCol("inafecto", "Inafecto", 120),
      ...colsIgv(igvModo, 130),
      montoCol("otros", "Otros", 100),
      ...colsTotal(igvModo, 130),
      montoCol(igvModo === "sin" ? "totalOrigenSinIgv" : "totalOrigen", "Total en moneda origen", 150),
      { dataField: "tipoCambio", caption: "T.C. registro", dataType: "number" as const, format: { type: "fixedPoint" as const, precision: 3 }, width: 100, alignment: "right" as const },
      { dataField: "estadoComprobante", caption: "Est.", width: 60 },
      { dataField: "carSunat", caption: "CAR SUNAT", width: 230 },
    ],
    [igvModo],
  );

  // Mes más alto entre los meses elegidos (o todo el año).
  const mesTop = useMemo(() => {
    const base = filasMes.filter((f) => mesesSel.length === 0 || mesesSel.includes(f.clave.slice(0, 6)));
    return todas || base.length === 0 ? undefined : base.reduce((x, y) => (y.total > x.total ? y : x), base[0]);
  }, [filasMes, todas, mesesSel]);

  const columnasMes = useMemo<GridColumn<FilaMes>[]>(
    () => [
      { dataField: "mes", caption: "Periodo", width: 120, allowSorting: false },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      { dataField: "comprobantes", caption: "Comprobantes", dataType: "number", width: 120, alignment: "right" },
      montoCol("afecto", "Afecto"),
      montoCol("inafecto", "Inafecto"),
      ...colsIgv(igvModo),
      montoCol("otros", "Otros", 110),
      ...colsTotal(igvModo),
    ],
    [igvModo],
  );

  const columnasCliente = useMemo<GridColumn<FilaCliente>[]>(
    () => [
      { dataField: "cliente", caption: "Cliente", minWidth: 280 },
      { dataField: "ruc", caption: "RUC", width: 120 },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      { dataField: "comprobantes", caption: "Comprobantes", dataType: "number", width: 120, alignment: "right" },
      montoCol("afecto", "Afecto"),
      montoCol("inafecto", "Inafecto"),
      ...colsIgv(igvModo),
      montoCol("otros", "Otros", 110),
      ...colsTotal(igvModo),
      { dataField: "participacion", caption: "% del total", dataType: "number", format: { type: "fixedPoint", precision: 1 }, width: 100, alignment: "right" },
    ],
    [igvModo],
  );

  const sinDatos = !loading && !error && (data?.meses.length ?? 0) === 0;
  const anios = Array.from({ length: 6 }, (_, i) => anioActual - i);

  return (
    <>
      <section style={styles.section}>
        <div style={styles.filtros}>
          <label style={styles.label}>
            Año
            <select value={anio} onChange={(e) => setAnio(Number(e.target.value))}>
              {anios.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </label>
          <label style={styles.label}>
            Empresa
            <select value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
              <option value="">(Todas)</option>
              {empresas.map((e) => (
                <option key={e} value={e}>{e}</option>
              ))}
            </select>
          </label>
          <label style={styles.label}>
            Moneda
            <select value={moneda} onChange={(e) => setMonedaSel(e.target.value)} disabled={monedas.length === 0}>
              {monedas.length > 1 && <option value={TODAS}>TODOS</option>}
              {monedas.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
          <label style={styles.label}>
            Valores
            <select value={igvModo} onChange={(e) => setIgvModo(e.target.value as IgvModo)}>
              <option value="ambos">Con y sin IGV</option>
              <option value="con">Con IGV</option>
              <option value="sin">Sin IGV</option>
            </select>
          </label>
          <label style={styles.label}>
            Meses (filtra KPIs, clientes y consolidado)
<details style={{ position: "relative" }}>
              <summary style={{ cursor: "pointer", border: "1px solid #8b9ab0", borderRadius: 4, padding: "3px 8px", minWidth: 150, background: "#fff", listStyle: "none" }}>
                {mesesSel.length === 0 ? "Todo el año" : textoMeses}
              </summary>
              <div style={{ position: "absolute", zIndex: 20, background: "#fff", border: "1px solid #d8dee8", borderRadius: 6, padding: 8, marginTop: 2, boxShadow: "0 4px 12px rgba(0,0,0,.12)", minWidth: 170 }}>
                <button type="button" onClick={() => setMesesSel([])} style={{ ...styles.linkButtonMini, marginBottom: 4 }}>Todo el año</button>
                {MESES.map((nombre, i) => {
                  const per = `${data?.anio ?? anio}${String(i + 1).padStart(2, "0")}`;
                  return (
                    <label key={per} style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 0", color: "#40566d" }}>
                      <input
                        type="checkbox"
                        checked={mesesSel.includes(per)}
                        onChange={(e) => setMesesSel((prev) => (e.target.checked ? [...prev, per] : prev.filter((x) => x !== per)))}
                      />
                      {nombre}
                    </label>
                  );
                })}
              </div>
            </details>
          </label>
          <button type="button" onClick={() => void cargar(anio)} disabled={loading} style={styles.button}>
            {loading ? "Cargando…" : "Buscar"}
          </button>
        </div>
        <p style={styles.hint}>
          Ventas del RVIE cargadas en el sistema (propuesta de SUNAT). Los importes del RVIE ya vienen en soles: se muestran tal cual por moneda de origen y el TOTAL en soles suma todas las monedas (sin multiplicar por el tipo de cambio).
          Afecto = base gravada · Inafecto = inafecto + exonerado · Otros = exportación, ISC y demás hasta completar el total.
          {data?.ultimaCarga ? ` Última carga: ${new Date(data.ultimaCarga).toLocaleString("es-PE")}.` : ""}
        </p>
      </section>

      {error && <p role="alert" style={styles.error}>{error}</p>}
      {sinDatos && (
        <p role="status" style={styles.message}>
          No hay comprobantes cargados para {anio}. Use «Descargar y grabar» en la pestaña Descarga automática para cargar cada periodo.
        </p>
      )}

      {data && data.meses.length > 0 && (
        <>
          <div style={styles.kpis}>
            {totalesPorMoneda.flatMap((t) => {
              const periodoTxt = mesesSel.length ? `${textoMeses} ${anio}` : String(anio);
              return [
                igvModo !== "sin" && (
                <div key={`${t.mon}-con`} style={{ ...styles.kpi, ...styles.kpiConIgv }}>
                  <div style={styles.kpiTitulo}>Ventas {periodoTxt} · {t.mon}{igvModo === "ambos" ? " · con IGV" : ""}</div>
                  <div style={styles.kpiValor}>{simbolo(t.mon)} {money(t.total)}</div>
                  <div style={styles.kpiDetalle}>
                    IGV {simbolo(t.mon)} {money(t.igv)} · {t.comprobantes.toLocaleString("es-PE")} comprobantes
                  </div>
                </div>
                ),
                igvModo !== "con" && (
                <div key={`${t.mon}-sin`} style={{ ...styles.kpi, ...styles.kpiSinIgv }}>
                  <div style={styles.kpiTitulo}>Ventas {periodoTxt} · {t.mon}{igvModo === "ambos" ? " · sin IGV" : ""}</div>
                  <div style={styles.kpiValor}>{simbolo(t.mon)} {money(t.total - t.igv)}</div>
                  <div style={styles.kpiDetalle}>Total menos IGV · {t.comprobantes.toLocaleString("es-PE")} comprobantes</div>
                </div>
                ),
              ];
            })}
            {totalesPorMoneda.length > 1 && (() => {
              // Todos los importes del RVIE ya están en soles: el total combinado es la simple suma de las monedas de origen.
              const g = totalesPorMoneda.reduce((acc, t) => ({ total: acc.total + t.total, igv: acc.igv + t.igv, n: acc.n + t.comprobantes }), { total: 0, igv: 0, n: 0 });
              const periodoTxt = mesesSel.length ? `${textoMeses} ${anio}` : String(anio);
              return [
                igvModo !== "sin" && (
                  <div key="tot-con" style={{ ...styles.kpi, ...styles.kpiConIgv }}>
                    <div style={styles.kpiTitulo}>Ventas {periodoTxt} · TOTAL en soles{igvModo === "ambos" ? " · con IGV" : ""}</div>
                    <div style={styles.kpiValor}>S/ {money(g.total)}</div>
                    <div style={styles.kpiDetalle}>IGV S/ {money(g.igv)} · {g.n.toLocaleString("es-PE")} comprobantes · suma de todas las monedas</div>
                  </div>
                ),
                igvModo !== "con" && (
                  <div key="tot-sin" style={{ ...styles.kpi, ...styles.kpiSinIgv }}>
                    <div style={styles.kpiTitulo}>Ventas {periodoTxt} · TOTAL en soles{igvModo === "ambos" ? " · sin IGV" : ""}</div>
                    <div style={styles.kpiValor}>S/ {money(g.total - g.igv)}</div>
                    <div style={styles.kpiDetalle}>Total menos IGV · {g.n.toLocaleString("es-PE")} comprobantes · suma de todas las monedas</div>
                  </div>
                ),
              ];
            })()}
            {mesesSel.length !== 1 && mesTop && mesTop.total > 0 && (
              <div style={styles.kpi}>
                <div style={styles.kpiTitulo}>Mes más alto · {moneda}</div>
                <div style={styles.kpiValor}>{mesTop.mes}</div>
                <div style={styles.kpiDetalle}>{simbolo(moneda)} {money(igvModo === "sin" ? mesTop.totalSinIgv : mesTop.total)} {igvModo === "ambos" ? "· con IGV" : ""}</div>
              </div>
            )}
          </div>

          <div role="tablist" style={styles.subtabs}>
            {([["ventas", "Ventas"], ["clientes", "Resumen por cliente"], ["consolidado", `Consolidado de ventas ${anio}`], ["dashboard", "Dashboard"]] as const).map(([k, t]) => (
              <button key={k} type="button" role="tab" aria-selected={vista === k} onClick={() => setVista(k)} style={vista === k ? styles.subtabActiva : styles.subtab}>
                {t}
              </button>
            ))}
          </div>

          {vista === "ventas" && (
          <section style={styles.section}>
            <h2 style={styles.heading}>Ventas por periodo · {todas ? "todas las monedas" : moneda}</h2>
            {igvModo === "ambos" && <p style={styles.hint}>El gráfico muestra los valores con IGV; la tabla y los totales muestran ambos.</p>}
            <div style={{ height: 280, marginBottom: 12 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={mensualMoneda} margin={{ top: 18 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                  <XAxis dataKey="mes" />
                  <YAxis tickFormatter={abrevia} />
                  <Tooltip formatter={fmtTip} />
                  {todas && <Legend />}
                  {monedasSel.map((mon) => (
                    <Bar key={mon} dataKey={mon} name={mon} fill={colorMoneda(mon)} radius={[3, 3, 0, 0]}>
                      <LabelList dataKey={mon} position="top" formatter={etiqueta(mon)} style={{ fontSize: 10 }} />
                    </Bar>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <DataGridPro<FilaMes>
              dataSource={filasMes}
              columns={columnasMes}
              keyExpr="clave"
              height={460}
              showGroupPanel={false}
              showSearchPanel={false}
              showFilterRow={false}
              exportFileName={`ventas_mensual_${anio}_${moneda}`}
              noDataText="Sin datos."
            />
          </section>
          )}

          {vista === "clientes" && (
          <section style={styles.section}>
            <h2 style={styles.heading}>
              Ventas por cliente · {todas ? "todas las monedas" : moneda} · {mesesSel.length ? `${textoMeses} ${anio}` : `todo ${anio}`}
            </h2>
            <DataGridPro<FilaCliente>
              dataSource={filasCliente}
              columns={columnasCliente}
              keyExpr="clave"
              height={520}
              exportFileName={`ventas_clientes_${mesesSel.join("-") || anio}_${moneda}`}
              noDataText="Sin clientes."
            />
          </section>
          )}

          {vista === "dashboard" && (
            <SunatVentasDashboard
              docs={docs.filter((d) => !empresa || (d.empresa || "SIN CLASIFICAR") === empresa)}
              anio={anio}
              loading={docsLoading}
              error={docsError}
              igvModo={igvModo}
            />
          )}

          {vista === "consolidado" && (
            <section style={styles.section}>
              <h2 style={styles.heading}>
                Consolidado de ventas {anio} · todas las monedas ({docsMoneda.length.toLocaleString("es-PE")} comprobantes)
              </h2>
              <p style={styles.hint}>
                Registro de ventas acumulado del año, comprobante por comprobante, con todas las monedas (solo para control; no sume montos de monedas distintas). Se filtra por Empresa y Mes.
              </p>
              {!docsLoading && docsGrafico.length > 0 && (
                <div style={styles.graficos}>
                  <div style={styles.grafico}>
                    <h3 style={styles.subheading}>{todas ? "Ventas por mes y moneda" : `Ventas por mes y empresa · ${moneda}`}{igvModo === "ambos" ? " · con IGV" : ""}</h3>
                    <ResponsiveContainer width="100%" height={280}>
                      <BarChart data={mensualEmpresa} margin={{ top: 18 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                        <XAxis dataKey="mes" />
                        <YAxis tickFormatter={abrevia} />
                        <Tooltip formatter={fmtTip} />
                        <Legend />
                        {todas
                          ? monedasSel.map((mon) => (
                              <Bar key={mon} dataKey={mon} name={mon} fill={colorMoneda(mon)}>
                                <LabelList dataKey={mon} position="top" formatter={etiqueta(mon)} style={{ fontSize: 10 }} />
                              </Bar>
                            ))
                          : empresasGrafico.map((e, i) => (
                              <Bar key={e} dataKey={e} stackId="emp" fill={COLORES_EMPRESA[i % COLORES_EMPRESA.length]} />
                            ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div style={styles.grafico}>
                    <h3 style={styles.subheading}>Top 5 clientes {mesesSel.length ? `de ${textoMeses}` : "del año"} · {todas ? "por moneda" : moneda}{igvModo === "ambos" ? " · con IGV" : ""}</h3>
                    <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, topClientes.length)}, minmax(0, 1fr))`, gap: 12 }}>
                      {topClientes.map((t) => (
                        <div key={t.mon}>
                          {todas && <div style={{ ...styles.subheading, color: colorMoneda(t.mon), margin: "0 0 4px" }}>{t.mon}</div>}
                          <ResponsiveContainer width="100%" height={Math.max(150, t.filas.length * 34 + 30)}>
                            <BarChart data={t.filas} layout="vertical" margin={{ left: 0, right: 56 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                              <XAxis type="number" tickFormatter={abrevia} hide />
                              <YAxis type="category" dataKey="cliente" width={todas ? 120 : 190} tick={{ fontSize: 10 }} />
                              <Tooltip formatter={(v) => `${simbolo(t.mon)} ${money(Number(v))}`} />
                              <Bar dataKey="total" name={t.mon} fill={colorMoneda(t.mon)} radius={[0, 3, 3, 0]}>
                                <LabelList dataKey="total" position="right" formatter={etiqueta(t.mon)} style={{ fontSize: 10 }} />
                              </Bar>
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              <p style={styles.hint}>Los gráficos usan la moneda y la empresa elegidas arriba; con TODOS cada moneda va por separado con su monto (nunca se suman ni se convierten); el Top 5 muestra una moneda frente a la otra. El filtro Mes aplica a los dos gráficos: con un mes elegido solo se muestra ese mes.</p>
              {docsError && <p role="alert" style={styles.error}>{docsError}</p>}
              <DataGridPro<FilaDoc>
                dataSource={docsMoneda}
                columns={columnasDoc}
                keyExpr="carSunat"
                height={520}
                loading={docsLoading}
                exportFileName={`consolidado_ventas_${mesesSel.join("-") || anio}`}
                noDataText={docsLoading ? "Cargando…" : "Sin comprobantes."}
              />
            </section>
          )}
        </>
      )}
    </>
  );
}

const styles = {
  section: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 20, marginBottom: 20 },
  heading: { marginTop: 0, color: "#1f3b57", fontSize: 18 },
  filtros: { display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" as const },
  label: { display: "flex", flexDirection: "column" as const, gap: 6, color: "#40566d" },
  hint: { color: "#64748b", fontSize: 13, marginBottom: 0 },
  button: { background: "#1f6f8b", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  message: { padding: 12, background: "#eef7f5", border: "1px solid #b5ded5", borderRadius: 6, marginBottom: 20 },
  error: { padding: 12, background: "#fdecea", border: "1px solid #f5b5ae", borderRadius: 6, marginBottom: 20, color: "#b42318" },
  kpis: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16, marginBottom: 20 },
  kpi: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 16 },
  kpiActivo: { borderColor: "#1f6f8b", boxShadow: "0 0 0 1px #1f6f8b" },
  linkButtonMini: { background: "transparent", color: "#1f6f8b", border: 0, cursor: "pointer", padding: 0, fontSize: 13 },
  kpiConIgv: { background: "#e6f1f6", borderColor: "#1f6f8b" },   // azul claro: ventas con IGV
  kpiSinIgv: { background: "#fdf1e0", borderColor: "#e08a1e" },   // ámbar claro: ventas sin IGV
  kpiTitulo: { color: "#64748b", fontSize: 13 },
  kpiValor: { color: "#1f3b57", fontSize: 24, fontWeight: 700, margin: "4px 0" },
  kpiDetalle: { color: "#40566d", fontSize: 13 },
  subtabs: { display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" as const },
  subtab: { background: "#eef2f7", color: "#40566d", border: "1px solid #d8dee8", borderRadius: 6, padding: "8px 14px", cursor: "pointer" },
  subtabActiva: { background: "#1f6f8b", color: "#fff", border: "1px solid #1f6f8b", borderRadius: 6, padding: "8px 14px", cursor: "pointer", fontWeight: 600 },
  graficos: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 20, margin: '16px 0' },
  grafico: { border: '1px solid #e5e9f0', borderRadius: 8, padding: 12 },
  subheading: { margin: '0 0 8px', color: '#1f3b57', fontSize: 15 },
  totalLinea: { color: "#40566d", marginTop: 0 },
};
