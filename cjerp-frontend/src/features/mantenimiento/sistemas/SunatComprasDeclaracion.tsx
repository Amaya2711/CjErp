import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import { sunatSireService, type CxpDocumentoDetalle } from "../../../api/sunatSireService";
import { getHttpErrorMessage } from "../../../utils/httpError";

const SIMBOLO: Record<string, string> = { PEN: "S/", USD: "US$", EUR: "€" };
const simbolo = (m: string) => SIMBOLO[m] ?? m;
const money = (n: number) => n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const normaliza = (m?: string | null) => m || "SIN MONEDA";
const FONDO_DECLARADA = "#eaf6e6";

const mesActual = () => {
  const h = new Date();
  return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, "0")}`;
};
/** yyyyMM -> MM-yyyy (formato mes-año que se muestra). */
const mesAnio = (p?: string | null) => (p && p.length === 6 ? `${p.slice(4)}-${p.slice(0, 4)}` : "");

type Estado = "todos" | "pendientes" | "declaradas";
type Fila = CxpDocumentoDetalle & { clave: string; declaradaTxt: string; periodoDeclTxt: string };

const montoCol = (dataField: string, caption: string, width = 120) => ({
  dataField, caption, dataType: "number" as const, format: { type: "fixedPoint" as const, precision: 2 }, width, alignment: "right" as const,
});

/**
 * Declaración de compras: detalle del consolidado de compras del periodo elegido, con el control de DECLARADA ante SUNAT y el periodo (mes-año) de la declaración.
 * Se marcan de forma individual o masiva los documentos que se declaran. Los montos van en la moneda real del comprobante (sin convertir).
 */
export default function SunatComprasDeclaracion() {
  const [periodo, setPeriodo] = useState(mesActual()); // por defecto, el mes en curso
  const [periodoDecl, setPeriodoDecl] = useState(mesActual());
  const [declTocado, setDeclTocado] = useState(false); // si el usuario cambió el periodo de declaración, ya no sigue al periodo consultado
  const [empresa, setEmpresa] = useState("");
  const [moneda, setMoneda] = useState("");
  const [estado, setEstado] = useState<Estado>("todos");
  const [docs, setDocs] = useState<CxpDocumentoDetalle[]>([]);
  const [seleccion, setSeleccion] = useState<string[]>([]);
  const [cargando, setCargando] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");

  const clave = (d: { rucComprador?: string | null; carSunat: string }) => `${d.rucComprador ?? ""}|${d.carSunat}`;

  const cargar = useCallback(async (per: string) => {
    const p = per.replace("-", "");
    if (!/^\d{6}$/.test(p)) return;
    setCargando(true);
    setError("");
    try {
      setDocs(await sunatSireService.obtenerDocumentosCompras(p));
      setSeleccion([]);
    } catch (e) {
      setDocs([]);
      setError(getHttpErrorMessage(e, "No se pudo cargar el detalle de compras."));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar(periodo);
  }, [periodo, cargar]);

  const empresas = useMemo(() => Array.from(new Set(docs.map((d) => d.empresa || "SIN CLASIFICAR"))).sort(), [docs]);
  const monedas = useMemo(() => Array.from(new Set(docs.map((d) => normaliza(d.moneda)))).sort(), [docs]);

  const filas = useMemo<Fila[]>(
    () =>
      docs
        .filter((d) => (!empresa || (d.empresa || "SIN CLASIFICAR") === empresa) && (!moneda || normaliza(d.moneda) === moneda))
        .filter((d) => (estado === "todos" ? true : estado === "declaradas" ? !!d.declarada : !d.declarada))
        .map((d) => ({ ...d, clave: clave(d), declaradaTxt: d.declarada ? "SÍ" : "NO", periodoDeclTxt: mesAnio(d.periodoDeclaracion) })),
    [docs, empresa, moneda, estado],
  );

  const resumen = useMemo(() => {
    const base = docs.filter((d) => (!empresa || (d.empresa || "SIN CLASIFICAR") === empresa) && (!moneda || normaliza(d.moneda) === moneda));
    const declaradas = base.filter((d) => d.declarada).length;
    const pendientesPorMoneda = new Map<string, { n: number; total: number }>();
    for (const d of base.filter((x) => !x.declarada)) {
      const k = normaliza(d.moneda);
      const a = pendientesPorMoneda.get(k) ?? { n: 0, total: 0 };
      pendientesPorMoneda.set(k, { n: a.n + 1, total: a.total + d.total });
    }
    return { total: base.length, declaradas, pendientes: base.length - declaradas, pendientesPorMoneda: Array.from(pendientesPorMoneda.entries()) };
  }, [docs, empresa, moneda]);

  const seleccionados = useMemo(() => filas.filter((f) => seleccion.includes(f.clave)), [filas, seleccion]);

  const aplicar = async (declarar: boolean) => {
    if (seleccionados.length === 0) {
      setError("Seleccione al menos un documento.");
      return;
    }
    const pd = periodoDecl.replace("-", "");
    if (declarar && !/^\d{6}$/.test(pd)) {
      setError("Indique el periodo de la declaración (mes y año).");
      return;
    }
    const texto = declarar
      ? `¿Marcar ${seleccionados.length} documento(s) como DECLARADOS en el periodo ${mesAnio(pd)}?`
      : `¿Quitar la declaración a ${seleccionados.length} documento(s)? Volverán a estar pendientes.`;
    if (!window.confirm(texto)) return;
    setProcesando(true);
    setError("");
    setMensaje("");
    try {
      const r = await sunatSireService.declararCompras(
        seleccionados.map((f) => ({ rucComprador: f.rucComprador ?? "", carSunat: f.carSunat })),
        declarar,
        declarar ? pd : undefined,
      );
      setMensaje(r.mensaje);
      await cargar(periodo);
    } catch (e) {
      setError(getHttpErrorMessage(e, "No se pudo actualizar la declaración."));
    } finally {
      setProcesando(false);
    }
  };

  const seleccionarPendientes = () => setSeleccion(filas.filter((f) => !f.declarada).map((f) => f.clave));

  const columnas = useMemo<GridColumn<Fila>[]>(
    () => [
      { dataField: "declaradaTxt", caption: "Declarada", width: 90, alignment: "center" },
      { dataField: "periodoDeclTxt", caption: "Periodo declaración", width: 130, alignment: "center" },
      { dataField: "empresa", caption: "Empresa", width: 130 },
      { dataField: "fechaEmision", caption: "Emisión", dataType: "date", width: 100 },
      { dataField: "tipoCp", caption: "Tipo", width: 60 },
      { dataField: "serieCp", caption: "Serie", width: 80 },
      { dataField: "nroCp", caption: "Número", width: 90 },
      { dataField: "nroDocProveedor", caption: "RUC proveedor", width: 120 },
      { dataField: "razonSocialProveedor", caption: "Proveedor", minWidth: 240 },
      { dataField: "moneda", caption: "Moneda", width: 80 },
      montoCol("baseGravada", "Base gravada"),
      montoCol("noGravado", "No gravado"),
      montoCol("igv", "IGV", 110),
      montoCol("otros", "Otros", 100),
      montoCol("total", "Total", 130),
      montoCol("tipoCambio", "T.C.", 80),
      montoCol("totalSoles", "Total en soles (TC del registro)", 190),
      { dataField: "fechaDeclaracion", caption: "Fecha declaración", dataType: "date", width: 130 },
      { dataField: "usuarioDeclaracion", caption: "Declarado por", width: 120 },
      { dataField: "estadoComprobante", caption: "Est.", width: 60 },
      { dataField: "carSunat", caption: "CAR SUNAT", width: 230 },
    ],
    [],
  );

  return (
    <>
      <section style={styles.section}>
        <div style={styles.filtros}>
          <label style={styles.label}>
            Periodo
            <input
              type="month"
              value={periodo}
              onChange={(e) => {
                setPeriodo(e.target.value);
                if (!declTocado) setPeriodoDecl(e.target.value);
              }}
            />
          </label>
          <label style={styles.label}>
            Empresa
            <select value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
              <option value="">(Todas)</option>
              {empresas.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </label>
          <label style={styles.label}>
            Moneda
            <select value={moneda} onChange={(e) => setMoneda(e.target.value)}>
              <option value="">(Todas)</option>
              {monedas.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <label style={styles.label}>
            Estado
            <select value={estado} onChange={(e) => setEstado(e.target.value as Estado)}>
              <option value="todos">Todos</option>
              <option value="pendientes">Pendientes de declarar</option>
              <option value="declaradas">Declaradas</option>
            </select>
          </label>
          <button type="button" style={styles.button} disabled={cargando} onClick={() => void cargar(periodo)}>
            {cargando ? "Cargando…" : "Buscar"}
          </button>
        </div>
        <p style={styles.hint}>
          Detalle del consolidado de compras del periodo. Marque los documentos (uno o varios) y use «Declarar» con el periodo de la declaración (mes-año). Volver a descargar la propuesta de SUNAT no
          modifica este control. Los montos van en la moneda real de cada comprobante (no se convierte ni se suma entre monedas).
        </p>
      </section>

      {error && <p role="alert" style={styles.error}>{error}</p>}
      {mensaje && <p role="status" style={styles.message}>{mensaje}</p>}

      <div style={styles.kpis}>
        <div style={styles.kpi}>
          <div style={styles.kpiTitulo}>Documentos del periodo</div>
          <div style={styles.kpiValor}>{resumen.total.toLocaleString("es-PE")}</div>
          <div style={styles.kpiDetalle}>{resumen.declaradas.toLocaleString("es-PE")} declarados · {resumen.pendientes.toLocaleString("es-PE")} pendientes</div>
        </div>
        <div style={{ ...styles.kpi, background: "#edf6e8", borderColor: "#5b8c3a" }}>
          <div style={styles.kpiTitulo}>Avance de declaración</div>
          <div style={{ ...styles.kpiValor, color: "#2f6b1f" }}>{resumen.total ? `${((resumen.declaradas / resumen.total) * 100).toLocaleString("es-PE", { maximumFractionDigits: 1 })}%` : "—"}</div>
          <div style={styles.kpiDetalle}>{resumen.declaradas.toLocaleString("es-PE")} de {resumen.total.toLocaleString("es-PE")}</div>
        </div>
        {resumen.pendientesPorMoneda.map(([mon, v]) => (
          <div key={mon} style={{ ...styles.kpi, background: "#fdf1e0", borderColor: "#e08a1e" }}>
            <div style={styles.kpiTitulo}>Pendiente de declarar · {mon}</div>
            <div style={styles.kpiValor}>{simbolo(mon)} {money(v.total)}</div>
            <div style={styles.kpiDetalle}>{v.n.toLocaleString("es-PE")} documentos</div>
          </div>
        ))}
      </div>

      <section style={styles.section}>
        <div style={{ ...styles.filtros, marginBottom: 12 }}>
          <label style={styles.label}>
            Periodo de la declaración (mes-año)
            <input type="month" value={periodoDecl} onChange={(e) => { setDeclTocado(true); setPeriodoDecl(e.target.value); }} />
          </label>
          <button type="button" style={styles.buttonOk} disabled={procesando || seleccionados.length === 0} onClick={() => void aplicar(true)}>
            Declarar seleccionados ({seleccionados.length})
          </button>
          <button type="button" style={styles.buttonSec} disabled={procesando || seleccionados.length === 0} onClick={() => void aplicar(false)}>
            Quitar declaración ({seleccionados.length})
          </button>
          <button type="button" style={styles.buttonSec} disabled={procesando || cargando} onClick={seleccionarPendientes}>
            Seleccionar todos los pendientes
          </button>
          <button type="button" style={styles.buttonSec} disabled={seleccion.length === 0} onClick={() => setSeleccion([])}>
            Limpiar selección
          </button>
        </div>
        <DataGridPro<Fila>
          dataSource={filas}
          columns={columnas}
          keyExpr="clave"
          height={560}
          loading={cargando}
          selection="multiple"
          selectedKeys={seleccion}
          selectionDisabled={procesando}
          onSelectionChanged={setSeleccion}
          rowStyle={(f) => (f.declarada ? { background: FONDO_DECLARADA } : undefined)}
          showSearchPanel={false}
          allowExport
          exportFileName={`compras_declaracion_${periodo}`}
          noDataText={cargando ? "Cargando…" : "Sin compras para el periodo y los filtros elegidos."}
        />
      </section>
    </>
  );
}

const styles: Record<string, CSSProperties> = {
  section: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 20, marginBottom: 20 },
  filtros: { display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" },
  label: { display: "flex", flexDirection: "column", gap: 6, color: "#40566d" },
  hint: { color: "#64748b", fontSize: 13, marginBottom: 0 },
  button: { background: "#1f6f8b", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  buttonOk: { background: "#2e7d32", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  buttonSec: { background: "#fff", color: "#1f6f8b", border: "1px solid #1f6f8b", borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  message: { padding: 12, background: "#eef7f5", border: "1px solid #b5ded5", borderRadius: 6, marginBottom: 20 },
  error: { padding: 12, background: "#fdecea", border: "1px solid #f5b5ae", borderRadius: 6, marginBottom: 20, color: "#b42318" },
  kpis: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16, marginBottom: 20 },
  kpi: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 16 },
  kpiTitulo: { color: "#64748b", fontSize: 13 },
  kpiValor: { color: "#1f3b57", fontSize: 24, fontWeight: 700, margin: "4px 0" },
  kpiDetalle: { color: "#40566d", fontSize: 13 },
};
