import { useState, type CSSProperties } from "react";
import { sunatSireService, type CxpImportarPendientesResultado, type CxpPendienteFila } from "../../../../api/sunatSirePtService";
import { getHttpErrorMessage } from "../../../../utils/httpError";

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Convierte una matriz (encabezado + filas) del Excel de control de pendientes en filas para la API. */
function aFilas(matriz: string[][]): CxpPendienteFila[] {
  const idxHeader = matriz.findIndex((r) => r.some((c) => norm(c ?? "") === "CARSUNAT"));
  if (idxHeader < 0) throw new Error("No se encontró el encabezado (debe incluir la columna «CAR SUNAT»). Copie también la fila de títulos.");
  const h = matriz[idxHeader].map((c) => norm(c ?? ""));
  const col = (...nombres: string[]) => h.findIndex((x) => nombres.includes(x));
  const iRuc = col("RUC");
  const iCar = col("CARSUNAT");
  const iPer = col("PERIODO");
  const iTipo = col("TIPOCPDOC", "TIPOCP");
  const iSerie = col("SERIEDELCDP", "SERIECP");
  const iNro = h.findIndex((x) => x.startsWith("NROCPODOC") || x === "NROCP");
  const iProv = col("NRODOCIDENTIDAD");
  const iObs = col("STATUS"); // primera columna STATUS (la segunda es PENDIENTE)
  if (iRuc < 0 || iCar < 0) throw new Error("Faltan las columnas «RUC» y/o «CAR SUNAT».");
  const get = (r: string[], i: number) => (i >= 0 ? String(r[i] ?? "").trim() : "");
  return matriz
    .slice(idxHeader + 1)
    .filter((r) => get(r, iRuc) && (get(r, iCar) || get(r, iNro)))
    .map((r) => {
      const obs = get(r, iObs);
      return {
        rucComprador: get(r, iRuc), carSunat: get(r, iCar), tipoCp: get(r, iTipo), serieCp: get(r, iSerie), nroCp: get(r, iNro),
        nroDocProveedor: get(r, iProv), periodo: get(r, iPer), observacion: obs === "#N/D" ? "" : obs,
      };
    });
}

