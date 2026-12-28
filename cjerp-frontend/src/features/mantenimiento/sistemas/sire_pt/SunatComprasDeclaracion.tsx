import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import DataGridPro from "../../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../../components/datagrid/types";
import { sunatSireService, type CxpDocumentoDetalle } from "../../../../api/sunatSirePtService";
import SunatImportarPendientes from "./SunatImportarPendientes";
import { hasFullPageActionAccess } from "../../../../utils/authStorage";
import { getHttpErrorMessage } from "../../../../utils/httpError";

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
type Fila = CxpDocumentoDetalle & { clave: string; declaradaTxt: string; periodoDeclTxt: string; periodoTxt: string };
type Modo = "periodo" | "pendientes";

const montoCol = (dataField: string, caption: string, width = 120) => ({
  dataField, caption, dataType: "number" as const, format: { type: "fixedPoint" as const, precision: 2 }, width, alignment: "right" as const,
});

/**
 * Declaración de compras: detalle del consolidado de compras del periodo elegido, con el control de DECLARADA ante SUNAT y el periodo (mes-año) de la declaración.
 * Se marcan de forma individual o masiva los documentos que se declaran. Los montos van en la moneda real del comprobante (sin convertir).
 */
/** Lista de meses yyyyMM entre desde y hasta (inclusive); vacía si hasta < desde o supera 24 meses. */
function rangoMeses(desde: string, hasta: string): string[] {
  if (!/^\d{6}$/.test(desde) || !/^\d{6}$/.test(hasta)) return [];
  const r: string[] = [];
  let a = Number(desde.slice(0, 4)), m = Number(desde.slice(4));
  const fin = Number(hasta.slice(0, 4)) * 12 + Number(hasta.slice(4));
  while (a * 12 + m <= fin && r.length <= 24) {
    r.push(`${a}${String(m).padStart(2, "0")}`);
    if (++m > 12) { m = 1; a++; }
  }
  return r.length > 24 ? [] : r;
}

