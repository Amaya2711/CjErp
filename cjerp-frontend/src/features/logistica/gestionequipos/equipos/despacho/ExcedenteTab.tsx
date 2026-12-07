import { useState } from "react";
import ConfirmDialog from "../../../../../components/base/ConfirmDialog";
import type { GridColumn } from "../../../../../components/datagrid/types";
import { consultarExcedentes, registrarExcedenteLineas } from "../../../../../api/logisticaDespachoService";
import { getHttpErrorMessage } from "../../../../../utils/httpError";
import { ingresoStyles as styles } from "../ingreso/ingresoComun";
import { FotoGeneral, SelectorAgencia, type FotoSubida } from "./PanelComun";
import { estilosPanel } from "./despachoUtil";
import TabLineas, { type ContextoTab, type FilaDespacho } from "./TabLineas";

const COLUMNAS: GridColumn<FilaDespacho>[] = [
  { dataField: "cantSap", caption: "Cant. excedente", dataType: "number", width: 120 },
  { dataField: "serie", caption: "Serie", width: 140 },
  { dataField: "observacion", caption: "Observación", width: 220 },
];

function PanelExcedente({ ctx }: { ctx: ContextoTab }) {
  const { marcadas } = ctx;
  const [foto, setFoto] = useState<FotoSubida | null>(null);
  const [nroGuia, setNroGuia] = useState("");
  const [idAgencia, setIdAgencia] = useState<number | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [busy, setBusy] = useState(false);

  // Cada línea necesita su foto o, si no la tiene, la foto general.
  const sinFotoPropia = marcadas.filter((f) => !f.fotoRuta).length;
  const faltan: string[] = [];
  if (marcadas.length === 0) faltan.push("marcar las líneas con excedente");
  if (!nroGuia.trim()) faltan.push("el número de la guía de retorno");
  if (!idAgencia) faltan.push("la agencia de retorno");
  if (marcadas.length > 0 && !foto && sinFotoPropia > 0) faltan.push(`la foto del excedente de ${sinFotoPropia} línea(s) (columna de foto) o una foto general`);

  async function registrar() {
    if (!idAgencia) return;
    setBusy(true);
    ctx.setError("");
    try {
      const r = await registrarExcedenteLineas({
        items: marcadas.map((f) => ({ nroSolicitud: f.nroSolicitud, posicion: f.posicion, imagen: f.fotoRuta || undefined })),
        nroGuia: nroGuia.trim(),
        idAgencia,
        imagenExcedente: foto?.ruta,
      });
      setConfirmar(false);
      ctx.limpiarSeleccion();
      setNroGuia("");
      setFoto(null);
      await ctx.recargar();
      ctx.setMensaje(`Excedente registrado: ${r.procesadas} línea(s) pasaron a recojo de excedentes.`);
    } catch (err) {
      setConfirmar(false);
      ctx.setError(getHttpErrorMessage(err, "No se pudo registrar el excedente."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ ...styles.panel, flexDirection: "column", alignItems: "stretch" }}>
      <div style={estilosPanel.fila}>
        <label style={estilosPanel.campo}>
          Guía de retorno
          <input value={nroGuia} maxLength={40} autoComplete="off" disabled={busy} onChange={(e) => setNroGuia(e.target.value)} style={{ ...styles.input, width: 160 }} />
        </label>
        <SelectorAgencia idAgencia={idAgencia} onChange={setIdAgencia} disabled={busy} rucObligatorio />
        <FotoGeneral tipo="excedente" valor={foto} onChange={setFoto} etiqueta="Foto general (opcional)" nroGuia={nroGuia} requiereGuia disabled={busy} />
        <button type="button" disabled={busy || faltan.length > 0} onClick={() => setConfirmar(true)} style={styles.primary}>
          {`Registrar excedente (${marcadas.length})`}
        </button>
      </div>
      {marcadas.length > 0 && faltan.length > 0 && <div style={estilosPanel.aviso}>Para registrar falta: {faltan.join("; ")}.</div>}

      <ConfirmDialog
        open={confirmar}
        title="Registrar excedente"
        message={`¿Registrar el retorno con la guía ${nroGuia.trim()} para ${marcadas.length} línea(s)? Pasarán a «recojo de excedentes».`}
        confirmLabel={busy ? "Registrando…" : "Registrar"}
        confirmDisabled={busy}
        onConfirm={() => void registrar()}
        onCancel={() => setConfirmar(false)}
      />
    </div>
  );
}

/** Excedente: líneas con excedente pendiente (estados 15, 17 y 25). Registra la guía de retorno, la agencia y la foto (→ 28). */
export default function ExcedenteTab() {
  return (
    <TabLineas
      etapa="Excedente"
      consultar={consultarExcedentes}
      stateKey="logistica-despacho-excedente-v2"
      fotoLinea={{ tipo: "excedente", titulo: "Foto del excedente", obligatoria: false }}
      columnasEtapa={COLUMNAS}
      panel={(ctx) => <PanelExcedente ctx={ctx} />}
    />
  );
}
