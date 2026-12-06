import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getErrorMessage, useSession } from "@cjerp/shared";
import type { FiltroRelacion } from "../api/despachosApi";
import { consultarRecojer, listarFiltrosRecojer, type RecojerLinea } from "../api/recojerApi";
import { useRecojer } from "../recojer";
import { claveLinea } from "../preparados";
import FiltroOperativo from "./FiltroOperativo";
import { fmtFecha } from "./formatos";

type Grupo = { nroSolicitud: string; site: string; proyecto: string; cliente: string; solicitante: string; despachado: string; lineas: RecojerLinea[] };

/** RECOJER · pestaña Recojer: líneas en recojo de excedentes pendientes de conformidad (estado 28). Se elige una solicitud para ver el detalle de cada línea. */
export default function RecojerPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const { items } = useRecojer();
  const [lineas, setLineas] = useState<RecojerLinea[]>([]);
  const [filtro, setFiltro] = useState("");
  const [relacion, setRelacion] = useState<FiltroRelacion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  const cargar = useCallback(async (solicitudes: string | undefined, rel: FiltroRelacion | null) => {
    setCargando(true);
    setError("");
    try {
      setLineas(await consultarRecojer(solicitudes, rel));
    } catch (e) {
      // 403 = no tiene el permiso del menú MOB_LOG_RECOJER: el backend manda el mensaje.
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
        {
          nroSolicitud: l.nroSolicitud,
          site: `${l.idSite ?? ""} ${l.nombreSite ?? ""}`.trim(),
          proyecto: l.nombreProyecto ?? "",
          cliente: l.nombreCliente ?? "",
          solicitante: l.solicitante ?? "",
          despachado: fmtFecha(l.fechaDespacho),
          lineas: [],
        };
      g.lineas.push(l);
      mapa.set(l.nroSolicitud, g);
    }
    return [...mapa.values()];
  }, [lineas]);

  return (
    <main className="lista">
      <header className="barra">
        <div>
          <h1>Recojer</h1>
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
        cargar={listarFiltrosRecojer}
        onChange={(r) => {
          setRelacion(r);
          void cargar(filtro, r);
        }}
      />

      {error && <p className="error" role="alert">{error}</p>}
      {cargando && <p>Cargando…</p>}
      {!cargando && !error && grupos.length === 0 && (
        <p>{relacion || filtro.trim() ? "No hay recojos pendientes con esos filtros." : "No hay recojos pendientes."}</p>
      )}

      {grupos.map((g) => {
        const enResumen = g.lineas.filter((l) => items.some((i) => i.clave === claveLinea(l.nroSolicitud, l.posicion))).length;
        return (
          <section key={g.nroSolicitud} className="card-grupo">
            <button type="button" className="grupo-cab" onClick={() => navigate(`/recojer/solicitud/${encodeURIComponent(g.nroSolicitud)}`)}>
              <span>
                <strong>Solicitud {g.nroSolicitud}</strong>
                <small>{g.site}</small>
                <small>{[g.proyecto, g.cliente].filter(Boolean).join(" · ")}</small>
                <small>{[g.solicitante && `Solicitante: ${g.solicitante}`, g.despachado && `Despachado: ${g.despachado}`].filter(Boolean).join(" · ")}</small>
              </span>
              <span className="chip">
                {g.lineas.length} {g.lineas.length === 1 ? "línea" : "líneas"}
                {enResumen > 0 && ` · ${enResumen} en resumen`} ›
              </span>
            </button>
          </section>
        );
      })}
    </main>
  );
}
