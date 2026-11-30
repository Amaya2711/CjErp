import { useMemo, useState } from "react";
import DataGridPro from "../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../components/datagrid/types";
import type { AntiguedadRow } from "../../api/antiguedadService";

type Agrupacion = "empresa" | "cliente";

type Flag = "porCumplir" | "vencidos" | "saldoAlto" | "antecedentes";

type GrupoResumen = {
  grupo: string;
  empleados: number;
  antiguedadProm: number;
  porCumplir: number;
  vencidos: number;
  pctVencidos: number;
  saldoTotal: number;
  saldoProm: number;
};

const TRAMOS: Array<{ label: string; min: number; max: number }> = [
  { label: "< 1 año", min: 0, max: 1 },
  { label: "1 a 2", min: 1, max: 2 },
  { label: "2 a 3", min: 2, max: 3 },
  { label: "3 a 5", min: 3, max: 5 },
  { label: "5 a 10", min: 5, max: 10 },
  { label: "10 +", min: 10, max: Infinity },
];

function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function esVencido(fin?: string | null): boolean {
  const iso = String(fin ?? "").slice(0, 10);
  return Boolean(iso) && iso > "1900-01-01" && hoyIso() > iso;
}

function sinFechaFin(fin?: string | null): boolean {
  const iso = String(fin ?? "").slice(0, 10);
  return !iso || iso <= "1900-01-01";
}

function tramoDe(a: number): string {
  return (TRAMOS.find((t) => a >= t.min && a < t.max) ?? TRAMOS[TRAMOS.length - 1]).label;
}

