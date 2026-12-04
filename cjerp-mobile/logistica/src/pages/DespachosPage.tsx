import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getErrorMessage, useSession } from "@cjerp/shared";
import { consultarDespachos, type DespachoLinea, type FiltroRelacion } from "../api/despachosApi";
import { claveLinea, usePreparados } from "../preparados";
import FiltroOperativo from "./FiltroOperativo";

type Grupo = { clave: string; nroSolicitud: string; site: string; proyecto: string; esNuevo: boolean; lineas: DespachoLinea[] };

export default function DespachosPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const { items } = usePreparados();
  const [lineas, setLineas] = useState<DespachoLinea[]>([]);
  const [filtro, setFiltro] = useState("");
  const [relacion, setRelacion] = useState<FiltroRelacion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  // Siempre ambos sistemas (nuevo y antiguo): el origen es solo una etiqueta de referencia en cada solicitud.
  const cargar = useCallback(async (solicitudes: string | undefined, rel: FiltroRelacion | null) => {
    setCargando(true);
    setError("");
    try {
      setLineas(await consultarDespachos(solicitudes, "", rel));
    } catch (e) {
      // 403 = el rol no tiene el menú MOB_LOG_DESPACHOS: el backend manda el mensaje.
      setError(getErrorMessage(e));
      setLineas([]);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar(undefined, null);
  }, [cargar]);

  const grupos = useMemo<Grupo[]>(() => {
    const mapa = new Map<string, Grupo>();
    for (const l of lineas) {
      const g =
        mapa.get(l.nroSolicitud) ??
        { clave: l.nroSolicitud, nroSolicitud: l.nroSolicitud, site: `${l.idSite ?? ""} ${l.nombreSite ?? ""}`.trim(), proyecto: l.nombreProyecto ?? "", esNuevo: l.esSistemaNuevo, lineas: [] };
      g.lineas.push(l);
      mapa.set(l.nroSolicitud, g);
    }
    return [...mapa.values()];
  }, [lineas]);

  return (
    <main className="lista">
      <header className="barra">
        <div>
          <h1>Por despachar</h1>
          <small>{user?.nombreEmpleado || user?.idUsuario}</small>
        </div>
        <button type="button" className="sec" onClick={() => navigate("/")}>
          Menú
        </button>
      </header>

      <form
        className="buscar"
        onSubmit={(e) => {
          e.preventDefault();
          void cargar(filtro, relacion);
        }}
      >
        <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="N.º de solicitud (varios con coma)" inputMode="numeric" />
        <button type="submit">Buscar</button>
      </form>

      {/* Mismo filtro Cliente-proyecto-site del ERP web (FiltroOperativoLookup). Al elegir o quitar la relación se vuelve a consultar. */}
      <FiltroOperativo
        value={relacion}
        disabled={cargando}
        onChange={(r) => {
          setRelacion(r);
          void cargar(filtro, r);
        }}
      />

      {error && <p className="error" role="alert">{error}</p>}
      {cargando && <p>Cargando…</p>}
      {!cargando && !error && grupos.length === 0 && (
        <p>{relacion || filtro.trim() ? "No hay despachos pendientes con esos filtros." : "No hay despachos pendientes."}</p>
      )}

      {grupos.map((g) => (
        <section key={g.clave} className="card-grupo">
          <button type="button" className="grupo-cab" onClick={() => navigate(`/despachar/solicitud/${encodeURIComponent(g.nroSolicitud)}`)}>
            <span>
              <strong>Solicitud {g.nroSolicitud}</strong>
              <small>{g.site}{g.proyecto ? ` · ${g.proyecto}` : ""}</small>
            </span>
            <span className="chip">
              {g.lineas.length} {g.lineas.length === 1 ? "línea" : "líneas"}
              {g.lineas.filter((l) => items.some((i) => i.clave === claveLinea(l.nroSolicitud, l.posicion))).length > 0 &&
                ` · ${g.lineas.filter((l) => items.some((i) => i.clave === claveLinea(l.nroSolicitud, l.posicion))).length} en resumen`}{" "}
              ›
            </span>
          </button>
        </section>
      ))}
    </main>
  );
}
