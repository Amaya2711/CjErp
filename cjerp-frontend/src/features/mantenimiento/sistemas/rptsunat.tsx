import { useCallback, useEffect, useMemo, useState } from "react";
import AppPage from "../../../components/base/AppPage";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import {
  sunatSireService,
  type SunatSireConfig,
  type SunatSireEmpresa,
  type SunatSireLog,
  type SunatSirePruebaResultado,
} from "../../../api/sunatSireService";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { getConstantesPorCampo } from "../../../api/constantesService";
import SunatVentasResumen from "./SunatVentasResumen";
import SunatComprasTab from "./SunatComprasTab";
import SunatAnalisisGerencial from "./SunatAnalisisGerencial";
import SunatCotejoPeriodo from "./SunatCotejoPeriodo";

type HistorialRow = {
  id: number;
  fecha: string;
  tipo: string;
  empresa: string;
  periodos: string;
  registros: number;
  nuevos: number;
  existentes: number;
  invalidos: number;
  estado: string;
  duracion: number;
  usuario: string;
  mensaje: string;
  detalleError: string;
};

/** "2026-12" (input month) -> "202612"; vacío -> undefined (el servidor usa el periodo actual). */
const aPeriodo = (valorMes: string) => (valorMes ? valorMes.replace("-", "") : undefined);

const mesActual = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/**
 * Descarga automática del RVIE (ventas) desde la API SIRE de SUNAT y carga en dbo.CxcDocumentos (la misma carga de la pantalla
 * manual de SIRE, sin duplicar por CAR SUNAT). Job diario de Hangfire (nace INACTIVO), ejecución manual y prueba sin grabar.
 */
