import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getErrorMessage } from "@cjerp/shared";
import { consultarDespachos, type DespachoLinea } from "../api/despachosApi";
import LineaDespacho from "./LineaDespacho";

/** Detalle de una solicitud: sus líneas por despachar, con serie, observación y foto (RutaImagen) editables. */
export default function SolicitudPage() {
  const { nro = "" } = useParams();
  const navigate = useNavigate();
  const [lineas, setLineas] = useState<DespachoLinea[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true);
    setError("");
    try {
      const todas = await consultarDespachos(nro, "");
      setLineas(todas.filter((l) => l.nroSolicitud === nro));
    } catch (e) {
      setError(getErrorMessage(e));
      setLineas([]);
    } finally {
      setCargando(false);
    }
  }, [nro]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const cab = lineas[0];

  return (
    <main className="lista">
      <header className="barra">
        <div>
          <h1>Solicitud {nro}</h1>
          {cab && <small>{cab.esSistemaNuevo ? "Origen: sistema nuevo" : "Origen: sistema antiguo"}</small>}
        </div>
        <button type="button" className="sec" onClick={() => navigate("/")}>
          Volver
        </button>
      </header>

      {cab && (
        <section className="card-grupo resumen">
          <dl>
            <dt>Site</dt>
            <dd>{`${cab.idSite ?? ""} ${cab.nombreSite ?? ""}`.trim() || "—"}</dd>
            {cab.nombreProyecto && (<><dt>Proyecto</dt><dd>{cab.nombreProyecto}</dd></>)}
            {cab.nombreCliente && (<><dt>Cliente</dt><dd>{cab.nombreCliente}</dd></>)}
            {cab.fechaCreacion && (<><dt>Creada</dt><dd>{new Date(cab.fechaCreacion).toLocaleDateString("es-PE")}</dd></>)}
          </dl>
        </section>
      )}

      {aviso && <p className="ok" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {cargando && <p>Cargando…</p>}

      {!cargando && !error && lineas.length === 0 && (
        <section className="card-grupo resumen">
          <p>Esta solicitud ya no tiene líneas por despachar.</p>
          <button type="button" onClick={() => navigate("/", { replace: true })}>Volver a la lista</button>
        </section>
      )}

      {lineas.length > 0 && (
        <section className="card-grupo">
          {lineas.map((l) => (
            <LineaDespacho
              key={`${l.nroSolicitud}-${l.posicion}`}
              linea={l}
              onListo={(mensaje) => {
                setAviso(mensaje);
                void cargar();
              }}
            />
          ))}
        </section>
      )}
    </main>
  );
}
