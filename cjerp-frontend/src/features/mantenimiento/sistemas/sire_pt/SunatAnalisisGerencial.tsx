import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import DataGridPro from "../../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../../components/datagrid/types";
import { sunatSireService, type CxpResumen, type SunatVentasResumen } from "../../../../api/sunatSirePtService";
import { getHttpErrorMessage } from "../../../../utils/httpError";
import SunatAnalisisDashboard from "./SunatAnalisisDashboard";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];
const MESES_CORTO = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Set", "Oct", "Nov", "Dic"];
// Todo el análisis está en SOLES: el RVIE (ventas) ya entrega los importes en soles aunque el comprobante sea en USD/EUR, y las compras se
// convierten aquí con su equivalente en soles (TC de cada registro). La «moneda» solo indica el origen del comprobante.
const simbolo = (_m: string) => "S/";
type ConSoles = { moneda: string; total: number; igv: number; totalSoles?: number | null };
/** Compras a soles: PEN tal cual; otra moneda = total × (TotalSoles / Total) (el mismo factor al IGV). Sin tipo de cambio no se puede convertir: queda en 0 y se cuenta. */
const aSoles = <T extends ConSoles>(x: T, falta: { n: number }): T => {
  if ((x.moneda || "SIN MONEDA") === "PEN") return x;
  if (x.totalSoles != null && x.total !== 0) {
    const f = x.totalSoles / x.total;
    return { ...x, total: x.totalSoles, igv: x.igv * f };
  }
  if (x.total !== 0) falta.n += 1;
  return { ...x, total: 0, igv: 0 };
};
const money = (n: number) => n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n: number) => `${n.toLocaleString("es-PE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const abrevia = (v: number) => (Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v)}`);

const TODAS = "TODOS";
const C_VENTAS = "#1f6f8b";
const C_COMPRAS = "#e08a1e";
const C_MARGEN = "#5b8c3a";
const C_NEG = "#c0392b";
const UMBRAL_CONCENTRACION = 30; // % del total de un solo cliente/proveedor a partir del cual se avisa

type IgvModo = "ambos" | "con" | "sin";
type Agg = { total: number; igv: number; n: number };
export type Fila = {
  clave: string; moneda: string; periodo: string; mes: string; mesCorto: string;
  ventasCon: number; ventasSin: number; comprasCon: number; comprasSin: number;
  ventas: number; compras: number; margen: number; margenPct: number;
  igvVentas: number; igvCompras: number; igvNeto: number; nVentas: number; nCompras: number;
};
export type FilaEmpresa = {
  clave: string; empresa: string; moneda: string; ventas: number; compras: number; margen: number; margenPct: number;
  ventasCon: number; comprasCon: number; nVentas: number; nCompras: number; igvNeto: number;
};
export type Lectura = { nivel: "ok" | "warn" | "info"; texto: string };

const normaliza = (m?: string | null) => m || "SIN MONEDA";
const nombreEmp = (e?: string | null) => e || "SIN CLASIFICAR";
/** Margen %: con margen positivo se mide sobre las compras (ventas sobre compras − 100%); con margen negativo, sobre las ventas (compras sobre ventas). */
const calcMargenPct = (v: number, c: number) => (v >= c ? (c !== 0 ? ((v - c) / c) * 100 : 0) : v !== 0 ? ((v - c) / v) * 100 : 0);
const agg = (xs: Array<{ total: number; igv: number; comprobantes: number }>): Agg =>
  xs.reduce((a, x) => ({ total: a.total + x.total, igv: a.igv + x.igv, n: a.n + x.comprobantes }), { total: 0, igv: 0, n: 0 });

const montoCol = (dataField: string, caption: string, width = 130) => ({
  dataField, caption, dataType: "number" as const, format: { type: "fixedPoint" as const, precision: 2 }, width, alignment: "right" as const,
});

type Datos = { v: SunatVentasResumen | null; c: CxpResumen | null; vPrev: SunatVentasResumen | null; cPrev: CxpResumen | null };

/**
 * Análisis gerencial: cruza ventas (RVIE) y compras (RCE) cargadas del año. Todo se calcula por moneda (nunca se convierte ni se suman monedas).
 * Margen = ventas − compras de la propuesta SUNAT (indicador de gestión, no margen contable). En «Con y sin IGV» los gráficos y el margen usan valores sin IGV.
 */
