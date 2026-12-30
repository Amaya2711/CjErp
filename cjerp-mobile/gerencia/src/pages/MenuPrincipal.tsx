import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ControlTamano, useSession } from "@cjerp/shared";
import { consultarContadores, consultarMenusPermitidos, type Bandeja, type Contadores, type MenusPermitidos } from "../api/gerenciaApi";
import { useBandeja } from "../bandeja";
import logo from "../assets/cj-telecom-logo.png";

type Opcion = { titulo: string; detalle: string; ruta: string; menu: Bandeja; insignia?: number | null };

/** Menú principal de Gerencia: una opción por bandeja (APROBAR, RE-APROBAR, % FICTICIO, HORMIGA). Solo se muestran las que el usuario tiene asignadas. */
export default function MenuPrincipal() {
  const { user, logout } = useSession();
  const navigate = useNavigate();
  const { fechas } = useBandeja();

  // null = aún no se sabe (no se muestra nada hasta conocer los permisos); si la consulta falla se muestran todas y el servidor decide.
  const [permitidos, setPermitidos] = useState<MenusPermitidos | null>(null);
  const [pendientes, setPendientes] = useState<Contadores | null>(null);

  useEffect(() => {
    consultarMenusPermitidos()
      .then(setPermitidos)
      .catch(() =>
        setPermitidos({
          aprobar: true,
          reaprobar: true,
          hormiga: true,
          ficticio: true,
          puedeEjecutarAprobar: false,
          puedeEjecutarReaprobar: false,
          puedeEjecutarHormiga: false,
          puedeEjecutarFicticio: false,
        }),
      );
  }, []);

  // Contadores de las bandejas visibles. APROBAR se acota por las mismas fechas de su lista; las demás ya traen el corte de % Ficticio del servidor.
  const hayOpciones = Boolean(permitidos && (permitidos.aprobar || permitidos.reaprobar || permitidos.hormiga || permitidos.ficticio));
  useEffect(() => {
    if (!hayOpciones) return;
    consultarContadores(fechas.desde || undefined, fechas.hasta || undefined)
      .then(setPendientes)
      .catch(() => setPendientes(null));
  }, [hayOpciones, fechas.desde, fechas.hasta]);

  const todas: Opcion[] = [
    { titulo: "APROBAR", detalle: "Revisar y aprobar los gastos de planilla pendientes", ruta: "/aprobar", menu: "aprobar", insignia: pendientes?.aprobar },
    { titulo: "RE-APROBAR", detalle: "Segunda aprobación de los gastos que lo requieren", ruta: "/reaprobar", menu: "reaprobar", insignia: pendientes?.reaprobar },
    { titulo: "% FICTICIO > 70", detalle: "Gastos de re-aprobar y hormiga con % Ficticio alto", ruta: "/ficticio", menu: "ficticio", insignia: pendientes?.ficticio },
    { titulo: "HORMIGA", detalle: "Gastos hormiga pendientes de aprobación final", ruta: "/hormiga", menu: "hormiga", insignia: pendientes?.hormiga },
  ];
  const opciones = permitidos ? todas.filter((o) => permitidos[o.menu]) : [];

  return (
    <main className="lista">
      <header className="barra">
        <div>
          <h1>Gerencia</h1>
          <small>{user?.nombreEmpleado || user?.idUsuario}</small>
        </div>
        <button type="button" className="sec" onClick={() => void logout()}>
          Salir
        </button>
      </header>

      <div className="marca marca-menu">
        <img src={logo} alt="CJ telecom" />
        <p>Seleccione una opción</p>
      </div>

      {permitidos && opciones.length === 0 && <p className="aviso">No tiene opciones de Gerencia asignadas. Solicite el permiso por menú.</p>}

      <ControlTamano />

      <nav className="menu-opciones" aria-label="Opciones de Gerencia">
        {opciones.map((o) => (
          <button key={o.ruta} type="button" className="menu-opcion" onClick={() => navigate(o.ruta)}>
            <span>
              <strong>{o.titulo}</strong>
              <small>{o.detalle}</small>
            </span>
            {o.insignia ? <span className="insignia">{o.insignia}</span> : <span aria-hidden="true">›</span>}
          </button>
        ))}
      </nav>
    </main>
  );
}