/** Importa la lista de documentos pendientes de declarar (desde el Excel de control): pega las celdas o sube el archivo. */
export default function SunatImportarPendientes({ onAplicado }: { onAplicado: () => void }) {
  const [abierto, setAbierto] = useState(false);
  const [filas, setFilas] = useState<CxpPendienteFila[]>([]);
  const [resultado, setResultado] = useState<CxpImportarPendientesResultado | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");

  const preparar = (matriz: string[][]) => {
    setError("");
    setResultado(null);
    try {
      const f = aFilas(matriz);
      if (f.length === 0) throw new Error("No se encontraron filas con RUC y CAR/serie-número.");
      setFilas(f);
      return f;
    } catch (e) {
      setFilas([]);
      setError(e instanceof Error ? e.message : "No se pudo leer la lista.");
      return null;
    }
  };

  const analizar = async (f: CxpPendienteFila[]) => {
    setCargando(true);
    try {
      setResultado(await sunatSireService.importarPendientesDeclaracion(f, true));
    } catch (e) {
      setError(getHttpErrorMessage(e, "No se pudo analizar la lista."));
    } finally {
      setCargando(false);
    }
  };

  const desdeArchivo = async (file: File | undefined) => {
    if (!file) return;
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const hoja = wb.Sheets[wb.SheetNames[0]];
      const matriz = XLSX.utils.sheet_to_json<string[]>(hoja, { header: 1, raw: false, defval: "" });
      const f = preparar(matriz.map((r) => r.map((c) => String(c ?? ""))));
      if (f) void analizar(f);
    } catch (e) {
      setError(getHttpErrorMessage(e, "No se pudo leer el archivo."));
    }
  };

  const grabar = async () => {
    if (!resultado) return;
    const hasta = resultado.periodoHasta ? `${resultado.periodoHasta.slice(4)}-${resultado.periodoHasta.slice(0, 4)}` : "";
    if (!window.confirm(
      `Se dejarán ${resultado.encontradas} documentos como PENDIENTES (con su observación) y se marcarán como DECLARADOS ${resultado.aDeclarar} documentos más, ` +
      `hasta el periodo ${hasta}, con el mes de cada documento como periodo de declaración. ¿Continuar?`,
    )) return;
    setCargando(true);
    setError("");
    try {
      setResultado(await sunatSireService.importarPendientesDeclaracion(filas, false, resultado.periodoHasta ?? undefined));
      onAplicado();
    } catch (e) {
      setError(getHttpErrorMessage(e, "No se pudo grabar."));
    } finally {
      setCargando(false);
    }
  };

  if (!abierto) {
    return (
      <section style={styles.section}>
        <button type="button" style={styles.buttonSec} onClick={() => setAbierto(true)}>Importar lista de pendientes de declarar…</button>
      </section>
    );
  }

  return (
    <section style={styles.section}>
      <strong>Importar lista de pendientes de declarar</strong>
      <p style={styles.hint}>
        Suba el Excel de control (con la fila de títulos: RUC, CAR SUNAT, Periodo, TipoCP, Serie, Nro, STATUS…). Primero se muestra un informe sin grabar.
        Los documentos de la lista quedan <b>pendientes</b> con el STATUS como observación; el resto de los documentos de esas empresas hasta el mayor periodo de la lista pasa a
        <b> declarado</b> con el mes de su propio documento. Los que no coinciden por CAR se buscan por tipo, serie y número.
      </p>
      <div style={styles.fila}>
        <label style={styles.button}>
          Subir Excel…
          <input type="file" accept=".xlsx,.xls,.csv" style={{ display: "none" }} onChange={(e) => { void desdeArchivo(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <button type="button" style={styles.buttonSec} onClick={() => setAbierto(false)}>Cerrar</button>
      </div>
      {cargando && <p style={styles.hint}>Procesando…</p>}
      {error && <p role="alert" style={styles.error}>{error}</p>}
      {resultado && (
        <div style={styles.resultado}>
          <p style={{ margin: "0 0 8px" }}>{resultado.mensaje}</p>
          <ul style={{ margin: 0, paddingLeft: 18, color: "#40566d", fontSize: 13 }}>
            <li>Filas leídas: {resultado.recibidas} · encontradas: {resultado.encontradas} ({resultado.porCarSunat} por CAR, {resultado.porSerieNumero} por serie y número)</li>
            <li>Ya estaban pendientes: {resultado.yaPendientes} · estaban declaradas y pasan a pendientes: {resultado.revertidasAPendiente}</li>
            <li>Pasan a declaradas: {resultado.aDeclarar}{resultado.periodoHasta ? ` (hasta ${resultado.periodoHasta.slice(4)}-${resultado.periodoHasta.slice(0, 4)})` : ""}</li>
            <li>Empresas (RUC): {resultado.rucEmpresas.join(", ")}</li>
          </ul>
          {resultado.noEncontradas.length > 0 && (
            <details style={{ marginTop: 8 }}>
              <summary>No encontradas ({resultado.noEncontradas.length})</summary>
              <div style={{ maxHeight: 160, overflow: "auto", fontSize: 12 }}>{resultado.noEncontradas.map((n, i) => <div key={i}>{n}</div>)}</div>
            </details>
          )}
          {!resultado.grabado && (
            <button type="button" style={{ ...styles.buttonOk, marginTop: 12 }} disabled={cargando} onClick={() => void grabar()}>Grabar cambios</button>
          )}
        </div>
      )}
    </section>
  );
}

const styles: Record<string, CSSProperties> = {
  section: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 20, marginBottom: 20 },
  hint: { color: "#64748b", fontSize: 13 },
  fila: { display: "flex", gap: 12, marginTop: 10, flexWrap: "wrap", alignItems: "center" },
  button: { background: "#1f6f8b", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  buttonOk: { background: "#2e7d32", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  buttonSec: { background: "#fff", color: "#1f6f8b", border: "1px solid #1f6f8b", borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  error: { padding: 12, background: "#fdecea", border: "1px solid #f5b5ae", borderRadius: 6, color: "#b42318" },
  resultado: { marginTop: 12, padding: 12, background: "#eef7f5", border: "1px solid #b5ded5", borderRadius: 6 },
};