export default function SunatAnalisisGerencial() {
  const anioActual = new Date().getFullYear();
  const [anio, setAnio] = useState(anioActual);
  const [datos, setDatos] = useState<Datos>({ v: null, c: null, vPrev: null, cPrev: null });
  const [monedaSel, setMonedaSel] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [declaracion, setDeclaracion] = useState<"todas" | "declaradas" | "pendientes">("todas"); // compras: ambas por defecto
  const [igvModo, setIgvModo] = useState<IgvModo>("sin");
  const [mesesSel, setMesesSel] = useState<string[]>([]);
  const [sinTc, setSinTc] = useState(0); // grupos de compras en moneda extranjera sin tipo de cambio (no convertibles)
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  type Vista = "resumen" | "empresas" | "mensual" | "concentracion" | "igv" | "dashboard";
  const [vista, setVista] = useState<Vista>("resumen");

  const cargar = useCallback(async (year: number, decl: "todas" | "declaradas" | "pendientes") => {
    setLoading(true);
    setError("");
    const [v, c, vp, cp] = await Promise.allSettled([
      sunatSireService.obtenerResumenVentas(year),
      sunatSireService.obtenerResumenCompras(year, decl),
      sunatSireService.obtenerResumenVentas(year - 1),
      sunatSireService.obtenerResumenCompras(year - 1, decl),
    ]);
    const ok = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
    const falta = { n: 0 };
    const compraSoles = (r: CxpResumen | null): CxpResumen | null =>
      r ? { ...r, meses: r.meses.map((m) => aSoles(m, falta)), proveedores: r.proveedores.map((m) => aSoles(m, falta)) } : null;
    const nuevo: Datos = { v: ok(v), c: compraSoles(ok(c)), vPrev: ok(vp), cPrev: compraSoles(ok(cp)) };
    setSinTc(falta.n);
    setDatos(nuevo);
    const fallos: string[] = [];
    if (v.status === "rejected") fallos.push(`Ventas: ${getHttpErrorMessage(v.reason, "no se pudo cargar")}`);
    if (c.status === "rejected") fallos.push(`Compras: ${getHttpErrorMessage(c.reason, "no se pudo cargar")}`);
    if (fallos.length) setError(fallos.join(" | "));
    setMonedaSel((actual) => actual || TODAS);
    setLoading(false);
  }, []);

  useEffect(() => {
    void cargar(anio, declaracion);
  }, [anio, declaracion, cargar]);

  const base: "con" | "sin" = igvModo === "con" ? "con" : "sin"; // base de gráficos, margen y rankings
  const valor = (a: { total: number; igv: number }) => (base === "con" ? a.total : a.total - a.igv);
  const textoMeses = mesesSel.length > 3 ? `${mesesSel.length} meses` : [...mesesSel].sort().map((p) => MESES[Number(p.slice(4)) - 1]).join(", ");
  const periodoTxt = mesesSel.length ? `${textoMeses} ${anio}` : String(anio);
  const enSel = (periodo: string) => mesesSel.length === 0 || mesesSel.includes(periodo);

  // Monedas con datos para la empresa elegida (una empresa solo en soles no ofrece ni muestra USD/CAD).
  const monedas = useMemo(() => {
    const l = Array.from(
      new Set([...(datos.v?.meses ?? []), ...(datos.c?.meses ?? [])].filter((m) => !empresa || nombreEmp(m.empresa) === empresa).map((m) => normaliza(m.moneda))),
    );
    return l.sort((a, b) => (a === "PEN" ? -1 : b === "PEN" ? 1 : a.localeCompare(b)));
  }, [datos, empresa]);
  // Moneda efectiva: si la elegida ya no existe para la empresa, se pasa a TODOS (varias) o a la única disponible.
  const moneda = monedas.includes(monedaSel) || (monedaSel === TODAS && monedas.length > 1) ? monedaSel : monedas.length > 1 ? TODAS : monedas[0] ?? "";
  const todas = moneda === TODAS;
  const monedasSel = useMemo(() => (todas ? monedas : moneda ? [moneda] : []), [todas, monedas, moneda]);
  const empresas = useMemo(
    () => Array.from(new Set([...(datos.v?.meses ?? []), ...(datos.c?.meses ?? [])].map((m) => nombreEmp(m.empresa)))).sort(),
    [datos],
  );
  const okEmp = (e?: string | null) => !empresa || nombreEmp(e) === empresa;

  // 12 filas por moneda (ventas y compras con y sin IGV), ya filtradas por empresa.
  const filasPorMoneda = useMemo(() => {
    const anioBase = datos.v?.anio ?? datos.c?.anio ?? anio;
    return monedasSel.map((mon) => {
      const filas: Fila[] = MESES.map((nombre, i) => {
        const periodo = `${anioBase}${String(i + 1).padStart(2, "0")}`;
        const v = agg((datos.v?.meses ?? []).filter((m) => m.periodo === periodo && normaliza(m.moneda) === mon && okEmp(m.empresa)));
        const c = agg((datos.c?.meses ?? []).filter((m) => m.periodo === periodo && normaliza(m.moneda) === mon && okEmp(m.empresa)));
        const ventas = valor(v);
        const compras = valor(c);
        const margen = ventas - compras;
        return {
          clave: `${periodo}|${mon}`, moneda: mon, periodo, mes: nombre, mesCorto: MESES_CORTO[i],
          ventasCon: v.total, ventasSin: v.total - v.igv, comprasCon: c.total, comprasSin: c.total - c.igv,
          ventas, compras, margen, margenPct: calcMargenPct(ventas, compras),
          igvVentas: v.igv, igvCompras: c.igv, igvNeto: v.igv - c.igv, nVentas: v.n, nCompras: c.n,
        };
      });
      return { mon, filas };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, monedasSel, empresa, base, anio]);

  // Resumen por moneda para los meses elegidos, con comparación contra el mismo periodo del año anterior.
  const resumenes = useMemo(
    () =>
      filasPorMoneda.map(({ mon, filas }) => {
        const sel = filas.filter((f) => enSel(f.periodo));
        const tv = sel.reduce((s, f) => s + f.ventas, 0);
        const tc = sel.reduce((s, f) => s + f.compras, 0);
        const tvCon = sel.reduce((s, f) => s + f.ventasCon, 0);
        const tcCon = sel.reduce((s, f) => s + f.comprasCon, 0);
        const tvSin = sel.reduce((s, f) => s + f.ventasSin, 0);
        const tcSin = sel.reduce((s, f) => s + f.comprasSin, 0);
        const margen = tv - tc;
        const igvV = sel.reduce((s, f) => s + f.igvVentas, 0);
        const igvC = sel.reduce((s, f) => s + f.igvCompras, 0);
        const nV = sel.reduce((s, f) => s + f.nVentas, 0);
        const nC = sel.reduce((s, f) => s + f.nCompras, 0);
        const periodosPrev = (mesesSel.length ? mesesSel : filas.map((f) => f.periodo)).map((p) => String(Number(p) - 100));
        const prevV = agg((datos.vPrev?.meses ?? []).filter((m) => periodosPrev.includes(m.periodo) && normaliza(m.moneda) === mon && okEmp(m.empresa)));
        const prevC = agg((datos.cPrev?.meses ?? []).filter((m) => periodosPrev.includes(m.periodo) && normaliza(m.moneda) === mon && okEmp(m.empresa)));
        const pv = valor(prevV);
        const pc = valor(prevC);
        return {
          mon, filas, sel, tv, tc, tvCon, tcCon, tvSin, tcSin, margen, margenPct: calcMargenPct(tv, tc),
          igvV, igvC, igvNeto: igvV - igvC, nV, nC,
          prevV: pv, prevC: pc, varV: pv !== 0 ? ((tv - pv) / pv) * 100 : null, varC: pc !== 0 ? ((tc - pc) / pc) * 100 : null,
          ventasSobreCompras: tc !== 0 ? (tv / tc) * 100 : 0, comprasSobreVentas: tv !== 0 ? (tc / tv) * 100 : 0,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filasPorMoneda, mesesSel, datos, empresa, base],
  );

  // Comparativo por empresa (solo sin filtro de empresa): ventas, compras y margen de cada empresa en los meses elegidos, por moneda.
  const porEmpresa = useMemo(
    () =>
      monedasSel.map((mon) => {
        const filas: FilaEmpresa[] = empresas
          .map((e) => {
            const sel = (m: { moneda?: string | null; empresa?: string | null; periodo: string }) => normaliza(m.moneda) === mon && nombreEmp(m.empresa) === e && enSel(m.periodo);
            const v = agg((datos.v?.meses ?? []).filter(sel));
            const c = agg((datos.c?.meses ?? []).filter(sel));
            const ventas = valor(v);
            const compras = valor(c);
            const margen = ventas - compras;
            return {
              clave: `${e}|${mon}`, empresa: e, moneda: mon, ventas, compras, margen, margenPct: calcMargenPct(ventas, compras),
              ventasCon: v.total, comprasCon: c.total, nVentas: v.n, nCompras: c.n, igvNeto: v.igv - c.igv,
            };
          })
          .filter((f) => f.nVentas > 0 || f.nCompras > 0);
        return { mon, filas };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [datos, monedasSel, empresas, mesesSel, base],
  );
  const columnasEmpresa = useMemo<GridColumn<FilaEmpresa>[]>(
    () => [
      { dataField: "empresa", caption: "Empresa", minWidth: 200 },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      ...(igvModo === "ambos"
        ? [montoCol("ventasCon", "Ventas con IGV"), montoCol("ventas", "Ventas sin IGV"), montoCol("comprasCon", "Compras con IGV"), montoCol("compras", "Compras sin IGV")]
        : [montoCol("ventas", "Ventas"), montoCol("compras", "Compras")]),
      montoCol("margen", igvModo === "ambos" ? "Margen (sin IGV)" : "Margen", 140),
      { dataField: "margenPct", caption: "Margen %", dataType: "number", format: { type: "fixedPoint", precision: 1 }, width: 100, alignment: "right" },
      { dataField: "nVentas", caption: "Comp. ventas", dataType: "number", width: 110, alignment: "right" },
      { dataField: "nCompras", caption: "Comp. compras", dataType: "number", width: 120, alignment: "right" },
      ...(igvModo !== "sin" ? [montoCol("igvNeto", "IGV neto")] : []),
    ],
    [igvModo],
  );

  // Concentración: top 5 de clientes (ventas) y proveedores (compras) por moneda sobre los meses elegidos.
  const concentracion = useMemo(
    () =>
      monedasSel.map((mon) => {
        const rank = (items: Array<{ nombre: string; ruc: string; valor: number }>) => {
          const m = new Map<string, { nombre: string; valor: number }>();
          for (const it of items) {
            const p = m.get(it.ruc);
            m.set(it.ruc, { nombre: p?.nombre || it.nombre, valor: (p?.valor ?? 0) + it.valor });
          }
          const lista = Array.from(m.values()).sort((a, b) => b.valor - a.valor);
          const total = lista.reduce((s, x) => s + x.valor, 0);
          return {
            total,
            cantidad: lista.length,
            top: lista.slice(0, 5).map((x) => ({ nombre: x.nombre.length > 26 ? `${x.nombre.slice(0, 25)}…` : x.nombre, completo: x.nombre, valor: x.valor, pct: total !== 0 ? (x.valor / total) * 100 : 0 })),
          };
        };
        const clientes = rank(
          (datos.v?.clientes ?? [])
            .filter((c) => normaliza(c.moneda) === mon && okEmp(c.empresa) && enSel(c.periodo))
            .map((c) => ({ ruc: c.nroDocIdentidad, nombre: c.razonSocialCliente || "(sin nombre)", valor: valor(c) })),
        );
        const proveedores = rank(
          (datos.c?.proveedores ?? [])
            .filter((p) => normaliza(p.moneda) === mon && okEmp(p.empresa) && enSel(p.periodo))
            .map((p) => ({ ruc: p.nroDocProveedor, nombre: p.razonSocialProveedor || "(sin nombre)", valor: valor(p) })),
        );
        return { mon, clientes, proveedores };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [datos, monedasSel, empresa, mesesSel, base],
  );

  // Lecturas automáticas para decidir (por moneda).
  const lecturas = useMemo(
    () =>
      resumenes.map((r) => {
        const l: Lectura[] = [];
        const s = simbolo(r.mon);
        if (r.tv === 0 && r.tc === 0) {
          l.push({ nivel: "info", texto: "Sin movimientos en el periodo elegido." });
          return { mon: r.mon, l };
        }
        l.push(
          r.margen >= 0
            ? { nivel: "ok", texto: `Las ventas superan a las compras en ${s} ${money(r.margen)} (${pct(r.margenPct)} sobre las compras: ventas sobre compras ${pct(r.ventasSobreCompras)}).` }
            : { nivel: "warn", texto: `Las compras superan a las ventas en ${s} ${money(-r.margen)}: margen negativo (${pct(r.margenPct)} sobre las ventas; compras sobre ventas ${pct(r.comprasSobreVentas)}).` },
        );
        const conDatos = r.sel.filter((f) => f.ventas !== 0 || f.compras !== 0);
        const negativos = conDatos.filter((f) => f.margen < 0);
        if (negativos.length) l.push({ nivel: "warn", texto: `Meses con compras mayores a las ventas: ${negativos.map((f) => f.mesCorto).join(", ")}.` });
        const conCompras = conDatos.filter((f) => f.ventas !== 0 && f.compras !== 0);
        if (conCompras.length > 1) {
          const mejor = conCompras.reduce((x, y) => (y.margenPct > x.margenPct ? y : x));
          const peor = conCompras.reduce((x, y) => (y.margenPct < x.margenPct ? y : x));
          l.push({ nivel: "info", texto: `Mejor mes por margen: ${mejor.mes} (${pct(mejor.margenPct)}). Menor: ${peor.mes} (${pct(peor.margenPct)}).` });
        }
        const sinCompras = r.sel.filter((f) => f.nVentas > 0 && f.nCompras === 0);
        if (sinCompras.length) l.push({ nivel: "warn", texto: `Hay ventas pero no compras cargadas en: ${sinCompras.map((f) => f.mesCorto).join(", ")}. Revise si falta cargar el RCE de esos meses.` });
        const sinVentas = r.sel.filter((f) => f.nCompras > 0 && f.nVentas === 0);
        if (sinVentas.length) l.push({ nivel: "warn", texto: `Hay compras pero no ventas cargadas en: ${sinVentas.map((f) => f.mesCorto).join(", ")}. Revise si falta cargar el RVIE de esos meses.` });
        if (r.varV !== null) l.push({ nivel: r.varV >= 0 ? "ok" : "warn", texto: `Ventas ${r.varV >= 0 ? "suben" : "bajan"} ${pct(Math.abs(r.varV))} frente al mismo periodo del año anterior.` });
        if (r.varC !== null) l.push({ nivel: "info", texto: `Compras ${r.varC >= 0 ? "suben" : "bajan"} ${pct(Math.abs(r.varC))} frente al mismo periodo del año anterior.` });
        const conc = concentracion.find((c) => c.mon === r.mon);
        const cli = conc?.clientes.top[0];
        if (cli) l.push({ nivel: cli.pct >= UMBRAL_CONCENTRACION ? "warn" : "info", texto: `Cliente principal: ${cli.completo} (${pct(cli.pct)} de las ventas)${cli.pct >= UMBRAL_CONCENTRACION ? " · concentración alta" : ""}.` });
        const prv = conc?.proveedores.top[0];
        if (prv) l.push({ nivel: prv.pct >= UMBRAL_CONCENTRACION ? "warn" : "info", texto: `Proveedor principal: ${prv.completo} (${pct(prv.pct)} de las compras)${prv.pct >= UMBRAL_CONCENTRACION ? " · dependencia alta" : ""}.` });
        if (igvModo !== "sin") l.push({ nivel: "info", texto: r.igvNeto >= 0 ? `IGV estimado por pagar: ${s} ${money(r.igvNeto)} (IGV de ventas menos IGV de compras).` : `Crédito fiscal a favor estimado: ${s} ${money(-r.igvNeto)} (IGV de compras mayor al de ventas).` });
        return { mon: r.mon, l };
      }),
    [resumenes, concentracion, igvModo],
  );

  const sinDatos = !loading && (datos.v?.meses.length ?? 0) === 0 && (datos.c?.meses.length ?? 0) === 0;
  const anios = Array.from({ length: 6 }, (_, i) => anioActual - i);
  const igvVisible = igvModo !== "sin";
  const vistaActiva: Vista = (vista === "igv" && !igvVisible) || (vista === "empresas" && !!empresa) ? "resumen" : vista;
  const fmtTip = (v: unknown) => money(Number(v));

  const filasTabla = useMemo(() => resumenes.flatMap((r) => r.sel), [resumenes]);
  const columnasMensual = useMemo<GridColumn<Fila>[]>(
    () => [
      { dataField: "mes", caption: "Periodo", width: 110, allowSorting: false },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      ...(igvModo === "ambos"
        ? [montoCol("ventasCon", "Ventas con IGV"), montoCol("ventasSin", "Ventas sin IGV"), montoCol("comprasCon", "Compras con IGV"), montoCol("comprasSin", "Compras sin IGV")]
        : [montoCol("ventas", "Ventas"), montoCol("compras", "Compras")]),
      montoCol("margen", igvModo === "ambos" ? "Margen (sin IGV)" : "Margen", 140),
      { dataField: "margenPct", caption: "Margen %", dataType: "number", format: { type: "fixedPoint", precision: 1 }, width: 100, alignment: "right" },
      { dataField: "nVentas", caption: "Comp. ventas", dataType: "number", width: 110, alignment: "right" },
      { dataField: "nCompras", caption: "Comp. compras", dataType: "number", width: 120, alignment: "right" },
      ...(igvVisible ? [montoCol("igvVentas", "IGV ventas"), montoCol("igvCompras", "IGV compras"), montoCol("igvNeto", "IGV neto")] : []),
    ],
    [igvModo, igvVisible],
  );

  return (
    <>
      <section style={styles.section}>
        <div style={styles.filtros}>
          <label style={styles.label}>
            Año
            <select value={anio} onChange={(e) => { setMesesSel([]); setAnio(Number(e.target.value)); }}>
              {anios.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label style={styles.label}>
            Empresa
            <select value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
              <option value="">(Todas)</option>
              {empresas.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </label>
          <label style={styles.label}>
            Moneda de origen
            <select value={moneda} onChange={(e) => setMonedaSel(e.target.value)} disabled={monedas.length === 0}>
              {monedas.length > 1 && <option value={TODAS}>TODOS</option>}
              {monedas.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <label style={styles.label}>
            Compras
            <select value={declaracion} onChange={(e) => setDeclaracion(e.target.value as "todas" | "declaradas" | "pendientes")}>
              <option value="todas">Declaradas y no declaradas</option>
              <option value="declaradas">Solo declaradas</option>
              <option value="pendientes">Solo no declaradas</option>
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
            Meses
            <details style={{ position: "relative" }}>
              <summary style={{ cursor: "pointer", border: "1px solid #8b9ab0", borderRadius: 4, padding: "3px 8px", minWidth: 150, background: "#fff", listStyle: "none" }}>
                {mesesSel.length === 0 ? "Todo el año" : textoMeses}
              </summary>
              <div style={{ position: "absolute", zIndex: 20, background: "#fff", border: "1px solid #d8dee8", borderRadius: 6, padding: 8, marginTop: 2, boxShadow: "0 4px 12px rgba(0,0,0,.12)", minWidth: 170 }}>
                <button type="button" onClick={() => setMesesSel([])} style={{ ...styles.linkButtonMini, marginBottom: 4 }}>Todo el año</button>
                {MESES.map((nombre, i) => {
                  const per = `${datos.v?.anio ?? datos.c?.anio ?? anio}${String(i + 1).padStart(2, "0")}`;
                  return (
                    <label key={per} style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 0", color: "#40566d" }}>
                      <input type="checkbox" checked={mesesSel.includes(per)} onChange={(e) => setMesesSel((prev) => (e.target.checked ? [...prev, per] : prev.filter((x) => x !== per)))} />
                      {nombre}
                    </label>
                  );
                })}
              </div>
            </details>
          </label>
          <button type="button" onClick={() => void cargar(anio, declaracion)} disabled={loading} style={styles.button}>
            {loading ? "Cargando…" : "Buscar"}
          </button>
        </div>
        <p style={styles.hint}>
          Cruce de ventas (RVIE) y compras (RCE) cargadas de la propuesta SUNAT. Todos los importes están en soles: las ventas del RVIE ya vienen en soles aunque el comprobante sea en USD/EUR y las compras en moneda extranjera se convierten con el tipo de cambio de cada registro. El filtro «Moneda» indica la moneda de origen del comprobante.
          Margen = ventas − compras. Margen %: si el margen es positivo se mide sobre las compras (ventas sobre compras − 100%); si es negativo, sobre las ventas (100% − compras sobre ventas). Es un indicador de gestión, no margen contable, porque las compras incluyen todo lo facturado a la empresa.
          {igvModo === "ambos" ? " En «Con y sin IGV» los gráficos, el margen y los rankings usan valores sin IGV; las tablas y KPIs muestran ambos." : ""}
          {datos.v?.ultimaCarga ? ` Última carga de ventas: ${new Date(datos.v.ultimaCarga).toLocaleString("es-PE")}.` : ""}
          {sinTc > 0 ? ` ⚠ ${sinTc} grupo(s) de compras en moneda extranjera no tienen tipo de cambio: no se pudieron convertir y no se incluyen.` : ""}
          {datos.c?.ultimaCarga ? ` Última carga de compras: ${new Date(datos.c.ultimaCarga).toLocaleString("es-PE")}.` : ""}
        </p>
      </section>

      {error && <p role="alert" style={styles.error}>{error}</p>}
      {sinDatos && !error && <p role="status" style={styles.message}>No hay ventas ni compras cargadas para {anio}.</p>}

      {!sinDatos && resumenes.length > 0 && (
        <>
          {resumenes.map((r) => {
            const s = simbolo(r.mon);
            const basTxt = igvModo === "ambos" ? " · sin IGV" : igvModo === "con" ? " · con IGV" : "";
            return (
              <div key={r.mon} style={{ marginBottom: 8 }}>
                {todas && <h3 style={{ ...styles.subheading, margin: "0 0 8px" }}>Moneda {r.mon}</h3>}
                <div style={styles.kpis}>
                  <div style={{ ...styles.kpi, ...styles.kpiVentas }}>
                    <div style={styles.kpiTitulo}>Ventas {periodoTxt} · {r.mon}{basTxt}</div>
                    <div style={styles.kpiValor}>{s} {money(r.tv)}</div>
                    <div style={styles.kpiDetalle}>
                      {igvModo === "ambos" ? `Con IGV ${s} ${money(r.tvCon)} · ` : ""}{r.nV.toLocaleString("es-PE")} comprobantes
                      {r.varV !== null && <span style={{ color: r.varV >= 0 ? C_MARGEN : C_NEG }}> · {r.varV >= 0 ? "▲" : "▼"} {pct(Math.abs(r.varV))} vs {anio - 1}</span>}
                    </div>
                  </div>
                  <div style={{ ...styles.kpi, ...styles.kpiCompras }}>
                    <div style={styles.kpiTitulo}>Compras {periodoTxt} · {r.mon}{basTxt}</div>
                    <div style={styles.kpiValor}>{s} {money(r.tc)}</div>
                    <div style={styles.kpiDetalle}>
                      {igvModo === "ambos" ? `Con IGV ${s} ${money(r.tcCon)} · ` : ""}{r.nC.toLocaleString("es-PE")} comprobantes
                      {r.varC !== null && <span> · {r.varC >= 0 ? "▲" : "▼"} {pct(Math.abs(r.varC))} vs {anio - 1}</span>}
                    </div>
                  </div>
                  <div style={{ ...styles.kpi, ...(r.margen >= 0 ? styles.kpiPositivo : styles.kpiNegativo) }}>
                    <div style={styles.kpiTitulo}>Margen (ventas − compras) · {r.mon}</div>
                    <div style={{ ...styles.kpiValor, color: r.margen >= 0 ? C_MARGEN : C_NEG }}>{s} {money(r.margen)}</div>
                    <div style={styles.kpiDetalle}>{r.margen < 0 ? "Negativo: compras mayores a ventas" : "Ventas menos compras"}</div>
                  </div>
                  <div style={{ ...styles.kpi, ...(r.margen >= 0 ? styles.kpiPositivo : styles.kpiNegativo) }}>
                    <div style={styles.kpiTitulo}>Margen % · {r.mon}</div>
                    <div style={{ ...styles.kpiValor, color: r.margen >= 0 ? C_MARGEN : C_NEG }}>{(r.margen >= 0 ? r.tc === 0 : r.tv === 0) ? "—" : pct(r.margenPct)}</div>
                    <div style={styles.kpiDetalle}>
                      {r.margen >= 0
                        ? r.tc === 0 ? (r.tv > 0 ? "Sin compras: el % no se puede calcular" : "Sin movimientos") : `Ventas sobre compras: ${pct(r.ventasSobreCompras)} · por cada ${s} 100 comprados se venden ${s} ${money(r.ventasSobreCompras)}`
                        : r.tv === 0 ? "Sin ventas: el % no se puede calcular" : `Compras sobre ventas: ${pct(r.comprasSobreVentas)} · por cada ${s} 100 vendidos se compran ${s} ${money(r.comprasSobreVentas)}`}
                    </div>
                  </div>
                  {igvVisible && (
                    <div style={styles.kpi}>
                      <div style={styles.kpiTitulo}>{r.igvNeto >= 0 ? "IGV estimado por pagar" : "Crédito fiscal a favor"} · {r.mon}</div>
                      <div style={styles.kpiValor}>{s} {money(Math.abs(r.igvNeto))}</div>
                      <div style={styles.kpiDetalle}>IGV ventas {s} {money(r.igvV)} − IGV compras {s} {money(r.igvC)}</div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          <div role="tablist" style={styles.subtabs}>
            {([["resumen", "Resumen ejecutivo"], ...(!empresa ? [["empresas", "Comparativo por empresa"]] : []), ["mensual", "Detalle mensual"], ["concentracion", "Clientes y proveedores"], ...(igvVisible ? [["igv", "Posición de IGV"]] : []), ["dashboard", "Dashboard"]] as Array<[Vista, string]>).map(([k, t]) => (
              <button key={k} type="button" role="tab" aria-selected={vistaActiva === k} onClick={() => setVista(k)} style={vistaActiva === k ? styles.subtabActiva : styles.subtab}>
                {t}
              </button>
            ))}
          </div>

          {vistaActiva === "dashboard" && (
            <SunatAnalisisDashboard
              anio={anio}
              periodoTxt={periodoTxt}
              loading={loading}
              igvModo={igvModo}
              resumenes={resumenes}
              concentracion={concentracion}
              porEmpresa={porEmpresa}
              lecturas={lecturas}
              mesesSel={mesesSel}
              empresa={empresa}
              onMes={(p) => setMesesSel((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]))}
              onEmpresa={(e) => setEmpresa((prev) => (prev === e ? "" : e))}
              onLimpiar={() => { setMesesSel([]); setEmpresa(""); }}
            />
          )}

          {vistaActiva === "resumen" && (
            <>
              <section style={styles.section}>
                <h2 style={styles.heading}>Lecturas para decidir · {periodoTxt}</h2>
                {lecturas.map(({ mon, l }) => (
                  <div key={mon} style={{ marginBottom: 10 }}>
                    {todas && <strong style={{ color: "#1f3b57" }}>{mon}</strong>}
                    <ul style={{ margin: "4px 0 0", paddingLeft: 20 }}>
                      {l.map((x, i) => (
                        <li key={i} style={{ color: x.nivel === "warn" ? C_NEG : x.nivel === "ok" ? "#2f6b1f" : "#40566d", marginBottom: 3 }}>
                          {x.nivel === "warn" ? "⚠ " : x.nivel === "ok" ? "✔ " : ""}{x.texto}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>

              {resumenes.map((r) => {
                const data = r.sel.map((f) => ({ mes: f.mesCorto, Ventas: f.ventas, Compras: f.compras, Margen: f.margen, margenPct: f.margenPct }));
                let av = 0;
                let ac = 0;
                const acumulado = r.sel.map((f) => {
                  av += f.ventas;
                  ac += f.compras;
                  return { mes: f.mesCorto, "Ventas acumuladas": av, "Compras acumuladas": ac };
                });
                return (
                  <section key={r.mon} style={styles.section}>
                    <h2 style={styles.heading}>Ventas vs compras · {r.mon}{igvModo === "con" ? " · con IGV" : igvModo === "ambos" ? " · sin IGV" : ""}</h2>
                    <div style={styles.graficos}>
                      <div style={styles.grafico}>
                        <h3 style={styles.subheading}>Ventas, compras y margen por mes</h3>
                        <ResponsiveContainer width="100%" height={280}>
                          <ComposedChart data={data} margin={{ top: 18 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                            <XAxis dataKey="mes" />
                            <YAxis tickFormatter={abrevia} />
                            <Tooltip formatter={fmtTip} />
                            <Legend />
                            <ReferenceLine y={0} stroke="#94a3b8" />
                            <Bar dataKey="Ventas" fill={C_VENTAS} radius={[3, 3, 0, 0]} />
                            <Bar dataKey="Compras" fill={C_COMPRAS} radius={[3, 3, 0, 0]} />
                            <Line type="monotone" dataKey="Margen" stroke={C_MARGEN} strokeWidth={2} dot />
                          </ComposedChart>
                        </ResponsiveContainer>
                      </div>
                      <div style={styles.grafico}>
                        <h3 style={styles.subheading}>Margen % por mes</h3>
                        <ResponsiveContainer width="100%" height={280}>
                          <BarChart data={data} margin={{ top: 18 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                            <XAxis dataKey="mes" />
                            <YAxis tickFormatter={(v) => `${Math.round(Number(v))}%`} />
                            <Tooltip formatter={(v) => pct(Number(v))} />
                            <ReferenceLine y={0} stroke="#94a3b8" />
                            <Bar dataKey="margenPct" name="Margen %">
                              {data.map((d, i) => <Cell key={i} fill={d.margenPct >= 0 ? C_MARGEN : C_NEG} />)}
                              <LabelList dataKey="margenPct" position="top" formatter={(v: unknown) => (Number(v) ? `${Math.round(Number(v))}%` : "")} style={{ fontSize: 10 }} />
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <div style={styles.grafico}>
                        <h3 style={styles.subheading}>Acumulado del periodo</h3>
                        <ResponsiveContainer width="100%" height={280}>
                          <LineChart data={acumulado} margin={{ top: 18 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                            <XAxis dataKey="mes" />
                            <YAxis tickFormatter={abrevia} />
                            <Tooltip formatter={fmtTip} />
                            <Legend />
                            <Line type="monotone" dataKey="Ventas acumuladas" stroke={C_VENTAS} strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="Compras acumuladas" stroke={C_COMPRAS} strokeWidth={2} dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </section>
                );
              })}
            </>
          )}

          {vistaActiva === "empresas" && (
            <>
              {porEmpresa.map(({ mon, filas }) => {
                const data = filas.map((f) => ({ empresa: f.empresa.length > 22 ? `${f.empresa.slice(0, 21)}…` : f.empresa, completo: f.empresa, Ventas: f.ventas, Compras: f.compras, Margen: f.margen, margenPct: f.margenPct }));
                const alertas = filas.flatMap((f) => [
                  ...(f.nVentas > 0 && f.nCompras === 0 ? [`${f.empresa}: tiene ventas pero no compras cargadas en el periodo (revise si falta cargar su RCE).`] : []),
                  ...(f.nCompras > 0 && f.nVentas === 0 ? [`${f.empresa}: tiene compras pero no ventas cargadas en el periodo (revise si falta cargar su RVIE).`] : []),
                  ...(f.ventas !== 0 && f.margen < 0 ? [`${f.empresa}: compras mayores a ventas (margen ${pct(f.margenPct)}).`] : []),
                ]);
                return (
                  <section key={mon} style={styles.section}>
                    <h2 style={styles.heading}>Ventas y compras por empresa · {mon} · {periodoTxt}{igvModo === "con" ? " · con IGV" : igvModo === "ambos" ? " · sin IGV" : ""}</h2>
                    {filas.length === 0 ? (
                      <p style={styles.hint}>Sin movimientos en {mon} para el periodo elegido.</p>
                    ) : (
                      <>
                        <div style={styles.graficos}>
                          <div style={styles.grafico}>
                            <h3 style={styles.subheading}>Ventas, compras y margen por empresa</h3>
                            <ResponsiveContainer width="100%" height={Math.max(280, filas.length * 70 + 60)}>
                              <BarChart data={data} layout="vertical" margin={{ left: 0, right: 80, top: 8 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                                <XAxis type="number" tickFormatter={abrevia} />
                                <YAxis type="category" dataKey="empresa" width={150} tick={{ fontSize: 11 }} />
                                <Tooltip formatter={fmtTip} />
                                <Legend />
                                <ReferenceLine x={0} stroke="#94a3b8" />
                                <Bar dataKey="Ventas" fill={C_VENTAS} radius={[0, 3, 3, 0]}>
                                  <LabelList dataKey="Ventas" position="right" formatter={(v: unknown) => (Number(v) ? `${simbolo(mon)} ${abrevia(Number(v))}` : "")} style={{ fontSize: 10 }} />
                                </Bar>
                                <Bar dataKey="Compras" fill={C_COMPRAS} radius={[0, 3, 3, 0]}>
                                  <LabelList dataKey="Compras" position="right" formatter={(v: unknown) => (Number(v) ? `${simbolo(mon)} ${abrevia(Number(v))}` : "")} style={{ fontSize: 10 }} />
                                </Bar>
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                          <div style={styles.grafico}>
                            <h3 style={styles.subheading}>Margen % por empresa</h3>
                            <ResponsiveContainer width="100%" height={Math.max(280, filas.length * 70 + 60)}>
                              <BarChart data={data} layout="vertical" margin={{ left: 0, right: 50, top: 8 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                                <XAxis type="number" tickFormatter={(v) => `${Math.round(Number(v))}%`} />
                                <YAxis type="category" dataKey="empresa" width={150} tick={{ fontSize: 11 }} />
                                <Tooltip formatter={(v) => pct(Number(v))} />
                                <ReferenceLine x={0} stroke="#94a3b8" />
                                <Bar dataKey="margenPct" name="Margen %">
                                  {data.map((d, i) => <Cell key={i} fill={d.margenPct >= 0 ? C_MARGEN : C_NEG} />)}
                                  <LabelList dataKey="margenPct" position="right" formatter={(v: unknown) => `${Math.round(Number(v))}%`} style={{ fontSize: 10 }} />
                                </Bar>
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                        {alertas.length > 0 && (
                          <ul style={{ margin: "0 0 12px", paddingLeft: 20, color: C_NEG }}>
                            {alertas.map((a, i) => <li key={i}>⚠ {a}</li>)}
                          </ul>
                        )}
                        <DataGridPro<FilaEmpresa>
                          dataSource={filas}
                          columns={columnasEmpresa}
                          keyExpr="clave"
                          height={Math.min(420, filas.length * 40 + 110)}
                          showGroupPanel={false}
                          showSearchPanel={false}
                          showFilterRow={false}
                          exportFileName={`analisis_empresas_${anio}_${mon}`}
                          noDataText="Sin datos."
                        />
                      </>
                    )}
                  </section>
                );
              })}
            </>
          )}

          {vistaActiva === "mensual" && (
            <section style={styles.section}>
              <h2 style={styles.heading}>Detalle mensual · {todas ? "todas las monedas" : moneda} · {periodoTxt}</h2>
              <DataGridPro<Fila>
                dataSource={filasTabla}
                columns={columnasMensual}
                keyExpr="clave"
                height={500}
                showGroupPanel={false}
                showSearchPanel={false}
                showFilterRow={false}
                exportFileName={`analisis_mensual_${anio}`}
                noDataText="Sin datos."
              />
            </section>
          )}

          {vistaActiva === "concentracion" && (
            <>
              {concentracion.map((c) => (
                <section key={c.mon} style={styles.section}>
                  <h2 style={styles.heading}>Clientes y proveedores · {c.mon} · {periodoTxt}</h2>
                  <div style={styles.graficos}>
                    {([
                      ["Top 5 clientes (ventas)", c.clientes, C_VENTAS],
                      ["Top 5 proveedores (compras)", c.proveedores, C_COMPRAS],
                    ] as const).map(([titulo, rk, color]) => (
                      <div key={titulo} style={styles.grafico}>
                        <h3 style={styles.subheading}>{titulo}</h3>
                        <p style={{ ...styles.hint, margin: "0 0 6px" }}>
                          {rk.cantidad.toLocaleString("es-PE")} en total · los 5 principales concentran{" "}
                          <strong>{pct(rk.top.reduce((s, x) => s + x.pct, 0))}</strong>
                        </p>
                        {rk.top.length === 0 ? (
                          <p style={styles.hint}>Sin datos.</p>
                        ) : (
                          <ResponsiveContainer width="100%" height={Math.max(160, rk.top.length * 40 + 30)}>
                            <BarChart data={rk.top} layout="vertical" margin={{ left: 0, right: 90 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                              <XAxis type="number" hide />
                              <YAxis type="category" dataKey="nombre" width={190} tick={{ fontSize: 11 }} />
                              <Tooltip formatter={(v) => `${simbolo(c.mon)} ${money(Number(v))}`} />
                              <Bar dataKey="valor" name={c.mon} fill={color} radius={[0, 3, 3, 0]}>
                                <LabelList dataKey="valor" position="right" formatter={(v: unknown) => `${simbolo(c.mon)} ${abrevia(Number(v))}`} style={{ fontSize: 10 }} />
                              </Bar>
                            </BarChart>
                          </ResponsiveContainer>
                        )}
                        <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13, color: "#40566d" }}>
                          {rk.top.map((x) => (
                            <li key={x.completo} style={{ color: x.pct >= UMBRAL_CONCENTRACION ? C_NEG : undefined }}>
                              {x.completo}: {pct(x.pct)}{x.pct >= UMBRAL_CONCENTRACION ? " · concentración alta" : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </>
          )}

          {vistaActiva === "igv" && igvVisible && (
            <>
              {resumenes.map((r) => {
                const data = r.sel.map((f) => ({ mes: f.mesCorto, "IGV ventas (débito)": f.igvVentas, "IGV compras (crédito)": f.igvCompras, "IGV neto": f.igvNeto }));
                return (
                  <section key={r.mon} style={styles.section}>
                    <h2 style={styles.heading}>Posición de IGV · {r.mon} · {periodoTxt}</h2>
                    <p style={styles.hint}>
                      Estimación con los comprobantes cargados (IGV de ventas menos IGV de compras). No considera retenciones, percepciones, saldos de meses anteriores ni comprobantes no
                      incluidos en la propuesta de SUNAT: úsela solo como referencia, no como el cálculo de la declaración.
                    </p>
                    <ResponsiveContainer width="100%" height={300}>
                      <ComposedChart data={data} margin={{ top: 18 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                        <XAxis dataKey="mes" />
                        <YAxis tickFormatter={abrevia} />
                        <Tooltip formatter={fmtTip} />
                        <Legend />
                        <ReferenceLine y={0} stroke="#94a3b8" />
                        <Bar dataKey="IGV ventas (débito)" fill={C_VENTAS} radius={[3, 3, 0, 0]} />
                        <Bar dataKey="IGV compras (crédito)" fill={C_COMPRAS} radius={[3, 3, 0, 0]} />
                        <Line type="monotone" dataKey="IGV neto" stroke={C_NEG} strokeWidth={2} dot />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </section>
                );
              })}
            </>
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
  kpis: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16, marginBottom: 12 },
  kpi: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 16 },
  kpiVentas: { background: "#e6f1f6", borderColor: C_VENTAS },
  kpiCompras: { background: "#fdf1e0", borderColor: C_COMPRAS },
  kpiPositivo: { background: "#edf6e8", borderColor: C_MARGEN },
  kpiNegativo: { background: "#fdecea", borderColor: C_NEG },
  linkButtonMini: { background: "transparent", color: "#1f6f8b", border: 0, cursor: "pointer", padding: 0, fontSize: 13 },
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
