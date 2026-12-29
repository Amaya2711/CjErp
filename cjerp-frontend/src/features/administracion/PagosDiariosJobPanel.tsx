import { useCallback, useEffect, useMemo, useState } from "react";
import DataGridPro from "../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../components/datagrid/types";
import {
  pagoWhatsappMonitorService,
  type PagoWhatsappLogRow,
  type PagoWhatsappMonitorConfig,
} from "../../api/pagoWhatsappMonitorService";
import { getHttpErrorMessage } from "../../utils/httpError";

/** Un envío = un solicitante en un día (y plantilla/estado): agrupa los recibos que viajaron en el mismo mensaje. */
type EnvioRow = {
  key: string;
  fecha: string;
  solicitante: string;
  telefono: string;
  estado: string;
  plantilla: string;
  recibos: number;
  correlativos: string;
  totales: string;
  mensaje: string;
};

const fmtMonto = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function agruparEnvios(rows: PagoWhatsappLogRow[]): EnvioRow[] {
  const map = new Map<string, { base: PagoWhatsappLogRow; items: PagoWhatsappLogRow[] }>();
  for (const r of rows) {
    const dia = (r.fechaCreacion ?? "").slice(0, 10);
    const key = [r.idSolicitante ?? r.telefono ?? r.solicitante ?? "", dia, r.plantilla ?? "", r.estado].join("|");
    const g = map.get(key);
    if (g) g.items.push(r);
    else map.set(key, { base: r, items: [r] });
  }
  return [...map.entries()].map(([key, { base, items }]) => {
    const porMoneda = new Map<string, number>();
    for (const i of items) {
      if (i.totalPagar == null) continue;
      const m = i.moneda ?? "";
      porMoneda.set(m, (porMoneda.get(m) ?? 0) + i.totalPagar);
    }
    const fecha = items.reduce((min, i) => (i.fechaCreacion < min ? i.fechaCreacion : min), items[0].fechaCreacion);
    return {
      key,
      fecha,
      solicitante: base.solicitante ?? "",
      telefono: base.telefono ?? "",
      estado: base.estado,
      plantilla: base.plantilla ?? "",
      recibos: items.length,
      correlativos: items.map((i) => i.correlativo).sort((a, b) => a - b).join(", "),
      totales: [...porMoneda.entries()].map(([m, t]) => `${m} ${fmtMonto(t)}`.trim()).join(" | "),
      mensaje: base.mensaje ?? "",
    };
  });
}

const ESTADOS = ["", "ENVIADO", "ERROR", "SIN_TELEFONO"];

const isoHoy = (offsetDias = 0) => {
  const d = new Date(Date.now() - 5 * 3600 * 1000 + offsetDias * 86400000); // hora de Lima
  return d.toISOString().slice(0, 10);
};

