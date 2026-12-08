import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import { bancoPagosService, type BancoPago } from "../../../api/bancoPagosService";
import { getHttpErrorMessage } from "../../../utils/httpError";

/**
 * Pestaña "Resumen" de Pagos bancarios: KPIs y gráficos para el análisis gerencial.
 * Se calcula en pantalla con los mismos datos de la pestaña Pagos (sin endpoint nuevo).
 * Montos siempre en la moneda real: las monedas conviven en el mismo cuadro pero cada una en su propia línea/serie;
 * nunca se suman ni se convierten entre sí.
 */

const BANCOS = ["SCOTIABANK", "BCP", "BBVA", "INTERBANK"];

const MEDIO_LABEL: Record<string, string> = {
  TRANSFERENCIA: "Transferencia",
  PAGO_SERVICIO: "Pago de servicio",
  TARJETA_CREDITO: "Tarjeta de crédito",
  TARJETA_DEBITO: "Tarjeta de débito",
  TARJETA: "Tarjeta (sin clasificar)",
};
const AMBITO_LABEL: Record<string, string> = { EMPRESA: "Empresa", PERSONAL: "Personal" };

type MonedaInfo = { value: string; label: string; simbolo: string; color: string };

const MONEDAS: MonedaInfo[] = [
  { value: "1", label: "Soles", simbolo: "S/", color: "#1f6f8b" },
  { value: "2", label: "Dólares", simbolo: "US$", color: "#e0a526" },
  { value: "3", label: "Euros", simbolo: "€", color: "#7c5cbf" },
];
const COLOR_OTRA_MONEDA = "#94a3b8";

const AMBITOS = [
  { value: "", label: "Todos" },
  { value: "EMPRESA", label: "Empresa" },
  { value: "PERSONAL", label: "Personal" },
];
const MEDIOS = [{ value: "", label: "Todos" }, ...Object.entries(MEDIO_LABEL).map(([value, label]) => ({ value, label }))];

/** Moneda de un pago; las no catalogadas se agrupan por su nombre para no mezclarlas con otras. */
function monedaDe(row: BancoPago): MonedaInfo {
  const conocida = MONEDAS.find((m) => m.value === String(row.tipoMoneda ?? ""));
  if (conocida) return conocida;
  const nombre = row.moneda?.trim() || "Sin moneda";
  return { value: `x:${nombre}`, label: nombre, simbolo: "", color: COLOR_OTRA_MONEDA };
}