const anios = (r: AntiguedadRow) => Math.max(0, (r.antiguedadDias ?? 0) / 365.25);
const fmt1 = (n: number) => n.toLocaleString("es-PE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt0 = (n: number) => n.toLocaleString("es-PE", { maximumFractionDigits: 0 });

function formatFecha(valor?: string | null): string {
  const [a, m, d] = String(valor ?? "").slice(0, 10).split("-");
  return a && m && d ? `${d}/${m}/${a}` : "";
}

export default function AntiguedadDashboard({
  filas,
  diasAnticipacion,
}: {
  filas: AntiguedadRow[];
  diasAnticipacion: number;
}) {
  const [agrupar, setAgrupar] = useState<Agrupacion>("empresa");
  const [empresa, setEmpresa] = useState("");
  const [umbralSaldo, setUmbralSaldo] = useState(30);
  // Filtros cruzados: al hacer clic en una barra, columna, fila del resumen o indicador, todo se filtra.
  const [tramoSel, setTramoSel] = useState<string | null>(null);
  const [grupoSel, setGrupoSel] = useState<string | null>(null);
  const [flagSel, setFlagSel] = useState<Flag | null>(null);
  const [vista, setVista] = useState<"resumen" | "empleados">("resumen");

  const grupoDe = (f: AntiguedadRow) =>
    (agrupar === "empresa" ? f.empresa : f.cliente) || (agrupar === "empresa" ? "Sin empresa" : "Sin cliente");
  const pTramo = (f: AntiguedadRow) => !tramoSel || tramoDe(anios(f)) === tramoSel;
  const pGrupo = (f: AntiguedadRow) => !grupoSel || grupoDe(f) === grupoSel;
  const pFlag = (f: AntiguedadRow) => {
    switch (flagSel) {
      case "porCumplir":
        return f.estadoHito === "POR CUMPLIR";
      case "vencidos":
        return esVencido(f.ultContratoFin);
      case "saldoAlto":
        return f.saldoVacaciones != null && Number(f.saldoVacaciones) >= umbralSaldo;
      case "antecedentes":
        return Boolean(f.avisoAntecedente);
      default:
        return true;
    }
  };
  const alternar = <T,>(actual: T | null, valor: T, set: (v: T | null) => void) => set(actual === valor ? null : valor);
  const hayFiltro = Boolean(tramoSel || grupoSel || flagSel);
  const limpiarFiltros = () => {
    setTramoSel(null);
    setGrupoSel(null);
    setFlagSel(null);
  };

  const empresas = useMemo(
    () => [...new Set(filas.map((f) => f.empresa || "Sin empresa"))].sort((a, b) => a.localeCompare(b)),
    [filas],
  );

  const datos = useMemo(
    () => (empresa ? filas.filter((f) => (f.empresa || "Sin empresa") === empresa) : filas),
    [filas, empresa],
  );

  // Cada gráfico excluye su propia dimensión para seguir mostrando todas sus categorías (la elegida se resalta).
  const datosKpi = datos.filter((f) => pTramo(f) && pGrupo(f) && pFlag(f));
  const datosTramos = datos.filter((f) => pGrupo(f) && pFlag(f));
  const datosGrupos = datos.filter((f) => pTramo(f) && pFlag(f));

  const kpis = useMemo(() => {
    const n = datosKpi.length;
    const conSaldo = datosKpi.filter((f) => f.saldoVacaciones != null);
    const saldoTotal = conSaldo.reduce((a, f) => a + Number(f.saldoVacaciones ?? 0), 0);
    return {
      n,
      antiguedadProm: n ? datosKpi.reduce((a, f) => a + anios(f), 0) / n : 0,
      porCumplir: datosKpi.filter((f) => f.estadoHito === "POR CUMPLIR").length,
      vencidos: datosKpi.filter((f) => esVencido(f.ultContratoFin)).length,
      sinFin: datosKpi.filter((f) => sinFechaFin(f.ultContratoFin)).length,
      saldoTotal,
      saldoProm: conSaldo.length ? saldoTotal / conSaldo.length : 0,
      saldoAlto: conSaldo.filter((f) => Number(f.saldoVacaciones) >= umbralSaldo).length,
      antecedentes: datosKpi.filter((f) => f.avisoAntecedente).length,
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, tramoSel, grupoSel, flagSel, umbralSaldo, agrupar]);

  const tramos = useMemo(
    () =>
      TRAMOS.map((t) => ({
        label: t.label,
        valor: datosTramos.filter((f) => tramoDe(anios(f)) === t.label).length,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [datos, grupoSel, flagSel, umbralSaldo, agrupar],
  );

  const grupos = useMemo<GrupoResumen[]>(() => {
    const mapa = new Map<string, AntiguedadRow[]>();
    for (const f of datosGrupos) {
      const clave = grupoDe(f);
      const lista = mapa.get(clave) ?? [];
      lista.push(f);
      mapa.set(clave, lista);
    }
    return [...mapa.entries()]
      .map(([grupo, lista]) => {
        const conSaldo = lista.filter((f) => f.saldoVacaciones != null);
        const saldoTotal = conSaldo.reduce((a, f) => a + Number(f.saldoVacaciones ?? 0), 0);
        const vencidos = lista.filter((f) => esVencido(f.ultContratoFin)).length;
        return {
          grupo,
          empleados: lista.length,
          antiguedadProm: lista.reduce((a, f) => a + anios(f), 0) / lista.length,
          porCumplir: lista.filter((f) => f.estadoHito === "POR CUMPLIR").length,
          vencidos,
          pctVencidos: (vencidos / lista.length) * 100,
          saldoTotal,
          saldoProm: conSaldo.length ? saldoTotal / conSaldo.length : 0,
        };
      })
      .sort((a, b) => b.empleados - a.empleados);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, tramoSel, flagSel, umbralSaldo, agrupar]);

  const proximos = useMemo(
    () =>
      datosKpi
        .filter((f) => f.estadoHito === "POR CUMPLIR")
        .sort((a, b) => (a.diasParaHito ?? 9999) - (b.diasParaHito ?? 9999))
        .slice(0, 50),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [datos, tramoSel, grupoSel, flagSel, umbralSaldo, agrupar],
  );

  const etiquetaGrupo = agrupar === "empresa" ? "Empresa" : "Cliente";

  const colsGrupo: GridColumn<GrupoResumen>[] = [
    { dataField: "grupo", caption: etiquetaGrupo, minWidth: 180 },
    { dataField: "empleados", caption: "Empleados", dataType: "number", width: 100, alignment: "right" },
    { dataField: "antiguedadProm", caption: "Antigüedad prom. (años)", dataType: "number", width: 150, alignment: "right", format: { type: "fixedPoint", precision: 1 } },
    { dataField: "porCumplir", caption: "Hito por cumplir", dataType: "number", width: 120, alignment: "right" },
    { dataField: "vencidos", caption: "Contratos vencidos", dataType: "number", width: 130, alignment: "right" },
    { dataField: "pctVencidos", caption: "% vencidos", dataType: "number", width: 100, alignment: "right", format: { type: "fixedPoint", precision: 1 } },
    { dataField: "saldoTotal", caption: "Saldo vac. total (días)", dataType: "number", width: 150, alignment: "right", format: { type: "fixedPoint", precision: 1 } },
    { dataField: "saldoProm", caption: "Saldo vac. prom. (días)", dataType: "number", width: 150, alignment: "right", format: { type: "fixedPoint", precision: 1 } },
  ];

  const colsEmpleados: GridColumn<AntiguedadRow>[] = [
    { dataField: "nombreEmpleado", caption: "Empleado", minWidth: 220, fixed: true },
    { dataField: "nroDocumento", caption: "Documento", width: 110 },
    { dataField: "empresa", caption: "Empresa", width: 140 },
    { dataField: "cliente", caption: "Cliente", width: 150 },
    { dataField: "area", caption: "Área", width: 140 },
    { dataField: "ubicacion", caption: "Ubicación", width: 120 },
    { dataField: "fechaIniLaboral", caption: "Inicio contrato vigente", dataType: "date", width: 140 },
    { dataField: "ultContratoFin", caption: "Fin último contrato", dataType: "date", width: 130 },
    {
      dataField: "estadoContratoDash",
      caption: "Contrato",
      width: 110,
      alignment: "center",
      calculateCellValue: (row) => (sinFechaFin(row.ultContratoFin) ? "SIN FECHA" : esVencido(row.ultContratoFin) ? "VENCIDO" : "VIGENTE"),
    },
    {
      dataField: "antiguedadDias",
      caption: "Antigüedad",
      dataType: "number",
      width: 130,
      calculateCellValue: (row) => row.antiguedadDias,
      cellRender: (_v, row) => row.antiguedadTexto,
    },
    { dataField: "hitoProximo", caption: "Próximo hito (años)", dataType: "number", width: 120, alignment: "center" },
    { dataField: "fechaHitoProximo", caption: "Fecha próximo hito", width: 130, cellRender: (v) => formatFecha(v as string) },
    { dataField: "diasParaHito", caption: "Días para hito", dataType: "number", width: 110, alignment: "right" },
    { dataField: "estadoHito", caption: "Estado hito", width: 120 },
    {
      dataField: "saldoVacaciones",
      caption: "Saldo vacaciones (días)",
      dataType: "number",
      width: 140,
      alignment: "right",
      format: { type: "fixedPoint", precision: 2 },
    },
    { dataField: "avisoAntecedente", caption: "Antecedentes", minWidth: 260 },
  ];

  const colsProximos: GridColumn<AntiguedadRow>[] = [
    { dataField: "nombreEmpleado", caption: "Empleado", minWidth: 200 },
    { dataField: "empresa", caption: "Empresa", width: 140 },
    { dataField: "cliente", caption: "Cliente", width: 140 },
    { dataField: "hitoProximo", caption: "Hito (años)", dataType: "number", width: 100, alignment: "center" },
    {
      dataField: "fechaHitoProximo",
      caption: "Fecha del hito",
      width: 120,
      cellRender: (v) => formatFecha(v as string),
    },
    { dataField: "diasParaHito", caption: "Días", dataType: "number", width: 80, alignment: "right" },
  ];

  const topGrupos = grupos.slice(0, 10);
  const topSaldo = [...grupos].sort((a, b) => b.saldoTotal - a.saldoTotal).slice(0, 10);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, paddingBottom: 24 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "flex-end" }}>
        <label style={fieldStyle}>
          <span style={labelStyle}>Agrupar por</span>
          <select value={agrupar} onChange={(e) => {
              setAgrupar(e.target.value as Agrupacion);
              setGrupoSel(null);
            }} style={selectStyle}>
            <option value="empresa">Empresa</option>
            <option value="cliente">Cliente</option>
          </select>
        </label>
        <label style={fieldStyle}>
          <span style={labelStyle}>Empresa</span>
          <select value={empresa} onChange={(e) => {
              setEmpresa(e.target.value);
              setGrupoSel(null);
            }} style={selectStyle}>
            <option value="">Todas</option>
            {empresas.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
        <label style={fieldStyle}>
          <span style={labelStyle}>Saldo alto desde (días)</span>
          <input
            type="number"
            min={1}
            value={umbralSaldo}
            onChange={(e) => setUmbralSaldo(Math.max(1, Number(e.target.value) || 1))}
            style={{ ...selectStyle, width: 120 }}
          />
        </label>
        <span style={{ fontSize: 12, color: "#64748B", paddingBottom: 8 }}>
          Basado en la consulta actual ({fmt0(filas.length)} empleados). El hito "por cumplir" usa la ventana de {diasAnticipacion} días.
        </span>
      </div>

      {hayFiltro ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", fontSize: 12.5 }}>
          <span style={{ color: "#475569", fontWeight: 600 }}>Filtrando por:</span>
          {tramoSel ? <Chip texto={`Antigüedad: ${tramoSel}`} onQuitar={() => setTramoSel(null)} /> : null}
          {grupoSel ? <Chip texto={`${etiquetaGrupo}: ${grupoSel}`} onQuitar={() => setGrupoSel(null)} /> : null}
          {flagSel ? <Chip texto={FLAG_TEXTO[flagSel]} onQuitar={() => setFlagSel(null)} /> : null}
          <button type="button" onClick={limpiarFiltros} style={{ background: "none", border: 0, color: "#1D4ED8", fontWeight: 600, cursor: "pointer" }}>
            Limpiar todo
          </button>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: "#64748B" }}>
          Haz clic en una barra, columna, fila del resumen o indicador para filtrar todo el dashboard; vuelve a hacer clic para quitarlo.
        </div>
      )}

      <div style={kpiGridStyle}>
        <Kpi titulo="Empleados" valor={fmt0(kpis.n)} detalle="activos, cargo 50" />
        <Kpi titulo="Antigüedad promedio" valor={`${fmt1(kpis.antiguedadProm)} años`} detalle="contrato vigente, misma empresa" />
        <Kpi
          titulo="Hito por cumplir"
          valor={fmt0(kpis.porCumplir)}
          detalle={`en los próximos ${diasAnticipacion} días`}
          tono={kpis.porCumplir > 0 ? "aviso" : undefined}
          activo={flagSel === "porCumplir"}
          onClick={() => alternar<Flag>(flagSel, "porCumplir", setFlagSel)}
        />
        <Kpi
          titulo="Contratos vencidos"
          valor={fmt0(kpis.vencidos)}
          detalle={`${kpis.n ? fmt1((kpis.vencidos / kpis.n) * 100) : "0,0"} % del total · ${fmt0(kpis.sinFin)} sin fecha fin`}
          tono={kpis.vencidos > 0 ? "critico" : undefined}
          activo={flagSel === "vencidos"}
          onClick={() => alternar<Flag>(flagSel, "vencidos", setFlagSel)}
        />
        <Kpi titulo="Saldo de vacaciones" valor={`${fmt0(kpis.saldoTotal)} días`} detalle={`promedio ${fmt1(kpis.saldoProm)} días por persona`} />
        <Kpi
          titulo={`Saldo ≥ ${umbralSaldo} días`}
          valor={fmt0(kpis.saldoAlto)}
          detalle="acumulación alta de vacaciones"
          tono={kpis.saldoAlto > 0 ? "aviso" : undefined}
          activo={flagSel === "saldoAlto"}
          onClick={() => alternar<Flag>(flagSel, "saldoAlto", setFlagSel)}
        />
        <Kpi
          titulo="Con antecedentes"
          valor={fmt0(kpis.antecedentes)}
          detalle="registro previo o cambio de empresa"
          activo={flagSel === "antecedentes"}
          onClick={() => alternar<Flag>(flagSel, "antecedentes", setFlagSel)}
        />
      </div>

      <div style={{ display: "flex", gap: 6, borderBottom: "1px solid #E2E8F0" }}>
        {(
          [
            ["resumen", "Gráficos y resúmenes"],
            ["empleados", `Empleados (${fmt0(datosKpi.length)})`],
          ] as const
        ).map(([k, texto]) => (
          <button
            key={k}
            type="button"
            onClick={() => setVista(k)}
            style={{
              padding: "7px 16px",
              border: 0,
              borderBottom: vista === k ? "3px solid #1D4ED8" : "3px solid transparent",
              background: "none",
              color: vista === k ? "#1D4ED8" : "#475569",
              fontWeight: 700,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {texto}
          </button>
        ))}
      </div>

      {vista === "empleados" ? (
        <Card titulo={`Empleados incluidos en los filtros actuales (${fmt0(datosKpi.length)})`}>
          <DataGridPro<AntiguedadRow>
            dataSource={datosKpi}
            columns={colsEmpleados}
            keyExpr={(r) => String(r.idEmpleado)}
            height={560}
            noDataText="Ningún empleado cumple los filtros."
            showFilterRow
            showSearchPanel
            allowColumnResizing
            allowExport
            exportFileName="Antiguedad_empleados_filtrados"
            paging={{ pageSize: 50 }}
            stateStoringKey="rrhh_antiguedad_dash_empleados"
          />
        </Card>
      ) : (
      <>
      <div style={chartsGridStyle}>
        <Card titulo="Empleados por tramo de antigüedad">
          <ColumnChart datos={tramos} seleccion={tramoSel} onSelect={(l) => alternar(tramoSel, l, setTramoSel)} />
        </Card>
        <Card titulo={`Empleados por ${etiquetaGrupo.toLowerCase()} (top 10)`}>
          <BarList
            datos={topGrupos.map((g) => ({ label: g.grupo, valor: g.empleados }))}
            formato={fmt0}
            seleccion={grupoSel}
            onSelect={(l) => alternar(grupoSel, l, setGrupoSel)}
          />
        </Card>
        <Card titulo={`Saldo de vacaciones por ${etiquetaGrupo.toLowerCase()} (días, top 10)`}>
          <BarList
            datos={topSaldo.map((g) => ({ label: g.grupo, valor: g.saldoTotal }))}
            formato={fmt0}
            seleccion={grupoSel}
            onSelect={(l) => alternar(grupoSel, l, setGrupoSel)}
          />
        </Card>
        <Card titulo={`Contratos vencidos por ${etiquetaGrupo.toLowerCase()} (top 10)`}>
          <BarList
            datos={[...grupos]
              .sort((a, b) => b.vencidos - a.vencidos)
              .slice(0, 10)
              .filter((g) => g.vencidos > 0)
              .map((g) => ({ label: g.grupo, valor: g.vencidos, extra: `${fmt1(g.pctVencidos)} %` }))}
            formato={fmt0}
            vacio="No hay contratos vencidos."
            seleccion={grupoSel}
            onSelect={(l) => alternar(grupoSel, l, setGrupoSel)}
          />
        </Card>
      </div>

      <Card titulo={`Resumen por ${etiquetaGrupo.toLowerCase()}`}>
        <DataGridPro<GrupoResumen>
          dataSource={grupos}
          columns={colsGrupo}
          keyExpr={(r) => r.grupo}
          height={360}
          noDataText="Sin datos."
          showFilterRow
          allowColumnResizing
          allowExport
          exportFileName={`Antiguedad_resumen_${agrupar}`}
          onRowClick={(row) => alternar(grupoSel, row.grupo, setGrupoSel)}
          rowBackground={(row) => (row.grupo === grupoSel ? "#DBEAFE" : undefined)}
          paging={{ pageSize: 25 }}
        />
      </Card>

      <Card titulo="Próximos hitos de antigüedad (ordenados por cercanía)">
        <DataGridPro<AntiguedadRow>
          dataSource={proximos}
          columns={colsProximos}
          keyExpr={(r) => String(r.idEmpleado)}
          height={320}
          noDataText="Nadie cumple un hito dentro de la ventana de aviso."
          showFilterRow
          allowColumnResizing
          allowExport
          exportFileName="Antiguedad_proximos_hitos"
          paging={{ pageSize: 25 }}
        />
      </Card>
      </>
      )}
    </div>
  );
}

const FLAG_TEXTO: Record<Flag, string> = {
  porCumplir: "Hito por cumplir",
  vencidos: "Contratos vencidos",
  saldoAlto: "Saldo de vacaciones alto",
  antecedentes: "Con antecedentes",
};

function Chip({ texto, onQuitar }: { texto: string; onQuitar: () => void }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#DBEAFE", color: "#1E3A8A", borderRadius: 999, padding: "3px 10px", fontWeight: 600 }}>
      {texto}
      <button type="button" onClick={onQuitar} title="Quitar filtro" style={{ background: "none", border: 0, color: "#1E3A8A", cursor: "pointer", fontWeight: 700, padding: 0 }}>
        ×
      </button>
    </span>
  );
}

function Kpi({
  titulo,
  valor,
  detalle,
  tono,
  activo,
  onClick,
}: {
  titulo: string;
  valor: string;
  detalle: string;
  tono?: "aviso" | "critico";
  activo?: boolean;
  onClick?: () => void;
}) {
  const acento = tono === "critico" ? "#B91C1C" : tono === "aviso" ? "#B45309" : "#0F172A";
  return (
    <div
      onClick={onClick}
      onKeyDown={onClick ? (e) => (e.key === "Enter" || e.key === " ") && onClick() : undefined}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      title={onClick ? "Clic para filtrar" : undefined}
      style={{ ...cardStyle, padding: "12px 14px", cursor: onClick ? "pointer" : "default", outline: activo ? "2px solid #1D4ED8" : "none", background: activo ? "#EFF6FF" : cardStyle.background, borderLeft: `4px solid ${tono === "critico" ? "#DC2626" : tono === "aviso" ? "#D97706" : "#2A78D6"}` }}>
      <div style={{ fontSize: 12, color: "#52514E", fontWeight: 600 }}>{titulo}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: acento, lineHeight: 1.2, marginTop: 2 }}>{valor}</div>
      <div style={{ fontSize: 11.5, color: "#64748B", marginTop: 2 }}>{detalle}</div>
    </div>
  );
}

