import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import DataGridPro from "../../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../../components/datagrid/types";
import { sunatSireService, type CxpDocumentoDetalle, type SunatDocumentoDetalle } from "../../../../api/sunatSirePtService";
import { getHttpErrorMessage } from "../../../../utils/httpError";
import type { Fila, FilaEmpresa, Lectura } from "./SunatAnalisisGerencial";

const simbolo = (_m: string) => "S/"; // todo el análisis está en soles (el RVIE ya viene en soles; compras convertidas con su TC)
const money = (n: number) => n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n: number) => `${n.toLocaleString("es-PE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const abrevia = (v: number) => (Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v)}`);
const C_VENTAS = "#1f6f8b";
const C_COMPRAS = "#e08a1e";
const C_MARGEN = "#5b8c3a";
const C_NEG = "#c0392b";

type FilaDocAn = {
  clave: string; libro: "VENTA" | "COMPRA"; periodo: string; mes: string; empresa: string; fechaEmision?: string | null; tipoCp?: string | null; serieCp?: string | null; nroCp?: string | null;
  ruc: string; contraparte: string; moneda: string; importe: number; importeOrigen: number | null; tipoCambio?: number | null; sinTc: boolean; carSunat: string;
};
type DocsAnio = { ventas: SunatDocumentoDetalle[]; compras: CxpDocumentoDetalle[] };
// Caché de comprobantes por año (el componente se vuelve a montar al cambiar de pestaña): evita volver a pedir ~24 consultas.
const cacheDocs = new Map<number, { t: number; datos: DocsAnio }>();
const MESES_CORTO = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Set", "Oct", "Nov", "Dic"];

type Top = { nombre: string; completo: string; valor: number; pct: number };
type Resumen = {
  mon: string; filas: Fila[]; tv: number; tc: number; margen: number; margenPct: number; igvNeto: number; nV: number; nC: number;
  varV: number | null; varC: number | null; prevV: number; prevC: number;
};
type Concentracion = { mon: string; clientes: { total: number; cantidad: number; top: Top[] }; proveedores: { total: number; cantidad: number; top: Top[] } };

const margenPct = (v: number, c: number) => (v >= c ? (c !== 0 ? ((v - c) / c) * 100 : 0) : v !== 0 ? ((v - c) / v) * 100 : 0);

