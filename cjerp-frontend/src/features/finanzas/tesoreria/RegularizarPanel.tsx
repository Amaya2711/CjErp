import { useState } from "react";
import { CheckCircle2, LoaderCircle } from "lucide-react";
import {
  crearItemsTesoreria,
  regularizarPagosTesoreria,
  type PagoCatalogos,
  type PagoTesoreriaRow,
} from "../../../api/pagoTesoreriaService";
import { getHttpErrorMessage } from "../../../utils/httpError";

const hoy = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/**
 * Pestaña "x Regularizar": el pago ya se hizo fuera del flujo normal, por eso no pasa por Contabilidad,
 * Administrativo ni Programado. Se registran banco, medio de pago, fecha de depósito y Nro. de operación
 * y el recibo queda PAGADO (conservando IdRegularizar = 1, por lo que aparece también en Rendición).
 */
export default function RegularizarPanel({ rows, catalogos, disabled, onBusy, onRefresh, onMessage }: {
  rows: PagoTesoreriaRow[];
  catalogos: PagoCatalogos;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onRefresh: () => Promise<void>;
  onMessage: (message: string, error?: boolean) => void;
}) {
  const [idBanco, setIdBanco] = useState("");
  const [idTransferencia, setIdTransferencia] = useState("");
  const [fechaDeposito, setFechaDeposito] = useState(hoy());
  const [nroOperacion, setNroOperacion] = useState("");
  const [observacion, setObservacion] = useState("");
  const [busy, setBusy] = useState(false);

  const seleccion = rows.filter((r) => r.estado !== 4);
  const completo = Boolean(idBanco && idTransferencia && fechaDeposito && nroOperacion.trim());

  const cerrar = async () => {
    if (!seleccion.length || !completo || busy) return;
    if (fechaDeposito > hoy()) { onMessage("La fecha de depósito no puede ser futura.", true); return; }
    if (!window.confirm(`Se cerrará la regularización de ${seleccion.length} recibo(s) y pasarán a Pagado. ¿Continuar?`)) return;
    setBusy(true);
    onBusy(true);
    try {
      const r = await regularizarPagosTesoreria({
        items: crearItemsTesoreria(seleccion),
        idBanco: Number(idBanco),
        idTransferencia: Number(idTransferencia),
        fechaDeposito,
        nroOperacion: nroOperacion.trim(),
        observacion: observacion.trim(),
      });
      onMessage(`Regularización cerrada: ${r.procesados} recibo(s) pasaron a Pagado.`);
      setNroOperacion("");
      setObservacion("");
      await onRefresh();
    } catch (e) {
      onMessage(getHttpErrorMessage(e, "No se pudo cerrar la regularización."), true);
    } finally {
      setBusy(false);
      onBusy(false);
    }
  };

  const bloqueado = disabled || busy;
  return (
    <section className="pt-payment-register" aria-label="Regularizar pago">
      <div className="pt-payment-title">
        <div>
          <h2>Regularizar pago</h2>
          <span>{seleccion.length} recibo(s) seleccionados · Máximo 500 por lote</span>
        </div>
      </div>
      <fieldset disabled={bloqueado} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 10 }}>
        <label className="pt-field">
          <span>Banco</span>
          <select value={idBanco} onChange={(e) => setIdBanco(e.target.value)}>
            <option value="">Seleccione</option>
            {catalogos.bancos.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </select>
        </label>
        <label className="pt-field">
          <span>Medio de pago</span>
          <select value={idTransferencia} onChange={(e) => setIdTransferencia(e.target.value)}>
            <option value="">Seleccione</option>
            {catalogos.transferencias.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
        </label>
        <label className="pt-field">
          <span>Fecha de depósito</span>
          <input type="date" max={hoy()} value={fechaDeposito} onChange={(e) => setFechaDeposito(e.target.value)} />
        </label>
        <label className="pt-field">
          <span>Nro. de operación</span>
          <input maxLength={50} value={nroOperacion} onChange={(e) => setNroOperacion(e.target.value)} />
        </label>
        <label className="pt-field">
          <span>Observación</span>
          <textarea rows={3} maxLength={400} value={observacion} onChange={(e) => setObservacion(e.target.value)} />
        </label>
        <button type="button" className="pt-primary" disabled={bloqueado || !seleccion.length || seleccion.length > 500 || !completo} onClick={() => void cerrar()}>
          {busy ? <LoaderCircle className="pt-spin" size={15} /> : <CheckCircle2 size={15} />} Cerrar regularización
        </button>
      </fieldset>
    </section>
  );
}
