// Pestañas "Compras SIRE" y "Comparativo" de /reportes/gerencial/ventasgastos_v2.
// Compras = Registro de Compras SIRE (dbo.CxpDocumentos, vía /api/admin/sunat-sire/compras/resumen). Los montos originales
// están en la moneda real del comprobante; el equivalente en soles usa el TC del registro y, si falta, el TC de la pantalla.
import type { CSSProperties } from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn, GridFormat } from "../../../components/datagrid/types";
import type { CxpResumen } from "../../../api/sunatSireService";

export type CompraSoles = {
  clave: string;
  periodo: string;
  empresa: string;
  moneda: string;
  nroDocProveedor: string;
  proveedor: string;
  comprobantes: number;
  /** Importe en la moneda real del comprobante (sin IGV o con IGV según el modo elegido). */
  original: number;
  /** Equivalente en soles. */
  soles: number;
  /** Moneda extranjera sin TC en el registro: se usó el TC de la pantalla. */
  sinTc: boolean;
};

export type FilaComparativo = {
  periodo: string;
  mes: string;
  ventas: number;
  costos: number;
  compras: number;
  ventasMenosCostos: number;
  ventasMenosCompras: number;
  costosSobreVentas: number | null;
  comprasSobreVentas: number | null;
};

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Set", "Oct", "Nov", "Dic"];
const MONTO: GridFormat = { type: "fixedPoint", precision: 2 };
const PORCENTAJE: GridFormat = { type: "fixedPoint", precision: 1 };
const fmt = (v: number) => v.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const nombreMesCorto = (periodo: string) => `${MESES[Number(periodo.slice(4)) - 1] ?? periodo.slice(4)} ${periodo.slice(0, 4)}`;
const color = (v: number): CSSProperties => ({ color: v < 0 ? "#B91C1C" : "#047857", fontWeight: 700 });

const styles: Record<string, CSSProperties> = {
  tarjeta: { border: "1px solid #D8E5F2", borderRadius: 14, padding: 14, background: "#fff" },
  titulo: { fontSize: 14, fontWeight: 800, color: "#0F172A", margin: "0 0 8px" },
  kpiLabel: { fontSize: 12, color: "#64748B", fontWeight: 700 },
  kpiValor: { fontSize: 22, fontWeight: 800, color: "#0F172A", marginTop: 4 },
  nota: { fontSize: 12, color: "#64748B", marginBottom: 8 },
};
const kpiGrid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 };

/**
 * Convierte el resumen de compras a soles. Sin IGV = total - IGV (los montos de notas de crédito ya vienen negativos).
 * Moneda extranjera: factor = totalSoles / total del registro (TC del comprobante); si falta, el TC de la pantalla.
 */
export function convertirCompras(resumen: CxpResumen | null, incluirIgv: boolean, tc: Record<string, number>): CompraSoles[] {
  if (!resumen) return [];
  return resumen.proveedores.map((p, i) => {
    const moneda = (p.moneda ?? "").trim().toUpperCase() || "PEN";
    const esSoles = moneda === "PEN" || moneda === "S/" || moneda === "SOL" || moneda === "PEN ";
    const original = incluirIgv ? p.total : p.total - p.igv;
    let factor = 1;
    let sinTc = false;
    if (!esSoles) {
      if (p.totalSoles != null && p.total !== 0) factor = p.totalSoles / p.total;
      else {
        factor = tc[moneda] ?? 1;
        sinTc = true;
      }
    }
    return {
      clave: `${i}`,
      periodo: p.periodo,
      empresa: p.empresa,
      moneda,
      nroDocProveedor: (p.nroDocProveedor ?? "").trim(),
      proveedor: (p.razonSocialProveedor ?? "").trim() || "Sin proveedor",
      comprobantes: p.comprobantes,
      original,
      soles: original * factor,
      sinTc,
    };
  });
}

type FilaProveedor = { clave: string; nroDocProveedor: string; proveedor: string; comprobantes: number; soles: number; participacion: number };
type FilaMesCompra = { periodo: string; mes: string; comprobantes: number; soles: number };

