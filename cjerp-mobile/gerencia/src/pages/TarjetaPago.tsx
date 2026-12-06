import type { Pago } from "../api/gerenciaApi";
import { fmtFecha, fmtMonto, fmtPct, nivelFicticio } from "./formatos";

type Props = {
  pago: Pago;
  marcado: boolean;
  onMarcar: () => void;
  onAbrir: () => void;
};

/** Tarjeta de un pago en la lista: lo mínimo para decidir de un vistazo (monto, quién, dónde y el % Ficticio). Toca para ver el detalle. */
export default function TarjetaPago({ pago: p, marcado, onMarcar, onAbrir }: Props) {
  const nivel = nivelFicticio(p.pctFicticio);
  return (
    <article className={`pago${marcado ? " marcado" : ""}`}>
      <input type="checkbox" className="pago-check" checked={marcado} onChange={onMarcar} aria-label={`Seleccionar pago ${p.correlativo}`} />
      <button type="button" className="pago-cuerpo" onClick={onAbrir} aria-label={`Ver detalle del pago ${p.correlativo}`}>
        <span className="pago-fila">
          <strong className="pago-num">#{p.correlativo}</strong>
          <small>{fmtFecha(p.fecha)}</small>
          {p.diasEstado > 0 && <small className="chip">{p.diasEstado} d</small>}
        </span>
        <span className="pago-monto">{fmtMonto(p.total, p.moneda)}</span>
        <span className="pago-detalle">{p.detalle || p.tarea || "(sin detalle)"}</span>
        <small className="pago-meta">
          {p.responsable || "—"} · Solicita: {p.solicitante || "—"}
        </small>
        <small className="pago-meta">
          {[p.cliente, p.proyecto, p.site].filter(Boolean).join(" · ")}
        </small>
        <span className="pago-stats">
          <span className={`pct pct-${nivel}`} title="% Ficticio">
            Ficticio {fmtPct(p.pctFicticio)}
          </span>
          {p.consumoOcPercent != null && <span className="pct pct-neutro">OC {fmtPct(p.consumoOcPercent)}</span>}
          <span className="barra-pct" aria-hidden="true">
            <span className={`relleno pct-${nivel}`} style={{ width: `${Math.min(100, Math.max(0, p.pctFicticio))}%` }} />
          </span>
        </span>
      </button>
    </article>
  );
}
