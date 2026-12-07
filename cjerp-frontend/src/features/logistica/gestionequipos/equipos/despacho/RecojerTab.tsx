import { useState } from "react";
import ConfirmDialog from "../../../../../components/base/ConfirmDialog";
import type { GridColumn } from "../../../../../components/datagrid/types";
import { consultarPorRecojer, registrarRecojoLineas } from "../../../../../api/logisticaDespachoService";
import { abrirAdjunto } from "../../../../../utils/adjuntos";
import { getHttpErrorMessage } from "../../../../../utils/httpError";
import { ingresoStyles as styles } from "../ingreso/ingresoComun";
import { FotoGeneral, type FotoSubida } from "./PanelComun";
import { estilosPanel } from "./despachoUtil";
import TabLineas, { type ContextoTab, type FilaDespacho } from "./TabLineas";

const COLUMNAS: GridColumn<FilaDespacho>[] = [
  { dataField: "cantSap", caption: "Cant. a recoger", dataType: "number", width: 120 },
  { dataField: "serie", caption: "Serie", width: 140 },
  { dataField: "nroGuiaExce", caption: "Guía de retorno", width: 130 },
  { dataField: "agenciaRetorno", caption: "Agencia retorno", width: 160 },
  { dataField: "fechaExce", caption: "F. retorno", width: 100, calculateCellValue: (r) => String(r.fechaExce ?? "").slice(0, 10) },
  {
    dataField: "imagenExcedente",
    caption: "Foto excedente",
    width: 100,
    alignment: "center",
    allowFiltering: false,
    allowSorting: false,
    cellRender: (valor) => {
      const ruta = String(valor ?? "").trim();
      if (!ruta) return <span style={{ color: "#94A3B8" }}>—</span>;
      return (
        <button
          type="button"
          title="Foto del excedente"
          onClick={(e) => {
            e.stopPropagation();
            void abrirAdjunto(ruta).catch(() => undefined);
          }}
          style={{ border: "1px solid #1F6F8B", background: "#FFFFFF", color: "#1F6F8B", borderRadius: 6, padding: "1px 10px", fontSize: 11, fontWeight: 600, cursor: "pointer" }}
        >
          Ver
        </button>
      );
    },
  },
];

function PanelRecojer({ ctx }: { ctx: ContextoTab }) {
  const { marcadas } = ctx;
  const [foto, setFoto] = useState<FotoSubida | null>(null);
  const [observacion, setObservacion] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [busy, setBusy] = useState(false);

  const sinFotoPropia = marcadas.filter((f) => !f.fotoRuta).length;
  const faltan: string[] = [];
  if (marcadas.length === 0) faltan.push("marcar las líneas recogidas");
  if (marcadas.length > 0 && !foto && sinFotoPropia > 0) faltan.push(`la foto del recojo de ${sinFotoPropia} línea(s) (columna de foto) o una foto general`);

  async function registrar() {
    setBusy(true);
    ctx.setError("");
    try {
      const r = await registrarRecojoLineas({
        items: marcadas.map((f) => ({ nroSolicitud: f.nroSolicitud, posicion: f.posicion, imagen: f.fotoRuta || undefined })),
        observacion: observacion.trim() || undefined,
        imagenRecojo: foto?.ruta,
      });
      setConfirmar(false);
      ctx.limpiarSeleccion();
      setObservacion("");
      setFoto(null);
      await ctx.recargar();
      ctx.setMensaje(`Recojo registrado: ${r.procesadas} línea(s). El excedente volvió al stock disponible.`);
    } catch (err) {
      setConfirmar(false);
      ctx.setError(getHttpErrorMessage(err, "No se pudo registrar el recojo."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ ...styles.panel, flexDirection: "column", alignItems: "stretch" }}>
      <div style={estilosPanel.fila}>
        <label style={{ ...estilosPanel.campo, flex: 1, minWidth: 260 }}>
          Observación (opcional)
          <input value={observacion} maxLength={500} disabled={busy} onChange={(e) => setObservacion(e.target.value)} style={styles.input} />
        </label>
        <FotoGeneral tipo="recojo" valor={foto} onChange={setFoto} etiqueta="Foto general (opcional)" disabled={busy} />
        <button type="button" disabled={busy || faltan.length > 0} onClick={() => setConfirmar(true)} style={styles.primary}>
          {`Dar conformidad (${marcadas.length})`}
        </button>
      </div>
      {marcadas.length > 0 && faltan.length > 0 && <div style={estilosPanel.aviso}>Para registrar falta: {faltan.join("; ")}.</div>}

      <ConfirmDialog
        open={confirmar}
        title="Conformidad del recojo"
        message={`¿Dar la conformidad del recojo de ${marcadas.length} línea(s)? Pasarán a recogidas y el excedente volverá al stock disponible.`}
        confirmLabel={busy ? "Registrando…" : "Dar conformidad"}
        confirmDisabled={busy}
        onConfirm={() => void registrar()}
        onCancel={() => setConfirmar(false)}
      />
    </div>
  );
}

/** x Recojer: líneas en recojo de excedentes (estado 28). La conformidad las pasa a 19 y el excedente vuelve al stock disponible. */
export default function RecojerTab() {
  return (
    <TabLineas
      etapa="x Recojer"
      consultar={consultarPorRecojer}
      stateKey="logistica-despacho-recojer-v2"
      fotoLinea={{ tipo: "recojo", titulo: "Foto del recojo", obligatoria: false }}
      columnasEtapa={COLUMNAS}
      panel={(ctx) => <PanelRecojer ctx={ctx} />}
    />
  );
}
