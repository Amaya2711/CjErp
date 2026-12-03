import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getErrorMessage, useSession } from "@cjerp/shared";
import { autorizarDespacho, consultarDespachos, listarValidadores, type Validador } from "../api/despachosApi";
import { claveLinea, faltantes, usePreparados, type ItemPreparado } from "../preparados";

/** La clave del backend admite como máximo 10 caracteres (igual que el login). */
const CLAVE_MAX = 10;

/** Segunda pestaña: resumen de lo preparado. Aquí se elige al validador y se autoriza (ejecuta) el despacho. */
export default function ResumenPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const { items, quitar, limpiar } = usePreparados();

  const [obsoletos, setObsoletos] = useState<Set<string>>(new Set());
  const [revisando, setRevisando] = useState(false);

  const [buscarVal, setBuscarVal] = useState("");
  const [opciones, setOpciones] = useState<Validador[]>([]);
  const [validador, setValidador] = useState<Validador | null>(null);
  const [clave, setClave] = useState("");
  const [verClave, setVerClave] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [exito, setExito] = useState("");

  // Revisa contra el servidor que cada línea preparada siga pendiente (otra persona pudo despacharla o rechazarla).
  const revisar = useCallback(async () => {
    const solicitudes = [...new Set(items.map((i) => i.nroSolicitud))];
    if (solicitudes.length === 0) {
      setObsoletos(new Set());
      return;
    }
    setRevisando(true);
    try {
      const pendientes = await consultarDespachos(solicitudes.join(","), "");
      const vigentes = new Set(pendientes.map((p) => claveLinea(p.nroSolicitud, p.posicion)));
      setObsoletos(new Set(items.filter((i) => !vigentes.has(i.clave)).map((i) => i.clave)));
    } catch {
      // Sin conexión: no se marca nada; el servidor volverá a validar al autorizar.
    } finally {
      setRevisando(false);
    }
  }, [items]);

  useEffect(() => {
    void revisar();
  }, [revisar]);

  // Búsqueda del validador por nombre (el servidor excluye a quien despacha).
  useEffect(() => {
    if (validador) return;
    const t = window.setTimeout(() => {
      listarValidadores(buscarVal)
        .then(setOpciones)
        .catch(() => setOpciones([]));
    }, 300);
    return () => window.clearTimeout(t);
  }, [buscarVal, validador]);

  const grupos = useMemo(() => {
    const mapa = new Map<string, ItemPreparado[]>();
    for (const i of items) mapa.set(i.nroSolicitud, [...(mapa.get(i.nroSolicitud) ?? []), i]);
    return [...mapa.entries()];
  }, [items]);

  const incompletas = items.filter((i) => faltantes(i).length > 0);
  const pendientesDeAutorizar: string[] = [];
  if (items.length === 0) pendientesDeAutorizar.push("agregar líneas desde la pestaña Despacho");
  if (incompletas.length > 0) pendientesDeAutorizar.push(`completar ${incompletas.length} línea(s) con datos obligatorios faltantes`);
  if (obsoletos.size > 0) pendientesDeAutorizar.push(`quitar ${obsoletos.size} línea(s) que ya no están pendientes`);
  if (!validador) pendientesDeAutorizar.push("elegir al validador");
  if (validador && !clave) pendientesDeAutorizar.push("ingresar la clave del validador");
  if (clave.length > CLAVE_MAX) pendientesDeAutorizar.push(`la clave admite hasta ${CLAVE_MAX} caracteres`);
  const puedeAutorizar = pendientesDeAutorizar.length === 0 && !busy;

  async function onAutorizar() {
    if (!validador || !puedeAutorizar) return;
    if (!window.confirm(`¿Autorizar el despacho de ${items.length} línea(s) con la validación de ${validador.nombreEmpleado}?`)) return;
    setError("");
    setExito("");
    setBusy(true);
    try {
      const r = await autorizarDespacho(
        items.map((i) => ({
          nroSolicitud: i.nroSolicitud,
          posicion: i.posicion,
          serie: i.esEquipo ? (i.serie ?? "").trim() : undefined,
          cantidad: i.esEquipo ? undefined : i.cantidad,
          rutaImagen: i.rutaImagen,
          observacion: i.observacion,
        })),
        validador.idEmpleado,
        clave,
      );
      limpiar();
      setClave("");
      setValidador(null);
      setBuscarVal("");
      setExito(
        `Despacho autorizado: ${r.procesadas} línea(s).${r.conDiferencia > 0 ? ` ${r.conDiferencia} con diferencia que volvió a Disponible.` : ""}`,
      );
    } catch (e) {
      setError(getErrorMessage(e, "No se pudo autorizar el despacho."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="lista">
      <header className="barra">
        <div>
          <h1>Resumen</h1>
          <small>{user?.nombreEmpleado || user?.idUsuario}</small>
        </div>
        <button type="button" className="sec" disabled={revisando} onClick={() => void revisar()}>
          {revisando ? "Revisando…" : "Actualizar"}
        </button>
      </header>

      {exito && <p className="ok" role="status">{exito}</p>}
      {items.length === 0 && !exito && (
        <section className="card-grupo resumen">
          <p>No hay líneas preparadas. En la pestaña Despacho, complete cada línea y pulse «Agregar al resumen».</p>
          <button type="button" onClick={() => navigate("/")}>Ir a Despacho</button>
        </section>
      )}

      {grupos.map(([nro, lineas]) => (
        <section key={nro} className="card-grupo">
          <div className="grupo-cab sin-boton">
            <span>
              <strong>Solicitud {nro}</strong>
              <small>{lineas[0].site}</small>
            </span>
            <span className="chip">{lineas[0].esSistemaNuevo ? "Nuevo" : "Antiguo"}</span>
          </div>
          {lineas.map((i) => {
            const falta = faltantes(i);
            const obsoleto = obsoletos.has(i.clave);
            return (
              <div key={i.clave} className={`linea${falta.length || obsoleto ? " incompleta" : ""}`}>
                <div className="linea-cab">
                  <strong>{i.nombreMaterial}</strong>
                  <span className="chip">{i.esEquipo ? "Equipo" : "Material"}</span>
                </div>
                <small>Cód. {i.codPap} · pos. {i.posicion}</small>
                {i.esEquipo ? (
                  <small>Serie: {i.serie || "—"}</small>
                ) : (
                  <small>Cantidad: {i.cantidad} de {i.cantSap}{i.cantidad < i.cantSap ? ` (diferencia ${i.cantSap - i.cantidad} vuelve a Disponible)` : ""}</small>
                )}
                {i.observacion && <small>Observación: {i.observacion}</small>}
                <small>Foto: {i.nombreFoto}</small>
                {falta.length > 0 && <p className="error">Falta: {falta.join(", ")}.</p>}
                {obsoleto && <p className="error">Esta línea ya no está pendiente de despacho. Quítela del resumen.</p>}
                <div className="acciones">
                  <button type="button" className="sec" onClick={() => navigate(`/solicitud/${encodeURIComponent(i.nroSolicitud)}`)}>
                    Ver solicitud
                  </button>
                  <button type="button" className="peligro" onClick={() => quitar(i.clave)}>
                    Quitar
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      ))}

      {items.length > 0 && (
        <section className="card-grupo validacion">
          <h2>Validación y autorización</h2>

          {validador ? (
            <div className="validador-elegido">
              <span>
                <small>Validador</small>
                <strong>{validador.nombreEmpleado}</strong>
              </span>
              <button type="button" className="sec" disabled={busy} onClick={() => { setValidador(null); setClave(""); }}>
                Cambiar
              </button>
            </div>
          ) : (
            <>
              <label>
                Validador (busque por nombre)
                <input
                  value={buscarVal}
                  onChange={(e) => setBuscarVal(e.target.value)}
                  placeholder="Escriba el nombre del validador"
                  autoComplete="off"
                  disabled={busy}
                />
              </label>
              <ul className="opciones">
                {opciones.slice(0, 8).map((o) => (
                  <li key={o.idEmpleado}>
                    <button type="button" className="sec" onClick={() => { setValidador(o); setError(""); }}>
                      {o.nombreEmpleado}
                    </button>
                  </li>
                ))}
                {opciones.length === 0 && <li><small>Sin resultados.</small></li>}
              </ul>
            </>
          )}

          <label>
            Clave del validador
            <span className="clave">
              <input
                type={verClave ? "text" : "password"}
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                maxLength={CLAVE_MAX + 5}
                disabled={busy || !validador}
              />
              <button type="button" className="sec ver" onClick={() => setVerClave((v) => !v)} disabled={busy}>
                {verClave ? "Ocultar" : "Ver"}
              </button>
            </span>
          </label>

          {error && <p className="error" role="alert">{error}</p>}
          {pendientesDeAutorizar.length > 0 && (
            <p className="aviso">Para autorizar falta: {pendientesDeAutorizar.join("; ")}.</p>
          )}

          <button type="button" disabled={!puedeAutorizar} onClick={() => void onAutorizar()}>
            {busy ? "Autorizando…" : `Autorizar despacho (${items.length})`}
          </button>
        </section>
      )}
    </main>
  );
}
