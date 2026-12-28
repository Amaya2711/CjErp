import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import DataGridPro from "../../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../../components/datagrid/types";
import { sunatSireService, type CxpDocumentoDetalle, type CxpResumen } from "../../../../api/sunatSirePtService";
import { getHttpErrorMessage } from "../../../../utils/httpError";
import SunatComprasDashboard from "./SunatComprasDashboard";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];
const MESES_CORTO = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Set", "Oct", "Nov", "Dic"];

const SIMBOLO: Record<string, string> = { PEN: "S/", USD: "US$", EUR: "€" };
const simbolo = (moneda: string) => SIMBOLO[moneda] ?? moneda;
const money = (n: number) => n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TODAS = "TODOS"; // opción del filtro Moneda: todas las monedas, siempre por separado (nunca sumadas)
const COLORES = ["#1f6f8b", "#e08a1e", "#5b8c3a", "#8a4fa3", "#c0392b", "#64748b"];

type IgvModo = "ambos" | "con" | "sin";

type Montos = { comprobantes: number; baseGravada: number; noGravado: number; igv: number; otros: number; total: number };
type FilaMes = Montos & { clave: string; moneda: string; mes: string; totalSinIgv: number };
type FilaProv = Montos & { clave: string; moneda: string; ruc: string; proveedor: string; totalSinIgv: number; participacion: number };
type FilaDoc = CxpDocumentoDetalle & { mes: string; totalSinIgv: number; declaradaTxt: string; periodoDeclTxt: string };

const normaliza = (m?: string | null) => m || "SIN MONEDA";
const vacio = (): Montos => ({ comprobantes: 0, baseGravada: 0, noGravado: 0, igv: 0, otros: 0, total: 0 });
const sumar = (filas: Montos[]): Montos =>
  filas.reduce(
    (a, f) => ({
      comprobantes: a.comprobantes + f.comprobantes,
      baseGravada: a.baseGravada + f.baseGravada,
      noGravado: a.noGravado + f.noGravado,
      igv: a.igv + f.igv,
      otros: a.otros + f.otros,
      total: a.total + f.total,
    }),
    vacio(),
  );

const montoCol = (dataField: string, caption: string, width = 130) => ({
  dataField,
  caption,
  dataType: "number" as const,
  format: { type: "fixedPoint" as const, precision: 2 },
  width,
  alignment: "right" as const,
});

/** IGV y totales según el filtro Valores: ambos = Total con IGV y Total sin IGV; con = solo con IGV; sin = solo sin IGV. */
const colsIgv = (modo: IgvModo, ancho = 130) => (modo === "sin" ? [] : [montoCol("igv", "IGV", ancho - 20)]);
const colsTotal = (modo: IgvModo, ancho = 150) => [
  ...(modo === "sin" ? [] : [montoCol("total", modo === "ambos" ? "Total con IGV" : "Total", ancho)]),
  ...(modo === "con" ? [] : [montoCol("totalSinIgv", modo === "ambos" ? "Total sin IGV" : "Total", ancho)]),
];

/**
 * Compras (RCE) del año con el mismo formato que el reporte de ventas: filtros gerenciales (año, empresa, moneda, valores, meses),
 * KPIs, y subpestañas Compras / Resumen por proveedor / Consolidado. Cada moneda va por separado: nunca se convierte ni se suma entre monedas.
 */