/** Suma las monedas de origen en un solo bloque (válido porque todos los importes del análisis ya están en soles). */
function combinar(
  resumenes: Resumen[],
  concentracion: Concentracion[],
  porEmpresa: Array<{ mon: string; filas: FilaEmpresa[] }>,
  lecturas: Array<{ mon: string; l: Lectura[] }>,
) {
  const TODAS = "TODAS";
  const filas: Fila[] = resumenes[0].filas.map((f0, i) => {
    const grupo = resumenes.map((r) => r.filas[i]);
    const sum = (k: "ventas" | "compras" | "nVentas" | "nCompras" | "igvVentas" | "igvCompras" | "igvNeto" | "ventasCon" | "ventasSin" | "comprasCon" | "comprasSin") => grupo.reduce((a, f) => a + f[k], 0);
    const ventas = sum("ventas");
    const compras = sum("compras");
    return {
      ...f0, moneda: TODAS, clave: `${f0.periodo}|${TODAS}`, ventas, compras, margen: ventas - compras, margenPct: margenPct(ventas, compras),
      nVentas: sum("nVentas"), nCompras: sum("nCompras"), igvVentas: sum("igvVentas"), igvCompras: sum("igvCompras"), igvNeto: sum("igvNeto"),
      ventasCon: sum("ventasCon"), ventasSin: sum("ventasSin"), comprasCon: sum("comprasCon"), comprasSin: sum("comprasSin"),
    };
  });
  const tv = resumenes.reduce((a, r) => a + r.tv, 0);
  const tc = resumenes.reduce((a, r) => a + r.tc, 0);
  const pv = resumenes.reduce((a, r) => a + r.prevV, 0);
  const pc = resumenes.reduce((a, r) => a + r.prevC, 0);
  const resumen: Resumen = {
    mon: TODAS, filas, tv, tc, margen: tv - tc, margenPct: margenPct(tv, tc), igvNeto: resumenes.reduce((a, r) => a + r.igvNeto, 0),
    nV: resumenes.reduce((a, r) => a + r.nV, 0), nC: resumenes.reduce((a, r) => a + r.nC, 0),
    prevV: pv, prevC: pc, varV: pv !== 0 ? ((tv - pv) / pv) * 100 : null, varC: pc !== 0 ? ((tc - pc) / pc) * 100 : null,
  };
  // Clientes/proveedores: se unen por nombre (el RUC no llega al dashboard) y se recalcula el porcentaje.
  const unir = (lado: "clientes" | "proveedores") => {
    const m = new Map<string, number>();
    let total = 0;
    for (const c of concentracion) {
      total += c[lado].total;
      for (const t of c[lado].top) m.set(t.completo, (m.get(t.completo) ?? 0) + t.valor);
    }
    const top = Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([completo, valor]) => ({ completo, nombre: completo.length > 26 ? `${completo.slice(0, 25)}…` : completo, valor, pct: total !== 0 ? (valor / total) * 100 : 0 }));
    return { total, cantidad: concentracion.reduce((a, c) => a + c[lado].cantidad, 0), top };
  };
  const conc: Concentracion = { mon: TODAS, clientes: unir("clientes"), proveedores: unir("proveedores") };
  const empMap = new Map<string, FilaEmpresa>();
  for (const g of porEmpresa) {
    for (const f of g.filas) {
      const p = empMap.get(f.empresa);
      const ventas = (p?.ventas ?? 0) + f.ventas;
      const compras = (p?.compras ?? 0) + f.compras;
      empMap.set(f.empresa, { ...f, moneda: TODAS, clave: f.empresa, ventas, compras, margen: ventas - compras, margenPct: margenPct(ventas, compras) });
    }
  }
  const lect = { mon: TODAS, l: lecturas.flatMap((x) => x.l.map((y) => ({ ...y, texto: resumenes.length > 1 ? `[${x.mon}] ${y.texto}` : y.texto }))) };
  return { resumen, conc, emp: { mon: TODAS, filas: Array.from(empMap.values()) }, lect };
}

const claveMon = (m: string[]) => m.join("|");

type Props = {
  anio: number;
  periodoTxt: string;
  loading: boolean;
  igvModo: "ambos" | "con" | "sin";
  resumenes: Resumen[];
  concentracion: Concentracion[];
  porEmpresa: Array<{ mon: string; filas: FilaEmpresa[] }>;
  lecturas: Array<{ mon: string; l: Lectura[] }>;
  mesesSel: string[];
  empresa: string;
  onMes: (periodo: string) => void;
  onEmpresa: (empresa: string) => void;
  onLimpiar: () => void;
};

/**
 * Dashboard gerencial del análisis (ventas vs compras). No calcula nada propio: reutiliza los resúmenes por moneda de SunatAnalisisGerencial
 * (siempre por moneda, sin convertir ni sumar monedas). Interactivo: clic en un mes o en una empresa filtra todo el análisis.
 */
