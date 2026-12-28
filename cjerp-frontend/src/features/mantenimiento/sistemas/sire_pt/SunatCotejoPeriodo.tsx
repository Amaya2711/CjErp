import { useMemo, useState } from "react";
import DataGridPro from "../../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../../components/datagrid/types";
import { sunatSireService, type SunatDocumentoDetalle } from "../../../../api/sunatSirePtService";
import { getHttpErrorMessage } from "../../../../utils/httpError";

const SIMBOLO: Record<string, string> = { PEN: "S/", USD: "US$", EUR: "€" };
const simbolo = (m: string) => SIMBOLO[m] ?? m;
const money = (n: number) => n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const mesActual = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** Con responseType "blob" el cuerpo del error llega como Blob: se lee el mensaje JSON del servidor si existe. */
async function mensajeError(error: unknown, fallback: string) {
  const data = (error as { response?: { data?: unknown } })?.response?.data;
  if (data instanceof Blob) {
    try {
      const json = JSON.parse(await data.text()) as { message?: string };
      if (json?.message) return String(json.message);
    } catch {
      /* se usa el mensaje genérico */
    }
  }

  return getHttpErrorMessage(error, fallback);
}

const montoCol = (dataField: string, caption: string, width = 120) => ({
  dataField,
  caption,
  dataType: "number" as const,
  format: { type: "fixedPoint" as const, precision: 2 },
  width,
  alignment: "right" as const,
});

/**
 * Cotejo manual de un periodo contra el SIRE: (1) lista y exporta a Excel lo que ya está cargado en el ERP con los mismos datos
 * que el registro del SIRE, (2) descarga el TXT de SUNAT del mismo periodo SIN grabar nada. Cada moneda va por separado.
 */
