import { useState } from "react";
import ConfirmDialog from "../../../../../components/base/ConfirmDialog";
import type { GridColumn } from "../../../../../components/datagrid/types";
import {
  actualizarStockDespacho,
  consultarPorDespachar,
  despacharLineas,
  listarValidadoresDespacho,
  rechazarDespacho,
  stockFaltanteDespacho,
} from "../../../../../api/logisticaDespachoService";
import type { DespachoStockFaltante, DespachoValidador } from "../../../../../models/logisticaDespacho";
import { getHttpErrorMessage } from "../../../../../utils/httpError";
import { ingresoStyles as styles } from "../ingreso/ingresoComun";
import { estilosPanel } from "./despachoUtil";
import TabLineas, { type ContextoTab, type FilaDespacho } from "./TabLineas";

const COLUMNAS: GridColumn<FilaDespacho>[] = [
  { dataField: "cantSap", caption: "Cant. SAP", dataType: "number", width: 90 },
  { dataField: "cantDesp", caption: "Cant. a despachar", dataType: "number", width: 120 },
  { dataField: "serieEd", caption: "Serie (equipos)", width: 150 },
  { dataField: "obsEd", caption: "Observación", width: 220 },
];
const EDITABLES = ["cantDesp", "serieEd", "obsEd"];

/** Foto que se enviará: la subida ahora o, si no hay, la ya registrada en la línea. */
const fotoDe = (f: FilaDespacho) => f.fotoRuta || String(f.rutaImagen ?? "").trim();

/** Lo que falta para despachar una línea (mismas reglas de la app móvil; el servidor vuelve a validar). */
function faltantes(f: FilaDespacho): string[] {
  const falta: string[] = [];
  if (!fotoDe(f)) falta.push("foto");
  if (f.esEquipo && !f.serieEd.trim()) falta.push("serie");
  if (!f.esEquipo && !(f.cantDesp > 0 && f.cantDesp <= f.cantSap)) falta.push("cantidad (mayor que 0 y hasta la cantidad SAP)");
  return falta;
}

