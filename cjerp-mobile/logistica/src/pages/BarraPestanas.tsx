import { NavLink, useLocation } from "react-router-dom";

type Props = {
  /** Ruta base de la etapa: "/despachar" o "/enviar". */
  base: string;
  /** Nombre de la primera pestaña: "Despacho" o "Envío". */
  etiqueta: string;
  /** Líneas preparadas en el resumen (se muestra como contador). */
  cantidad: number;
};

/** Barra inferior de una etapa: Menú · (Despacho | Envío) · Resumen. */
export default function BarraPestanas({ base, etiqueta, cantidad }: Props) {
  const { pathname } = useLocation();
  const enResumen = pathname.startsWith(`${base}/resumen`);

  return (
    <nav className="pestanas" aria-label={`Secciones de ${etiqueta}`}>
      <NavLink to="/" end>
        Menú
      </NavLink>
      <NavLink to={base} className={!enResumen ? "activa" : ""}>
        {etiqueta}
      </NavLink>
      <NavLink to={`${base}/resumen`} className={enResumen ? "activa" : ""}>
        Resumen{cantidad > 0 && <span className="insignia">{cantidad}</span>}
      </NavLink>
    </nav>
  );
}