export default function SunatCotejoPeriodo() {
  const [mes, setMes] = useState(mesActual());
  const [docs, setDocs] = useState<SunatDocumentoDetalle[] | null>(null);
  const [periodoVisto, setPeriodoVisto] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const periodo = mes.replace("-", "");

  const verCargado = async () => {
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const result = await sunatSireService.obtenerDocumentosPeriodo(periodo);
      setDocs(result);
      setPeriodoVisto(periodo);
      setMessage(result.length === 0 ? `No hay comprobantes cargados para el periodo ${periodo}.` : "");
    } catch (e) {
      setDocs(null);
      setError(getHttpErrorMessage(e, "No se pudo consultar el periodo."));
    } finally {
      setLoading(false);
    }
  };

  const descargarTxt = async (libro: "ventas" | "compras" = "ventas") => {
    setLoading(true);
    setError("");
    setMessage(`Pidiendo a SUNAT las ${libro} del periodo ${periodo}… puede tardar hasta 1 minuto. No se graba nada.`);
    try {
      const blob = await sunatSireService.descargarPropuestaTxt(periodo, libro);
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = `SIRE_propuesta_${libro}_${periodo}.txt`;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      URL.revokeObjectURL(url);
      setMessage(`Archivo del periodo ${periodo} descargado desde SUNAT (no se grabó nada en el sistema).`);
    } catch (e) {
      setMessage("");
      setError(await mensajeError(e, "No se pudo descargar el archivo de SUNAT."));
    } finally {
      setLoading(false);
    }
  };

  const totales = useMemo(() => {
    const porMoneda = new Map<string, { comprobantes: number; afecto: number; inafecto: number; igv: number; otros: number; total: number }>();
    for (const d of docs ?? []) {
      const clave = d.moneda || "SIN MONEDA";
      const t = porMoneda.get(clave) ?? { comprobantes: 0, afecto: 0, inafecto: 0, igv: 0, otros: 0, total: 0 };
      t.comprobantes += 1;
      t.afecto += d.afecto;
      t.inafecto += d.inafecto;
      t.igv += d.igv;
      t.otros += d.otros;
      t.total += d.total;
      porMoneda.set(clave, t);
    }

    return Array.from(porMoneda.entries()).sort(([a], [b]) => (a === "PEN" ? -1 : b === "PEN" ? 1 : a.localeCompare(b)));
  }, [docs]);

  const columnas = useMemo<GridColumn<SunatDocumentoDetalle>[]>(
    () => [
      { dataField: "fechaEmision", caption: "Emisión", dataType: "date", width: 100 },
      { dataField: "fechaVencimiento", caption: "Vcto/Pago", dataType: "date", width: 100, visible: false },
      { dataField: "tipoCp", caption: "Tipo", width: 60 },
      { dataField: "serieCp", caption: "Serie", width: 80 },
      { dataField: "nroCp", caption: "Número", width: 90 },
      { dataField: "nroDocIdentidad", caption: "RUC cliente", width: 120 },
      { dataField: "razonSocialCliente", caption: "Cliente", minWidth: 240 },
      montoCol("afecto", "Afecto"),
      montoCol("inafecto", "Inafecto"),
      montoCol("igv", "IGV"),
      montoCol("otros", "Otros", 100),
      montoCol("total", "Total", 130),
      { dataField: "moneda", caption: "Moneda", width: 80 },
      { dataField: "tipoCambio", caption: "T.C.", dataType: "number", width: 80, visible: false },
      { dataField: "estadoComprobante", caption: "Est.", width: 60, visible: false },
      { dataField: "carSunat", caption: "CAR SUNAT", width: 230 },
      { dataField: "archivoOrigen", caption: "Archivo de origen", width: 260, visible: false },
      { dataField: "fechaCarga", caption: "Fecha de carga", dataType: "datetime", width: 150, visible: false },
    ],
    [],
  );

  return (
    <>
      <section style={styles.section}>
        <h2 style={styles.heading}>Cotejar un periodo contra el SIRE</h2>
        <div style={styles.filtros}>
          <label style={styles.label}>
            Periodo
            <input type="month" value={mes} onChange={(event) => setMes(event.target.value)} />
          </label>
          <button type="button" disabled={loading || !mes} onClick={() => void verCargado()} style={styles.button}>
            Ver lo cargado en el ERP
          </button>
          <button type="button" disabled={loading || !mes} onClick={() => void descargarTxt("ventas")} style={styles.buttonSecondary}>
            Descargar TXT de ventas (sin grabar)
          </button>
          <button type="button" disabled={loading || !mes} onClick={() => void descargarTxt("compras")} style={styles.buttonSecondary}>
            Descargar TXT de compras (sin grabar)
          </button>
        </div>
        <ol style={styles.hint}>
          <li><strong>Ver lo cargado en el ERP:</strong> lista los comprobantes del periodo con las mismas columnas del SIRE. Use «Exportar» de la grilla para llevarlos a Excel.</li>
          <li><strong>Descargar TXT de SUNAT:</strong> baja el archivo de la propuesta del RVIE del mismo periodo directamente de SUNAT, sin guardarlo en el sistema.</li>
          <li>Compare los totales y la cantidad de comprobantes con la pantalla <em>SIRE → Registro de Ventas → Propuesta del RVIE</em> del portal.</li>
        </ol>
      </section>

      {message && <p role="status" style={styles.message}>{message}</p>}
      {error && <p role="alert" style={styles.error}>{error}</p>}

      {docs && docs.length > 0 && (
        <>
          <div style={styles.kpis}>
            {totales.map(([moneda, t]) => (
              <div key={moneda} style={styles.kpi}>
                <div style={styles.kpiTitulo}>Periodo {periodoVisto} · {moneda}</div>
                <div style={styles.kpiValor}>{simbolo(moneda)} {money(t.total)}</div>
                <div style={styles.kpiDetalle}>
                  {t.comprobantes.toLocaleString("es-PE")} comprobantes · Afecto {money(t.afecto)} · Inafecto {money(t.inafecto)} · IGV {money(t.igv)}
                  {Math.abs(t.otros) > 0.004 ? ` · Otros ${money(t.otros)}` : ""}
                </div>
              </div>
            ))}
          </div>

          <section style={styles.section}>
            <h2 style={styles.heading}>Comprobantes cargados · periodo {periodoVisto}</h2>
            <DataGridPro<SunatDocumentoDetalle>
              dataSource={docs}
              columns={columnas}
              keyExpr="carSunat"
              height={560}
              exportFileName={`ventas_cargadas_${periodoVisto}`}
              noDataText="Sin comprobantes."
            />
          </section>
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
  hint: { color: "#64748b", fontSize: 13, paddingLeft: 18, marginBottom: 0 },
  button: { background: "#1f6f8b", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  buttonSecondary: { background: "#fff", color: "#1f6f8b", border: "1px solid #1f6f8b", borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  message: { padding: 12, background: "#eef7f5", border: "1px solid #b5ded5", borderRadius: 6, marginBottom: 20 },
  error: { padding: 12, background: "#fdecea", border: "1px solid #f5b5ae", borderRadius: 6, marginBottom: 20, color: "#b42318" },
  kpis: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16, marginBottom: 20 },
  kpi: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 16 },
  kpiTitulo: { color: "#64748b", fontSize: 13 },
  kpiValor: { color: "#1f3b57", fontSize: 24, fontWeight: 700, margin: "4px 0" },
  kpiDetalle: { color: "#40566d", fontSize: 13 },
};
