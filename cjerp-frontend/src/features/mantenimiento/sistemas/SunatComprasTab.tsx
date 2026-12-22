import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import SunatComprasResumen from "./SunatComprasResumen";
import SunatComprasDeclaracion from "./SunatComprasDeclaracion";
import type { GridColumn } from "../../../components/datagrid/types";
import {
  sunatSireService,
  type CxpCargaFila,
  type CxpCargaResultado,
  type SunatSireEmpresa,
  type SunatSireLog,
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

type HistorialCompra = {
  clave: string;
  fecha: string;
  tipo: string;
  empresa: string;
  periodo: string;
  filas: number | null;
  nuevas: number | null;
  yaCargadas: number | null;
  invalidas: number | null;
  estado: string;
  usuario: string;
  duracion: number;
  detalle: string;
};

/**
 * El historial de SIRE es compartido con ventas (el job diario baja ventas y compras juntos). Cada ejecución guarda una línea por
 * empresa y periodo en «Resultado» ("RUC periodo COMPRAS: n filas, …") y los fallos en «Error»: aquí se extraen solo las de compras.
 */
function filasHistorialCompras(historial: SunatSireLog[], nombreEmpresa: (ruc: string) => string, rucPrincipal: string): HistorialCompra[] {
  const out: HistorialCompra[] = [];
  const reLinea = /^(?:(\d{11}) )?(\d{6}) COMPRAS: (.*)$/;
  for (const h of historial) {
    const porClave = new Map<string, HistorialCompra>();
    const base = (ruc: string, periodo: string): HistorialCompra =>
      porClave.get(`${ruc}|${periodo}`) ?? {
        clave: `${h.id}|${ruc}|${periodo}`,
        fecha: h.fechaInicioEjecucion,
        tipo: h.tipoEjecucion,
        empresa: nombreEmpresa(ruc || rucPrincipal),
        periodo,
        filas: null, nuevas: null, yaCargadas: null, invalidas: null,
        estado: h.estado === "INICIADO" ? "EN PROCESO" : "",
        usuario: h.usuario ?? "",
        duracion: h.duracionSegundos,
        detalle: "",
      };
    const guardar = (f: HistorialCompra, ruc: string, periodo: string) => porClave.set(`${ruc}|${periodo}`, f);

    for (const parte of (h.mensaje ?? "").split(" | ")) {
      const m = reLinea.exec(parte.trim());
      if (!m) continue;
      const f = base(m[1] ?? "", m[2]);
      const num = /^(\d+) filas, (\d+) nuevas, (\d+) ya cargadas, (\d+) invalidas/.exec(m[3]);
      if (num) {
        f.filas = Number(num[1]); f.nuevas = Number(num[2]); f.yaCargadas = Number(num[3]); f.invalidas = Number(num[4]);
        f.estado = Number(num[4]) > 0 ? "CON INVÁLIDOS" : "COMPLETADO";
        f.detalle = parte.trim();
      } else if (/en proceso/i.test(m[3])) {
        f.estado = "EN PROCESO";
      }
      guardar(f, m[1] ?? "", m[2]);
    }
    for (const linea of (h.detalleError ?? "").split(/\r?\n/)) {
      const m = reLinea.exec(linea.trim());
      if (!m) continue;
      const f = base(m[1] ?? "", m[2]);
      f.estado = "ERROR";
      f.detalle = m[3];
      guardar(f, m[1] ?? "", m[2]);
    }
    for (const f of porClave.values()) {
      if (!f.estado) f.estado = h.estado;
      out.push(f);
    }
  }
  return out;
}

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
  const [historial, setHistorial] = useState<SunatSireLog[]>([]);
  const [historialError, setHistorialError] = useState("");

  const cargarHistorial = useCallback(async () => {
    try {
      setHistorial(await sunatSireService.obtenerHistorial(300));
      setHistorialError("");
    } catch (e) {
      setHistorialError(getHttpErrorMessage(e, "No se pudo cargar el historial de descargas."));
    }
  }, []);

  useEffect(() => {
    if (vista === "carga") void cargarHistorial();
  }, [vista, cargarHistorial]);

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
    if (!soloAnalizar) void cargarHistorial();
  };

  const filasHistorial = useMemo(
    () => filasHistorialCompras(historial, nombreEmpresa, empresas[0]?.ruc ?? ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [historial, empresas],
  );

  const colsHistorial = useMemo<GridColumn<HistorialCompra>[]>(
    () => [
      { dataField: "fecha", caption: "Fecha", dataType: "datetime", width: 160, sortOrder: "desc" },
      { dataField: "tipo", caption: "Tipo", width: 100 },
      { dataField: "empresa", caption: "Empresa", width: 230 },
      { dataField: "periodo", caption: "Periodo", width: 90 },
      { dataField: "filas", caption: "Comprobantes", dataType: "number", width: 110 },
      { dataField: "nuevas", caption: "Nuevos", dataType: "number", width: 80 },
      { dataField: "yaCargadas", caption: "Ya cargados", dataType: "number", width: 100 },
      { dataField: "invalidas", caption: "Inválidos", dataType: "number", width: 80 },
      { dataField: "estado", caption: "Estado", width: 130 },
      { dataField: "duracion", caption: "Duración (s)", dataType: "number", width: 100 },
      { dataField: "usuario", caption: "Usuario", width: 110 },
      { dataField: "detalle", caption: "Resultado / error", width: 420 },
    ],
    [],
  );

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

      {vista === "carga" && (
        <section style={styles.section}>
          <h2 style={styles.heading}>
            Historial de descargas de compras{" "}
            <button type="button" onClick={() => void cargarHistorial()} style={styles.linkBtn}>Actualizar</button>
          </h2>
          <p style={styles.hint}>
            Incluye la descarga diaria automática y las manuales («Descargar y grabar»; las pruebas sin grabar no se registran). Una fila por empresa y periodo; el estado
            indica si se completó, si hubo comprobantes inválidos o si falló. El historial se comparte con ventas: aquí solo se ven las líneas de compras.
          </p>
          {historialError && <div style={styles.error}>{historialError}</div>}
          <DataGridPro<HistorialCompra>
            dataSource={filasHistorial}
            columns={colsHistorial}
            keyExpr="clave"
            height={420}
            exportFileName="sunat_sire_compras_historial"
            noDataText="Sin descargas de compras registradas."
          />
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
  linkBtn: { background: "transparent", color: "#1f6f8b", border: 0, cursor: "pointer", fontSize: 13 },
  buttonSec: { background: "#2e7d32", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  message: { padding: 12, background: "#eef7f5", border: "1px solid #b5ded5", borderRadius: 6, marginBottom: 20 },
  error: { padding: 12, background: "#fdecea", border: "1px solid #f5b5ae", borderRadius: 6, marginBottom: 20, color: "#b42318" },
  kpis: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, margin: "12px 0" },
  kpi: { background: "#f8fafc", border: "1px solid #d8dee8", borderRadius: 8, padding: 12 },
};
