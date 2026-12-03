import { NavLink, Outlet, useLocation } from "react-router-dom";
import { usePreparados } from "../preparados";

/** Marco con las dos pestañas: Despacho (lista y detalle) y Resumen (lo preparado, con el validador). */
export default function LayoutPestanas() {
  const { items } = usePreparados();
  const { pathname } = useLocation();
  const enDespacho = pathname === "/" || pathname.startsWith("/solicitud/");

  return (
    <>
      <div className="con-pestanas">
        <Outlet />
      </div>
      <nav className="pestanas" aria-label="Secciones">
        <NavLink to="/" className={enDespacho ? "activa" : ""} end>
          Despacho
        </NavLink>
        <NavLink to="/resumen" className={({ isActive }) => (isActive ? "activa" : "")}>
          Resumen{items.length > 0 && <span className="insignia">{items.length}</span>}
        </NavLink>
      </nav>
    </>
  );
}
