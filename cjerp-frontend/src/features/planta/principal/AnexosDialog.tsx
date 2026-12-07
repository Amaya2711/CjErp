import { useEffect, useState } from "react";
import { listarAnexosPlanta } from "../../../api/plantaService";
import type { PlantaAnexo, PlantaLinea } from "../../../models/planta";
import { abrirAdjunto } from "../../../utils/adjuntos";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { fechaCorta, plantaStyles } from "./plantaComun";

/** Lista los anexos de una línea (DetPlantaDoc) y los abre en una pestaña (SharePoint o gestor antiguo). Se monta solo con una línea elegida. */
export default function AnexosDialog({ linea, onClose }: { linea: PlantaLinea; onClose: () => void }) {
  const [anexos, setAnexos] = useState<PlantaAnexo[]>([]);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);
  const nro = linea.nroSolicitud;
  const pos = linea.posicion;

  useEffect(() => {
    let cancelado = false;
    listarAnexosPlanta(nro, pos)
      .then((data) => !cancelado && setAnexos(data))
      .catch((err) => !cancelado && setError(getHttpErrorMessage(err, "No se pudieron consultar los anexos.")))
      .finally(() => !cancelado && setCargando(false));
    return () => {
      cancelado = true;
    };
  }, [nro, pos]);

  return (
    <div style={plantaStyles.overlay} onClick={onClose}>
      <div style={plantaStyles.dialogo} onClick={(e) => e.stopPropagation()}>
        <strong>
          Anexos · solicitud {linea.nroSolicitud} · pos. {linea.posicion}
        </strong>
        <span style={{ fontSize: 12, color: "#64748B" }}>{linea.nombreMaterial}</span>
        {error ? <div style={plantaStyles.error}>{error}</div> : null}
        {cargando ? <span style={{ fontSize: 13 }}>Cargando…</span> : null}
        {!cargando && !error && anexos.length === 0 ? <span style={{ fontSize: 13, color: "#64748B" }}>Sin anexos.</span> : null}
        {anexos.map((a, i) => (
          <div key={`${a.imagenCarga}-${i}`} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
            <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={a.imagenCarga ?? ""}>
              {(a.imagenCarga ?? "").split("/").pop()}
            </span>
            <span style={{ color: "#64748B", fontSize: 11 }}>
              {a.usuario} {fechaCorta(a.fechaCarga)}
            </span>
            <button
              type="button"
              style={plantaStyles.chico}
              onClick={() => void abrirAdjunto(a.imagenCarga).catch((err) => setError(getHttpErrorMessage(err, "No se pudo abrir el anexo.")))}
            >
              Ver
            </button>
          </div>
        ))}
        <button type="button" style={{ ...plantaStyles.secondary, alignSelf: "flex-end" }} onClick={onClose}>
          Cerrar
        </button>
      </div>
    </div>
  );
}
