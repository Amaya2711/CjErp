import { useCallback, useEffect, useState } from "react";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import { obtenerDashboardPlanta } from "../../../api/plantaService";
import type { PlantaDashboardFila } from "../../../models/planta";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { plantaStyles as styles } from "./plantaComun";

const COLUMNAS = (titulo: string): GridColumn<PlantaDashboardFila>[] => [
  { dataField: "etiqueta", caption: titulo, width: 260, allowEditing: false },
  { dataField: "lineas", caption: "Líneas", dataType: "number", width: 90, allowEditing: false },
  { dataField: "unidades", caption: "Unidades", dataType: "number", width: 100, allowEditing: false, format: { type: "fixedPoint", precision: 2 } },
  { dataField: "vencidas", caption: "Vencidas", dataType: "number", width: 90, allowEditing: false, cellStyle: (v) => (Number(v) > 0 ? { color: "#B91C1C", fontWeight: 700 } : undefined) },
];

const KPI_ETIQUETA: Record<string, string> = { TOTAL: "Total", ABIERTAS: "Abiertas", VENCIDAS: "Vencidas", CERRADAS: "Cerradas", RECHAZADAS: "Rechazadas" };
const KPI_COLOR: Record<string, string> = { VENCIDAS: "#B91C1C", CERRADAS: "#047857", RECHAZADAS: "#64748B" };

const haceUnAnio = () => {
  const d = new Date(Date.now() - 365 * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Resumen de planta (reemplaza el dashboard DevExpress DshPlanta.xml): totales, vencidas por fecha de entrega, y desglose por etapa, trabajo y cliente. */
export default function DashboardPlantaTab() {
  const [filas, setFilas] = useState<PlantaDashboardFila[]>([]);
  const [desde, setDesde] = useState(haceUnAnio());
  const [hasta, setHasta] = useState("");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true);
    setError("");
    try {
      setFilas(await obtenerDashboardPlanta(desde, hasta));
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo consultar el dashboard."));
    } finally {
      setCargando(false);
    }
  }, [desde, hasta]);

  useEffect(() => {
    void Promise.resolve().then(cargar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const de = (dimension: PlantaDashboardFila["dimension"]) => filas.filter((f) => f.dimension === dimension);
  const bloque = (dimension: PlantaDashboardFila["dimension"], titulo: string) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 420px", minWidth: 380, minHeight: 0 }}>
      <strong style={{ fontSize: 13 }}>{titulo}</strong>
      <DataGridPro<PlantaDashboardFila>
        dataSource={de(dimension)}
        columns={COLUMNAS(titulo)}
        keyExpr={(r) => `${r.dimension}|${r.etiqueta}|${r.orden}`}
        height={320}
        loading={cargando}
        paging={false}
        showSearchPanel={false}
        noDataText="Sin datos."
        exportFileName={`planta_dashboard_${dimension.toLowerCase()}`}
      />
    </div>
  );

  return (
    <div style={{ ...styles.root, overflow: "auto" }}>
      {error ? <div style={styles.error}>{error}</div> : null}
      <div style={styles.toolbar}>
        <label style={styles.check}>Desde <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} style={styles.input} /></label>
        <label style={styles.check}>Hasta <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} style={styles.input} /></label>
        <button type="button" style={styles.secondary} onClick={() => void cargar()} disabled={cargando}>{cargando ? "Cargando…" : "Actualizar"}</button>
        <span style={styles.resumen}>Líneas por fecha de solicitud · vencida = abierta con fecha de entrega pasada</span>
      </div>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {de("KPI").map((k) => (
          <div key={k.etiqueta} style={{ ...styles.panel, flexDirection: "column", alignItems: "flex-start", gap: 2, minWidth: 150 }}>
            <span style={{ fontSize: 12, color: "#64748B" }}>{KPI_ETIQUETA[k.etiqueta] ?? k.etiqueta}</span>
            <strong style={{ fontSize: 26, color: KPI_COLOR[k.etiqueta] ?? "#1F6F8B" }}>{k.lineas}</strong>
            <span style={{ fontSize: 11, color: "#64748B" }}>{k.unidades.toLocaleString("es-PE", { maximumFractionDigits: 2 })} unidades</span>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-start" }}>
        {bloque("ESTADO", "Por etapa")}
        {bloque("TRABAJO", "Abiertas por tipo de trabajo")}
        {bloque("CLIENTE", "Abiertas por cliente")}
      </div>
    </div>
  );
}