export default function SunatAnalisisDashboard({ anio, periodoTxt, loading, igvModo, resumenes, concentracion, porEmpresa, lecturas, mesesSel, empresa, onMes, onEmpresa, onLimpiar }: Props) {
  const [pantalla, setPantalla] = useState(false);
  const [modo, setModo] = useState<"combinado" | "separado">("combinado");
  const [selCliente, setSelCliente] = useState("");
  const [selProveedor, setSelProveedor] = useState("");
  const [docs, setDocs] = useState<DocsAnio | null>(cacheDocs.get(anio)?.datos ?? null);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState("");

  // Periodos con movimiento (ventas o compras) según los resúmenes ya calculados.
  const periodosConDatos = resumenes[0]?.filas.filter((_, i) => resumenes.some((r) => r.filas[i].nVentas > 0 || r.filas[i].nCompras > 0)).map((f) => f.periodo) ?? [];
  const claveP = periodosConDatos.join(",");
  useEffect(() => {
    if (loading || periodosConDatos.length === 0) return;
    const hit = cacheDocs.get(anio);
    if (hit && Date.now() - hit.t < 5 * 60_000) { setDocs(hit.datos); return; }
    let vigente = true;
    setDocsLoading(true);
    setDocsError("");
    Promise.all([
      Promise.allSettled(periodosConDatos.map((p) => sunatSireService.obtenerDocumentosPeriodo(p))),
      Promise.allSettled(periodosConDatos.map((p) => sunatSireService.obtenerDocumentosCompras(p))),
    ])
      .then(([v, c]) => {
        if (!vigente) return;
        const ok = <T,>(r: PromiseSettledResult<T[]>[]) => r.flatMap((x) => (x.status === "fulfilled" ? x.value : []));
        const fallos = [...v, ...c].filter((x) => x.status === "rejected") as PromiseRejectedResult[];
        const datos = { ventas: ok(v), compras: ok(c) };
        if (fallos.length === 0) cacheDocs.set(anio, { t: Date.now(), datos });
        setDocs(datos);
        if (fallos.length) setDocsError(`Algunos periodos no se pudieron cargar: ${getHttpErrorMessage(fallos[0].reason, "error al consultar documentos")}`);
      })
      .finally(() => vigente && setDocsLoading(false));
    return () => { vigente = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anio, claveP, loading]);

  const monedasMostradas = resumenes.map((r) => r.mon);
  const filasDocs = useMemo<FilaDocAn[]>(() => {
    if (!docs) return [];
    const hayC = !!selCliente;
    const hayP = !!selProveedor;
    const nombreMes = (p?: string | null) => MESES_CORTO[Number((p ?? "").slice(4)) - 1] ?? "";
    const comunes = (d: { periodo?: string | null; empresa?: string | null; moneda?: string | null }) =>
      monedasMostradas.includes(d.moneda || "SIN MONEDA") && (mesesSel.length === 0 || mesesSel.includes(d.periodo ?? "")) && (!empresa || (d.empresa || "SIN CLASIFICAR") === empresa);
    const out: FilaDocAn[] = [];
    if (!hayP || hayC) {
      for (const v of docs.ventas) {
        if (!comunes(v)) continue;
        if (hayC && (v.razonSocialCliente || "(sin nombre)") !== selCliente) continue;
        out.push({
          clave: `V|${v.carSunat}`, libro: "VENTA", periodo: v.periodo ?? "", mes: nombreMes(v.periodo), empresa: v.empresa || "SIN CLASIFICAR", fechaEmision: v.fechaEmision, tipoCp: v.tipoCp,
          serieCp: v.serieCp, nroCp: v.nroCp, ruc: v.nroDocIdentidad ?? "", contraparte: v.razonSocialCliente || "(sin nombre)", moneda: v.moneda || "SIN MONEDA",
          importe: igvModo === "con" ? v.total : v.total - v.igv, importeOrigen: null, tipoCambio: v.tipoCambio, sinTc: false, carSunat: v.carSunat,
        });
      }
    }
    if (!hayC || hayP) {
      for (const c of docs.compras) {
        if (!comunes(c)) continue;
        if (hayP && (c.razonSocialProveedor || "(sin nombre)") !== selProveedor) continue;
        const pen = (c.moneda || "") === "PEN";
        const sinTc = !pen && c.totalSoles == null;
        const f = pen ? 1 : c.totalSoles != null && c.total !== 0 ? c.totalSoles / c.total : 0;
        const totalS = pen ? c.total : c.totalSoles ?? 0;
        out.push({
          clave: `C|${c.carSunat}`, libro: "COMPRA", periodo: c.periodo ?? "", mes: nombreMes(c.periodo), empresa: c.empresa || "SIN CLASIFICAR", fechaEmision: c.fechaEmision, tipoCp: c.tipoCp,
          serieCp: c.serieCp, nroCp: c.nroCp, ruc: c.nroDocProveedor ?? "", contraparte: c.razonSocialProveedor || "(sin nombre)", moneda: c.moneda || "SIN MONEDA",
          importe: igvModo === "con" ? totalS : totalS - c.igv * f, importeOrigen: pen ? null : igvModo === "con" ? c.total : c.total - c.igv, tipoCambio: c.tipoCambio, sinTc, carSunat: c.carSunat,
        });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, selCliente, selProveedor, mesesSel, empresa, claveMon(monedasMostradas), igvModo]);

  const totDocs = useMemo(() => ({
    ventas: filasDocs.filter((x) => x.libro === "VENTA").reduce((a, x) => a + x.importe, 0),
    compras: filasDocs.filter((x) => x.libro === "COMPRA").reduce((a, x) => a + x.importe, 0),
    nV: filasDocs.filter((x) => x.libro === "VENTA").length,
    nC: filasDocs.filter((x) => x.libro === "COMPRA").length,
  }), [filasDocs]);

  const columnasDocs = useMemo<GridColumn<FilaDocAn>[]>(
    () => [
      { dataField: "libro", caption: "Libro", width: 80 },
      { dataField: "mes", caption: "Mes", width: 70 },
      { dataField: "empresa", caption: "Empresa", width: 130 },
      { dataField: "fechaEmision", caption: "Emisión", dataType: "date", width: 100 },
      { dataField: "tipoCp", caption: "Tipo", width: 60 },
      { dataField: "serieCp", caption: "Serie", width: 80 },
      { dataField: "nroCp", caption: "Número", width: 100 },
      { dataField: "ruc", caption: "RUC", width: 110 },
      { dataField: "contraparte", caption: "Cliente / Proveedor", minWidth: 240 },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      { dataField: "importe", caption: igvModo === "con" ? "Total soles con IGV" : "Total soles sin IGV", dataType: "number", format: { type: "fixedPoint", precision: 2 }, width: 150, alignment: "right" },
      { dataField: "importeOrigen", caption: "Total en moneda origen (compras)", dataType: "number", format: { type: "fixedPoint", precision: 2 }, width: 180, alignment: "right" },
      { dataField: "tipoCambio", caption: "T.C.", dataType: "number", format: { type: "fixedPoint", precision: 3 }, width: 80, alignment: "right" },
      { dataField: "carSunat", caption: "CAR SUNAT", width: 230 },
    ],
    [igvModo],
  );

  const hayFiltrosDoc = selCliente !== "" || selProveedor !== "";
  const base = igvModo === "con" ? "con IGV" : "sin IGV";
  const activo = (periodo: string) => mesesSel.length === 0 || mesesSel.includes(periodo);
  const hayFiltros = mesesSel.length > 0 || !!empresa || selCliente !== "" || selProveedor !== "";

  if (loading) return <p style={styles.hint}>Cargando análisis…</p>;
  const varias = resumenes.length > 1;
  const combinado = varias && modo === "combinado";
  const comb = combinado ? combinar(resumenes, concentracion, porEmpresa, lecturas) : null;
  if (resumenes.length === 0) return <p style={styles.hint}>No hay datos de ventas ni compras para {anio}.</p>;

  const topCard = (titulo: string, color: string, mon: string, d: { total: number; cantidad: number; top: Top[] }, sel: string, onSel: (nombre: string) => void) => (
    <div style={styles.card}>
      <h3 style={styles.h3}>{titulo} · {d.cantidad.toLocaleString("es-PE")} en total <span style={styles.sub}>(clic para ver sus documentos)</span></h3>
      <ResponsiveContainer width="100%" height={Math.max(150, d.top.length * 38 + 30)}>
        <BarChart data={d.top} layout="vertical" margin={{ left: 0, right: 16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
          <XAxis type="number" tickFormatter={abrevia} />
          <YAxis type="category" dataKey="nombre" width={170} tick={{ fontSize: 10 }} />
          <Tooltip formatter={(v, _n, p) => [`${simbolo(mon)} ${money(Number(v))} (${pct((p.payload as Top).pct)})`, "Monto"]} />
          <Bar dataKey="valor" radius={[0, 3, 3, 0]} cursor="pointer" onClick={(e) => onSel(String((e as unknown as { completo?: string }).completo ?? ""))}>
            {d.top.map((t) => <Cell key={t.completo} fill={color} fillOpacity={!sel || sel === t.completo ? 1 : 0.3} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );

  const contenido = (
    <div style={pantalla ? styles.pantalla : undefined}>
      <div style={styles.barra}>
        <div>
          <h2 style={styles.titulo}>Dashboard de análisis {periodoTxt}</h2>
          <div style={styles.sub}>Ventas vs compras · {base} · importes en soles; cada moneda de origen por separado · clic en un mes o una empresa para filtrar</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {varias && (
            <>
              <button type="button" onClick={() => setModo("combinado")} style={modo === "combinado" ? styles.boton : styles.botonSec}>Todas las monedas</button>
              <button type="button" onClick={() => setModo("separado")} style={modo === "separado" ? styles.boton : styles.botonSec}>Por moneda de origen</button>
            </>
          )}
          {hayFiltros && <button type="button" onClick={() => { setSelCliente(""); setSelProveedor(""); onLimpiar(); }} style={styles.botonSec}>Quitar filtros</button>}
          <button type="button" onClick={() => setPantalla((p) => !p)} style={styles.boton}>{pantalla ? "Salir de pantalla completa" : "Pantalla completa"}</button>
        </div>
      </div>

      {(comb ? [comb.resumen] : resumenes).map((r) => {
        const s = simbolo(r.mon);
        const datosMes = r.filas.map((f) => ({ ...f, acum: 0 }));
        let acum = 0;
        for (const f of datosMes) { acum += f.margen; f.acum = acum; }
        const emp = (comb ? comb.emp : porEmpresa.find((p) => p.mon === r.mon))?.filas ?? [];
        const conc = comb ? comb.conc : concentracion.find((c) => c.mon === r.mon);
        const lect = (comb ? comb.lect : lecturas.find((l) => l.mon === r.mon))?.l ?? [];
        const tip = (v: unknown) => `${s} ${money(Number(v))}`;
        const varColor = (v: number | null, buenoSube: boolean) => (v === null ? "#64748b" : (v >= 0) === buenoSube ? "#2f7d32" : C_NEG);
        return (
          <section key={r.mon} style={{ marginBottom: 24 }}>
            {varias && <h3 style={{ ...styles.h3, fontSize: 17, color: C_VENTAS }}>{comb ? `Todas las monedas (${resumenes.map((x) => x.mon).join(" + ")}) · importes en soles` : `Moneda de origen ${r.mon} · importes en soles`}</h3>}
            <div style={styles.kpis}>
              <div style={{ ...styles.kpi, background: "#e6f1f6", borderColor: C_VENTAS }}>
                <div style={styles.kpiT}>Ventas</div>
                <div style={styles.kpiV}>{s} {money(r.tv)}</div>
                <div style={{ ...styles.kpiD, color: varColor(r.varV, true) }}>{r.varV === null ? "Sin año anterior" : `${r.varV >= 0 ? "▲" : "▼"} ${pct(Math.abs(r.varV))} vs año anterior`}</div>
              </div>
              <div style={{ ...styles.kpi, background: "#fdf1e0", borderColor: C_COMPRAS }}>
                <div style={styles.kpiT}>Compras</div>
                <div style={styles.kpiV}>{s} {money(r.tc)}</div>
                <div style={{ ...styles.kpiD, color: varColor(r.varC, false) }}>{r.varC === null ? "Sin año anterior" : `${r.varC >= 0 ? "▲" : "▼"} ${pct(Math.abs(r.varC))} vs año anterior`}</div>
              </div>
              <div style={{ ...styles.kpi, borderColor: r.margen >= 0 ? C_MARGEN : C_NEG }}>
                <div style={styles.kpiT}>Margen (ventas − compras)</div>
                <div style={{ ...styles.kpiV, color: r.margen >= 0 ? "#2f7d32" : C_NEG }}>{s} {money(r.margen)}</div>
                <div style={styles.kpiD}>{pct(r.margenPct)} {r.margen >= 0 ? "sobre compras" : "sobre ventas"}</div>
              </div>
              <div style={styles.kpi}>
                <div style={styles.kpiT}>Comprobantes</div>
                <div style={styles.kpiV}>{(r.nV + r.nC).toLocaleString("es-PE")}</div>
                <div style={styles.kpiD}>{r.nV.toLocaleString("es-PE")} ventas · {r.nC.toLocaleString("es-PE")} compras</div>
              </div>
              {igvModo !== "sin" && (
                <div style={styles.kpi}>
                  <div style={styles.kpiT}>{r.igvNeto >= 0 ? "IGV por pagar (estimado)" : "Crédito fiscal (estimado)"}</div>
                  <div style={styles.kpiV}>{s} {money(Math.abs(r.igvNeto))}</div>
                  <div style={styles.kpiD}>IGV ventas − IGV compras</div>
                </div>
              )}
            </div>

            <div style={styles.fila2}>
              <div style={styles.card}>
                <h3 style={styles.h3}>Ventas vs compras por mes</h3>
                <ResponsiveContainer width="100%" height={300}>
                  <ComposedChart data={datosMes} margin={{ top: 10, right: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                    <XAxis dataKey="mesCorto" />
                    <YAxis tickFormatter={abrevia} />
                    <Tooltip formatter={(v, n) => [tip(v), n]} />
                    <Legend />
                    <Bar dataKey="ventas" name="Ventas" cursor="pointer" radius={[3, 3, 0, 0]} onClick={(e) => onMes(String((e as unknown as { periodo?: string }).periodo ?? ""))}>
                      {datosMes.map((f) => <Cell key={f.periodo} fill={C_VENTAS} fillOpacity={activo(f.periodo) ? 1 : 0.3} />)}
                    </Bar>
                    <Bar dataKey="compras" name="Compras" cursor="pointer" radius={[3, 3, 0, 0]} onClick={(e) => onMes(String((e as unknown as { periodo?: string }).periodo ?? ""))}>
                      {datosMes.map((f) => <Cell key={f.periodo} fill={C_COMPRAS} fillOpacity={activo(f.periodo) ? 1 : 0.3} />)}
                    </Bar>
                    <Line type="monotone" dataKey="margen" name="Margen" stroke={C_MARGEN} strokeWidth={2} dot={{ r: 3 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              <div style={styles.card}>
                <h3 style={styles.h3}>Margen mensual y acumulado</h3>
                <ResponsiveContainer width="100%" height={300}>
                  <ComposedChart data={datosMes} margin={{ top: 10, right: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                    <XAxis dataKey="mesCorto" />
                    <YAxis tickFormatter={abrevia} />
                    <Tooltip formatter={(v, n) => [tip(v), n]} />
                    <Legend />
                    <ReferenceLine y={0} stroke="#64748b" />
                    <Bar dataKey="margen" name="Margen del mes" cursor="pointer" onClick={(e) => onMes(String((e as unknown as { periodo?: string }).periodo ?? ""))}>
                      {datosMes.map((f) => <Cell key={f.periodo} fill={f.margen >= 0 ? C_MARGEN : C_NEG} fillOpacity={activo(f.periodo) ? 1 : 0.3} />)}
                    </Bar>
                    <Line type="monotone" dataKey="acum" name="Margen acumulado" stroke="#1f3b57" strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            {emp.length > 0 && (
              <div style={{ ...styles.card, marginBottom: 16 }}>
                <h3 style={styles.h3}>Comparativo por empresa <span style={styles.sub}>(clic para ver sus documentos)</span></h3>
                <ResponsiveContainer width="100%" height={Math.max(180, emp.length * 56 + 50)}>
                  <BarChart data={emp} layout="vertical" margin={{ left: 0, right: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                    <XAxis type="number" tickFormatter={abrevia} />
                    <YAxis type="category" dataKey="empresa" width={150} tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v, n) => [tip(v), n]} />
                    <Legend />
                    <Bar dataKey="ventas" name="Ventas" cursor="pointer" onClick={(e) => onEmpresa(String((e as unknown as { empresa?: string }).empresa ?? ""))}>
                      {emp.map((f) => <Cell key={f.empresa} fill={C_VENTAS} fillOpacity={!empresa || empresa === f.empresa ? 1 : 0.3} />)}
                    </Bar>
                    <Bar dataKey="compras" name="Compras" cursor="pointer" onClick={(e) => onEmpresa(String((e as unknown as { empresa?: string }).empresa ?? ""))}>
                      {emp.map((f) => <Cell key={f.empresa} fill={C_COMPRAS} fillOpacity={!empresa || empresa === f.empresa ? 1 : 0.3} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {conc && (
              <div style={styles.fila2}>
                {topCard("Top 5 clientes", C_VENTAS, r.mon, conc.clientes, selCliente, (n) => setSelCliente((p) => (p === n ? "" : n)))}
                {topCard("Top 5 proveedores", C_COMPRAS, r.mon, conc.proveedores, selProveedor, (n) => setSelProveedor((p) => (p === n ? "" : n)))}
              </div>
            )}

            {lect.length > 0 && (
              <div style={styles.card}>
                <h3 style={styles.h3}>Lecturas para decidir</h3>
                <ul style={styles.lista}>
                  {lect.map((x, i) => (
                    <li key={i} style={{ color: x.nivel === "warn" ? "#b42318" : x.nivel === "ok" ? "#2f7d32" : "#40566d" }}>
                      {x.nivel === "warn" ? "⚠ " : x.nivel === "ok" ? "✔ " : "• "}{x.texto}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        );
      })}

      <div style={styles.card}>
        <h3 style={styles.h3}>Detalle de documentos ({filasDocs.length.toLocaleString("es-PE")})</h3>
        <div style={styles.activos}>
          Filtros del detalle:
          <span style={styles.chipActivo}>{mesesSel.length ? mesesSel.map((m) => MESES_CORTO[Number(m.slice(4)) - 1]).join(", ") : "Todo el año"}</span>
          <span style={styles.chipActivo}>{empresa || "Todas las empresas"}</span>
          {selCliente && <button type="button" style={styles.chipActivo} onClick={() => setSelCliente("")}>Cliente: {selCliente} ✕</button>}
          {selProveedor && <button type="button" style={styles.chipActivo} onClick={() => setSelProveedor("")}>Proveedor: {selProveedor} ✕</button>}
          {!hayFiltrosDoc && <span style={styles.hint}>Haga clic en un cliente, proveedor, empresa o mes para ver solo sus documentos.</span>}
        </div>
        <div style={styles.activos}>
          <span>Ventas: <strong>S/ {money(totDocs.ventas)}</strong> ({totDocs.nV.toLocaleString("es-PE")} doc.)</span>
          <span>Compras: <strong>S/ {money(totDocs.compras)}</strong> ({totDocs.nC.toLocaleString("es-PE")} doc.)</span>
          {filasDocs.some((x) => x.sinTc) && <span style={{ color: "#b42318" }}>⚠ Hay compras en moneda extranjera sin tipo de cambio (importe en soles = 0).</span>}
        </div>
        {docsError && <p role="alert" style={styles.error}>{docsError}</p>}
        <DataGridPro<FilaDocAn>
          dataSource={filasDocs}
          columns={columnasDocs}
          keyExpr="clave"
          height={pantalla ? 420 : 460}
          loading={docsLoading}
          exportFileName={`analisis_documentos_${anio}`}
          noDataText={docsLoading ? "Cargando documentos…" : "Sin documentos con los filtros elegidos."}
        />
      </div>
    </div>
  );

  return contenido;
}

const styles = {
  pantalla: { position: "fixed" as const, top: 64, left: 0, right: 0, bottom: 44, zIndex: 1000, background: "#f4f6fa", overflow: "auto", padding: 24 }, // deja libres la cabecera y la barra de usuario de la app
  barra: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" as const, marginBottom: 12 },
  titulo: { margin: 0, color: "#1f3b57", fontSize: 22 },
  sub: { color: "#64748b", fontSize: 13, marginTop: 2 },
  boton: { background: "#1f6f8b", color: "#fff", border: 0, borderRadius: 6, padding: "8px 14px", cursor: "pointer" },
  botonSec: { background: "#eef2f7", color: "#40566d", border: "1px solid #d8dee8", borderRadius: 6, padding: "8px 14px", cursor: "pointer" },
  kpis: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12, marginBottom: 16 },
  kpi: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 14 },
  kpiT: { color: "#64748b", fontSize: 12 },
  kpiV: { color: "#1f3b57", fontSize: 24, fontWeight: 700, margin: "4px 0" },
  kpiD: { color: "#40566d", fontSize: 12 },
  fila2: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 16, marginBottom: 16 },
  card: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 14 },
  h3: { margin: "0 0 8px", color: "#1f3b57", fontSize: 15 },
  lista: { margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 14 },
  activos: { display: "flex", gap: 12, flexWrap: "wrap" as const, alignItems: "center", marginBottom: 10, color: "#40566d", fontSize: 13 },
  chipActivo: { background: "#1f6f8b", color: "#fff", border: "1px solid #1f6f8b", borderRadius: 14, padding: "3px 10px", fontSize: 12 },
  error: { padding: 12, background: "#fdecea", border: "1px solid #f5b5ae", borderRadius: 6, color: "#b42318" },
  hint: { color: "#64748b", fontSize: 13 },
};
