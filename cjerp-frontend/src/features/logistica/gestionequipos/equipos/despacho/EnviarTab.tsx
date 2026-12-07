import { useState } from "react";
import ConfirmDialog from "../../../../../components/base/ConfirmDialog";
import type { GridColumn } from "../../../../../components/datagrid/types";
import { consultarPorEnviar, registrarEnvioLineas } from "../../../../../api/logisticaDespachoService";
import { getHttpErrorMessage } from "../../../../../utils/httpError";
import { ingresoStyles as styles } from "../ingreso/ingresoComun";
import { FotoGeneral, SelectorAgencia, type FotoSubida } from "./PanelComun";
import { estilosPanel, horaActual, hoyIso } from "./despachoUtil";
import TabLineas, { type ContextoTab, type FilaDespacho } from "./TabLineas";

const COLUMNAS: GridColumn<FilaDespacho>[] = [
  { dataField: "cantSap", caption: "Cant. despachada", dataType: "number", width: 120 },
  { dataField: "serie", caption: "Serie", width: 140 },
  { dataField: "fechaDespacho", caption: "F. despacho", width: 100, calculateCellValue: (r) => String(r.fechaDespacho ?? "").slice(0, 10) },
];

function PanelEnviar({ ctx }: { ctx: ContextoTab }) {
  const { marcadas } = ctx;
  const [guia, setGuia] = useState<FotoSubida | null>(null);
  const [nroGuia, setNroGuia] = useState("");
  const [idAgencia, setIdAgencia] = useState<number | null>(null);
  const [monto, setMonto] = useState("");
  const [fecha, setFecha] = useState(hoyIso);
  const [hora, setHora] = useState(horaActual);
  const [descripcion, setDescripcion] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [busy, setBusy] = useState(false);

  const montoNum = Number(monto.replace(",", "."));
  const montoValido = monto.trim() !== "" && Number.isFinite(montoNum) && montoNum >= 0;

  const faltan: string[] = [];
  if (marcadas.length === 0) faltan.push("marcar las líneas a enviar");
  if (!nroGuia.trim()) faltan.push("el número de guía");
  if (!idAgencia) faltan.push("la agencia");
  if (!montoValido) faltan.push("el valor de la guía (cero o mayor)");
  if (!fecha || !hora) faltan.push("la fecha y la hora del envío");
  if (!guia) faltan.push("la foto de la guía");

  function abrirConfirmar() {
    ctx.setError("");
    ctx.setMensaje("");
    if (new Date(`${fecha}T${hora}`).getTime() > Date.now()) return ctx.setError("La fecha y hora del envío no pueden ser futuras.");
    setConfirmar(true);
  }

  async function registrar() {
    if (!idAgencia || !guia) return;
    setBusy(true);
    ctx.setError("");
    try {
      const r = await registrarEnvioLineas({
        items: marcadas.map((f) => ({ nroSolicitud: f.nroSolicitud, posicion: f.posicion, imagen: f.fotoRuta || undefined })),
        nroGuia: nroGuia.trim(),
        idAgencia,
        monto: montoNum,
        fechaEnvio: fecha,
        horaEnvio: hora,
        descripcion: descripcion.trim() || undefined,
        imagenGuia: guia.ruta,
      });
      setConfirmar(false);
      ctx.limpiarSeleccion();
      setNroGuia("");
      setMonto("");
      setDescripcion("");
      setFecha(hoyIso());
      setHora(horaActual());
      setGuia(null);
      await ctx.recargar();
      ctx.setMensaje(`Envío registrado: ${r.procesadas} línea(s) pasaron a enviado a campo.`);
    } catch (err) {
      setConfirmar(false);
      ctx.setError(getHttpErrorMessage(err, "No se pudo registrar el envío."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ ...styles.panel, flexDirection: "column", alignItems: "stretch" }}>
      <div style={estilosPanel.fila}>
        <label style={estilosPanel.campo}>
          Nro. de guía
          <input value={nroGuia} maxLength={40} autoComplete="off" disabled={busy} onChange={(e) => setNroGuia(e.target.value)} style={{ ...styles.input, width: 160 }} />
        </label>
        <SelectorAgencia idAgencia={idAgencia} onChange={setIdAgencia} disabled={busy} />
        <label style={estilosPanel.campo}>
          Valor de la guía
          <input value={monto} inputMode="decimal" placeholder="0.00" disabled={busy} onChange={(e) => setMonto(e.target.value)} style={{ ...styles.input, width: 100 }} />
        </label>
        <label style={estilosPanel.campo}>
          Fecha de envío
          <input type="date" value={fecha} max={hoyIso()} disabled={busy} onChange={(e) => setFecha(e.target.value)} style={styles.input} />
        </label>
        <label style={estilosPanel.campo}>
          Hora
          <input type="time" value={hora} disabled={busy} onChange={(e) => setHora(e.target.value)} style={styles.input} />
        </label>
      </div>
      <div style={estilosPanel.fila}>
        <label style={{ ...estilosPanel.campo, flex: 1, minWidth: 260 }}>
          Descripción (opcional)
          <input value={descripcion} maxLength={1000} disabled={busy} onChange={(e) => setDescripcion(e.target.value)} style={styles.input} />
        </label>
        <FotoGeneral tipo="guia" valor={guia} onChange={setGuia} etiqueta="Foto de la guía (obligatoria)" nroGuia={nroGuia} requiereGuia disabled={busy} />
        <button type="button" disabled={busy || faltan.length > 0} onClick={abrirConfirmar} style={styles.primary}>
          {`Registrar envío (${marcadas.length})`}
        </button>
      </div>
      {marcadas.length > 0 && faltan.length > 0 && <div style={estilosPanel.aviso}>Para registrar falta: {faltan.join("; ")}.</div>}

      <ConfirmDialog
        open={confirmar}
        title="Registrar envío"
        message={`¿Registrar la guía ${nroGuia.trim()} para ${marcadas.length} línea(s)? Pasarán a «enviado a campo». Quien envía es el usuario de la sesión; no requiere validador.`}
        confirmLabel={busy ? "Registrando…" : "Registrar"}
        confirmDisabled={busy}
        onConfirm={() => void registrar()}
        onCancel={() => setConfirmar(false)}
      />
    </div>
  );
}

/** x Enviar: líneas despachadas (estado 5). Registra la guía de remisión y las pasa a «enviado a campo» (→ 11). */
export default function EnviarTab() {
  return (
    <TabLineas
      etapa="x Enviar"
      consultar={consultarPorEnviar}
      stateKey="logistica-despacho-enviar-v2"
      fotoLinea={{ tipo: "envio", titulo: "Foto de envío (opcional)", obligatoria: false }}
      columnasEtapa={COLUMNAS}
      panel={(ctx) => <PanelEnviar ctx={ctx} />}
    />
  );
}
