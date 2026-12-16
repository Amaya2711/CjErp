import { useEffect, useMemo, useState, type CSSProperties } from "react";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import SunatComprasResumen from "./SunatComprasResumen";
import SunatComprasDeclaracion from "./SunatComprasDeclaracion";
import type { GridColumn } from "../../../components/datagrid/types";
import {
  sunatSireService,
  type CxpCargaFila,
  type CxpCargaResultado,
  type SunatSireEmpresa,
} from "../../../api/sunatSireService";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { getConstantesPorCampo } from "../../../api/constantesService";

const money = (n: number) => n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const montoCol = (dataField: string, caption: string, width = 130) => ({
  dataField,
  caption,
  dataType: "number" as const,
  format: { type: "fixedPoint" as const, precision: 2 },
  width,
  alignment: "right" as const,
});

type Vista = "resumen" | "declaracion" | "carga";

/**
 * Compras (RCE): validación y carga del txt SIRE a dbo.CxpDocumentos (independiente de ventas) y resumen por mes y proveedor.
 * Los montos van siempre en la moneda real del comprobante; el equivalente en soles (TC del registro) va en columna aparte.
 */
export default function SunatComprasTab() {
  const [vista, setVista] = useState<Vista>("resumen");
  const hoy = new Date();
  const [mes, setMes] = useState(`${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`);
  const [empresas, setEmpresas] = useState<Array<SunatSireEmpresa & { nombre: string }>>([]);
  const [ruc, setRuc] = useState(""); // "" = todas las empresas (al grabar) / principal (al probar)
  const [resultado, setResultado] = useState<CxpCargaResultado | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([sunatSireService.obtenerEmpresas(), getConstantesPorCampo("EMPRESA_cj").catch(() => [])])
      .then(([lista, constantes]) => {
        if (cancelled) return;
        setEmpresas(
          lista.map((e) => ({
            ...e,
            nombre: constantes.find((c) => String(c.adicional ?? "").trim() === e.ruc)?.valorIni?.trim() || "",
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const nombreEmpresa = (r: string) => {
    const e = empresas.find((x) => x.ruc === r);
    return e ? `${e.nombre ? `${e.nombre} · ` : ""}${e.ruc}` : r;
  };

  const procesar = async (soloAnalizar: boolean) => {
    const periodo = mes.replace("-", "");
    if (!/^\d{6}$/.test(periodo)) {
      setError("Elija un periodo válido.");
      return;
    }
    // Grabar sin empresa = todas las que tienen credenciales completas; probar sin empresa = la principal.
    const rucs = ruc ? [ruc] : soloAnalizar ? [""] : empresas.filter((e) => e.completa).map((e) => e.ruc);
    if (rucs.length === 0) rucs.push("");
    setCargando(true);
    setError("");
    setResultado(null);
    setMensaje(`Consultando a SUNAT el periodo ${periodo}${soloAnalizar ? " (sin grabar)" : ""}… puede tardar hasta 1 minuto por empresa.`);
    const resumen: string[] = [];
    const fallos: string[] = [];
    let ultimo: CxpCargaResultado | null = null;
    for (const r of rucs) {
      try {
        const res = await sunatSireService.descargarCompras(periodo, r || undefined, soloAnalizar);
        ultimo = res;
        resumen.push(`${r ? nombreEmpresa(r) : "Principal"}: ${res.mensaje}`);
      } catch (e) {
        fallos.push(`${r ? nombreEmpresa(r) : "Principal"}: ${getHttpErrorMessage(e, "No se pudo descargar las compras desde SUNAT.")}`);
      }
    }
    setResultado(rucs.length === 1 ? ultimo : null);
    setMensaje(resumen.join(" | "));
    if (fallos.length) setError(fallos.join(" | "));
    setCargando(false);
  };

  const colsFilas = useMemo<GridColumn<CxpCargaFila>[]>(
    () => [
      { dataField: "linea", caption: "Línea", dataType: "number", width: 70 },
      { dataField: "estado", caption: "Estado", width: 150 },
      { dataField: "motivo", caption: "Motivo", width: 240 },
      { dataField: "advertencia", caption: "Advertencia", width: 320 },
      { dataField: "rucComprador", caption: "RUC comprador", width: 120 },
      { dataField: "fechaEmision", caption: "Emisión", dataType: "date", width: 100 },
      { dataField: "tipoCp", caption: "Tipo", width: 60 },
      { dataField: "serieCp", caption: "Serie", width: 80 },
      { dataField: "nroCp", caption: "Número", width: 100 },
      { dataField: "nroDocProveedor", caption: "RUC/Doc proveedor", width: 130 },
      { dataField: "razonSocialProveedor", caption: "Proveedor", minWidth: 240 },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      montoCol("tipoCambio", "T.C.", 80),
      montoCol("totalCp", "Total", 130),
      { dataField: "carSunat", caption: "CAR SUNAT", width: 230 },
    ],
    [],
  );

  return (
    <>
      <div role="tablist" style={styles.subtabs}>
        {([["resumen", "Compras"], ["declaracion", "Declaración"], ["carga", "Descarga y validación"]] as const).map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={vista === k} onClick={() => setVista(k)} style={vista === k ? styles.subActiva : styles.sub}>
            {t}
          </button>
        ))}
      </div>

      {error && <div style={styles.error}>{error}</div>}
      {mensaje && <div style={styles.message}>{mensaje}</div>}

      {vista === "carga" && (
        <section style={styles.section}>
          <h2 style={styles.heading}>Compras (RCE) · descarga desde SUNAT (API SIRE)</h2>
          <p style={styles.hint}>
            Las compras se obtienen automáticamente de la API SIRE (también en la descarga diaria). Aquí puede probar un periodo sin grabar y revisar el formato (duplicados, cuadre de montos)
            o forzar la descarga y grabación. No se duplica por empresa compradora + CAR SUNAT. Cada moneda se muestra por separado.
          </p>
          <div style={styles.filtros}>
            <label style={styles.label}>
              Empresa
              <select value={ruc} onChange={(e) => setRuc(e.target.value)}>
                <option value="">{empresas.length > 1 ? "Todas las empresas (Descargar y grabar) / principal (Probar)" : "Empresa configurada"}</option>
                {empresas.map((e) => (
                  <option key={e.ruc} value={e.ruc} disabled={!e.completa}>
                    {nombreEmpresa(e.ruc)}{e.completa ? "" : " (credenciales incompletas)"}
                  </option>
                ))}
              </select>
            </label>
            <label style={styles.label}>
              Periodo
              <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
            </label>
            <button type="button" style={styles.buttonSec2} disabled={cargando} onClick={() => void procesar(true)}>
              Probar (sin grabar)
            </button>
            <button type="button" style={styles.button} disabled={cargando} onClick={() => void procesar(false)}>
              Descargar y grabar
            </button>
          </div>
          <p style={styles.hint}>«Probar» solo consulta a SUNAT y muestra cuántos comprobantes serían nuevos. «Descargar y grabar» sí los guarda.</p>

          {resultado && (
            <>
              <p style={styles.hint}>
                Filas {resultado.totalFilas} · nuevas {resultado.nuevos} · ya existentes {resultado.yaExisten} · repetidas en archivo {resultado.repetidosEnArchivo} · inválidas{" "}
                {resultado.invalidos} · con advertencia {resultado.conAdvertencia} · periodos {resultado.periodos.join(", ") || "—"} · RUC comprador{" "}
                {resultado.rucsComprador.join(", ") || "—"}
              </p>
              <div style={styles.kpis}>
                {resultado.totales.map((t) => (
                  <div key={`${t.rucComprador}|${t.moneda}`} style={styles.kpi}>
                    <div style={{ color: "#64748b", fontSize: 13 }}>{t.rucComprador} · {t.moneda}</div>
                    <strong style={{ fontSize: 20 }}>{money(t.total)}</strong>
                    <div style={{ color: "#64748b", fontSize: 13 }}>{t.comprobantes} comprobantes</div>
                  </div>
                ))}
              </div>
              <DataGridPro<CxpCargaFila>
                dataSource={resultado.filas}
                columns={colsFilas}
                keyExpr="linea"
                height={460}
                showGroupPanel={false}
                showSearchPanel={false}
                showFilterRow={false}
                exportFileName="compras_validacion"
                noDataText="Sin filas."
              />
            </>
          )}
        </section>
      )}

      {vista === "resumen" && <SunatComprasResumen />}
      {vista === "declaracion" && <SunatComprasDeclaracion />}
    </>
  );
}

const styles: Record<string, CSSProperties> = {
  subtabs: { display: "flex", gap: 8, marginBottom: 16 },
  sub: { background: "#fff", color: "#40566d", border: "1px solid #d8dee8", borderRadius: 6, padding: "7px 12px", cursor: "pointer" },
  subActiva: { background: "#1f6f8b", color: "#fff", border: "1px solid #1f6f8b", borderRadius: 6, padding: "7px 12px", cursor: "pointer" },
  section: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 20, marginBottom: 20 },
  heading: { marginTop: 0, color: "#1f3b57", fontSize: 18 },
  filtros: { display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" },
  label: { display: "flex", flexDirection: "column", gap: 6, color: "#40566d" },
  hint: { color: "#64748b", fontSize: 13 },
  button: { background: "#1f6f8b", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  buttonSec2: { background: "#fff", color: "#1f6f8b", border: "1px solid #1f6f8b", borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  buttonSec: { background: "#2e7d32", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  message: { padding: 12, background: "#eef7f5", border: "1px solid #b5ded5", borderRadius: 6, marginBottom: 20 },
  error: { padding: 12, background: "#fdecea", border: "1px solid #f5b5ae", borderRadius: 6, marginBottom: 20, color: "#b42318" },
  kpis: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, margin: "12px 0" },
  kpi: { background: "#f8fafc", border: "1px solid #d8dee8", borderRadius: 8, padding: 12 },
};
