import { useEffect, useMemo, useState, type FormEvent } from "react";
import { getErrorMessage } from "@cjerp/shared";
import { crearTarea, listarTareas, type TareaTi } from "../api/tiApi";
import CabeceraPagina from "./CabeceraPagina";

/** Crea tareas del catálogo (Constante TAREA). El servidor asigna el código y rechaza nombres repetidos. */
export default function TareasPage() {
  const [tareas, setTareas] = useState<TareaTi[]>([]);
  const [nombre, setNombre] = useState("");
  const [filtro, setFiltro] = useState("");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);

  const cargar = () => listarTareas().then(setTareas).catch((e) => setError(getErrorMessage(e)));
  useEffect(() => {
    void cargar();
  }, []);

  async function crear(e: FormEvent) {
    e.preventDefault();
    setError("");
    setOk("");
    if (nombre.trim().length < 3) return setError("El nombre debe tener al menos 3 caracteres.");
    setBusy(true);
    try {
      const t = await crearTarea(nombre.trim());
      setOk(`Tarea creada: ${t.codigo} · ${t.nombre}`);
      setNombre("");
      await cargar();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const visibles = useMemo(() => {
    const q = filtro.trim().toLowerCase();
    return q ? tareas.filter((t) => t.nombre.toLowerCase().includes(q)) : tareas;
  }, [tareas, filtro]);

  return (
    <main className="lista">
      <CabeceraPagina titulo="Nueva tarea" />

      <form className="card" onSubmit={crear}>
        <label>
          Nombre de la tarea
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={100} disabled={busy} />
        </label>
        <button type="submit" disabled={busy || nombre.trim().length < 3}>{busy ? "Creando…" : "Crear tarea"}</button>
        {error && <p className="error" role="alert">{error}</p>}
        {ok && <p className="ok" role="status">{ok}</p>}
      </form>

      <section className="card">
        <label>
          Tareas existentes ({tareas.length})
          <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Buscar…" />
        </label>
        {visibles.map((t) => (
          <p key={t.codigo}><strong>{t.codigo}</strong> · {t.nombre}</p>
        ))}
      </section>
    </main>
  );
}