// ---------------------------------------------------------------------------------------------------------------------
export function ComprasSireTab(props: { anio: number; compras: CompraSoles[]; cargando: boolean; incluirIgv: boolean }) {
  const { anio, compras, cargando, incluirIgv } = props;
  const delAnio = compras.filter((c) => c.periodo.startsWith(String(anio)));

  const porMes = new Map<string, FilaMesCompra>();
  const porProveedor = new Map<string, FilaProveedor>();
  for (const c of delAnio) {
    const m = porMes.get(c.periodo) ?? { periodo: c.periodo, mes: nombreMesCorto(c.periodo), comprobantes: 0, soles: 0 };
    m.comprobantes += c.comprobantes;
    m.soles += c.soles;
    porMes.set(c.periodo, m);
    const k = c.nroDocProveedor || `n:${c.proveedor}`;
    const p = porProveedor.get(k) ?? { clave: k, nroDocProveedor: c.nroDocProveedor, proveedor: c.proveedor, comprobantes: 0, soles: 0, participacion: 0 };
    p.comprobantes += c.comprobantes;
    p.soles += c.soles;
    porProveedor.set(k, p);
  }
  const meses = Array.from(porMes.values()).sort((a, b) => a.periodo.localeCompare(b.periodo));
  const total = meses.reduce((s, m) => s + m.soles, 0);
  const hoy = new Date();
  const periodoActual = `${hoy.getFullYear()}${String(hoy.getMonth() + 1).padStart(2, "0")}`;
  const cerrados = meses.filter((m) => m.periodo !== periodoActual);
  const promedio = cerrados.length ? cerrados.reduce((s, m) => s + m.soles, 0) / cerrados.length : 0;
  const proveedores = Array.from(porProveedor.values())
    .map((p) => ({ ...p, participacion: total !== 0 ? (p.soles / total) * 100 : 0 }))
    .sort((a, b) => b.soles - a.soles);
  const sinTc = delAnio.filter((c) => c.sinTc).length;

  const colsMes: GridColumn<FilaMesCompra>[] = [
    { dataField: "mes", caption: "MES", minWidth: 140 },
    { dataField: "comprobantes", caption: "Comprobantes", dataType: "number", alignment: "right", width: 130 },
    { dataField: "soles", caption: "Compras (S/)", dataType: "number", format: MONTO, alignment: "right", width: 170 },
  ];
  const colsProv: GridColumn<FilaProveedor>[] = [
    { dataField: "nroDocProveedor", caption: "RUC / DOC. PROVEEDOR", width: 190 },
    { dataField: "proveedor", caption: "PROVEEDOR", minWidth: 280 },
    { dataField: "comprobantes", caption: "Comprobantes", dataType: "number", alignment: "right", width: 130 },
    { dataField: "soles", caption: "Compras (S/)", dataType: "number", format: MONTO, alignment: "right", width: 170 },
    { dataField: "participacion", caption: "Participación %", dataType: "number", format: PORCENTAJE, alignment: "right", width: 140 },
  ];

  if (!cargando && compras.length === 0) {
    return (
      <div style={{ ...styles.tarjeta, color: "#64748B", fontSize: 13 }}>
        Sin compras SIRE para el año y filtros elegidos. Se cargan con la descarga automática de SUNAT (pantalla SUNAT SIRE, pestaña Compras).
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={kpiGrid}>
        <div style={styles.tarjeta}>
          <div style={styles.kpiLabel}>Compras SIRE {anio}</div>
          <div style={styles.kpiValor}>S/ {fmt(total)}</div>
          <div style={{ fontSize: 11, color: "#64748B", marginTop: 2 }}>{incluirIgv ? "Con IGV" : "Sin IGV"}</div>
        </div>
        <div style={styles.tarjeta}>
          <div style={styles.kpiLabel}>Promedio mensual</div>
          <div style={styles.kpiValor}>S/ {fmt(promedio)}</div>
          <div style={{ fontSize: 11, color: "#64748B", marginTop: 2 }}>{cerrados.length} meses cerrados</div>
        </div>
        <div style={styles.tarjeta}>
          <div style={styles.kpiLabel}>Proyección anual</div>
          <div style={styles.kpiValor}>S/ {fmt(promedio * 12)}</div>
          <div style={{ fontSize: 11, color: "#64748B", marginTop: 2 }}>Promedio mensual x 12</div>
        </div>
      </div>

      <div style={styles.tarjeta}>
        <h3 style={styles.titulo}>Compras por mes</h3>
        <div style={{ width: "100%", height: 300 }}>
          <ResponsiveContainer>
            <ComposedChart data={meses.map((m) => ({ ...m, mes: m.mes.slice(0, 3) }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="mes" />
              <YAxis tickFormatter={(v: number) => `${(v / 1000).toLocaleString("es-PE")}k`} />
              <Tooltip formatter={(v) => `S/ ${fmt(Number(v))}`} />
              <Bar dataKey="soles" name="Compras" fill="#7C3AED" radius={[4, 4, 0, 0]} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div style={styles.tarjeta}>
        <h3 style={styles.titulo}>Compras por proveedor {anio}</h3>
        <div style={styles.nota}>
          Registro de Compras SIRE ({incluirIgv ? "total con IGV" : "total sin IGV"}) convertido a soles con el tipo de cambio de cada comprobante.
          {sinTc > 0 ? ` ${sinTc} registros en moneda extranjera no traen TC: se usó el TC de la cabecera.` : ""} Notas de crédito restan. No incluye el filtro de clientes.
        </div>
        <DataGridPro<FilaProveedor>
          dataSource={proveedores}
          columns={colsProv}
          keyExpr="clave"
          height="55vh"
          loading={cargando}
          noDataText="Sin datos."
          stateStoringKey="ventasgastos_v2_compras_proveedor"
          showSearchPanel
          exportFileName="compras_sire_por_proveedor"
          paging={{ pageSize: 100, pageSizes: [50, 100, 250, 500] }}
          summary={{ totalItems: [{ column: "comprobantes", type: "sum" }, { column: "soles", type: "sum" }] }}
        />
      </div>

      <div style={styles.tarjeta}>
        <h3 style={styles.titulo}>Detalle mensual de compras</h3>
        <DataGridPro<FilaMesCompra>
          dataSource={meses}
          columns={colsMes}
          keyExpr="periodo"
          height={Math.min(160 + meses.length * 34, 520)}
          loading={cargando}
          noDataText="Sin datos."
          stateStoringKey="ventasgastos_v2_compras_mes"
          exportFileName="compras_sire_mensual"
          paging={false}
          summary={{ totalItems: [{ column: "comprobantes", type: "sum" }, { column: "soles", type: "sum" }] }}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
export function ComparativoTab(props: {
  anio: number;
  filas: FilaComparativo[];
  cargando: boolean;
  etiquetaVentas: string;
  etiquetaCompras: string;
}) {
  const { anio, filas, cargando, etiquetaVentas, etiquetaCompras } = props;
  const v = filas.reduce((s, f) => s + f.ventas, 0);
  const c = filas.reduce((s, f) => s + f.costos, 0);
  const k = filas.reduce((s, f) => s + f.compras, 0);
  const pct = (x: number) => (v > 0 ? `${((x / v) * 100).toFixed(1)}%` : "-");

  const cols: GridColumn<FilaComparativo>[] = [
    { dataField: "mes", caption: "MES", minWidth: 130 },
    { dataField: "ventas", caption: "Ventas (S/)", dataType: "number", format: MONTO, alignment: "right", width: 150 },
    { dataField: "costos", caption: "Costos (S/)", dataType: "number", format: MONTO, alignment: "right", width: 150 },
    { dataField: "compras", caption: "Compras SIRE (S/)", dataType: "number", format: MONTO, alignment: "right", width: 160 },
    { dataField: "ventasMenosCostos", caption: "Ventas - Costos", dataType: "number", format: MONTO, alignment: "right", width: 150, cellStyle: (x) => color(Number(x)) },
    { dataField: "ventasMenosCompras", caption: "Ventas - Compras", dataType: "number", format: MONTO, alignment: "right", width: 150, cellStyle: (x) => color(Number(x)) },
    { dataField: "costosSobreVentas", caption: "Costos / Ventas %", dataType: "number", format: PORCENTAJE, alignment: "right", width: 140 },
    { dataField: "comprasSobreVentas", caption: "Compras / Ventas %", dataType: "number", format: PORCENTAJE, alignment: "right", width: 150 },
  ];

  if (!cargando && filas.length === 0) {
    return <div style={{ ...styles.tarjeta, color: "#64748B", fontSize: 13 }}>Elija el año y pulse «Consultar».</div>;
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={kpiGrid}>
        <div style={styles.tarjeta}>
          <div style={styles.kpiLabel}>Ventas {anio}</div>
          <div style={styles.kpiValor}>S/ {fmt(v)}</div>
        </div>
        <div style={styles.tarjeta}>
          <div style={styles.kpiLabel}>Costos (gastos pagados)</div>
          <div style={styles.kpiValor}>S/ {fmt(c)}</div>
          <div style={{ fontSize: 11, color: "#64748B", marginTop: 2 }}>{pct(c)} de las ventas</div>
        </div>
        <div style={styles.tarjeta}>
          <div style={styles.kpiLabel}>Compras SIRE</div>
          <div style={styles.kpiValor}>S/ {fmt(k)}</div>
          <div style={{ fontSize: 11, color: "#64748B", marginTop: 2 }}>{pct(k)} de las ventas</div>
        </div>
        <div style={styles.tarjeta}>
          <div style={styles.kpiLabel}>Ventas - Costos</div>
          <div style={{ ...styles.kpiValor, ...color(v - c) }}>S/ {fmt(v - c)}</div>
        </div>
        <div style={styles.tarjeta}>
          <div style={styles.kpiLabel}>Ventas - Compras</div>
          <div style={{ ...styles.kpiValor, ...color(v - k) }}>S/ {fmt(v - k)}</div>
        </div>
      </div>

      <div style={styles.tarjeta}>
        <h3 style={styles.titulo}>Ventas, costos y compras por mes</h3>
        <div style={{ width: "100%", height: 340 }}>
          <ResponsiveContainer>
            <ComposedChart data={filas.map((f) => ({ ...f, mes: f.mes.slice(0, 3) }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="mes" />
              <YAxis tickFormatter={(x: number) => `${(x / 1000).toLocaleString("es-PE")}k`} />
              <Tooltip formatter={(x) => `S/ ${fmt(Number(x))}`} />
              <Legend />
              <Bar dataKey="ventas" name="Ventas" fill="#2563EB" radius={[4, 4, 0, 0]} />
              <Bar dataKey="costos" name="Costos" fill="#F97316" radius={[4, 4, 0, 0]} />
              <Bar dataKey="compras" name="Compras SIRE" fill="#7C3AED" radius={[4, 4, 0, 0]} />
              <Line type="monotone" dataKey="ventasMenosCostos" name="Ventas - Costos" stroke="#14B8A6" strokeWidth={2} dot />
              <Line type="monotone" dataKey="ventasMenosCompras" name="Ventas - Compras" stroke="#EAB308" strokeWidth={2} dot />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div style={styles.tarjeta}>
        <h3 style={styles.titulo}>Comparativo mensual {anio}</h3>
        <div style={styles.nota}>
          Ventas: SIRE, importe {etiquetaVentas}. Costos: gastos pagados (estado 4) por fecha de depósito en soles. Compras: Registro de Compras SIRE, {etiquetaCompras}, en soles.
          Costos y compras NO se suman entre sí: pueden incluir los mismos gastos (un gasto pagado también puede estar facturado en el SIRE).
        </div>
        <DataGridPro<FilaComparativo>
          dataSource={filas}
          columns={cols}
          keyExpr="periodo"
          height={Math.min(160 + filas.length * 34, 520)}
          loading={cargando}
          noDataText="Sin datos."
          stateStoringKey="ventasgastos_v2_comparativo"
          exportFileName="comparativo_ventas_costos_compras"
          paging={false}
          summary={{
            totalItems: [
              { column: "ventas", type: "sum" },
              { column: "costos", type: "sum" },
              { column: "compras", type: "sum" },
              { column: "ventasMenosCostos", type: "sum" },
              { column: "ventasMenosCompras", type: "sum" },
            ],
          }}
        />
      </div>
    </div>
  );
}