function Card({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div style={{ ...cardStyle, padding: 14 }}>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: "#0B0B0B", marginBottom: 10 }}>{titulo}</div>
      {children}
    </div>
  );
}

/** Barras horizontales (magnitud por categoría), una sola serie, valor directo al final de cada barra. */
function BarList({
  datos,
  formato,
  vacio = "Sin datos.",
  seleccion,
  onSelect,
}: {
  datos: Array<{ label: string; valor: number; extra?: string }>;
  formato: (n: number) => string;
  vacio?: string;
  seleccion?: string | null;
  onSelect?: (label: string) => void;
}) {
  const max = Math.max(1, ...datos.map((d) => d.valor));
  if (datos.length === 0) return <div style={{ fontSize: 12.5, color: "#64748B" }}>{vacio}</div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {datos.map((d) => (
        <div
          key={d.label}
          onClick={onSelect ? () => onSelect(d.label) : undefined}
          onKeyDown={onSelect ? (e) => (e.key === "Enter" || e.key === " ") && onSelect(d.label) : undefined}
          role={onSelect ? "button" : undefined}
          tabIndex={onSelect ? 0 : undefined}
          style={{ display: "grid", gridTemplateColumns: "minmax(90px, 38%) 1fr", gap: 8, alignItems: "center", cursor: onSelect ? "pointer" : "default", opacity: seleccion && seleccion !== d.label ? 0.4 : 1 }}
          title={`${d.label}: ${formato(d.valor)}${d.extra ? ` (${d.extra})` : ""}`}>
          <div style={{ fontSize: 12, color: "#334155", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.label}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ height: 14, width: `${Math.max(1.5, (d.valor / max) * 100)}%`, background: "#2A78D6", borderRadius: "0 4px 4px 0" }} />
            <span style={{ fontSize: 12, fontWeight: 600, color: "#0B0B0B", whiteSpace: "nowrap" }}>
              {formato(d.valor)}
              {d.extra ? <span style={{ color: "#64748B", fontWeight: 400 }}> · {d.extra}</span> : null}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Columnas verticales (distribución por tramos), una sola serie. */
function ColumnChart({
  datos,
  seleccion,
  onSelect,
}: {
  datos: Array<{ label: string; valor: number }>;
  seleccion?: string | null;
  onSelect?: (label: string) => void;
}) {
  const max = Math.max(1, ...datos.map((d) => d.valor));
  const alto = 170;
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 12, height: alto + 40, paddingTop: 8 }}>
      {datos.map((d) => (
        <div
          key={d.label}
          onClick={onSelect ? () => onSelect(d.label) : undefined}
          onKeyDown={onSelect ? (e) => (e.key === "Enter" || e.key === " ") && onSelect(d.label) : undefined}
          role={onSelect ? "button" : undefined}
          tabIndex={onSelect ? 0 : undefined}
          style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%", cursor: onSelect ? "pointer" : "default", opacity: seleccion && seleccion !== d.label ? 0.4 : 1 }}
          title={`${d.label}: ${d.valor}`}>
          <span style={{ fontSize: 12, fontWeight: 600, color: "#0B0B0B", marginBottom: 4 }}>{d.valor}</span>
          <div style={{ width: "70%", maxWidth: 56, height: Math.max(2, (d.valor / max) * alto), background: "#2A78D6", borderRadius: "4px 4px 0 0" }} />
          <span style={{ fontSize: 11.5, color: "#52514E", marginTop: 6, whiteSpace: "nowrap" }}>{d.label}</span>
        </div>
      ))}
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: "#FCFCFB",
  border: "1px solid #E2E8F0",
  borderRadius: 10,
};
const kpiGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
  gap: 12,
};
const chartsGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))",
  gap: 12,
};
const fieldStyle: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4 };
const labelStyle: React.CSSProperties = { fontSize: 12, color: "#475569", fontWeight: 600 };
const selectStyle: React.CSSProperties = {
  height: 34,
  padding: "0 10px",
  border: "1px solid #CBD5E1",
  borderRadius: 8,
  fontSize: 13,
  minWidth: 170,
  background: "#fff",
};
