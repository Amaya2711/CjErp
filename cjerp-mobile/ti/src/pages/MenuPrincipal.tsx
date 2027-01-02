import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ControlTamano, getErrorMessage, useSession } from "@cjerp/shared";
import { consultarAcceso, consultarMenus, type MenusTi } from "../api/tiApi";
import logo from "../assets/cj-telecom-logo.png";

type Opcion = { titulo: string; detalle: string; ruta: string; menu: keyof MenusTi };

const OPCIONES: Opcion[] = [
  { titulo: "ESTADOS DE PLANILLA", detalle: "Cambiar el estado de uno o varios recibos", ruta: "/estados", menu: "estados" },
  { titulo: "NUEVA TAREA", detalle: "Crear una tarea del catálogo de gastos", ruta: "/tareas", menu: "tareas" },
  { titulo: "MONTOS DE PLANILLA", detalle: "Corregir subtotal, IGV, total, retención y total a pagar", ruta: "/montos", menu: "montos" },
];

/** Inicio de la app TI. Solo se entra con usuario y clave de la BD (login compartido); el permiso lo valida el servidor. */
export default function MenuPrincipal() {
  const { user, logout } = useSession();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [menus, setMenus] = useState<MenusTi | null>(null);

  useEffect(() => {
    consultarAcceso()
      .then(() => consultarMenus())
      .then(setMenus)
      .catch((e) => setError(getErrorMessage(e, "No tiene acceso a la aplicación TI.")));
  }, []);

  const visibles = menus ? OPCIONES.filter((o) => menus[o.menu]) : [];

  return (
    <main className="lista">
      <header className="barra">
        <div>
          <h1>TI</h1>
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

      {error && <p className="error" role="alert">{error}</p>}
      {!error && !menus && <p className="aviso">Cargando…</p>}
      {menus && visibles.length === 0 && <p className="aviso">No tiene opciones de TI asignadas. Solicite el permiso por menú.</p>}

      <ControlTamano />

      <nav className="menu-opciones" aria-label="Opciones de TI">
        {visibles.map((o) => (
          <button key={o.ruta} type="button" className="menu-opcion" onClick={() => navigate(o.ruta)}>
            <span>
              <strong>{o.titulo}</strong>
              <small>{o.detalle}</small>
            </span>
            <span aria-hidden="true">›</span>
          </button>
        ))}
      </nav>
    </main>
  );
}