export default function RptSunatPage() {
  const [config, setConfig] = useState<SunatSireConfig | null>(null);
  const [history, setHistory] = useState<SunatSireLog[]>([]);
  const [active, setActive] = useState(false);
  const [time, setTime] = useState("06:00");
  const [mes, setMes] = useState(mesActual());
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [empresas, setEmpresas] = useState<Array<SunatSireEmpresa & { nombre: string }>>([]);
  const [ruc, setRuc] = useState(""); // "" = todas las empresas
  const [prueba, setPrueba] = useState<SunatSirePruebaResultado | null>(null);
  const [tab, setTab] = useState<"descarga" | "resumen" | "compras" | "gerencial" | "cotejo">("resumen");

  const applyData = useCallback((c: SunatSireConfig, h: SunatSireLog[]) => {
    setConfig(c);
    setHistory(h);
    setActive(c.activo);
    setTime(c.horaEjecucion || "06:00");
  }, []);

  const reload = useCallback(async () => {
    const [c, h] = await Promise.all([sunatSireService.obtenerConfiguracion(), sunatSireService.obtenerHistorial()]);
    applyData(c, h);
  }, [applyData]);

  // Empresas con credenciales en el servidor; el nombre sale de Constante EMPRESA_cj (Adicional = RUC, ValorIni = nombre).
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

  useEffect(() => {
    let cancelled = false;
    Promise.all([sunatSireService.obtenerConfiguracion(), sunatSireService.obtenerHistorial()])
      .then(([c, h]) => {
        if (!cancelled) applyData(c, h);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getHttpErrorMessage(error, "No se pudo cargar la configuración del job."));
      });
    return () => {
      cancelled = true;
    };
  }, [applyData]);

  const saveConfig = async () => {
    setBusy(true);
    try {
      await sunatSireService.actualizarConfiguracion({ activo: active, horaEjecucion: time });
      setMessage(active ? "Configuración guardada. El job descargará de SUNAT (todas las empresas configuradas) todos los días a la hora programada." : "Configuración guardada. El job quedó inactivo.");
      await reload();
    } catch (error) {
      setMessage(getHttpErrorMessage(error, "No se pudo guardar la configuración."));
    } finally {
      setBusy(false);
    }
  };

  const probar = async () => {
    const periodo = aPeriodo(mes) ?? aPeriodo(mesActual())!;
    setBusy(true);
    setPrueba(null);
    setMessage(`Consultando a SUNAT el periodo ${periodo} de ${ruc ? nombreEmpresa(ruc) : "la empresa principal"} (sin grabar)… puede tardar hasta 1 minuto.`);
    try {
      const result = await sunatSireService.probarVentas(periodo, ruc || undefined);
      setPrueba(result);
      setMessage(`Conexión con SUNAT correcta. Periodo ${result.periodo}: ${result.totalFilas} comprobantes (${result.nuevos} nuevos, ${result.yaExisten} ya cargados). No se grabó nada.`);
    } catch (error) {
      setMessage(getHttpErrorMessage(error, "La prueba con SUNAT falló."));
    } finally {
      setBusy(false);
    }
  };

  const ejecutar = async () => {
    const periodo = aPeriodo(mes);
    if (
      !window.confirm(
        `Se descargará de SUNAT el periodo ${periodo ?? "actual"} de ${ruc ? nombreEmpresa(ruc) : empresas.length > 1 ? "TODAS las empresas configuradas" : "la empresa configurada"} y se GRABARÁN en el sistema los comprobantes de venta que aún no estén cargados (no se duplican ni se modifican los existentes). ¿Desea continuar?`,
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const result = await sunatSireService.ejecutar(periodo, ruc || undefined);
      const previousTop = history[0]?.id ?? 0;
      setMessage(`Proceso encolado (${result.jobId}). Esperando que el servidor lo ejecute…`);
      // El job corre en segundo plano: se consulta el historial hasta que aparezca la ejecución nueva (hasta 6 min).
      for (let attempt = 0; attempt < 120; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const [c, h] = await Promise.all([sunatSireService.obtenerConfiguracion(), sunatSireService.obtenerHistorial()]);
        applyData(c, h);
        const latest = h[0];
        if (latest && latest.id > previousTop && latest.estado !== "INICIADO") {
          setMessage(`Ejecución ${latest.estado}: ${latest.mensaje || "sin detalle"}${latest.detalleError ? ` — Detalle: ${latest.detalleError}` : ""}`);
          return;
        }
      }
      setMessage(`El job ${result.jobId} sigue sin terminar tras 6 min. Pulse "Actualizar" más tarde y revise los logs de la API si queda en INICIADO.`);
    } catch (error) {
      setMessage(getHttpErrorMessage(error, "No se pudo encolar la descarga."));
    } finally {
      setBusy(false);
    }
  };

  const refresh = async () => {
    try {
      await reload();
      setMessage("Historial actualizado.");
    } catch (error) {
      setMessage(getHttpErrorMessage(error, "No se pudo actualizar."));
    }
  };

  // El historial no guarda la empresa: el RUC va al inicio de cada línea del resultado ("20524278601 202612: ...").
  // Sin RUC (ejecuciones anteriores a tener varias empresas) = la empresa principal.
  const empresaDe = useCallback(
    (item: SunatSireLog) => {
      const texto = `${item.mensaje ?? ""}\n${item.detalleError ?? ""}`;
      const rucs = Array.from(new Set(Array.from(texto.matchAll(/(?:^|\n|\| )(\d{11}) \d{6}:/g)).map((m) => m[1])));
      if (rucs.length === 0) return empresas[0] ? nombreEmpresa(empresas[0].ruc) : "";
      return rucs.map(nombreEmpresa).join(", ");
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [empresas],
  );

  const rows = useMemo<HistorialRow[]>(
    () =>
      history.map((item) => ({
        id: item.id,
        fecha: item.fechaInicioEjecucion,
        tipo: item.tipoEjecucion,
        empresa: empresaDe(item),
        periodos: item.periodos,
        registros: item.cantidadRegistros,
        nuevos: item.cantidadNuevos,
        existentes: item.cantidadExistentes,
        invalidos: item.cantidadInvalidos,
        estado: item.estado,
        duracion: item.duracionSegundos,
        usuario: item.usuario ?? "",
        mensaje: item.mensaje ?? "",
        detalleError: item.detalleError ?? "",
      })),
    [history, empresaDe],
  );

  const columns = useMemo<GridColumn<HistorialRow>[]>(
    () => [
      { dataField: "fecha", caption: "Fecha", dataType: "datetime", width: 160, sortOrder: "desc" },
      { dataField: "tipo", caption: "Tipo", width: 100 },
      { dataField: "empresa", caption: "Empresa", width: 230 },
      { dataField: "periodos", caption: "Periodos", width: 120 },
      { dataField: "registros", caption: "Comprobantes", dataType: "number", width: 110 },
      { dataField: "nuevos", caption: "Nuevos", dataType: "number", width: 80 },
      { dataField: "existentes", caption: "Ya cargados", dataType: "number", width: 100 },
      { dataField: "invalidos", caption: "Inválidos", dataType: "number", width: 80 },
      { dataField: "estado", caption: "Estado", width: 110 },
      { dataField: "duracion", caption: "Duración (s)", dataType: "number", width: 100 },
      { dataField: "usuario", caption: "Usuario", width: 110 },
      { dataField: "mensaje", caption: "Resultado", width: 360 },
      { dataField: "detalleError", caption: "Error", width: 360 },
    ],
    [],
  );

  return (
    <AppPage title="SUNAT (SIRE) automático">
      <div role="tablist" style={styles.tabs}>
        <button type="button" role="tab" aria-selected={tab === "resumen" || tab === "descarga"} onClick={() => setTab("resumen")} style={tab === "resumen" || tab === "descarga" ? styles.tabActiva : styles.tab}>
          Ventas
        </button>
        <button type="button" role="tab" aria-selected={tab === "compras"} onClick={() => setTab("compras")} style={tab === "compras" ? styles.tabActiva : styles.tab}>
          Compras
        </button>
        <button type="button" role="tab" aria-selected={tab === "gerencial"} onClick={() => setTab("gerencial")} style={tab === "gerencial" ? styles.tabActiva : styles.tab}>
          Análisis
        </button>
        {/* Pestaña «Cotejar periodo» oculta por decisión del usuario (el componente SunatCotejoPeriodo se conserva; para volver a mostrarla agregar aquí su botón con setTab("cotejo")). */}
      </div>

      {(tab === "resumen" || tab === "descarga") && (
        <div role="tablist" style={styles.subtabs}>
          {([["resumen", "Reporte de ventas"], ["descarga", "Descarga automática"]] as const).map(([k, t]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} style={tab === k ? styles.subtabActiva : styles.subtab}>
              {t}
            </button>
          ))}
        </div>
      )}

      {tab === "resumen" && <SunatVentasResumen />}
      {tab === "compras" && <SunatComprasTab />}
      {tab === "gerencial" && <SunatAnalisisGerencial />}
      {tab === "cotejo" && <SunatCotejoPeriodo />}

      {tab === "descarga" && (
      <>
      <div style={styles.grid}>
        <section style={styles.section}>
          <h2 style={styles.heading}>Estado del job</h2>
          <p><strong>Origen:</strong> API SIRE de SUNAT · propuesta del periodo de Ventas (RVIE) y de Compras (RCE), de todas las empresas con credenciales completas</p>
          <p><strong>Destino:</strong> Ventas en <code>CxcDocumentos</code> y compras en <code>CxpDocumentos</code>, sin duplicar por CAR SUNAT</p>
          <p><strong>Credenciales en el servidor:</strong> {config ? (config.credencialesConfiguradas ? "Configuradas" : "FALTAN (Sunat__Ruc, UsuarioSol, ClaveSol, ClientId, ClientSecret)") : "…"}</p>
          <p><strong>Empresas:</strong> {empresas.length ? empresas.map((e) => nombreEmpresa(e.ruc)).join(" · ") : "…"}</p>
          <p><strong>Estado:</strong> {config?.activo ? "ACTIVO" : "INACTIVO"}</p>
          <p><strong>Horario:</strong> {config?.horaEjecucion || "06:00"} - Perú (diario)</p>
          <p><strong>Último resultado:</strong> {config?.ultimoEstado || "Pendiente"}</p>
          <p>
            <strong>Último envío:</strong> {config?.ultimaCantidadRegistros ?? 0} comprobantes · {config?.ultimaCantidadNuevos ?? 0} nuevos
          </p>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>Configuración</h2>
          <label style={styles.checkLabel}>
            <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
            Job activo (ejecución diaria)
          </label>
          <label style={styles.label}>
            Hora
            <input type="time" value={time} onChange={(event) => setTime(event.target.value)} />
          </label>
          <p style={styles.hint}>Cada día procesa el mes actual y, hasta el día 10, también el anterior (SUNAT lo sigue actualizando).</p>
          <button type="button" disabled={busy} onClick={() => void saveConfig()} style={styles.button}>Guardar</button>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>Ejecución manual</h2>
          <label style={styles.label}>
            Empresa
            <select value={ruc} onChange={(event) => setRuc(event.target.value)}>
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
            <input type="month" value={mes} onChange={(event) => setMes(event.target.value)} />
          </label>
          <div style={styles.buttonRow}>
            <button type="button" disabled={busy} onClick={() => void probar()} style={styles.buttonSecondary}>Probar (sin grabar)</button>
            <button type="button" disabled={busy} onClick={() => void ejecutar()} style={styles.button}>Descargar y grabar</button>
          </div>
          <p style={styles.hint}>«Probar» solo consulta a SUNAT y muestra cuántos comprobantes serían nuevos. «Descargar y grabar» sí los guarda.</p>
        </section>
      </div>

      {message && <p role="status" style={styles.message}>{message}</p>}

      {prueba && (
        <section style={styles.section}>
          <h2 style={styles.heading}>Resultado de la prueba · periodo {prueba.periodo} · ticket {prueba.numTicket}</h2>
          <p>
            {prueba.totalFilas} comprobantes · {prueba.nuevos} nuevos · {prueba.yaExisten} ya cargados · {prueba.repetidosEnArchivo} repetidos · {prueba.invalidos} inválidos
          </p>
          <DataGridPro<SunatSirePruebaResultado["muestra"][number]>
            dataSource={prueba.muestra}
            keyExpr="linea"
            height={260}
            showGroupPanel={false}
            allowExport={false}
            columns={[
              { dataField: "fechaEmision", caption: "Emisión", dataType: "date", width: 110 },
              { dataField: "serieCp", caption: "Serie", width: 80 },
              { dataField: "nroCp", caption: "Número", width: 100 },
              { dataField: "razonSocialCliente", caption: "Cliente", width: 280 },
              { dataField: "moneda", caption: "Moneda", width: 80 },
              { dataField: "totalCp", caption: "Total", dataType: "number", width: 110 },
              { dataField: "estado", caption: "Estado", width: 100 },
            ]}
            noDataText="Sin muestra."
          />
          <p style={styles.hint}>Se muestran solo las primeras 5 filas como referencia.</p>
        </section>
      )}

      <section style={styles.section}>
        <h2 style={styles.heading}>
          Historial{" "}
          <button type="button" onClick={() => void refresh()} style={styles.linkButton}>Actualizar</button>
        </h2>
        <DataGridPro<HistorialRow>
          dataSource={rows}
          columns={columns}
          keyExpr="id"
          height={420}
          exportFileName="sunat_sire_historial"
          noDataText="Sin ejecuciones registradas."
        />
      </section>
      </>
      )}
    </AppPage>
  );
}