/** Monitor (solo lectura) de los avisos de pago y del resumen diario por WhatsApp (dbo.PagoWhatsappLog). */
export default function PagosDiariosJobPanel() {
  const [desde, setDesde] = useState(isoHoy(-7));
  const [hasta, setHasta] = useState(isoHoy());
  const [estado, setEstado] = useState("");
  const [rows, setRows] = useState<PagoWhatsappLogRow[]>([]);
  const [config, setConfig] = useState<PagoWhatsappMonitorConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [verDetalle, setVerDetalle] = useState(false);

  const cargar = useCallback(async () => {
    setLoading(true);
    setMessage("");
    try {
      const data = await pagoWhatsappMonitorService.obtenerHistorial({ desde, hasta, estado: estado || undefined, top: 2000 });
      setRows(data.filas);
      setConfig(data.config);
    } catch (error) {
      setMessage(getHttpErrorMessage(error, "No se pudo cargar el monitor de pagos diarios."));
    } finally {
      setLoading(false);
    }
  }, [desde, hasta, estado]);

  useEffect(() => {
    void cargar();
    // Solo al abrir la pestaña: después se consulta con el botón Buscar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const envios = useMemo(() => agruparEnvios(rows), [rows]);

  const resumen = useMemo(() => {
    const count = (e: string) => envios.filter((r) => r.estado === e).length;
    return { total: envios.length, enviados: count("ENVIADO"), errores: count("ERROR"), sinTelefono: count("SIN_TELEFONO"), recibos: rows.length };
  }, [envios, rows]);

  const columnasEnvio: GridColumn<EnvioRow>[] = [
    { dataField: "fecha", caption: "Fecha / hora", dataType: "datetime", width: 150, sortOrder: "desc" },
    { dataField: "solicitante", caption: "Solicitante", minWidth: 220 },
    { dataField: "telefono", caption: "Teléfono", width: 120 },
    {
      dataField: "estado",
      caption: "Estado",
      width: 120,
      cellStyle: (value) => ({
        fontWeight: 700,
        color: value === "ENVIADO" ? "#1b7f3b" : value === "ERROR" ? "#b42318" : "#b26a00",
      }),
    },
    { dataField: "plantilla", caption: "Plantilla", width: 150 },
    { dataField: "recibos", caption: "Recibos", dataType: "number", width: 90 },
    { dataField: "totales", caption: "Total pagado", width: 180 },
  ];

  const columns: GridColumn<PagoWhatsappLogRow>[] = [
    { dataField: "fechaCreacion", caption: "Fecha / hora", dataType: "datetime", width: 150, sortOrder: "desc" },
    { dataField: "correlativo", caption: "Correlativo", dataType: "number", width: 100 },
    { dataField: "solicitante", caption: "Solicitante", minWidth: 200 },
    { dataField: "telefono", caption: "Teléfono", width: 120 },
    {
      dataField: "estado",
      caption: "Estado",
      width: 120,
      cellStyle: (value) => ({
        fontWeight: 700,
        color: value === "ENVIADO" ? "#1b7f3b" : value === "ERROR" ? "#b42318" : "#b26a00",
      }),
    },
    { dataField: "totalPagar", caption: "Total pagado", dataType: "number", width: 120, format: { type: "fixedPoint", precision: 2 } },
    { dataField: "moneda", caption: "Moneda", width: 100 },
    { dataField: "plantilla", caption: "Plantilla", width: 150 },
    { dataField: "mensaje", caption: "Mensaje / respuesta", minWidth: 320 },
  ];

  return (
    <>
      <section style={styles.card}>
        <div style={styles.filters}>
          <label style={styles.field}>Desde
            <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} style={styles.input} />
          </label>
          <label style={styles.field}>Hasta
            <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} style={styles.input} />
          </label>
          <label style={styles.field}>Estado
            <select value={estado} onChange={(e) => setEstado(e.target.value)} style={styles.input}>
              {ESTADOS.map((e) => <option key={e} value={e}>{e || "Todos"}</option>)}
            </select>
          </label>
          <button type="button" onClick={() => void cargar()} disabled={loading} style={styles.button}>
            {loading ? "Consultando…" : "Buscar"}
          </button>
        </div>

        {config ? (
          <div style={styles.info}>
            Resumen diario: <b>{config.resumenActivo ? `ACTIVO (${config.hora} hora de Lima)` : "INACTIVO (se avisa cada recibo al pagarse)"}</b>
            {" · "}Plantilla aviso: {config.plantillaAviso || "—"} · Plantilla resumen: {config.plantillaResumen || "—"}
            {!config.logDisponible ? <div style={styles.warn}>La tabla dbo.PagoWhatsappLog no existe en la BD (script Database/Finanzas/24_PagoWhatsappLog.sql sin ejecutar).</div> : null}
          </div>
        ) : null}

        <div style={styles.kpis}>
          <span>Envíos (solicitante/día): <b>{resumen.total}</b></span>
          <span style={{ color: "#1b7f3b" }}>Enviados: <b>{resumen.enviados}</b></span>
          <span style={{ color: "#b42318" }}>Con error: <b>{resumen.errores}</b></span>
          <span style={{ color: "#b26a00" }}>Sin teléfono: <b>{resumen.sinTelefono}</b></span>
          <span>Recibos incluidos: <b>{resumen.recibos}</b></span>
          <label style={{ marginLeft: "auto", cursor: "pointer" }}>
            <input type="checkbox" checked={verDetalle} onChange={(e) => setVerDetalle(e.target.checked)} /> Ver detalle por recibo
          </label>
        </div>
        {message ? <div style={styles.warn}>{message}</div> : null}
      </section>

      <section style={{ ...styles.card, marginTop: 16 }}>
        {verDetalle ? (
          <DataGridPro<PagoWhatsappLogRow>
            dataSource={rows}
            columns={columns}
            keyExpr="id"
            height="60vh"
            loading={loading}
            noDataText="No hay envíos en el rango seleccionado."
            stateStoringKey="pagos-diarios-job"
            paging={{ pageSize: 50, pageSizes: [20, 50, 100, 250] }}
          />
        ) : (
          <DataGridPro<EnvioRow>
            dataSource={envios}
            columns={columnasEnvio}
            keyExpr="key"
            height="60vh"
            loading={loading}
            noDataText="No hay envíos en el rango seleccionado."
            stateStoringKey="pagos-diarios-job-envios"
            paging={{ pageSize: 50, pageSizes: [20, 50, 100, 250] }}
          />
        )}
      </section>
    </>
  );
}

const styles = {
  card: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 16 },
  filters: { display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" as const },
  field: { display: "flex", flexDirection: "column" as const, gap: 4, fontSize: 13, fontWeight: 600, color: "#40566d" },
  input: { padding: "6px 8px", border: "1px solid #c5cedb", borderRadius: 6, fontSize: 14 },
  button: { padding: "8px 18px", background: "#1f6f8b", color: "#fff", border: 0, borderRadius: 6, fontWeight: 600, cursor: "pointer" },
  info: { marginTop: 12, fontSize: 13, color: "#40566d" },
  kpis: { display: "flex", gap: 24, marginTop: 12, fontSize: 14 },
  warn: { marginTop: 8, color: "#b42318", fontSize: 13 },
};