function PanelDespachar({ ctx }: { ctx: ContextoTab }) {
  const { marcadas } = ctx;
  const [validadores, setValidadores] = useState<DespachoValidador[]>([]);
  const [idValidador, setIdValidador] = useState("");
  const [dialogo, setDialogo] = useState<"despachar" | "rechazar" | "stock" | null>(null);
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);
  // "Actualizar stock": cuando el libro no tiene el stock en Despachado se pide el stock real y se repite la acción que falló.
  const [stockFilas, setStockFilas] = useState<DespachoStockFaltante[]>([]);
  const [stockReal, setStockReal] = useState<Record<string, string>>({});
  const [stockMotivo, setStockMotivo] = useState("");
  const [accionPendiente, setAccionPendiente] = useState<"despachar" | "rechazar">("despachar");

  const incompletas = marcadas.map((f) => ({ f, falta: faltantes(f) })).filter((x) => x.falta.length > 0);

  async function abrirDespachar() {
    ctx.setError("");
    ctx.setMensaje("");
    if (marcadas.length === 0) return ctx.setError("Marque las líneas que desea despachar.");
    if (incompletas.length > 0) {
      const x = incompletas[0];
      return ctx.setError(
        `Faltan datos en ${incompletas.length} línea(s). Ej.: solicitud ${x.f.nroSolicitud} pos. ${x.f.posicion}: ${x.falta.join(", ")}.`,
      );
    }
    try {
      if (validadores.length === 0) setValidadores(await listarValidadoresDespacho());
      setIdValidador("");
      setDialogo("despachar");
    } catch (err) {
      ctx.setError(getHttpErrorMessage(err, "No se pudo cargar la lista de validadores."));
    }
  }

  function abrirRechazar() {
    ctx.setError("");
    ctx.setMensaje("");
    if (marcadas.length === 0) return ctx.setError("Marque las líneas que desea rechazar.");
    setMotivo("");
    setDialogo("rechazar");
  }

  async function despachar() {
    setBusy(true);
    ctx.setError("");
    try {
      const r = await despacharLineas(
        marcadas.map((f) => ({
          nroSolicitud: f.nroSolicitud,
          posicion: f.posicion,
          serie: f.esEquipo ? f.serieEd.trim() : undefined,
          cantidad: f.esEquipo ? undefined : f.cantDesp,
          rutaImagen: fotoDe(f),
          observacion: f.obsEd.trim() || undefined,
        })),
        Number(idValidador),
      );
      setDialogo(null);
      ctx.limpiarSeleccion();
      await ctx.recargar();
      ctx.setMensaje(`Despacho autorizado: ${r.procesadas} línea(s).${r.conDiferencia > 0 ? ` ${r.conDiferencia} con diferencia que volvió a Disponible.` : ""}`);
    } catch (err) {
      setDialogo(null);
      await manejarError(getHttpErrorMessage(err, "No se pudo autorizar el despacho."), "despachar");
    } finally {
      setBusy(false);
    }
  }

  /** Si el error es de stock insuficiente, abre el popup para declarar el stock real; si no, muestra el error. */
  async function manejarError(mensaje: string, accion: "despachar" | "rechazar") {
    if (!/stock insuficiente/i.test(mensaje)) return ctx.setError(mensaje);
    try {
      const filas = await stockFaltanteDespacho(marcadas.map((f) => ({ nroSolicitud: f.nroSolicitud, posicion: f.posicion })));
      if (filas.length === 0) return ctx.setError(mensaje);
      setStockFilas(filas);
      setStockReal({});
      setStockMotivo("Actualizar stock");
      setAccionPendiente(accion);
      setDialogo("stock");
    } catch {
      ctx.setError(mensaje);
    }
  }

  const realValido = (f: DespachoStockFaltante) => {
    const n = Number(stockReal[f.codPap]);
    return stockReal[f.codPap] !== undefined && stockReal[f.codPap].trim() !== "" && Number.isFinite(n) && n >= f.requerido;
  };

  async function actualizarStock() {
    setBusy(true);
    ctx.setError("");
    try {
      await actualizarStockDespacho(
        marcadas.map((f) => ({ nroSolicitud: f.nroSolicitud, posicion: f.posicion })),
        stockFilas.map((f) => ({ codPap: f.codPap, stockReal: Number(stockReal[f.codPap]) })),
        stockMotivo.trim(),
      );
      setDialogo(null);
    } catch (err) {
      setDialogo(null);
      ctx.setError(getHttpErrorMessage(err, "No se pudo actualizar el stock."));
      setBusy(false);
      return;
    }
    setBusy(false);
    // Con el stock ya actualizado se repite la acción que había fallado.
    if (accionPendiente === "despachar") await despachar();
    else await rechazar();
  }

  async function rechazar() {
    setBusy(true);
    ctx.setError("");
    try {
      const r = await rechazarDespacho(
        marcadas.map((f) => ({ nroSolicitud: f.nroSolicitud, posicion: f.posicion })),
        motivo.trim(),
      );
      setDialogo(null);
      ctx.limpiarSeleccion();
      await ctx.recargar();
      ctx.setMensaje(`Rechazadas: ${r.procesadas} línea(s).`);
    } catch (err) {
      setDialogo(null);
      await manejarError(getHttpErrorMessage(err, "No se pudo rechazar."), "rechazar");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div style={styles.panel}>
        <span style={{ fontSize: 12, color: "#475569", flex: 1, minWidth: 260 }}>
          Marque las líneas, suba la foto (obligatoria) de cada una y, en equipos, digite la serie; en materiales puede despachar una cantidad menor
          (la diferencia vuelve a Disponible). Despachar exige elegir al validador.
        </span>
        <button type="button" onClick={() => void abrirDespachar()} disabled={busy || marcadas.length === 0} style={styles.primary}>
          {`Despachar (${marcadas.length})`}
        </button>
        <button type="button" onClick={abrirRechazar} disabled={busy || marcadas.length === 0} style={{ ...styles.secondary, color: "#B91C1C", borderColor: "#B91C1C" }}>
          Rechazar
        </button>
      </div>

      <ConfirmDialog
        open={dialogo === "despachar"}
        title="Autorizar despacho"
        message={
          <>
            <div>{`Se despacharán ${marcadas.length} línea(s). Elija al validador que autoriza el despacho.`}</div>
            <label style={{ ...estilosPanel.campo, marginTop: 10 }}>
              Validador
              <select value={idValidador} onChange={(e) => setIdValidador(e.target.value)} style={{ ...styles.input, width: "100%" }}>
                <option value="">Seleccione…</option>
                {validadores.map((v) => (
                  <option key={v.idEmpleado} value={v.idEmpleado}>
                    {v.nombreEmpleado}
                  </option>
                ))}
              </select>
            </label>
            {validadores.length === 0 && <div style={{ marginTop: 8, color: "#991B1B", fontSize: 12 }}>No hay validadores disponibles.</div>}
          </>
        }
        confirmLabel={busy ? "Despachando…" : "Despachar"}
        confirmDisabled={busy || !idValidador}
        onConfirm={() => void despachar()}
        onCancel={() => setDialogo(null)}
      />

      <ConfirmDialog
        open={dialogo === "stock"}
        title="Actualizar stock"
        message={
          <>
            <div style={{ fontSize: 13 }}>
              El sistema no tiene registrado este stock para despachar. Indique el <b>stock real</b> de cada material (debe cubrir lo requerido); al
              confirmar se actualiza el stock con el movimiento «ACTUALIZAR STOCK» y se continúa con {accionPendiente === "despachar" ? "el despacho" : "el rechazo"}.
            </div>
            {stockFilas.map((f) => (
              <div key={f.codPap} style={{ marginTop: 10, paddingTop: 8, borderTop: "1px solid #E2E8F0" }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{`${f.codPap} · ${f.nombreMaterial ?? ""}`}</div>
                <div style={{ fontSize: 12, color: "#475569" }}>
                  {`Requerido: ${f.requerido} · En Despachado: ${f.despachado} · Aprobado: ${f.aprobado} · Disponible: ${f.disponible}`}
                </div>
                <label style={{ ...estilosPanel.campo, marginTop: 4 }}>
                  Stock real
                  <input
                    type="number"
                    min={0}
                    value={stockReal[f.codPap] ?? ""}
                    onChange={(e) => setStockReal((s) => ({ ...s, [f.codPap]: e.target.value }))}
                    style={{ ...styles.input, width: 140 }}
                  />
                </label>
                {stockReal[f.codPap] !== undefined && stockReal[f.codPap] !== "" && !realValido(f) && (
                  <div style={{ color: "#991B1B", fontSize: 12 }}>
                    {`El stock real debe ser al menos ${f.requerido}. Si no lo hay, reduzca la cantidad o rechace la línea.`}
                  </div>
                )}
              </div>
            ))}
            <label style={{ ...estilosPanel.campo, marginTop: 10 }}>
              Motivo
              <input
                value={stockMotivo}
                onChange={(e) => setStockMotivo(e.target.value)}
                maxLength={300}
                style={{ ...styles.input, width: "100%" }}
              />
            </label>
          </>
        }
        confirmLabel={busy ? "Actualizando…" : "Actualizar stock y continuar"}
        confirmDisabled={busy || !stockMotivo.trim() || stockFilas.some((f) => !realValido(f))}
        onConfirm={() => void actualizarStock()}
        onCancel={() => setDialogo(null)}
      />

      <ConfirmDialog
        open={dialogo === "rechazar"}
        title="Rechazar líneas"
        destructive
        message={
          <>
            <div>{`Se rechazarán ${marcadas.length} línea(s). Indique el motivo (obligatorio).`}</div>
            <textarea
              autoFocus
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              maxLength={500}
              rows={3}
              style={{ width: "100%", marginTop: 10, padding: 8, borderRadius: 8, border: "1px solid #CBD5E1", fontFamily: "inherit", fontSize: 14, boxSizing: "border-box" }}
            />
          </>
        }
        confirmLabel={busy ? "Rechazando…" : "Rechazar"}
        confirmDisabled={busy || !motivo.trim()}
        onConfirm={() => void rechazar()}
        onCancel={() => setDialogo(null)}
      />
    </>
  );
}

/** x Despachar: líneas en estado 3 o 4. Despacha (→ 5, con foto, serie o cantidad y validador) o rechaza (→ 6). */
export default function DespacharTab() {
  return (
    <TabLineas
      etapa="x Despachar"
      consultar={consultarPorDespachar}
      stateKey="logistica-despacho-despachar-v2"
      fotoLinea={{ tipo: "despacho", titulo: "Foto del despacho", obligatoria: true }}
      columnasEtapa={COLUMNAS}
      editables={EDITABLES}
      panel={(ctx) => <PanelDespachar ctx={ctx} />}
    />
  );
}