export default function SunatComprasResumen() {
  const anioActual = new Date().getFullYear();
  const [anio, setAnio] = useState(anioActual);
  const [data, setData] = useState<CxpResumen | null>(null);
  const [monedaSel, setMonedaSel] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [igvModo, setIgvModo] = useState<IgvModo>("sin");
  const [mesesSel, setMesesSel] = useState<string[]>([]); // yyyyMM elegidos; vacío = todo el año
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  type Vista = "compras" | "proveedores" | "consolidado" | "dashboard";
  const [vista, setVista] = useState<Vista>("compras");

  const cargar = useCallback(async (year: number) => {
    setLoading(true);
    setError("");
    try {
      const result = await sunatSireService.obtenerResumenCompras(year);
      setData(result);
      const lista = Array.from(new Set(result.meses.map((m) => normaliza(m.moneda))));
      setMonedaSel((actual) => actual || TODAS);
    } catch (e) {
      setData(null);
      setError(getHttpErrorMessage(e, "No se pudo cargar el resumen de compras."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setMesesSel([]);
    void cargar(anio);
  }, [anio, cargar]);

  const textoMeses = mesesSel.length > 3 ? `${mesesSel.length} meses` : [...mesesSel].sort().map((p) => MESES[Number(p.slice(4)) - 1]).join(", ");

  const monedas = useMemo(
    () => Array.from(new Set((data?.meses ?? []).filter((m) => !empresa || (m.empresa || "SIN CLASIFICAR") === empresa).map((m) => normaliza(m.moneda)))).sort((a, b) => (a === "PEN" ? -1 : b === "PEN" ? 1 : a.localeCompare(b))),
    [data, empresa],
  );
  // Moneda efectiva: si la elegida no existe para la empresa filtrada, pasa a TODOS (varias) o a la única disponible.
  const moneda = monedas.includes(monedaSel) || (monedaSel === TODAS && monedas.length > 1) ? monedaSel : monedas.length > 1 ? TODAS : monedas[0] ?? "";
  const todas = moneda === TODAS;
  const monedasSel = useMemo(() => (todas ? monedas : moneda ? [moneda] : []), [todas, monedas, moneda]);
  const colorMoneda = (mon: string) => COLORES[Math.max(0, monedas.indexOf(mon)) % COLORES.length];

  const empresas = useMemo(() => Array.from(new Set((data?.meses ?? []).map((m) => m.empresa || "SIN CLASIFICAR"))).sort(), [data]);
  const mesesEmp = useMemo(() => (data?.meses ?? []).filter((m) => !empresa || (m.empresa || "SIN CLASIFICAR") === empresa), [data, empresa]);
  const provEmp = useMemo(() => (data?.proveedores ?? []).filter((p) => !empresa || (p.empresa || "SIN CLASIFICAR") === empresa), [data, empresa]);

  const totalesPorMoneda = useMemo(
    () => monedasSel.map((mon) => ({ mon, ...sumar(mesesEmp.filter((m) => normaliza(m.moneda) === mon && (mesesSel.length === 0 || mesesSel.includes(m.periodo)))) })),
    [monedasSel, mesesEmp, mesesSel],
  );

  // Una fila por mes y moneda (con TODOS cada moneda va en su propia fila).
  const filasMes = useMemo<FilaMes[]>(
    () =>
      monedasSel.flatMap((mon) => {
        const delAnio = mesesEmp.filter((m) => normaliza(m.moneda) === mon);
        return MESES.map((nombre, i) => {
          const periodo = `${data?.anio ?? anio}${String(i + 1).padStart(2, "0")}`;
          const m = sumar(delAnio.filter((x) => x.periodo === periodo));
          return { clave: `${periodo}|${mon}`, moneda: mon, mes: nombre, ...m, totalSinIgv: m.total - m.igv };
        });
      }),
    [data, mesesEmp, monedasSel, anio],
  );

  const mensualMoneda = useMemo(
    () =>
      MESES_CORTO.map((nombre, i) => {
        const fila: Record<string, number | string> = { mes: nombre };
        const periodo = `${data?.anio ?? anio}${String(i + 1).padStart(2, "0")}`;
        for (const mon of monedasSel) {
          const f = filasMes.find((x) => x.moneda === mon && x.clave.startsWith(periodo));
          fila[mon] = f ? (igvModo === "sin" ? f.totalSinIgv : f.total) : 0;
        }
        return fila;
      }),
    [monedasSel, filasMes, data, anio, igvModo],
  );

  const mesTop = useMemo(() => {
    const base = filasMes.filter((f) => mesesSel.length === 0 || mesesSel.includes(f.clave.slice(0, 6)));
    return todas || base.length === 0 ? undefined : base.reduce((x, y) => (y.total > x.total ? y : x), base[0]);
  }, [filasMes, todas, mesesSel]);

  // Resumen por proveedor: el servidor entrega proveedor x periodo; se agrupa por RUC para los meses elegidos o todo el año.
  const filasProv = useMemo<FilaProv[]>(() => {
    const filtrados = provEmp.filter((p) => monedasSel.includes(normaliza(p.moneda)) && (mesesSel.length === 0 || mesesSel.includes(p.periodo)));
    const porRuc = new Map<string, { ruc: string; proveedor: string; moneda: string; m: Montos }>();
    for (const p of filtrados) {
      const k = `${p.nroDocProveedor}|${normaliza(p.moneda)}`;
      const previo = porRuc.get(k);
      porRuc.set(k, { ruc: p.nroDocProveedor, proveedor: p.razonSocialProveedor || "(sin nombre)", moneda: normaliza(p.moneda), m: sumar([previo?.m ?? vacio(), p]) });
    }
    const lista = Array.from(porRuc.values()).sort((a, b) => b.m.total - a.m.total);
    const totalMon = new Map<string, number>();
    for (const x of lista) totalMon.set(x.moneda, (totalMon.get(x.moneda) ?? 0) + x.m.total);
    return lista.map((x) => ({
      clave: `${x.ruc}|${x.moneda}`,
      moneda: x.moneda,
      ruc: x.ruc,
      proveedor: x.proveedor,
      ...x.m,
      totalSinIgv: x.m.total - x.m.igv,
      participacion: (totalMon.get(x.moneda) ?? 0) !== 0 ? (x.m.total / (totalMon.get(x.moneda) ?? 1)) * 100 : 0,
    }));
  }, [provEmp, monedasSel, mesesSel]);

  // Consolidado: comprobantes de cada periodo con datos (endpoint compras/documentos-periodo).
  const [docs, setDocs] = useState<CxpDocumentoDetalle[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState("");
  useEffect(() => {
    if ((vista !== "consolidado" && vista !== "dashboard") || !data) return;
    const periodos = Array.from(new Set(data.meses.map((m) => m.periodo))).sort();
    let vigente = true;
    setDocsLoading(true);
    setDocsError("");
    Promise.all(periodos.map((p) => sunatSireService.obtenerDocumentosCompras(p)))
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

  const docsMoneda = useMemo<FilaDoc[]>(
    () =>
      docs
        .filter((d) => (mesesSel.length === 0 || mesesSel.includes(d.periodo ?? "")) && (!empresa || (d.empresa || "SIN CLASIFICAR") === empresa))
        .map((d) => ({
          ...d,
          mes: MESES[Number((d.periodo ?? "").slice(4)) - 1] ?? "",
          totalSinIgv: d.total - d.igv,
          declaradaTxt: d.declarada ? "SÍ" : "NO",
          periodoDeclTxt: d.periodoDeclaracion && d.periodoDeclaracion.length === 6 ? `${d.periodoDeclaracion.slice(4)}-${d.periodoDeclaracion.slice(0, 4)}` : "",
        })),
    [docs, mesesSel, empresa],
  );

  const docsGrafico = useMemo(
    () => docs.filter((d) => monedasSel.includes(normaliza(d.moneda)) && (!empresa || (d.empresa || "SIN CLASIFICAR") === empresa)),
    [docs, monedasSel, empresa],
  );
  const empresasGrafico = useMemo(() => Array.from(new Set(docsGrafico.map((d) => d.empresa || "SIN CLASIFICAR"))).sort(), [docsGrafico]);
  const seriesMensual = todas ? monedasSel : empresasGrafico;
  const mensualConsolidado = useMemo(
    () =>
      MESES_CORTO.map((nombre, i) => {
        const periodo = `${data?.anio ?? anio}${String(i + 1).padStart(2, "0")}`;
        if (mesesSel.length > 0 && !mesesSel.includes(periodo)) return null;
        const fila: Record<string, number | string> = { mes: nombre };
        for (const k of seriesMensual) fila[k] = 0;
        for (const d of docsGrafico) {
          if (d.periodo !== periodo) continue;
          const k = todas ? normaliza(d.moneda) : d.empresa || "SIN CLASIFICAR";
          fila[k] = Number(fila[k] ?? 0) + (igvModo === "sin" ? d.total - d.igv : d.total);
        }
        return fila;
      }).filter((f): f is Record<string, number | string> => f !== null),
    [docsGrafico, seriesMensual, todas, data, anio, igvModo, mesesSel],
  );

  // Top 5 proveedores de cada moneda (una lista por moneda, una frente a otra).
  const topProveedores = useMemo(() => {
    const porMoneda = new Map<string, Map<string, number>>();
    for (const mon of monedasSel) porMoneda.set(mon, new Map());
    for (const d of docsGrafico) {
      if (mesesSel.length > 0 && !mesesSel.includes(d.periodo ?? "")) continue;
      const m = porMoneda.get(normaliza(d.moneda));
      if (!m) continue;
      const k = d.razonSocialProveedor || "(sin nombre)";
      m.set(k, (m.get(k) ?? 0) + (igvModo === "sin" ? d.total - d.igv : d.total));
    }
    return monedasSel.map((mon) => ({
      mon,
      filas: Array.from(porMoneda.get(mon)!.entries())
        .sort((x, y) => y[1] - x[1])
        .slice(0, 5)
        .map(([proveedor, total]) => ({ proveedor: proveedor.length > 24 ? `${proveedor.slice(0, 23)}…` : proveedor, total })),
    }));
  }, [docsGrafico, mesesSel, monedasSel, igvModo]);

  const fmtTip = (v: unknown, name: unknown) => `${simbolo(monedasSel.includes(String(name)) ? String(name) : moneda)} ${money(Number(v))}`;
  const abrevia = (v: number) => (Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v)}`);
  const etiqueta = (mon: string) => (v: unknown) => (Number(v) ? `${simbolo(mon)} ${abrevia(Number(v))}` : "");

  const columnasMes = useMemo<GridColumn<FilaMes>[]>(
    () => [
      { dataField: "mes", caption: "Periodo", width: 120, allowSorting: false },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      { dataField: "comprobantes", caption: "Comprobantes", dataType: "number", width: 120, alignment: "right" },
      montoCol("baseGravada", "Base gravada"),
      montoCol("noGravado", "No gravado"),
      ...colsIgv(igvModo),
      montoCol("otros", "Otros", 110),
      ...colsTotal(igvModo),
    ],
    [igvModo],
  );
  const columnasProv = useMemo<GridColumn<FilaProv>[]>(
    () => [
      { dataField: "proveedor", caption: "Proveedor", minWidth: 280 },
      { dataField: "ruc", caption: "RUC/Doc", width: 120 },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      { dataField: "comprobantes", caption: "Comprobantes", dataType: "number", width: 120, alignment: "right" },
      montoCol("baseGravada", "Base gravada"),
      montoCol("noGravado", "No gravado"),
      ...colsIgv(igvModo),
      montoCol("otros", "Otros", 110),
      ...colsTotal(igvModo),
      { dataField: "participacion", caption: "% del total", dataType: "number", format: { type: "fixedPoint", precision: 1 }, width: 100, alignment: "right" },
    ],
    [igvModo],
  );
  const columnasDoc = useMemo<GridColumn<FilaDoc>[]>(
    () => [
      { dataField: "mes", caption: "Mes", width: 100 },
      { dataField: "empresa", caption: "Empresa", width: 130 },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      { dataField: "fechaEmision", caption: "Emisión", dataType: "date", width: 100 },
      { dataField: "tipoCp", caption: "Tipo", width: 60 },
      { dataField: "serieCp", caption: "Serie", width: 80 },
      { dataField: "nroCp", caption: "Número", width: 90 },
      { dataField: "nroDocProveedor", caption: "RUC proveedor", width: 120 },
      { dataField: "razonSocialProveedor", caption: "Proveedor", minWidth: 240 },
      montoCol("baseGravada", "Base gravada", 120),
      montoCol("noGravado", "No gravado", 120),
      ...colsIgv(igvModo, 130),
      montoCol("otros", "Otros", 100),
      ...colsTotal(igvModo, 130),
      montoCol("tipoCambio", "T.C.", 80),
      montoCol("totalSoles", "Total en soles (TC del registro)", 190),
      { dataField: "declaradaTxt", caption: "Declarada", width: 90, alignment: "center" },
      { dataField: "periodoDeclTxt", caption: "Periodo declaración", width: 130, alignment: "center" },
      { dataField: "observacionDeclaracion", caption: "Observación declaración", width: 170 },
      { dataField: "estadoComprobante", caption: "Est.", width: 60 },
      { dataField: "carSunat", caption: "CAR SUNAT", width: 230 },
    ],
    [igvModo],
  );

  const sinDatos = !loading && !error && (data?.meses.length ?? 0) === 0;
  const anios = Array.from({ length: 6 }, (_, i) => anioActual - i);
  const periodoTxt = mesesSel.length ? `${textoMeses} ${anio}` : String(anio);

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
            Meses (filtra KPIs, proveedores y consolidado)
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
          Compras del RCE cargadas en el sistema (propuesta de SUNAT: solo lo que los proveedores declararon). Cada moneda se muestra por separado: no se convierte ni se suma entre monedas.
          Base gravada = gravadas (DG+DGNG+DNG) · No gravado = adquisiciones no gravadas · Otros = ISC, ICBPER y demás hasta completar el total.
          {data?.ultimaCarga ? ` Última carga: ${new Date(data.ultimaCarga).toLocaleString("es-PE")}.` : ""}
        </p>
      </section>

      {error && <p role="alert" style={styles.error}>{error}</p>}
      {sinDatos && (
        <p role="status" style={styles.message}>
          No hay compras cargadas para {anio}. Use «Descargar y grabar» en la pestaña «Descarga y validación» para cargar cada periodo.
        </p>
      )}

      {data && data.meses.length > 0 && (
        <>
          <div style={styles.kpis}>
            {totalesPorMoneda.flatMap((t) => [
              igvModo !== "sin" && (
                <div key={`${t.mon}-con`} style={{ ...styles.kpi, ...styles.kpiConIgv }}>
                  <div style={styles.kpiTitulo}>Compras {periodoTxt} · {t.mon}{igvModo === "ambos" ? " · con IGV" : ""}</div>
                  <div style={styles.kpiValor}>{simbolo(t.mon)} {money(t.total)}</div>
                  <div style={styles.kpiDetalle}>IGV {simbolo(t.mon)} {money(t.igv)} · {t.comprobantes.toLocaleString("es-PE")} comprobantes</div>
                </div>
              ),
              igvModo !== "con" && (
                <div key={`${t.mon}-sin`} style={{ ...styles.kpi, ...styles.kpiSinIgv }}>
                  <div style={styles.kpiTitulo}>Compras {periodoTxt} · {t.mon}{igvModo === "ambos" ? " · sin IGV" : ""}</div>
                  <div style={styles.kpiValor}>{simbolo(t.mon)} {money(t.total - t.igv)}</div>
                  <div style={styles.kpiDetalle}>Total menos IGV · {t.comprobantes.toLocaleString("es-PE")} comprobantes</div>
                </div>
              ),
            ])}
            {mesesSel.length !== 1 && mesTop && mesTop.total > 0 && (
              <div style={styles.kpi}>
                <div style={styles.kpiTitulo}>Mes de mayor compra · {moneda}</div>
                <div style={styles.kpiValor}>{mesTop.mes}</div>
                <div style={styles.kpiDetalle}>{simbolo(moneda)} {money(igvModo === "sin" ? mesTop.totalSinIgv : mesTop.total)} {igvModo === "ambos" ? "· con IGV" : ""}</div>
              </div>
            )}
          </div>

          <div role="tablist" style={styles.subtabs}>
            {([["compras", "Compras"], ["proveedores", "Resumen por proveedor"], ["consolidado", `Consolidado de compras ${anio}`], ["dashboard", "Dashboard"]] as const).map(([k, t]) => (
              <button key={k} type="button" role="tab" aria-selected={vista === k} onClick={() => setVista(k)} style={vista === k ? styles.subtabActiva : styles.subtab}>
                {t}
              </button>
            ))}
          </div>

          {vista === "compras" && (
            <section style={styles.section}>
              <h2 style={styles.heading}>Compras por periodo · {todas ? "todas las monedas" : moneda}</h2>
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
                exportFileName={`compras_mensual_${anio}_${moneda}`}
                noDataText="Sin datos."
              />
            </section>
          )}

          {vista === "proveedores" && (
            <section style={styles.section}>
              <h2 style={styles.heading}>
                Compras por proveedor · {todas ? "todas las monedas" : moneda} · {mesesSel.length ? `${textoMeses} ${anio}` : `todo ${anio}`}
              </h2>
              <DataGridPro<FilaProv>
                dataSource={filasProv}
                columns={columnasProv}
                keyExpr="clave"
                height={520}
                exportFileName={`compras_proveedores_${mesesSel.join("-") || anio}_${moneda}`}
                noDataText="Sin proveedores."
              />
            </section>
          )}

          {vista === "dashboard" && (
            <SunatComprasDashboard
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
                Consolidado de compras {anio} · todas las monedas ({docsMoneda.length.toLocaleString("es-PE")} comprobantes)
              </h2>
              <p style={styles.hint}>
                Registro de compras del año, comprobante por comprobante, con todas las monedas (solo para control; no sume montos de monedas distintas). Se filtra por Empresa y Mes.
                «Total en soles» usa el tipo de cambio de cada registro y va en columna aparte.
              </p>
              {!docsLoading && docsGrafico.length > 0 && (
                <div style={styles.graficos}>
                  <div style={styles.grafico}>
                    <h3 style={styles.subheading}>{todas ? "Compras por mes y moneda" : `Compras por mes y empresa · ${moneda}`}{igvModo === "ambos" ? " · con IGV" : ""}</h3>
                    <ResponsiveContainer width="100%" height={280}>
                      <BarChart data={mensualConsolidado} margin={{ top: 18 }}>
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
                          : empresasGrafico.map((e, i) => <Bar key={e} dataKey={e} stackId="emp" fill={COLORES[i % COLORES.length]} />)}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div style={styles.grafico}>
                    <h3 style={styles.subheading}>Top 5 proveedores {mesesSel.length ? `de ${textoMeses}` : "del año"} · {todas ? "por moneda" : moneda}{igvModo === "ambos" ? " · con IGV" : ""}</h3>
                    <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, topProveedores.length)}, minmax(0, 1fr))`, gap: 12 }}>
                      {topProveedores.map((t) => (
                        <div key={t.mon}>
                          {todas && <div style={{ ...styles.subheading, color: colorMoneda(t.mon), margin: "0 0 4px" }}>{t.mon}</div>}
                          <ResponsiveContainer width="100%" height={Math.max(150, t.filas.length * 34 + 30)}>
                            <BarChart data={t.filas} layout="vertical" margin={{ left: 0, right: 56 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                              <XAxis type="number" tickFormatter={abrevia} hide />
                              <YAxis type="category" dataKey="proveedor" width={todas ? 120 : 190} tick={{ fontSize: 10 }} />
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
              {docsError && <p role="alert" style={styles.error}>{docsError}</p>}
              <DataGridPro<FilaDoc>
                dataSource={docsMoneda}
                columns={columnasDoc}
                keyExpr="carSunat"
                height={520}
                loading={docsLoading}
                exportFileName={`consolidado_compras_${mesesSel.join("-") || anio}`}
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
  linkButtonMini: { background: "transparent", color: "#1f6f8b", border: 0, cursor: "pointer", padding: 0, fontSize: 13 },
  kpiConIgv: { background: "#e6f1f6", borderColor: "#1f6f8b" },
  kpiSinIgv: { background: "#fdf1e0", borderColor: "#e08a1e" },
  kpiTitulo: { color: "#64748b", fontSize: 13 },
  kpiValor: { color: "#1f3b57", fontSize: 24, fontWeight: 700, margin: "4px 0" },
  kpiDetalle: { color: "#40566d", fontSize: 13 },
  subtabs: { display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" as const },
  subtab: { background: "#eef2f7", color: "#40566d", border: "1px solid #d8dee8", borderRadius: 6, padding: "8px 14px", cursor: "pointer" },
  subtabActiva: { background: "#1f6f8b", color: "#fff", border: "1px solid #1f6f8b", borderRadius: 6, padding: "8px 14px", cursor: "pointer", fontWeight: 600 },
  graficos: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 20, margin: "16px 0" },
  grafico: { border: "1px solid #e5e9f0", borderRadius: 8, padding: 12 },
  subheading: { margin: "0 0 8px", color: "#1f3b57", fontSize: 15 },
};
