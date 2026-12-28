import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import DataGridPro from "../../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../../components/datagrid/types";
import type { CxpDocumentoDetalle } from "../../../../api/sunatSirePtService";

const MESES_CORTO = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Set", "Oct", "Nov", "Dic"];
const PALETA = ["#1f6f8b", "#e08a1e", "#5b8c3a", "#8a4fa3", "#c0392b", "#64748b", "#0f9d8a", "#b5651d"];
const SIMBOLO: Record<string, string> = { PEN: "S/", USD: "US$", EUR: "€" };
const TIPOS_CP: Record<string, string> = { "01": "Factura", "03": "Boleta", "07": "Nota de crédito", "08": "Nota de débito" };

const money = (n: number) => n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const abrevia = (v: number) => (Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v)}`);
const norm = (s?: string | null) => (s && s.trim() ? s.trim() : "SIN DATO");
const recorta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

type Props = {
  docs: CxpDocumentoDetalle[];
  anio: number;
  loading: boolean;
  error: string;
  /** "con" = total con IGV, "sin" = total menos IGV, "ambos" se trata como con IGV. */
  igvModo: "ambos" | "con" | "sin";
};

type FilaDoc = CxpDocumentoDetalle & { mes: string; importe: number; tipoNombre: string; declTxt: string };

/**
 * Dashboard gerencial de ventas (RVIE) del año. Cálculo en pantalla sobre los comprobantes de las tablas de ventas SIRE
 * (endpoint compras/documentos-periodo, igual que el Consolidado). Interactivo: un clic en un mes, proveedor, empresa, tipo o
 * estado de declaración filtra todo el tablero. Los importes van en la moneda real del comprobante: se elige UNA moneda a la vez
 * (nunca se suman ni convierten monedas distintas).
 */
export default function SunatComprasDashboard({ docs, anio, loading, error, igvModo }: Props) {
  const [meses, setMeses] = useState<string[]>([]);
  const [clientes, setClientes] = useState<string[]>([]);
  const [empresas, setEmpresas] = useState<string[]>([]);
  const [monedaSel, setMonedaSel] = useState<string>("");
  const [tipos, setTipos] = useState<string[]>([]);
  const [decls, setDecls] = useState<string[]>([]);
  const [pantalla, setPantalla] = useState(false);

  const sinIgv = igvModo === "sin";
  const base = useMemo<FilaDoc[]>(
    () =>
      docs.map((d) => ({
        ...d,
        mes: (d.periodo ?? "").slice(4),
        importe: sinIgv ? d.total - d.igv : d.total,
        tipoNombre: TIPOS_CP[d.tipoCp ?? ""] ?? `Tipo ${d.tipoCp ?? "?"}`,
        declTxt: d.declarada ? "Declarada" : "Pendiente",
      })),
    [docs, sinIgv],
  );

  const listaMonedas = useMemo(() => Array.from(new Set(base.map((d) => norm(d.moneda)))).sort((a, b) => (a === "PEN" ? -1 : b === "PEN" ? 1 : a.localeCompare(b))), [base]);
  const moneda = listaMonedas.includes(monedaSel) ? monedaSel : listaMonedas[0] ?? "";
  const sim = SIMBOLO[moneda] ?? moneda;

  const alternar = (setter: (f: (p: string[]) => string[]) => void, v: string) => setter((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]));
  const hayFiltros = meses.length + clientes.length + empresas.length + decls.length + tipos.length > 0;
  const limpiar = () => { setMeses([]); setClientes([]); setEmpresas([]); setDecls([]); setTipos([]); };

  // Cada dimensión se filtra con las demás (no consigo misma) para que sus gráficos muestren siempre todas las opciones y se pueda cambiar la selección.
  const filtra = (omitir?: "mes" | "cliente" | "empresa" | "decl" | "tipo") =>
    base.filter(
      (d) =>
        (omitir === "mes" || meses.length === 0 || meses.includes(d.mes)) &&
        (omitir === "cliente" || clientes.length === 0 || clientes.includes(norm(d.razonSocialProveedor))) &&
        (omitir === "empresa" || empresas.length === 0 || empresas.includes(norm(d.empresa))) &&
        norm(d.moneda) === moneda &&
        (omitir === "decl" || decls.length === 0 || decls.includes(d.declTxt)) &&
        (omitir === "tipo" || tipos.length === 0 || tipos.includes(d.tipoNombre)),
    );

  const filtrados = useMemo(() => filtra(), [base, meses, clientes, empresas, moneda, decls, tipos]); // eslint-disable-line react-hooks/exhaustive-deps

  const agrupa = (filas: FilaDoc[], clave: (d: FilaDoc) => string) => {
    const m = new Map<string, { importe: number; n: number }>();
    for (const d of filas) {
      const k = clave(d);
      const p = m.get(k) ?? { importe: 0, n: 0 };
      p.importe += d.importe;
      p.n += 1;
      m.set(k, p);
    }
    return m;
  };

  // KPIs
  const kpi = useMemo(() => {
    const total = filtrados.reduce((s, d) => s + d.importe, 0);
    const igv = filtrados.reduce((s, d) => s + d.igv, 0);
    const porCliente = agrupa(filtrados, (d) => norm(d.razonSocialProveedor));
    const orden = Array.from(porCliente.values()).map((v) => v.importe).sort((a, b) => b - a);
    const top5 = orden.slice(0, 5).reduce((s, v) => s + v, 0);
    const porMes = agrupa(filtrados, (d) => d.mes);
    const mesesCon = Array.from(porMes.entries()).filter(([, v]) => v.n > 0).sort((a, b) => a[0].localeCompare(b[0]));
    const ult = mesesCon[mesesCon.length - 1];
    const pen = mesesCon[mesesCon.length - 2];
    const varMes = ult && pen && pen[1].importe !== 0 ? ((ult[1].importe - pen[1].importe) / Math.abs(pen[1].importe)) * 100 : null;
    return {
      total,
      igv,
      n: filtrados.length,
      clientes: porCliente.size,
      ticket: filtrados.length ? total / filtrados.length : 0,
      concentracion: total !== 0 ? (top5 / total) * 100 : 0,
      varMes,
      ultMes: ult ? MESES_CORTO[Number(ult[0]) - 1] : "",
      penMes: pen ? MESES_CORTO[Number(pen[0]) - 1] : "",
      promedioMes: mesesCon.length ? total / mesesCon.length : 0,
    };
  }, [filtrados]);

  // Tendencia mensual (se filtra con todo menos el mes, para poder elegir otro) + acumulado
  const mensual = useMemo(() => {
    const porMes = agrupa(filtra("mes"), (d) => d.mes);
    let acum = 0;
    return MESES_CORTO.map((nombre, i) => {
      const k = String(i + 1).padStart(2, "0");
      const v = porMes.get(k);
      const importe = v?.importe ?? 0;
      acum += importe;
      return { k, mes: nombre, importe, n: v?.n ?? 0, acumulado: acum, activo: meses.length === 0 || meses.includes(k) };
    });
  }, [base, meses, clientes, empresas, moneda, decls, tipos]); // eslint-disable-line react-hooks/exhaustive-deps

  const topClientes = useMemo(() => {
    const total = Array.from(agrupa(filtra("cliente"), (d) => norm(d.razonSocialProveedor)).entries());
    const suma = total.reduce((s, [, v]) => s + v.importe, 0);
    return total
      .sort((a, b) => b[1].importe - a[1].importe)
      .slice(0, 10)
      .map(([cliente, v]) => ({ cliente, corto: recorta(cliente, 26), importe: v.importe, n: v.n, pct: suma ? (v.importe / suma) * 100 : 0 }));
  }, [base, meses, clientes, empresas, moneda, decls, tipos]); // eslint-disable-line react-hooks/exhaustive-deps

  const dona = (omitir: "empresa" | "decl" | "tipo", clave: (d: FilaDoc) => string) =>
    Array.from(agrupa(filtra(omitir), clave).entries())
      .map(([nombre, v]) => ({ nombre, importe: v.importe, n: v.n }))
      .filter((x) => x.importe !== 0)
      .sort((a, b) => b.importe - a.importe);

  const porEmpresa = useMemo(() => dona("empresa", (d) => norm(d.empresa)), [base, meses, clientes, empresas, moneda, decls, tipos]); // eslint-disable-line react-hooks/exhaustive-deps
  const porDecl = useMemo(() => dona("decl", (d) => d.declTxt), [base, meses, clientes, empresas, moneda, decls, tipos]); // eslint-disable-line react-hooks/exhaustive-deps
  const porTipo = useMemo(() => dona("tipo", (d) => d.tipoNombre), [base, meses, clientes, empresas, moneda, decls, tipos]); // eslint-disable-line react-hooks/exhaustive-deps

  const columnas = useMemo<GridColumn<FilaDoc>[]>(
    () => [
      { dataField: "fechaEmision", caption: "Emisión", dataType: "date", width: 100 },
      { dataField: "empresa", caption: "Empresa", width: 130 },
      { dataField: "tipoNombre", caption: "Tipo", width: 120 },
      { dataField: "serieCp", caption: "Serie", width: 80 },
      { dataField: "nroCp", caption: "Número", width: 90 },
      { dataField: "razonSocialProveedor", caption: "Proveedor", minWidth: 240 },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      { dataField: "declTxt", caption: "Declaración", width: 110 },
      { dataField: "importe", caption: sinIgv ? "Total sin IGV" : "Total con IGV", dataType: "number", format: { type: "fixedPoint", precision: 2 }, width: 140, alignment: "right" },
      { dataField: "carSunat", caption: "CAR SUNAT", width: 230 },
    ],
    [sinIgv],
  );

  const tip = (v: unknown) => `${sim} ${money(Number(v))}`;
  const Chip = ({ activo, onClick, children }: { activo: boolean; onClick: () => void; children: React.ReactNode }) => (
    <button type="button" onClick={onClick} style={activo ? styles.chipActivo : styles.chip}>{children}</button>
  );

  const donaCard = (titulo: string, datos: { nombre: string; importe: number; n: number }[], sel: string[], setter: (f: (p: string[]) => string[]) => void) => (
    <div style={styles.card}>
      <h3 style={styles.h3}>{titulo}</h3>
      <ResponsiveContainer width="100%" height={200}>
        <PieChart>
          <Pie data={datos} dataKey="importe" nameKey="nombre" innerRadius={45} outerRadius={80} paddingAngle={2} onClick={(e) => alternar(setter, String((e as { nombre?: string }).nombre ?? ""))} cursor="pointer">
            {datos.map((d, i) => (
              <Cell key={d.nombre} fill={PALETA[i % PALETA.length]} fillOpacity={sel.length === 0 || sel.includes(d.nombre) ? 1 : 0.3} />
            ))}
          </Pie>
          <Tooltip formatter={tip} />
        </PieChart>
      </ResponsiveContainer>
      <div style={styles.leyenda}>
        {datos.map((d, i) => (
          <button key={d.nombre} type="button" onClick={() => alternar(setter, d.nombre)} style={{ ...styles.leyendaItem, opacity: sel.length === 0 || sel.includes(d.nombre) ? 1 : 0.4 }}>
            <span style={{ ...styles.punto, background: PALETA[i % PALETA.length] }} />
            {d.nombre} · {sim} {abrevia(d.importe)}
          </button>
        ))}
      </div>
    </div>
  );

  if (error) return <p role="alert" style={styles.error}>{error}</p>;
  if (loading) return <p style={styles.hint}>Cargando comprobantes del año…</p>;
  if (base.length === 0) return <p style={styles.hint}>No hay comprobantes de compra cargados para {anio}.</p>;

  const contenido = (
    <div style={pantalla ? styles.pantalla : undefined}>
      <div style={styles.barra}>
        <div>
          <h2 style={styles.titulo}>Dashboard de compras {anio}</h2>
          <div style={styles.sub}>Importes en {moneda} (moneda real del comprobante, sin convertir) · {sinIgv ? "sin IGV" : "con IGV"} · clic en cualquier barra, sector o chip para filtrar todo el tablero</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {listaMonedas.map((m) => <Chip key={m} activo={m === moneda} onClick={() => { setMonedaSel(m); }}>{m}</Chip>)}
          {hayFiltros && <button type="button" onClick={limpiar} style={styles.botonSec}>Quitar filtros</button>}
          <button type="button" onClick={() => setPantalla((p) => !p)} style={styles.boton}>{pantalla ? "Salir de pantalla completa" : "Pantalla completa"}</button>
        </div>
      </div>

      {hayFiltros && (
        <div style={styles.activos}>
          Filtros:
          {meses.map((m) => <Chip key={`m${m}`} activo onClick={() => alternar(setMeses, m)}>{MESES_CORTO[Number(m) - 1]} ✕</Chip>)}
          {clientes.map((c) => <Chip key={`c${c}`} activo onClick={() => alternar(setClientes, c)}>{recorta(c, 30)} ✕</Chip>)}
          {empresas.map((c) => <Chip key={`e${c}`} activo onClick={() => alternar(setEmpresas, c)}>{c} ✕</Chip>)}
          {decls.map((c) => <Chip key={`d${c}`} activo onClick={() => alternar(setDecls, c)}>{c} ✕</Chip>)}
          {tipos.map((c) => <Chip key={`t${c}`} activo onClick={() => alternar(setTipos, c)}>{c} ✕</Chip>)}
        </div>
      )}

      <div style={styles.kpis}>
        <div style={{ ...styles.kpi, background: "#e6f1f6", borderColor: "#1f6f8b" }}>
          <div style={styles.kpiT}>Compras {sinIgv ? "sin IGV" : "con IGV"}</div>
          <div style={styles.kpiV}>{sim} {money(kpi.total)}</div>
          <div style={styles.kpiD}>IGV {sim} {money(kpi.igv)}</div>
        </div>
        <div style={styles.kpi}>
          <div style={styles.kpiT}>Comprobantes</div>
          <div style={styles.kpiV}>{kpi.n.toLocaleString("es-PE")}</div>
          <div style={styles.kpiD}>Ticket promedio {sim} {money(kpi.ticket)}</div>
        </div>
        <div style={styles.kpi}>
          <div style={styles.kpiT}>Proveedores</div>
          <div style={styles.kpiV}>{kpi.clientes.toLocaleString("es-PE")}</div>
          <div style={styles.kpiD}>Top 5 = {kpi.concentracion.toFixed(1)}% de las compras</div>
        </div>
        <div style={styles.kpi}>
          <div style={styles.kpiT}>Promedio mensual</div>
          <div style={styles.kpiV}>{sim} {money(kpi.promedioMes)}</div>
          <div style={styles.kpiD}>Meses con ventas</div>
        </div>
        <div style={styles.kpi}>
          <div style={styles.kpiT}>Variación último mes{kpi.ultMes ? ` (${kpi.ultMes} vs ${kpi.penMes})` : ""}</div>
          <div style={{ ...styles.kpiV, color: kpi.varMes === null ? "#64748b" : kpi.varMes >= 0 ? "#2f7d32" : "#c0392b" }}>
            {kpi.varMes === null ? "—" : `${kpi.varMes >= 0 ? "▲" : "▼"} ${Math.abs(kpi.varMes).toFixed(1)}%`}
          </div>
          <div style={styles.kpiD}>Mes parcial en curso puede distorsionar</div>
        </div>
      </div>

      <div style={styles.fila2}>
        <div style={styles.card}>
          <h3 style={styles.h3}>Compras mensuales y acumulado</h3>
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={mensual} margin={{ top: 10, right: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
              <XAxis dataKey="mes" />
              <YAxis yAxisId="l" tickFormatter={abrevia} />
              <YAxis yAxisId="r" orientation="right" tickFormatter={abrevia} />
              <Tooltip formatter={(v, n) => [tip(v), n]} />
              <Legend />
              <Bar yAxisId="l" dataKey="importe" name="Compras del mes" radius={[3, 3, 0, 0]} cursor="pointer" onClick={(e) => alternar(setMeses, String((e as unknown as { k?: string }).k ?? ""))}>
                {mensual.map((m) => <Cell key={m.k} fill="#1f6f8b" fillOpacity={m.activo ? 1 : 0.3} />)}
              </Bar>
              <Line yAxisId="r" type="monotone" dataKey="acumulado" name="Acumulado" stroke="#e08a1e" strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div style={styles.card}>
          <h3 style={styles.h3}>Top 10 proveedores</h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={topClientes} layout="vertical" margin={{ left: 0, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
              <XAxis type="number" tickFormatter={abrevia} />
              <YAxis type="category" dataKey="corto" width={170} tick={{ fontSize: 10 }} />
              <Tooltip formatter={(v, _n, p) => [`${tip(v)} (${(p.payload as { pct: number }).pct.toFixed(1)}%)`, "Compras"]} />
              <Bar dataKey="importe" radius={[0, 3, 3, 0]} cursor="pointer" onClick={(e) => alternar(setClientes, String((e as unknown as { cliente?: string }).cliente ?? ""))}>
                {topClientes.map((c) => <Cell key={c.cliente} fill="#e08a1e" fillOpacity={clientes.length === 0 || clientes.includes(c.cliente) ? 1 : 0.3} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div style={styles.fila3}>
        {donaCard("Por empresa", porEmpresa, empresas, setEmpresas)}
        {donaCard("Declaración SUNAT", porDecl, decls, setDecls)}
        {donaCard("Por tipo de comprobante", porTipo, tipos, setTipos)}
      </div>

      <div style={styles.card}>
        <h3 style={styles.h3}>Detalle de comprobantes ({filtrados.length.toLocaleString("es-PE")})</h3>
        <DataGridPro<FilaDoc> dataSource={filtrados} columns={columnas} keyExpr="carSunat" height={pantalla ? 420 : 460} exportFileName={`dashboard_compras_${anio}`} noDataText="Sin comprobantes con los filtros elegidos." />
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
  activos: { display: "flex", gap: 8, flexWrap: "wrap" as const, alignItems: "center", marginBottom: 12, color: "#40566d", fontSize: 13 },
  chip: { background: "#eef2f7", color: "#40566d", border: "1px solid #d8dee8", borderRadius: 14, padding: "3px 10px", cursor: "pointer", fontSize: 12 },
  chipActivo: { background: "#1f6f8b", color: "#fff", border: "1px solid #1f6f8b", borderRadius: 14, padding: "3px 10px", cursor: "pointer", fontSize: 12 },
  kpis: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginBottom: 16 },
  kpi: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 14 },
  kpiT: { color: "#64748b", fontSize: 12 },
  kpiV: { color: "#1f3b57", fontSize: 24, fontWeight: 700, margin: "4px 0" },
  kpiD: { color: "#40566d", fontSize: 12 },
  fila2: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 16, marginBottom: 16 },
  fila3: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16, marginBottom: 16 },
  card: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 14 },
  h3: { margin: "0 0 8px", color: "#1f3b57", fontSize: 15 },
  leyenda: { display: "flex", flexWrap: "wrap" as const, gap: 6, marginTop: 6 },
  leyendaItem: { background: "transparent", border: 0, cursor: "pointer", fontSize: 12, color: "#40566d", display: "flex", alignItems: "center", gap: 4, padding: 0 },
  punto: { width: 10, height: 10, borderRadius: 5, display: "inline-block" },
  hint: { color: "#64748b", fontSize: 13 },
  error: { padding: 12, background: "#fdecea", border: "1px solid #f5b5ae", borderRadius: 6, color: "#b42318" },
};
