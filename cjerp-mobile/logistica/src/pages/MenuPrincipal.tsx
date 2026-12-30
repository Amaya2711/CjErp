import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ControlTamano, useSession } from "@cjerp/shared";
import { usePreparados } from "../preparados";
import { useEnviados } from "../enviados";
import { useExcedentes } from "../excedentes";
import { useRecojer } from "../recojer";
import { consultarMenusPermitidos, type MenusPermitidos } from "../api/accesoApi";
import logo from "../assets/cj-telecom-logo.png";

type Opcion = { titulo: string; detalle: string; ruta: string; menu: keyof MenusPermitidos; insignia?: number };

/** Menú principal de Logística: una opción por etapa (X DESPACHAR, X ENVIAR…). */
export default function MenuPrincipal() {
  const { user, logout } = useSession();
  const navigate = useNavigate();
  const { items } = usePreparados();
  const { items: porEnviar } = useEnviados();
  const { items: porExcedente } = useExcedentes();
  const { items: porRecojer } = useRecojer();

  // null = aún no se sabe (no se muestra nada hasta conocer los permisos); si la consulta falla se muestran todas y el servidor decide.
  const [permitidos, setPermitidos] = useState<MenusPermitidos | null>(null);
  useEffect(() => {
    consultarMenusPermitidos().then(setPermitidos).catch(() => setPermitidos({ despachos: true, envios: true, excedentes: true, recojer: true }));
  }, []);

  const todas: Opcion[] = [
    { titulo: "X DESPACHAR", detalle: "Preparar y autorizar los despachos pendientes", ruta: "/despachar", menu: "despachos", insignia: items.length },
    { titulo: "X ENVIAR", detalle: "Registrar la guía de remisión de lo despachado", ruta: "/enviar", menu: "envios", insignia: porEnviar.length },
    { titulo: "EXCEDENTE", detalle: "Registrar el retorno de excedentes (agencia, guía y foto)", ruta: "/excedente", menu: "excedentes", insignia: porExcedente.length },
    { titulo: "X RECOJER", detalle: "Dar la conformidad del recojo de excedentes", ruta: "/recojer", menu: "recojer", insignia: porRecojer.length },
  ];
  const opciones = permitidos ? todas.filter((o) => permitidos[o.menu]) : [];

  return (
    <main className="lista">
      <header className="barra">
        <div>
          <h1>Logística</h1>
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

      {permitidos && opciones.length === 0 && <p className="aviso">No tiene opciones de logística asignadas. Solicite el permiso por menú.</p>}

      <ControlTamano />

      <nav className="menu-opciones" aria-label="Opciones de logística">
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
