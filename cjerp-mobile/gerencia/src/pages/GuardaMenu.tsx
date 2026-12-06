import { useEffect, useState, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { consultarMenusPermitidos, type Bandeja, type MenusPermitidos } from "../api/gerenciaApi";

/** Deja entrar a una opción de Gerencia solo si el usuario tiene permiso de menú; si no, vuelve al menú principal. La seguridad real está en el servidor. */
export default function GuardaMenu({ menu, children }: { menu: Bandeja; children: ReactNode }) {
  const [permitido, setPermitido] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelado = false;
    consultarMenusPermitidos()
      .then((m: MenusPermitidos) => !cancelado && setPermitido(m[menu]))
      // Si no se puede consultar, se deja pasar: el servidor igualmente rechaza cada operación sin permiso.
      .catch(() => !cancelado && setPermitido(true));
    return () => {
      cancelado = true;
    };
  }, [menu]);

  if (permitido === null) return <p className="aviso">Cargando…</p>;
  return permitido ? <>{children}</> : <Navigate to="/" replace />;
}
