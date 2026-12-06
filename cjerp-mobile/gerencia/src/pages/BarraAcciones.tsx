import { useEffect, useState } from "react";
import { getErrorMessage } from "@cjerp/shared";
import { consultarMenusPermitidos, ejecutarAccion, type Accion, type Bandeja, type Pago } from "../api/gerenciaApi";
import { clavePago, useBandeja } from "../bandeja";
import { fmtMonto } from "./formatos";

/** Si el usuario puede ejecutar acciones en la bandeja (permiso «Ejecutar»). Solo informa a la interfaz; el servidor decide. */
export function usePuedeEjecutar(bandeja: Bandeja): boolean | null {
  const [puede, setPuede] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelado = false;
    consultarMenusPermitidos()
      .then(
        (m) =>
          !cancelado &&
          setPuede(
            bandeja === "aprobar"
              ? m.puedeEjecutarAprobar
              : bandeja === "reaprobar"
                ? m.puedeEjecutarReaprobar
                : bandeja === "hormiga"
                  ? m.puedeEjecutarHormiga
                  : m.puedeEjecutarFicticio,
          ),
      )
      // Si no se puede consultar se muestran los botones: el servidor rechaza lo que no corresponda.
      .catch(() => !cancelado && setPuede(true));
    return () => {
      cancelado = true;
    };
  }, [bandeja]);
  return puede;
}

type Props = {
  bandeja: Bandeja;
  /** Recibos sobre los que actúan los botones (los marcados en la lista, o el único del detalle). */
  pagos: Pago[];
  /** Se llama con las claves ya procesadas con éxito (para refrescar la pantalla). */
  onProcesados?: (claves: string[], mensaje: string) => void;
};

type Pendiente = { accion: Accion; titulo: string; verbo: string; exigeMotivo: boolean; clase?: string; aviso?: string };

/** Barra fija inferior: Aprobar (o Re-aprobar) · Observar · Rechazar. Observar y Rechazar piden motivo (lo exige también el servidor). */
export default function BarraAcciones({ bandeja, pagos, onProcesados }: Props) {
  const { quitar, limpiarSeleccion } = useBandeja();
  const puede = usePuedeEjecutar(bandeja);
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (puede === false) return <div className="barra-acciones solo-lectura">Solo consulta: no tiene permiso para ejecutar acciones.</div>;

  const positiva: Pendiente =
    bandeja === "aprobar" || bandeja === "hormiga"
      ? { accion: "aprobar", titulo: "Aprobar", verbo: "aprobar", exigeMotivo: false }
      : { accion: "reaprobar", titulo: "Re-aprobar", verbo: "re-aprobar", exigeMotivo: false };
  // Hormiga no se regulariza (igual que la web); en % Ficticio solo aplica a los de estado 6 (lo filtra el servidor).
  const conRegularizar = bandeja !== "hormiga";
  const observar: Pendiente = { accion: "observar", titulo: "Observar", verbo: "observar", exigeMotivo: true, clase: "adv" };
  const regularizar: Pendiente = {
    accion: "regularizar",
    titulo: "Regularizar",
    verbo: "regularizar",
    exigeMotivo: false,
    clase: "info",
    aviso: "Este proceso solo REGULARIZA el pago, no va a generar un DEPÓSITO.",
  };
  const rechazar: Pendiente = { accion: "rechazar", titulo: "Rechazar", verbo: "rechazar", exigeMotivo: true, clase: "peligro" };

  const abrir = (p: Pendiente) => {
    setMotivo("");
    setError("");
    setPendiente(p);
  };
  const cerrar = () => !busy && setPendiente(null);

  async function confirmar() {
    if (!pendiente) return;
    if (pendiente.exigeMotivo && !motivo.trim()) {
      setError(`Ingrese el motivo para ${pendiente.verbo}.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await ejecutarAccion(bandeja, pendiente.accion, pagos, motivo);
      // Se quitan de la lista solo los que el servidor confirmó; los demás siguen marcados para revisarlos.
      const ok = (r.detalle ?? []).filter((d) => d.exito).map((d) => clavePago({ correlativo: d.correlativo, idSite: d.idSite }));
      const procesados = ok.length > 0 ? ok : r.resumen.noProcesados === 0 ? pagos.map(clavePago) : [];
      quitar(bandeja, procesados);
      if (procesados.length === pagos.length) limpiarSeleccion(bandeja);
      const mensaje = `${r.resumen.procesados} de ${pagos.length} pago(s) procesado(s)${r.resumen.noProcesados ? `; ${r.resumen.noProcesados} no se pudieron procesar` : ""}${
        r.resumen.enviadosSegundaAprobacion ? `; ${r.resumen.enviadosSegundaAprobacion} pasaron a segunda aprobación` : ""
      }.`;
      setPendiente(null);
      onProcesados?.(procesados, mensaje);
    } catch (err) {
      setError(getErrorMessage(err, `No se pudo ${pendiente.verbo}.`));
    } finally {
      setBusy(false);
    }
  }

  const sinSeleccion = pagos.length === 0;
  const totalPorMoneda = Object.entries(
    pagos.reduce<Record<string, number>>((acc, p) => ({ ...acc, [p.moneda]: (acc[p.moneda] ?? 0) + p.total }), {}),
  );

  return (
    <>
      <div className={`barra-acciones${conRegularizar ? " cuatro" : ""}`} role="toolbar" aria-label="Acciones sobre los pagos">
        <button type="button" className="ok-btn" disabled={sinSeleccion} onClick={() => abrir(positiva)}>
          {positiva.titulo}
        </button>
        <button type="button" className="adv" disabled={sinSeleccion} onClick={() => abrir(observar)}>
          Observar
        </button>
        <button type="button" className="peligro" disabled={sinSeleccion} onClick={() => abrir(rechazar)}>
          Rechazar
        </button>
        {conRegularizar && (
          <button type="button" className="info" disabled={sinSeleccion} onClick={() => abrir(regularizar)}>
            Regularizar
          </button>
        )}
      </div>

      {pendiente && (
        <div className="modal-fondo" role="dialog" aria-modal="true" aria-label={pendiente.titulo}>
          <div className="modal">
            <h2>{pendiente.titulo}</h2>
            <p>
              ¿Desea {pendiente.verbo} {pagos.length} pago(s)?
            </p>
            {pendiente.aviso && <p className="aviso">{pendiente.aviso}</p>}
            {totalPorMoneda.length > 0 && (
              <ul className="modal-totales">
                {totalPorMoneda.map(([m, t]) => (
                  <li key={m}>
                    Total {m}: <strong>{fmtMonto(t, m)}</strong>
                  </li>
                ))}
              </ul>
            )}
            {pendiente.exigeMotivo && (
              <label>
                Motivo (obligatorio)
                <textarea rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} disabled={busy} autoFocus />
              </label>
            )}
            {error && <p className="error" role="alert">{error}</p>}
            <div className="acciones">
              <button type="button" className="sec" onClick={cerrar} disabled={busy}>
                Cancelar
              </button>
              <button type="button" className={pendiente.clase ?? ""} onClick={() => void confirmar()} disabled={busy}>
                {busy ? "Procesando…" : `Sí, ${pendiente.verbo}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