function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00`);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

function diffDays(desde: string, hasta: string): number {
  return Math.round((new Date(`${hasta}T00:00:00`).getTime() - new Date(`${desde}T00:00:00`).getTime()) / 86_400_000);
}

/** Meses (yyyy-MM) del rango, incluidos los que no tienen pagos, para que la evolución no tenga huecos. */
function mesesDelRango(desde: string, hasta: string): string[] {
  const meses: string[] = [];
  let y = Number(desde.slice(0, 4));
  let m = Number(desde.slice(5, 7));
  const fin = hasta.slice(0, 7);
  for (let i = 0; i < 400; i++) {
    const clave = `${y}-${String(m).padStart(2, "0")}`;
    meses.push(clave);
    if (clave >= fin) break;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return meses;
}

const numero = (valor: number) => valor.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const entero = (valor: number) => valor.toLocaleString("es-PE");
const abreviado = (valor: number) =>
  Math.abs(valor) >= 1_000_000
    ? `${(valor / 1_000_000).toFixed(1)}M`
    : Math.abs(valor) >= 1_000
      ? `${(valor / 1_000).toFixed(0)}k`
      : valor.toFixed(0);
const dinero = (moneda: MonedaInfo, valor: number) => (moneda.simbolo ? `${moneda.simbolo} ${numero(valor)}` : numero(valor));

type Filtros = { desde: string; hasta: string; banco: string; ambito: string; medio: string; moneda: string };

type Resultado = { key: string; actual: BancoPago[]; previo: BancoPago[]; error?: string };

const ambitoDe = (row: BancoPago) => AMBITO_LABEL[row.ambito ?? ""] ?? "(sin clasificar)";
const medioDe = (row: BancoPago) => MEDIO_LABEL[row.medioPago ?? ""] ?? "(sin clasificar)";
const beneficiarioDe = (row: BancoPago) => (row.beneficiarioNombre ?? row.destinoNombre ?? "").trim();

/** Monedas presentes en las filas (soles, dólares, euros y cualquier otra), en orden fijo. */
function listarMonedas(rows: BancoPago[]): MonedaInfo[] {
  const mapa = new Map<string, MonedaInfo>();
  for (const row of rows) {
    const info = monedaDe(row);
    mapa.set(info.value, info);
  }
  const orden = (m: MonedaInfo) => {
    const i = MONEDAS.findIndex((x) => x.value === m.value);
    return i === -1 ? 99 : i;
  };
  return [...mapa.values()].sort((a, b) => orden(a) - orden(b) || a.label.localeCompare(b.label));
}

const variacion = (nuevo: number, anterior: number) => (anterior > 0 ? ((nuevo - anterior) / anterior) * 100 : null);

type ResumenMoneda = {
  moneda: MonedaInfo;
  total: number;
  totalPrevio: number;
  pagos: number;
  pagosPrevio: number;
  ticket: number;
  comision: number;
  mayor: BancoPago | null;
  beneficiarios: number;
  pctEmpresa: number;
};

type FilaDetalle = {
  id: string;
  moneda: string;
  banco: string;
  operacion: string;
  medio: string;
  pagos: number;
  empresa: number;
  personal: number;
  total: number;
  comision: number;
};

/** Texto del encabezado de un grupo de la grilla: pagos y total separados por moneda. */
function resumenGrupo(rows: FilaDetalle[]): string {
  const pagos = rows.reduce((s, r) => s + r.pagos, 0);
  const porMoneda = new Map<string, number>();
  for (const r of rows) porMoneda.set(r.moneda, (porMoneda.get(r.moneda) ?? 0) + r.total);
  const totales = [...porMoneda.entries()].map(([label, total]) => {
    const info = MONEDAS.find((m) => m.label === label);
    return `${label}: ${info ? dinero(info, total) : numero(total)}`;
  });
  return `Pagos: ${entero(pagos)} · ${totales.join(" · ")}`;
}

/** Fila de un gráfico: una categoría (mes, banco, ámbito…) con un total por moneda en `s0`, `s1`… (mismo orden que `monedas`). */
type FilaGrafico = Record<string, string | number>;

function pivotar(
  rows: BancoPago[],
  monedas: MonedaInfo[],
  clave: (row: BancoPago) => string,
  categoriasBase: string[] = [],
): FilaGrafico[] {
  const mapa = new Map<string, FilaGrafico>();
  const nueva = (k: string): FilaGrafico => {
    const fila: FilaGrafico = { clave: k, pagos: 0 };
    monedas.forEach((_, i) => { fila[`s${i}`] = 0; });
    return fila;
  };
  for (const k of categoriasBase) mapa.set(k, nueva(k));
  for (const row of rows) {
    const k = clave(row);
    const fila = mapa.get(k) ?? nueva(k);
    const i = monedas.findIndex((m) => m.value === monedaDe(row).value);
    fila[`s${i}`] = Number(fila[`s${i}`]) + row.monto;
    fila.pagos = Number(fila.pagos) + 1;
    mapa.set(k, fila);
  }
  return [...mapa.values()];
}

export default function PagosBancoResumen() {
  const hoy = isoDate(new Date());
  const [form, setForm] = useState<Filtros>({
    // Año en curso: del 1 de enero al 31 de diciembre.
    desde: `${hoy.slice(0, 4)}-01-01`,
    hasta: `${hoy.slice(0, 4)}-12-31`,
    banco: "",
    ambito: "",
    medio: "",
    moneda: "",
  });
  const [aplicado, setAplicado] = useState<Filtros>(form);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  /** Meses (yyyy-MM) elegidos con clic en la evolución mensual; vacío = todos. */
  const [mesesSel, setMesesSel] = useState<string[]>([]);

  const aplicadoKey = JSON.stringify(aplicado);
  const cargando = resultado?.key !== aplicadoKey;

  useEffect(() => {
    let cancelado = false;
    const dias = diffDays(aplicado.desde, aplicado.hasta) + 1;
    const previoHasta = addDays(aplicado.desde, -1);
    const previoDesde = addDays(previoHasta, -(dias - 1));
    const base = {
      banco: aplicado.banco || undefined,
      ambito: aplicado.ambito || undefined,
      medioPago: aplicado.medio || undefined,
      tipoMoneda: aplicado.moneda ? Number(aplicado.moneda) : undefined,
    };
    const key = JSON.stringify(aplicado);

    Promise.all([
      bancoPagosService.listarPagos({ ...base, desde: aplicado.desde, hasta: aplicado.hasta }),
      bancoPagosService.listarPagos({ ...base, desde: previoDesde, hasta: previoHasta }),
    ])
      .then(([actual, previo]) => {
        if (!cancelado) setResultado({ key, actual, previo });
      })
      .catch((error) => {
        if (!cancelado) {
          setResultado({ key, actual: [], previo: [], error: getHttpErrorMessage(error, "No se pudo cargar el resumen.") });
        }
      });
    return () => {
      cancelado = true;
    };
  }, [aplicado]);

  const filtrosValidos = Boolean(form.desde && form.hasta && form.desde <= form.hasta);
  const actual = useMemo(() => resultado?.actual ?? [], [resultado]);
  const previo = useMemo(() => resultado?.previo ?? [], [resultado]);

  const datos = useMemo(() => {
    // Selección de meses en la evolución mensual: filtra KPIs, demás gráficos y grilla (la evolución siempre muestra todos los meses).
    const filtrado = mesesSel.length > 0;
    const base = filtrado ? actual.filter((r) => mesesSel.includes(r.fechaPago.slice(0, 7))) : actual;
    const monedasTodas = listarMonedas(actual);
    const monedas = listarMonedas(base);

    const porMoneda: ResumenMoneda[] = monedas.map((moneda) => {
      const a = base.filter((r) => monedaDe(r).value === moneda.value);
      // Con un mes seleccionado no hay periodo comparable: se omite la comparación.
      const p = filtrado ? [] : previo.filter((r) => monedaDe(r).value === moneda.value);
      const total = a.reduce((s, r) => s + r.monto, 0);
      const empresa = a.filter((r) => r.ambito === "EMPRESA").reduce((s, r) => s + r.monto, 0);
      return {
        moneda,
        total,
        totalPrevio: p.reduce((s, r) => s + r.monto, 0),
        pagos: a.length,
        pagosPrevio: p.length,
        ticket: a.length ? total / a.length : 0,
        comision: a.reduce((s, r) => s + (r.comision ?? 0) + (r.itf ?? 0), 0),
        mayor: a.reduce<BancoPago | null>((m, r) => (m === null || r.monto > m.monto ? r : m), null),
        beneficiarios: new Set(a.map((r) => beneficiarioDe(r).toUpperCase()).filter(Boolean)).size,
        pctEmpresa: total ? (empresa / total) * 100 : 0,
      };
    });

    const evolucion = pivotar(actual, monedasTodas, (r) => r.fechaPago.slice(0, 7), mesesDelRango(aplicado.desde, aplicado.hasta))
      .sort((a, b) => String(a.clave).localeCompare(String(b.clave)))
      .map((f): FilaGrafico => ({ ...f, periodo: `${String(f.clave).slice(5, 7)}/${String(f.clave).slice(0, 4)}` }));

    const sumaFila = (f: FilaGrafico) => monedas.reduce((s, _, i) => s + Number(f[`s${i}`]), 0);
    const porBanco = pivotar(base, monedas, (r) => r.banco).sort((a, b) => sumaFila(b) - sumaFila(a));
    const porAmbito = pivotar(base, monedas, ambitoDe).sort((a, b) => sumaFila(b) - sumaFila(a));
    const porMedio = pivotar(base, monedas, medioDe).sort((a, b) => sumaFila(b) - sumaFila(a));
    // El ranking no puede ordenarse por importe (monedas distintas): se ordena por número de pagos.
    const topBeneficiarios = pivotar(base, monedas, (r) => beneficiarioDe(r) || "(sin dato)")
      .sort((a, b) => Number(b.pagos) - Number(a.pagos) || sumaFila(b) - sumaFila(a))
      .slice(0, 10);

    const mapa = new Map<string, FilaDetalle>();
    for (const r of base) {
      const moneda = monedaDe(r);
      const operacion = r.tipoOperacion?.trim() || "(sin dato)";
      const medio = medioDe(r);
      const k = `${moneda.value}|${r.banco}|${operacion}|${medio}`;
      const fila = mapa.get(k) ?? {
        id: k, moneda: moneda.label, banco: r.banco, operacion, medio, pagos: 0, empresa: 0, personal: 0, total: 0, comision: 0,
      };
      fila.pagos += 1;
      fila.total += r.monto;
      if (r.ambito === "EMPRESA") fila.empresa += r.monto;
      else if (r.ambito === "PERSONAL") fila.personal += r.monto;
      fila.comision += (r.comision ?? 0) + (r.itf ?? 0);
      mapa.set(k, fila);
    }
    const detalle = [...mapa.values()].sort((a, b) => a.banco.localeCompare(b.banco) || a.moneda.localeCompare(b.moneda) || b.total - a.total);

    return { filtrado, monedasTodas, monedas, porMoneda, evolucion, porBanco, porAmbito, porMedio, topBeneficiarios, detalle };
  }, [actual, previo, mesesSel, aplicado.desde, aplicado.hasta]);

  const columnas = useMemo<GridColumn<FilaDetalle>[]>(
    () => [
      { dataField: "banco", caption: "Banco", width: 120, groupIndex: 0 },
      { dataField: "moneda", caption: "Moneda", width: 100, groupIndex: 1 },
      { dataField: "operacion", caption: "Operación", minWidth: 180 },
      { dataField: "medio", caption: "Medio de pago", width: 160 },
      { dataField: "pagos", caption: "Pagos", dataType: "number", alignment: "right", width: 90 },
      { dataField: "empresa", caption: "Empresa", dataType: "number", format: { type: "fixedPoint", precision: 2 }, alignment: "right", width: 130 },
      { dataField: "personal", caption: "Personal", dataType: "number", format: { type: "fixedPoint", precision: 2 }, alignment: "right", width: 130 },
      { dataField: "total", caption: "Total", dataType: "number", format: { type: "fixedPoint", precision: 2 }, alignment: "right", width: 130, sortOrder: "desc" },
      { dataField: "comision", caption: "Comisión + ITF", dataType: "number", format: { type: "fixedPoint", precision: 2 }, alignment: "right", width: 130 },
    ],
    [],
  );

  const dias = diffDays(aplicado.desde, aplicado.hasta) + 1;
  const sinDatos = !cargando && !resultado?.error && actual.length === 0;
  const { monedas, monedasTodas, porMoneda, filtrado } = datos;
  const totalPagos = porMoneda.reduce((s, m) => s + m.pagos, 0);
  const totalPagosPrevio = porMoneda.reduce((s, m) => s + m.pagosPrevio, 0);

  const tooltip = (valor: unknown, nombre: unknown) => {
    const moneda = monedasTodas.find((m) => m.label === nombre);
    return moneda ? dinero(moneda, Number(valor)) : numero(Number(valor));
  };

  /** Clic en una barra de la evolución: agrega o quita ese mes de la selección. */
  const alternarMes = (estado: { activeTooltipIndex?: number | string | null }) => {
    // Se usa el clic del gráfico (columna del mes), no el de cada barra: así también funciona sobre meses de barras muy bajas o vacías.
    const mes = String(datos.evolucion[Number(estado.activeTooltipIndex)]?.clave ?? "");
    if (!/^\d{4}-\d{2}$/.test(mes)) return;
    setMesesSel((actualSel) => (actualSel.includes(mes) ? actualSel.filter((m) => m !== mes) : [...actualSel, mes].sort()));
  };

  /** Series de la evolución: una barra por moneda, lado a lado (nunca apiladas). Los meses no seleccionados se atenúan. */
  const series = monedasTodas.map((m, i) => (
    <Bar key={m.value} dataKey={`s${i}`} name={m.label} fill={m.color} radius={[3, 3, 0, 0]}>
      {datos.evolucion.map((fila) => (
        <Cell key={String(fila.clave)} fillOpacity={!filtrado || mesesSel.includes(String(fila.clave)) ? 1 : 0.3} />
      ))}
    </Bar>
  ));
  const seriesHorizontales = monedas.map((m, i) => (
    <Bar key={m.value} dataKey={`s${i}`} name={m.label} fill={m.color} radius={[0, 3, 3, 0]} />
  ));

  return (
    <>
      <section style={styles.filters}>
        <label style={styles.label}>
          Desde
          <input type="date" value={form.desde} max={form.hasta || undefined} onChange={(e) => setForm({ ...form, desde: e.target.value })} style={styles.input} />
        </label>
        <label style={styles.label}>
          Hasta
          <input type="date" value={form.hasta} min={form.desde || undefined} onChange={(e) => setForm({ ...form, hasta: e.target.value })} style={styles.input} />
        </label>
        <label style={styles.label}>
          Banco
          <select value={form.banco} onChange={(e) => setForm({ ...form, banco: e.target.value })} style={styles.input}>
            <option value="">Todos</option>
            {BANCOS.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <label style={styles.label}>
          Ámbito
          <select value={form.ambito} onChange={(e) => setForm({ ...form, ambito: e.target.value })} style={styles.input}>
            {AMBITOS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
        </label>
        <label style={styles.label}>
          Medio de pago
          <select value={form.medio} onChange={(e) => setForm({ ...form, medio: e.target.value })} style={styles.input}>
            {MEDIOS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
        <label style={styles.label}>
          Moneda
          <select value={form.moneda} onChange={(e) => setForm({ ...form, moneda: e.target.value })} style={styles.input}>
            <option value="">Todas</option>
            {MONEDAS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
        <button type="button" disabled={cargando || !filtrosValidos} onClick={() => { setMesesSel([]); setAplicado(form); }} style={styles.button}>
          {cargando ? "Calculando..." : "Actualizar"}
        </button>
      </section>
      <p style={styles.hint}>
        Cada moneda se muestra en su propia línea o serie, con su importe real: no se suman ni se convierten entre sí.
        La comparación es contra los {dias} días anteriores ({addDays(aplicado.desde, -dias)} al {addDays(aplicado.desde, -1)}).
      </p>

      {resultado?.error && <p role="alert" style={styles.error}>{resultado.error}</p>}
      {sinDatos && <p role="status" style={styles.message}>No hay pagos para los filtros seleccionados.</p>}

      {monedasTodas.length > 0 && (
        <>
          {filtrado && (
            <div style={styles.chip} role="status">
              Filtrando por {mesesSel.length === 1 ? "el mes" : "los meses"}: <strong>{mesesSel.map((m) => `${m.slice(5, 7)}/${m.slice(0, 4)}`).join(", ")}</strong>
              <button type="button" onClick={() => setMesesSel([])} style={styles.chipBoton}>Quitar filtro ✕</button>
            </div>
          )}
          <div style={styles.kpis}>
            <Kpi
              titulo="Total pagado"
              cargando={cargando}
              lineas={porMoneda.map((m) => ({
                moneda: m.moneda,
                texto: dinero(m.moneda, m.total),
                variacion: filtrado ? undefined : variacion(m.total, m.totalPrevio),
              }))}
            />
            <Kpi
              titulo="Nº de pagos"
              cargando={cargando}
              lineas={[{ texto: entero(totalPagos), variacion: filtrado ? undefined : variacion(totalPagos, totalPagosPrevio) }]}
              detalle={porMoneda.length > 1 ? porMoneda.map((m) => `${m.moneda.label}: ${entero(m.pagos)}`).join(" · ") : undefined}
            />
            <Kpi
              titulo="Pago promedio"
              cargando={cargando}
              lineas={porMoneda.map((m) => ({ moneda: m.moneda, texto: dinero(m.moneda, m.ticket), nota: `${entero(m.beneficiarios)} benef.` }))}
            />
            <Kpi
              titulo="Pago mayor"
              cargando={cargando}
              lineas={porMoneda.map((m) => ({
                moneda: m.moneda,
                texto: dinero(m.moneda, m.mayor?.monto ?? 0),
                nota: m.mayor ? `${m.mayor.banco} · ${beneficiarioDe(m.mayor) || "sin dato"}` : undefined,
              }))}
            />
            <Kpi
              titulo="% gasto de empresa"
              cargando={cargando}
              lineas={porMoneda.map((m) => ({ moneda: m.moneda, texto: `${m.pctEmpresa.toFixed(1)} %` }))}
            />
            <Kpi
              titulo="Comisiones + ITF"
              cargando={cargando}
              lineas={porMoneda.map((m) => ({
                moneda: m.moneda,
                texto: dinero(m.moneda, m.comision),
                nota: m.total ? `${((m.comision / m.total) * 100).toFixed(2)} % del total` : undefined,
              }))}
            />
          </div>

          <div style={styles.charts}>
            <Panel titulo="Evolución mensual (haga clic en un mes para filtrar el resto)" ancho>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart
                  data={datos.evolucion}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  style={{ cursor: "pointer" }}
                  onClick={alternarMes}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="periodo" tick={{ fontSize: 12 }} />
                  <YAxis tickFormatter={abreviado} tick={{ fontSize: 12 }} width={52} />
                  <Tooltip formatter={tooltip} labelFormatter={(l) => `Mes ${l}`} />
                  <Legend />
                  {series}
                </BarChart>
              </ResponsiveContainer>
            </Panel>

            <Panel titulo="Total por banco">
              <ResponsiveContainer width="100%" height={Math.max(240, datos.porBanco.length * 30 * monedas.length + 60)}>
                <BarChart data={datos.porBanco} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tickFormatter={abreviado} tick={{ fontSize: 12 }} />
                  <YAxis type="category" dataKey="clave" width={90} tick={{ fontSize: 12 }} />
                  <Tooltip formatter={tooltip} />
                  <Legend />
                  {seriesHorizontales}
                </BarChart>
              </ResponsiveContainer>
            </Panel>

            <Panel titulo="Empresa vs personal">
              <ResponsiveContainer width="100%" height={Math.max(240, datos.porAmbito.length * 40 * monedas.length + 60)}>
                <BarChart data={datos.porAmbito} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tickFormatter={abreviado} tick={{ fontSize: 12 }} />
                  <YAxis type="category" dataKey="clave" width={110} tick={{ fontSize: 12 }} />
                  <Tooltip formatter={tooltip} />
                  <Legend />
                  {seriesHorizontales}
                </BarChart>
              </ResponsiveContainer>
            </Panel>

            <Panel titulo="Total por medio de pago">
              <ResponsiveContainer width="100%" height={Math.max(240, datos.porMedio.length * 30 * monedas.length + 60)}>
                <BarChart data={datos.porMedio} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tickFormatter={abreviado} tick={{ fontSize: 12 }} />
                  <YAxis type="category" dataKey="clave" width={150} tick={{ fontSize: 12 }} />
                  <Tooltip formatter={tooltip} />
                  <Legend />
                  {seriesHorizontales}
                </BarChart>
              </ResponsiveContainer>
            </Panel>

            <Panel titulo="Top 10 beneficiarios / comercios (por nº de pagos)">
              <ResponsiveContainer width="100%" height={Math.max(300, datos.topBeneficiarios.length * 28 * monedas.length + 60)}>
                <BarChart data={datos.topBeneficiarios} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tickFormatter={abreviado} tick={{ fontSize: 12 }} />
                  <YAxis
                    type="category"
                    dataKey="clave"
                    width={170}
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v: string) => (v.length > 26 ? `${v.slice(0, 25)}…` : v)}
                  />
                  <Tooltip formatter={tooltip} />
                  <Legend />
                  {seriesHorizontales}
                </BarChart>
              </ResponsiveContainer>
            </Panel>
          </div>

          <h3 style={styles.subtitulo}>
            Resumen agrupado por banco y moneda
            {filtrado ? ` — solo ${mesesSel.map((m) => `${m.slice(5, 7)}/${m.slice(0, 4)}`).join(", ")}` : ""}
          </h3>
          <p style={styles.hint}>
            Cada fila resume varios pagos ({entero(datos.detalle.length)} filas en total); la columna «Pagos» indica cuántos pagos
            reúne cada una y suma {entero(totalPagos)}. Para ver cada pago por separado use la pestaña «Pagos».
          </p>
          <DataGridPro<FilaDetalle>
            dataSource={datos.detalle}
            columns={columnas}
            keyExpr="id"
            height="40vh"
            loading={cargando}
            noDataText="Sin datos para los filtros seleccionados."
            stateStoringKey="pagosbanco-resumen-v3"
            showSearchPanel={false}
            showGroupPanel
            exportFileName="pagos_bancarios_resumen"
            autoExpandAll={false}
            paging={{ pageSize: 50, pageSizes: [25, 50, 100] }}
            // Resumen de cada grupo: nº de pagos y total POR MONEDA (el grupo Banco no suma soles con dólares).
            groupSummaryRender={({ rows }) => <> — {resumenGrupo(rows)}</>}
          />
        </>
      )}
    </>
  );
}

type LineaKpi = { moneda?: MonedaInfo; texto: string; variacion?: number | null; nota?: string };

/** Tarjeta de KPI: una línea por moneda dentro del mismo cuadro. */
function Kpi({ titulo, lineas, detalle, cargando }: { titulo: string; lineas: LineaKpi[]; detalle?: string; cargando: boolean }) {
  return (
    <section style={{ ...styles.kpi, opacity: cargando ? 0.5 : 1 }}>
      <span style={styles.kpiTitulo}>{titulo}</span>
      {lineas.map((linea, i) => (
        <div key={linea.moneda?.value ?? i} style={styles.kpiLinea}>
          <div style={styles.kpiValorFila}>
            {linea.moneda && <span style={{ ...styles.kpiPunto, background: linea.moneda.color }} title={linea.moneda.label} />}
            <strong style={styles.kpiValor}>{linea.texto}</strong>
          </div>
          {linea.variacion !== undefined && (
            <span style={styles.kpiDetalle}>
              {linea.variacion === null
                ? "Sin datos del periodo anterior"
                : `${linea.variacion >= 0 ? "▲" : "▼"} ${Math.abs(linea.variacion).toFixed(1)} % vs periodo anterior`}
            </span>
          )}
          {linea.nota && <span style={styles.kpiDetalle}>{linea.nota}</span>}
        </div>
      ))}
      {detalle && <span style={styles.kpiDetalle}>{detalle}</span>}
    </section>
  );
}

function Panel({ titulo, children, ancho }: { titulo: string; children: ReactNode; ancho?: boolean }) {
  return (
    <section style={{ ...styles.panel, ...(ancho ? { gridColumn: "1 / -1" } : null) }}>
      <h3 style={styles.panelTitulo}>{titulo}</h3>
      {children}
    </section>
  );
}

const styles: Record<string, CSSProperties> = {
  filters: { display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end", marginBottom: 8 },
  label: { display: "flex", flexDirection: "column", gap: 4, color: "#40566d", fontSize: 13 },
  input: { padding: "6px 8px", border: "1px solid #c3cdd9", borderRadius: 6, minWidth: 130 },
  button: { background: "#1f6f8b", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  hint: { color: "#64748b", fontSize: 13, margin: "0 0 12px" },
  chip: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "8px 12px", marginBottom: 12, background: "#eef7f5", border: "1px solid #b5ded5", borderRadius: 6, color: "#1f3b57", fontSize: 14 },
  chipBoton: { background: "#fff", color: "#1f6f8b", border: "1px solid #1f6f8b", borderRadius: 6, padding: "4px 10px", cursor: "pointer", fontSize: 13 },
  message: { padding: 10, background: "#eef7f5", border: "1px solid #b5ded5", borderRadius: 6 },
  error: { color: "#b42318", background: "#fef3f2", border: "1px solid #fecdca", borderRadius: 6, padding: 8, fontSize: 13 },
  kpis: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 12, marginBottom: 16 },
  kpi: { display: "flex", flexDirection: "column", gap: 8, background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: "14px 16px" },
  kpiTitulo: { color: "#64748b", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4 },
  kpiLinea: { display: "flex", flexDirection: "column", gap: 2 },
  kpiValorFila: { display: "flex", alignItems: "center", gap: 8 },
  kpiPunto: { width: 10, height: 10, borderRadius: "50%", flexShrink: 0 },
  kpiValor: { color: "#1f3b57", fontSize: 20 },
  kpiDetalle: { color: "#64748b", fontSize: 12 },
  charts: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 16, marginBottom: 16 },
  panel: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: "12px 16px" },
  panelTitulo: { margin: "0 0 8px", color: "#1f3b57", fontSize: 15 },
  subtitulo: { color: "#1f3b57", fontSize: 16, margin: "8px 0" },
};
