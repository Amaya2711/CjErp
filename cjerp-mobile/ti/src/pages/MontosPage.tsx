import { useState, type FormEvent } from "react";
import { getErrorMessage } from "@cjerp/shared";
import { buscarPlanilla, modificarMontos, type PlanillaTi, type ResultadoMontos } from "../api/tiApi";
import CabeceraPagina from "./CabeceraPagina";
import { fmtMonto, parseMonto, simboloMoneda } from "./formatos";

type Campo = "subtotal" | "igv" | "total" | "montoRetencion" | "totalPagar";
const CAMPOS: { k: Campo; etiqueta: string }[] = [
  { k: "subtotal", etiqueta: "Subtotal" },
  { k: "igv", etiqueta: "IGV" },
  { k: "total", etiqueta: "Total" },
  { k: "montoRetencion", etiqueta: "Monto retención" },
  { k: "totalPagar", etiqueta: "Total a pagar" },
];

const aTexto = (v: number | null) => (v == null ? "" : String(v));

/** Corrige subtotal, IGV, total, monto de retención y total a pagar de un recibo. Los montos se escriben en la moneda REAL del recibo (sin conversión). */
export default function MontosPage() {
  const [texto, setTexto] = useState("");
  const [lista, setLista] = useState<PlanillaTi[]>([]);
  const [sel, setSel] = useState<PlanillaTi | null>(null);
  const [valores, setValores] = useState<Record<Campo, string>>({ subtotal: "", igv: "", total: "", montoRetencion: "", totalPagar: "" });
  const [motivo, setMotivo] = useState("");
  const [advertencias, setAdvertencias] = useState<string[]>([]);
  const [resultado, setResultado] = useState<ResultadoMontos | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function buscar(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSel(null);
    setResultado(null);
    const n = Number(texto.trim());
    if (!Number.isInteger(n) || n <= 0) return setError("Ingrese un correlativo numérico.");
    setBusy(true);
    try {
      const r = await buscarPlanilla(n);
      setLista(r);
      if (r.length === 0) setError("No se encontró ningún recibo con ese correlativo.");
      else if (r.length === 1) elegir(r[0]);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function elegir(p: PlanillaTi) {
    setSel(p);
    setResultado(null);
    setAdvertencias([]);
    setMotivo("");
    setValores({ subtotal: aTexto(p.subtotal), igv: aTexto(p.igv), total: aTexto(p.total), montoRetencion: aTexto(p.montoRetencion), totalPagar: aTexto(p.totalPagar) });
  }

  async function enviar(confirmar: boolean) {
    if (!sel) return;
    setError("");
    const cuerpo: Record<string, number | null> = {};
    for (const { k, etiqueta } of CAMPOS) {
      const v = parseMonto(valores[k]);
      if (Number.isNaN(v)) return setError(`${etiqueta}: monto inválido.`);
      // Solo se envían los campos que cambiaron.
      if (v !== null && v !== (sel[k] ?? null)) cuerpo[k] = v;
    }
    if (Object.keys(cuerpo).length === 0) return setError("No hay cambios: modifique al menos un monto.");
    if (motivo.trim().length < 5) return setError("Indique el motivo (mínimo 5 caracteres).");

    setBusy(true);
    try {
      const r = await modificarMontos({ correlativo: sel.correlativo, idSite: sel.idSite, ...cuerpo, motivo: motivo.trim(), confirmarAdvertencias: confirmar });
      if (r.aplicado) {
        setResultado(r);
        setAdvertencias([]);
        if (r.despues) {
          setSel(r.despues);
          setLista((l) => l.map((x) => (x.idSite === r.despues!.idSite ? r.despues! : x)));
        }
      } else {
        setAdvertencias(r.advertencias);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const moneda = sel ? simboloMoneda(sel.tipoMoneda) : "";

  return (
    <main className="lista">
      <CabeceraPagina titulo="Montos de planilla" />

      <form className="card" onSubmit={buscar}>
        <label>
          Correlativo
          <input value={texto} onChange={(e) => setTexto(e.target.value)} inputMode="numeric" disabled={busy} />
        </label>
        <button type="submit" disabled={busy}>{busy ? "Buscando…" : "Buscar"}</button>
      </form>

      {error && <p className="error" role="alert">{error}</p>}

      {lista.length > 1 && !sel && lista.map((p) => (
        <button key={p.idSite} type="button" className="menu-opcion" onClick={() => elegir(p)}>
          <span><strong>{p.correlativo} · {p.idSite}</strong><small>Estado {p.estado} · Total {fmtMonto(p.total, p.tipoMoneda)}</small></span>
          <span aria-hidden="true">›</span>
        </button>
      ))}

      {sel && (
        <section className="card">
          <p>
            <strong>{sel.correlativo} · {sel.idSite}</strong>
            <br />
            <small>Estado {sel.estado} {sel.estadoNombre && `· ${sel.estadoNombre}`} · Moneda {moneda || "—"} (los montos se guardan en esta moneda, sin convertir)</small>
          </p>
          {sel.estado === 4 && <p className="error">Recibo PAGADO: no se pueden modificar sus montos.</p>}

          {CAMPOS.map(({ k, etiqueta }) => (
            <label key={k}>
              {etiqueta} {moneda && `(${moneda})`}
              <input value={valores[k]} onChange={(e) => setValores((v) => ({ ...v, [k]: e.target.value }))} inputMode="decimal" disabled={busy || sel.estado === 4} />
              <small>Actual: {fmtMonto(sel[k], sel.tipoMoneda)}</small>
            </label>
          ))}

          <label>
            Motivo (obligatorio)
            <textarea rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} disabled={busy || sel.estado === 4} />
          </label>

          {advertencias.length > 0 && (
            <div className="aviso" role="alert">
              {advertencias.map((a) => <p key={a}>⚠ {a}</p>)}
              <button type="button" className="adv" onClick={() => void enviar(true)} disabled={busy}>Confirmar y aplicar de todos modos</button>
            </div>
          )}

          <button type="button" onClick={() => void enviar(false)} disabled={busy || sel.estado === 4}>{busy ? "Aplicando…" : "Revisar y aplicar"}</button>
        </section>
      )}

      {resultado && (
        <section className="card ok" aria-live="polite">
          <p><strong>Montos actualizados</strong> (quedó auditado).</p>
          {CAMPOS.map(({ k, etiqueta }) => (
            resultado.antes && resultado.despues && resultado.antes[k] !== resultado.despues[k] ? (
              <p key={k}>{etiqueta}: {fmtMonto(resultado.antes[k], resultado.antes.tipoMoneda)} → {fmtMonto(resultado.despues[k], resultado.despues.tipoMoneda)}</p>
            ) : null
          ))}
        </section>
      )}
    </main>
  );
}