export default function SunatComprasDeclaracion() {
  const [modo, setModo] = useState<Modo>("periodo"); // periodo = un mes; pendientes = todos los pendientes de cualquier periodo
  const [periodo, setPeriodo] = useState(mesActual()); // por defecto, el mes en curso
  const [periodoHasta, setPeriodoHasta] = useState(mesActual()); // fin del rango de meses consultado
  const [periodoDecl, setPeriodoDecl] = useState(mesActual());
  const [declPorDoc, setDeclPorDoc] = useState(true); // true = cada documento se declara en el mes de su propio periodo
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

  const cargar = useCallback(async (per: string, m: Modo = modo) => {
    const p = per.replace("-", "");
    if (m === "periodo" && !/^\d{6}$/.test(p)) return;
    setCargando(true);
    setError("");
    try {
      if (m === "pendientes") {
        setDocs(await sunatSireService.obtenerDocumentosPendientes());
      } else {
        const meses = rangoMeses(p, periodoHasta.replace("-", ""));
        if (meses.length === 0) { setDocs([]); setError("El periodo «hasta» no puede ser anterior al «desde» (máximo 24 meses)."); return; }
        const partes = await Promise.all(meses.map((x) => sunatSireService.obtenerDocumentosCompras(x)));
        setDocs(partes.flat());
      }
      setSeleccion([]);
    } catch (e) {
      setDocs([]);
      setError(getHttpErrorMessage(e, "No se pudo cargar el detalle de compras."));
    } finally {
      setCargando(false);
    }
  }, [modo, periodoHasta]);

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
        .map((d) => ({ ...d, clave: clave(d), declaradaTxt: d.declarada ? "SÍ" : "NO", periodoDeclTxt: mesAnio(d.periodoDeclaracion), periodoTxt: mesAnio(d.periodo) })),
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
    if (declarar && !declPorDoc && !/^\d{6}$/.test(pd)) {
      setError("Indique el periodo de la declaración (mes y año).");
      return;
    }
    const texto = declarar
      ? `¿Marcar ${seleccionados.length} documento(s) como DECLARADOS en ${declPorDoc ? "el mes de cada documento" : `el periodo ${mesAnio(pd)}`}?`
      : `¿Quitar la declaración a ${seleccionados.length} documento(s)? Volverán a estar pendientes.`;
    if (!window.confirm(texto)) return;
    setProcesando(true);
    setError("");
    setMensaje("");
    try {
      // Declarar con el mes de cada documento = una llamada por mes; si no, una sola con el periodo elegido.
      const grupos = new Map<string, Fila[]>();
      for (const f of seleccionados) {
        const k = declarar ? (declPorDoc ? (f.periodo ?? "") : pd) : "";
        grupos.set(k, [...(grupos.get(k) ?? []), f]);
      }
      if (declarar && Array.from(grupos.keys()).some((k) => !/^\d{6}$/.test(k))) {
        setError("Hay documentos sin periodo válido.");
        return;
      }
      let ultimo = "";
      for (const [k, lista] of grupos) {
        const r = await sunatSireService.declararCompras(
          lista.map((f) => ({ rucComprador: f.rucComprador ?? "", carSunat: f.carSunat })),
          declarar,
          declarar ? k : undefined,
        );
        ultimo = r.mensaje;
      }
      setMensaje(grupos.size > 1 ? `${ultimo} (${grupos.size} meses procesados)` : ultimo);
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
      { dataField: "periodoTxt", caption: "Periodo", width: 90, alignment: "center" },
      { dataField: "declaradaTxt", caption: "Declarada", width: 90, alignment: "center" },
      { dataField: "periodoDeclTxt", caption: "Periodo declaración", width: 130, alignment: "center" },
      { dataField: "observacionDeclaracion", caption: "Observación", width: 150 },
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
        <div style={{ ...styles.filtros, marginBottom: 12 }}>
          <button type="button" style={modo === "periodo" ? styles.button : styles.buttonSec} onClick={() => { setModo("periodo"); setEstado("todos"); }}>Por periodo</button>
          <button type="button" style={modo === "pendientes" ? styles.button : styles.buttonSec} onClick={() => { setModo("pendientes"); setEstado("pendientes"); }}>Pendientes de todos los periodos</button>
        </div>
        <div style={styles.filtros}>
          {modo === "periodo" && <label style={styles.label}>
            Periodo desde
            <input
              type="month"
              value={periodo}
              onChange={(e) => {
                setPeriodo(e.target.value);
                if (e.target.value > periodoHasta) setPeriodoHasta(e.target.value);
                if (!declTocado) setPeriodoDecl(e.target.value);
              }}
            />
          </label>}
          {modo === "periodo" && <label style={styles.label}>
            Hasta
            <input type="month" value={periodoHasta} min={periodo} onChange={(e) => setPeriodoHasta(e.target.value)} />
          </label>}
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
          {modo === "periodo" && <label style={styles.label}>
            Estado
            <select value={estado} onChange={(e) => setEstado(e.target.value as Estado)}>
              <option value="todos">Todos</option>
              <option value="pendientes">Pendientes de declarar</option>
              <option value="declaradas">Declaradas</option>
            </select>
          </label>}
          <button type="button" style={styles.button} disabled={cargando} onClick={() => void cargar(periodo)}>
            {cargando ? "Cargando…" : "Buscar"}
          </button>
        </div>
        <p style={styles.hint}>
          Detalle del consolidado de compras del periodo. Marque los documentos (uno o varios) y use «Declarar» con el periodo de la declaración (mes-año). Volver a descargar la propuesta de SUNAT no
          modifica este control. Los montos van en la moneda real de cada comprobante (no se convierte ni se suma entre monedas).
        </p>
      </section>

      {hasFullPageActionAccess() && <SunatImportarPendientes onAplicado={() => void cargar(periodo)} />}

      {error && <p role="alert" style={styles.error}>{error}</p>}
      {mensaje && <p role="status" style={styles.message}>{mensaje}</p>}

      <div style={styles.kpis}>
        <div style={styles.kpi}>
          <div style={styles.kpiTitulo}>{modo === "pendientes" ? "Documentos pendientes (todos los periodos)" : "Documentos del periodo"}</div>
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
            Periodo de la declaración
            <select value={declPorDoc ? "doc" : "fijo"} onChange={(e) => setDeclPorDoc(e.target.value === "doc")}>
              <option value="doc">Mes de cada documento</option>
              <option value="fijo">Un mes fijo…</option>
            </select>
          </label>
          {!declPorDoc && <label style={styles.label}>
            Mes-año
            <input type="month" value={periodoDecl} onChange={(e) => { setDeclTocado(true); setPeriodoDecl(e.target.value); }} />
          </label>}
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
          exportFileName={modo === "pendientes" ? "compras_pendientes_declarar" : `compras_declaracion_${periodo}_${periodoHasta}`}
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