const styles = {
  tabs: { display: "flex", gap: 4, borderBottom: "1px solid #d8dee8", marginBottom: 20 },
  tab: { background: "transparent", color: "#40566d", border: 0, borderBottom: "3px solid transparent", padding: "10px 16px", cursor: "pointer", fontSize: 15 },
  subtabs: { display: "flex", gap: 8, marginBottom: 16 },
  subtab: { background: "#eef2f7", color: "#40566d", border: "1px solid #d8dee8", borderRadius: 6, padding: "8px 14px", cursor: "pointer" },
  subtabActiva: { background: "#1f6f8b", color: "#fff", border: "1px solid #1f6f8b", borderRadius: 6, padding: "8px 14px", cursor: "pointer", fontWeight: 600 },
  tabActiva: { background: "transparent", color: "#1f6f8b", border: 0, borderBottom: "3px solid #1f6f8b", padding: "10px 16px", cursor: "pointer", fontSize: 15, fontWeight: 600 },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 },
  section: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 20, marginBottom: 20 },
  heading: { marginTop: 0, color: "#1f3b57", fontSize: 18 },
  label: { display: "flex", flexDirection: "column" as const, gap: 6, marginBottom: 12, color: "#40566d" },
  checkLabel: { display: "flex", alignItems: "center", gap: 8, marginBottom: 12, color: "#40566d" },
  hint: { color: "#64748b", fontSize: 13 },
  buttonRow: { display: "flex", gap: 10, flexWrap: "wrap" as const },
  button: { background: "#1f6f8b", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  buttonSecondary: { background: "#fff", color: "#1f6f8b", border: "1px solid #1f6f8b", borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  linkButton: { background: "transparent", color: "#1f6f8b", border: 0, cursor: "pointer" },
  message: { padding: 12, background: "#eef7f5", border: "1px solid #b5ded5", borderRadius: 6, marginBottom: 20 },
};
