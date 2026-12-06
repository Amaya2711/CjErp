import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { consultarEstadoPago, type Bandeja, type Pago } from "../api/gerenciaApi";
import { clavePago, useBandeja } from "../bandeja";
import BarraAcciones from "./BarraAcciones";
import TarjetaPago from "./TarjetaPago";
import { fmtMonto } from "./formatos";

const PAGINA = 40;

const TITULO: Record<Bandeja, string> = { aprobar: "Aprobar", reaprobar: "Re-aprobar", ficticio: "% Ficticio > 70", hormiga: "Hormiga" };

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function coincide(p: Pago, q: string): boolean {
  if (!q) return true;
  const texto = normalizar([p.correlativo, p.solicitante, p.responsable, p.cliente, p.proyecto, p.site, p.tarea, p.detalle, p.ot, p.idOc, p.serie, p.documento].join(" "));
  return q.split(/\s+/).every((t) => texto.includes(t));
}

/** Lista de pagos de una bandeja (APROBAR o RE-APROBAR): tarjetas, búsqueda, selección múltiple y barra de acciones. */
export default function BandejaPage({ bandeja }: { bandeja: Bandeja }) {
  const navigate = useNavigate();
  const { estado, fechas, setFechas, cargar, alternar, seleccionar, limpiarSeleccion } = useBandeja();
  const { lista, cargando, error, seleccion } = estado(bandeja);

  const [texto, setTexto] = useState("");
  const [limite, setLimite] = useState(PAGINA);
  const [aviso, setAviso] = useState("");
  const [colapsados, setColapsados] = useState<Set<string>>(new Set());

  // Al entrar se carga solo si aún no hay lista (al volver del detalle se conserva lo que ya se ve).
  useEffect(() => {
    if (!lista && !cargando) void cargar(bandeja);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bandeja]);

  const filtrados = useMemo(() => {
    const q = normalizar(texto.trim());
    return (lista?.items ?? []).filter((p) => coincide(p, q));
  }, [lista, texto]);

  useEffect(() => setLimite(PAGINA), [texto, bandeja]);

  // Si se busca un correlativo que no está en esta bandeja, se consulta en qué estado está y se avisa (puede estar en otra bandeja o en otro estado).
  const [otroEstado, setOtroEstado] = useState("");
  const numero = /^\d{4,}$/.test(texto.trim()) ? Number(texto.trim()) : 0;
  const sinResultados = Boolean(lista) && !cargando && filtrados.length === 0;
  useEffect(() => {
    setOtroEstado("");
    if (!numero || !sinResultados) return;
    let cancelado = false;
    const t = window.setTimeout(() => {
      consultarEstadoPago(numero)
        .then((e) => {
          if (cancelado) return;
          if (!e.encontrado) setOtroEstado(`El pago #${numero} no existe.`);
          else if (e.bandeja === bandeja)
            setOtroEstado(
              bandeja === "aprobar"
                ? `El pago #${numero} sí está en ${TITULO.aprobar}, pero fuera del rango de fechas del filtro. Amplíe las fechas y pulse Buscar.`
                : `El pago #${numero} está en ${TITULO[bandeja]}. Pulse Actualizar para verlo.`,
            );
          else if (e.bandeja) setOtroEstado(`El pago #${numero} no está en ${TITULO[bandeja]}: se encuentra en ${TITULO[e.bandeja].toUpperCase()}.`);
          else setOtroEstado(`El pago #${numero} no está en ${TITULO[bandeja]}: su estado es ${e.estadoNombre || `N° ${e.estado}`}.`);
        })
        .catch(() => !cancelado && setOtroEstado(""));
    }, 400);
    return () => {
      cancelado = true;
      window.clearTimeout(t);
    };
  }, [numero, sinResultados, bandeja]);

  const visibles = filtrados.slice(0, limite);
  const seleccionados = useMemo(() => (lista?.items ?? []).filter((p) => seleccion.has(clavePago(p))), [lista, seleccion]);
  const todosMarcados = filtrados.length > 0 && filtrados.every((p) => seleccion.has(clavePago(p)));

  // Totales por moneda REAL de lo que se está viendo (suma de presentación; nunca se convierte a soles).
  const totales = useMemo(() => {
    const m = new Map<string, { moneda: string; cantidad: number; total: number }>();
    for (const p of filtrados) {
      const t = m.get(p.moneda) ?? { moneda: p.moneda, cantidad: 0, total: 0 };
      t.cantidad += 1;
      t.total += p.total;
      m.set(p.moneda, t);
    }
    return [...m.values()];
  }, [filtrados]);

  // Como la pantalla web: RE-APROBAR y HORMIGA se agrupan por solicitante; % FICTICIO por estado de la planilla; APROBAR va en una sola lista.
  const grupos = useMemo(() => {
    if (bandeja === "aprobar") return null;
    const m = new Map<string, Pago[]>();
    for (const p of visibles) {
      const k = bandeja === "ficticio" ? (p.estadoNombre || `Estado ${p.estado}`).toUpperCase() : p.solicitante || "(sin solicitante)";
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    return [...m.entries()];
  }, [bandeja, visibles]);

  const abrirDetalle = (p: Pago) => navigate(`/${bandeja}/pago/${p.correlativo}`);

  const tarjeta = (p: Pago) => (
    <TarjetaPago key={clavePago(p)} pago={p} marcado={seleccion.has(clavePago(p))} onMarcar={() => alternar(bandeja, p)} onAbrir={() => abrirDetalle(p)} />
  );

  return (
    <main className="lista con-barra-acciones">
      <header className="barra">
        <div>
          <h1>{TITULO[bandeja]}</h1>
          <small>{cargando ? "Cargando…" : lista ? `${lista.total} pago(s) pendiente(s)` : ""}</small>
        </div>
        <div className="barra-botones">
          <button type="button" className="sec" onClick={() => void cargar(bandeja)} disabled={cargando}>
            Actualizar
          </button>
          <button type="button" className="sec" onClick={() => navigate("/")}>
            Menú
          </button>
        </div>
      </header>

      {bandeja === "aprobar" && (
        <form
          className="filtro-fechas"
          onSubmit={(e) => {
            e.preventDefault();
            void cargar("aprobar");
          }}
        >
          <label>
            Desde
            <input type="date" value={fechas.desde} onChange={(e) => setFechas({ ...fechas, desde: e.target.value })} />
          </label>
          <label>
            Hasta
            <input type="date" value={fechas.hasta} onChange={(e) => setFechas({ ...fechas, hasta: e.target.value })} />
          </label>
          <button type="submit" disabled={cargando}>
            Buscar
          </button>
        </form>
      )}

      <div className="buscar">
        <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar: correlativo, solicitante, site, OT…" aria-label="Buscar pagos" />
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      {aviso && <p className="ok" role="status">{aviso}</p>}

      {lista && (
        <section className="totales" aria-label="Totales por moneda">
          {totales.length === 0 ? (
            <small>Sin pagos en esta bandeja.</small>
          ) : (
            totales.map((t) => (
              <span key={t.moneda} className="total-moneda">
                {t.moneda}: <strong>{fmtMonto(t.total, t.moneda)}</strong> <small>({t.cantidad})</small>
              </span>
            ))
          )}
        </section>
      )}

      {filtrados.length > 0 && (
        <div className="seleccion-fila">
          <label className="check">
            <input type="checkbox" checked={todosMarcados} onChange={() => (todosMarcados ? limpiarSeleccion(bandeja) : seleccionar(bandeja, filtrados))} />
            Seleccionar todos ({filtrados.length})
          </label>
          {seleccionados.length > 0 && (
            <button type="button" className="sec" onClick={() => limpiarSeleccion(bandeja)}>
              Quitar selección ({seleccionados.length})
            </button>
          )}
        </div>
      )}

      {cargando && !lista && <p className="aviso">Consultando pagos… puede tardar unos segundos.</p>}

      {grupos
        ? grupos.map(([solicitante, pagos]) => {
            const cerrado = colapsados.has(solicitante);
            const totalGrupo = pagos.reduce<Record<string, number>>((a, p) => ({ ...a, [p.moneda]: (a[p.moneda] ?? 0) + p.total }), {});
            return (
              <section key={solicitante} className="card-grupo">
                <button
                  type="button"
                  className="grupo-cab"
                  aria-expanded={!cerrado}
                  onClick={() =>
                    setColapsados((prev) => {
                      const s = new Set(prev);
                      if (s.has(solicitante)) s.delete(solicitante);
                      else s.add(solicitante);
                      return s;
                    })
                  }
                >
                  <span>
                    <strong>{solicitante}</strong>
                    <small>{Object.entries(totalGrupo).map(([m, t]) => fmtMonto(t, m)).join(" · ")}</small>
                  </span>
                  <span className="chip">{pagos.length}</span>
                </button>
                {!cerrado && <div className="grupo-cuerpo">{pagos.map(tarjeta)}</div>}
              </section>
            );
          })
        : visibles.map(tarjeta)}

      {lista && filtrados.length === 0 && !cargando && <p className="aviso">No hay pagos que coincidan.</p>}
      {otroEstado && <p className="aviso aviso-estado" role="status">{otroEstado}</p>}

      {filtrados.length > visibles.length && (
        <button type="button" className="sec" onClick={() => setLimite((l) => l + PAGINA)}>
          Ver más ({filtrados.length - visibles.length} restantes)
        </button>
      )}

      <BarraAcciones
        bandeja={bandeja}
        pagos={seleccionados}
        onProcesados={(_, mensaje) => {
          setAviso(mensaje);
          window.setTimeout(() => setAviso(""), 6000);
        }}
      />
    </main>
  );
}
