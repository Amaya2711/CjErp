import { useEffect, useState, type FormEvent } from "react";
import { getErrorMessage } from "@cjerp/shared";
import { buscarPlanilla, cambiarEstado, listarEstados, type EstadoCatalogo, type PlanillaTi, type ResultadoEstado } from "../api/tiApi";
import CabeceraPagina from "./CabeceraPagina";
import { fmtMonto } from "./formatos";

const clave = (p: { correlativo: number; idSite: string }) => `${p.correlativo}|${p.idSite}`;

/** Cambia el estado de uno o varios recibos de Planilla. Reglas (PAGADO, motivo, auditoría) las valida el servidor. */
export default function EstadosPage() {
  const [catalogo, setCatalogo] = useState<EstadoCatalogo[]>([]);
  const [texto, setTexto] = useState("");
  const [lista, setLista] = useState<PlanillaTi[]>([]);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [nuevoEstado, setNuevoEstado] = useState("");
  const [motivo, setMotivo] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [resultados, setResultados] = useState<ResultadoEstado[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listarEstados().then(setCatalogo).catch((e) => setError(getErrorMessage(e)));
  }, []);

  async function buscar(e: FormEvent) {
    e.preventDefault();
    setError("");
    setResultados(null);
    const n = Number(texto.trim());
    if (!Number.isInteger(n) || n <= 0) return setError("Ingrese un correlativo numérico.");
    setBusy(true);
    try {
      const r = await buscarPlanilla(n);
      setLista(r);
      setMarcados(new Set());
      if (r.length === 0) setError("No se encontró ningún recibo con ese correlativo.");
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const alternar = (k: string) =>
    setMarcados((prev) => {
      const s = new Set(prev);
      if (s.has(k)) s.delete(k);
      else s.add(k);
      return s;
    });

  const nombreNuevo = catalogo.find((c) => String(c.codigo) === nuevoEstado)?.nombre ?? "";
  const listo = marcados.size > 0 && nuevoEstado !== "" && motivo.trim().length >= 5;

  async function aplicar() {
    setBusy(true);
    setError("");
    try {
      const items = lista.filter((p) => marcados.has(clave(p))).map((p) => ({ correlativo: p.correlativo, idSite: p.idSite }));
      const r = await cambiarEstado(items, Number(nuevoEstado), motivo.trim());
      setResultados(r);
      setConfirmar(false);
      // Recarga para ver el estado actual.
      setLista(await buscarPlanilla(Number(texto.trim())));
      setMarcados(new Set());
    } catch (err) {
      setError(getErrorMessage(err));
      setConfirmar(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="lista">
      <CabeceraPagina titulo="Estados de planilla" />

      <form className="card" onSubmit={buscar}>
        <label>
          Correlativo
          <input value={texto} onChange={(e) => setTexto(e.target.value)} inputMode="numeric" disabled={busy} />
        </label>
        <button type="submit" disabled={busy}>{busy ? "Buscando…" : "Buscar"}</button>
      </form>

      {error && <p className="error" role="alert">{error}</p>}

      {lista.map((p) => (
        <label key={clave(p)} className={`card pago${marcados.has(clave(p)) ? " marcado" : ""}`}>
          <input type="checkbox" checked={marcados.has(clave(p))} onChange={() => alternar(clave(p))} />
          <span>
            <strong>{p.correlativo}</strong> · {p.idSite}
            <br />
            <small>Estado actual: {p.estado} {p.estadoNombre && `· ${p.estadoNombre}`} · Total {fmtMonto(p.total, p.tipoMoneda)}</small>
          </span>
        </label>
      ))}

      {lista.length > 0 && (
        <section className="card">
          <label>
            Nuevo estado
            <select value={nuevoEstado} onChange={(e) => setNuevoEstado(e.target.value)} disabled={busy}>
              <option value="">Seleccione…</option>
              {catalogo.filter((c) => c.codigo !== 4).map((c) => (
                <option key={c.codigo} value={c.codigo}>{c.codigo} · {c.nombre}</option>
              ))}
            </select>
          </label>
          <label>
            Motivo (obligatorio)
            <textarea rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} disabled={busy} />
          </label>
          <button type="button" disabled={!listo || busy} onClick={() => setConfirmar(true)}>
            Cambiar estado ({marcados.size})
          </button>
          <small className="aviso">Los recibos PAGADOS no se pueden modificar y el estado PAGADO no se asigna desde aquí.</small>
        </section>
      )}

      {resultados && (
        <section className="card" aria-live="polite">
          {resultados.map((r) => (
            <p key={clave(r)} className={r.ok ? "ok" : "error"}>
              {r.correlativo} · {r.idSite}: {r.ok ? `estado ${r.estadoAnterior} → ${nuevoEstado}` : r.mensaje}
            </p>
          ))}
        </section>
      )}

      {confirmar && (
        <div className="modal-fondo" role="dialog" aria-modal="true" aria-label="Confirmar cambio de estado">
          <div className="modal">
            <h2>Confirmar cambio</h2>
            <p>¿Pasar {marcados.size} recibo(s) al estado {nuevoEstado} · {nombreNuevo}?</p>
            <p className="aviso">Motivo: {motivo.trim()}</p>
            <div className="acciones">
              <button type="button" className="sec" onClick={() => setConfirmar(false)} disabled={busy}>Cancelar</button>
              <button type="button" onClick={() => void aplicar()} disabled={busy}>{busy ? "Aplicando…" : "Confirmar"}</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
