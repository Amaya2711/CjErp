import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import { sunatSireService, type SunatDocumentoDetalle, type SunatVentasResumen } from "../../../api/sunatSireService";
import { getHttpErrorMessage } from "../../../utils/httpError";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];
const MESES_CORTO = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Set", "Oct", "Nov", "Dic"];

const SIMBOLO: Record<string, string> = { PEN: "S/", USD: "US$", EUR: "€" };
const simbolo = (moneda: string) => SIMBOLO[moneda] ?? moneda;
const money = (n: number) => n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type FilaMes = { clave: string; mes: string; comprobantes: number; afecto: number; inafecto: number; igv: number; otros: number; total: number };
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
 * Se calcula en el servidor sobre dbo.CxcDocumentos. Cada moneda se muestra por separado: nunca se convierte ni se suman monedas distintas.
 */
export default function SunatVentasResumen() {
  const anioActual = new Date().getFullYear();
  const [anio, setAnio] = useState(anioActual);
  const [data, setData] = useState<SunatVentasResumen | null>(null);
  const [moneda, setMoneda] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const cargar = useCallback(async (year: number) => {
    setLoading(true);
    setError("");
    try {
      const result = await sunatSireService.obtenerResumenVentas(year);
      setData(result);
      const lista = Array.from(new Set(result.meses.map((m) => m.moneda || "SIN MONEDA")));
      setMoneda((actual) => (actual && lista.includes(actual) ? actual : lista.includes("PEN") ? "PEN" : lista[0] ?? ""));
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

  const monedas = useMemo(() => {
    const lista = Array.from(new Set((data?.meses ?? []).map((m) => m.moneda || "SIN MONEDA")));
    return lista.sort((a, b) => (a === "PEN" ? -1 : b === "PEN" ? 1 : a.localeCompare(b)));
  }, [data]);

  const normaliza = (m: string) => m || "SIN MONEDA";

  const totalesPorMoneda = useMemo(
    () => monedas.map((mon) => ({ mon, ...sumar((data?.meses ?? []).filter((m) => normaliza(m.moneda) === mon)) })),
    [monedas, data],
  );

  const filasMes = useMemo<FilaMes[]>(() => {
    const delAnio = (data?.meses ?? []).filter((m) => normaliza(m.moneda) === moneda);
    return MESES.map((nombre, i) => {
      const periodo = `${data?.anio ?? anio}${String(i + 1).padStart(2, "0")}`;
      const m = delAnio.find((x) => x.periodo === periodo);
      return {
        clave: periodo,
        mes: nombre,
        comprobantes: m?.comprobantes ?? 0,
        afecto: m?.afecto ?? 0,
        inafecto: m?.inafecto ?? 0,
        igv: m?.igv ?? 0,
        otros: m?.otros ?? 0,
        total: m?.total ?? 0,
      };
    });
  }, [data, moneda, anio]);

  const totalMoneda = useMemo(() => sumar(filasMes), [filasMes]);

  // Mes elegido ("" = todo el año): filtra el detalle por cliente y carga los comprobantes del mes para validarlos.
  const [mesSel, setMesSel] = useState("");
  const [docs, setDocs] = useState<SunatDocumentoDetalle[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState("");

  useEffect(() => {
    setMesSel("");
  }, [anio]);

  useEffect(() => {
    if (!mesSel) {
      setDocs([]);
      setDocsError("");
      return;
    }

    let vigente = true;
    setDocsLoading(true);
    setDocsError("");
    sunatSireService
      .obtenerDocumentosPeriodo(mesSel)
      .then((r) => vigente && setDocs(r))
      .catch((e) => {
        if (!vigente) return;
        setDocs([]);
        setDocsError(getHttpErrorMessage(e, "No se pudo cargar el detalle del periodo."));
      })
      .finally(() => vigente && setDocsLoading(false));
    return () => {
      vigente = false;
    };
  }, [mesSel, data]);

  const docsMoneda = useMemo(() => docs.filter((d) => normaliza(d.moneda ?? "") === moneda), [docs, moneda]);

  const filasCliente = useMemo<FilaCliente[]>(() => {
    const filtrados = (data?.clientes ?? []).filter((c) => normaliza(c.moneda) === moneda && (!mesSel || c.periodo === mesSel));
    // El servidor entrega cliente x periodo: se agrupa por RUC para el mes elegido o para todo el año.
    const porRuc = new Map<string, (typeof filtrados)[number]>();
    for (const c of filtrados) {
      const previo = porRuc.get(c.nroDocIdentidad);
      porRuc.set(
        c.nroDocIdentidad,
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
    const total = delAnio.reduce((acc, c) => acc + c.total, 0);
    return delAnio.map((c) => ({
      clave: `${c.nroDocIdentidad}|${c.moneda}`,
      mes: "",
      ruc: c.nroDocIdentidad,
      cliente: c.razonSocialCliente || "(sin nombre)",
      comprobantes: c.comprobantes,
      afecto: c.afecto,
      inafecto: c.inafecto,
      igv: c.igv,
      otros: c.otros,
      total: c.total,
      participacion: total !== 0 ? (c.total / total) * 100 : 0,
    }));
  }, [data, moneda, mesSel]);

  const columnasDoc = useMemo<GridColumn<SunatDocumentoDetalle>[]>(
    () => [
      { dataField: "fechaEmision", caption: "Emisión", dataType: "date", width: 100 },
      { dataField: "tipoCp", caption: "Tipo", width: 60 },
      { dataField: "serieCp", caption: "Serie", width: 80 },
      { dataField: "nroCp", caption: "Número", width: 90 },
      { dataField: "nroDocIdentidad", caption: "RUC cliente", width: 120 },
      { dataField: "razonSocialCliente", caption: "Cliente", minWidth: 240 },
      montoCol("afecto", "Afecto", 120),
      montoCol("inafecto", "Inafecto", 120),
      montoCol("igv", "IGV", 110),
      montoCol("otros", "Otros", 100),
      montoCol("total", "Total", 130),
      { dataField: "estadoComprobante", caption: "Est.", width: 60 },
      { dataField: "carSunat", caption: "CAR SUNAT", width: 230 },
    ],
    [],
  );

  const mesTop = useMemo(() => filasMes.reduce((a, b) => (b.total > a.total ? b : a), filasMes[0]), [filasMes]);

  const columnasMes = useMemo<GridColumn<FilaMes>[]>(
    () => [
      { dataField: "mes", caption: "Periodo", width: 120, allowSorting: false },
      { dataField: "comprobantes", caption: "Comprobantes", dataType: "number", width: 120, alignment: "right" },
      montoCol("afecto", "Afecto"),
      montoCol("inafecto", "Inafecto"),
      montoCol("igv", "IGV"),
      montoCol("otros", "Otros", 110),
      montoCol("total", "Total", 150),
    ],
    [],
  );

  const columnasCliente = useMemo<GridColumn<FilaCliente>[]>(
    () => [
      { dataField: "cliente", caption: "Cliente", minWidth: 280 },
      { dataField: "ruc", caption: "RUC", width: 120 },
      { dataField: "comprobantes", caption: "Comprobantes", dataType: "number", width: 120, alignment: "right" },
      montoCol("afecto", "Afecto"),
      montoCol("inafecto", "Inafecto"),
      montoCol("igv", "IGV"),
      montoCol("otros", "Otros", 110),
      montoCol("total", "Total", 150),
      { dataField: "participacion", caption: "% del total", dataType: "number", format: { type: "fixedPoint", precision: 1 }, width: 100, alignment: "right" },
    ],
    [],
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
            Moneda
            <select value={moneda} onChange={(e) => setMoneda(e.target.value)} disabled={monedas.length === 0}>
              {monedas.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
          <label style={styles.label}>
            Mes (filtra el detalle)
            <select value={mesSel} onChange={(e) => setMesSel(e.target.value)}>
              <option value="">Todo el año</option>
              {MESES.map((nombre, i) => {
                const per = `${data?.anio ?? anio}${String(i + 1).padStart(2, "0")}`;
                return <option key={per} value={per}>{nombre}</option>;
              })}
            </select>
          </label>
          <button type="button" onClick={() => void cargar(anio)} disabled={loading} style={styles.button}>
            {loading ? "Cargando…" : "Actualizar"}
          </button>
        </div>
        <p style={styles.hint}>
          Ventas del RVIE cargadas en el sistema (propuesta de SUNAT). Cada moneda se muestra por separado: no se convierte ni se suma entre monedas.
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
            {totalesPorMoneda.map((t) => (
              <div key={t.mon} style={{ ...styles.kpi, ...(t.mon === moneda ? styles.kpiActivo : {}) }}>
                <div style={styles.kpiTitulo}>Ventas {anio} · {t.mon}</div>
                <div style={styles.kpiValor}>{simbolo(t.mon)} {money(t.total)}</div>
                <div style={styles.kpiDetalle}>
                  IGV {simbolo(t.mon)} {money(t.igv)} · {t.comprobantes.toLocaleString("es-PE")} comprobantes
                </div>
              </div>
            ))}
            {mesTop && mesTop.total > 0 && (
              <div style={styles.kpi}>
                <div style={styles.kpiTitulo}>Mes más alto · {moneda}</div>
                <div style={styles.kpiValor}>{mesTop.mes}</div>
                <div style={styles.kpiDetalle}>{simbolo(moneda)} {money(mesTop.total)}</div>
              </div>
            )}
          </div>

          <section style={styles.section}>
            <h2 style={styles.heading}>Ventas por periodo · {moneda}</h2>
            <p style={styles.totalLinea}>
              <strong>Total general:</strong> Afecto {money(totalMoneda.afecto)} · Inafecto {money(totalMoneda.inafecto)} · IGV {money(totalMoneda.igv)} ·
              Otros {money(totalMoneda.otros)} · <strong>Total {simbolo(moneda)} {money(totalMoneda.total)}</strong>
            </p>
            <div style={{ height: 240, marginBottom: 12 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={filasMes.map((f, i) => ({ mes: MESES_CORTO[i], total: f.total }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                  <XAxis dataKey="mes" />
                  <YAxis tickFormatter={(v: number) => (Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : `${Math.round(v / 1000)}k`)} />
                  <Tooltip formatter={(v) => `${simbolo(moneda)} ${money(Number(v))}`} />
                  <Bar dataKey="total" name={`Total ${moneda}`} fill="#1f6f8b" radius={[3, 3, 0, 0]} />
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

          <section style={styles.section}>
            <h2 style={styles.heading}>
              Ventas por cliente · {moneda} · {mesSel ? `${MESES[Number(mesSel.slice(4)) - 1]} ${mesSel.slice(0, 4)}` : `todo ${anio}`}
            </h2>
            <DataGridPro<FilaCliente>
              dataSource={filasCliente}
              columns={columnasCliente}
              keyExpr="clave"
              height={520}
              exportFileName={`ventas_clientes_${mesSel || anio}_${moneda}`}
              noDataText="Sin clientes en esta moneda."
            />
          </section>

          {mesSel && (
            <section style={styles.section}>
              <h2 style={styles.heading}>
                Comprobantes del periodo {mesSel} · {moneda} ({docsMoneda.length.toLocaleString("es-PE")})
              </h2>
              <p style={styles.hint}>
                Detalle comprobante por comprobante del mes elegido, para validarlo contra el SIRE. Los totales cuadran con la fila del mes en la tabla de arriba.
              </p>
              {docsError && <p role="alert" style={styles.error}>{docsError}</p>}
              <DataGridPro<SunatDocumentoDetalle>
                dataSource={docsMoneda}
                columns={columnasDoc}
                keyExpr="carSunat"
                height={520}
                loading={docsLoading}
                exportFileName={`ventas_comprobantes_${mesSel}_${moneda}`}
                noDataText={docsLoading ? "Cargando…" : "Sin comprobantes en esta moneda."}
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
  kpiTitulo: { color: "#64748b", fontSize: 13 },
  kpiValor: { color: "#1f3b57", fontSize: 24, fontWeight: 700, margin: "4px 0" },
  kpiDetalle: { color: "#40566d", fontSize: 13 },
  totalLinea: { color: "#40566d", marginTop: 0 },
};
