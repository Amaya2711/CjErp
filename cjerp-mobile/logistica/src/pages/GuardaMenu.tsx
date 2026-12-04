import { useEffect, useState, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { consultarMenusPermitidos, type MenusPermitidos } from "../api/accesoApi";

/** Deja entrar a una opción de Logística solo si el usuario tiene permiso de menú; si no, vuelve al menú principal. La seguridad real está en el servidor. */
export default function GuardaMenu({ menu, children }: { menu: keyof MenusPermitidos; children: ReactNode }) {
  const [permitido, setPermitido] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelado = false;
    consultarMenusPermitidos()
      .then((m) => !cancelado && setPermitido(m[menu]))
      // Si no se puede consultar, se deja pasar: el servidor igualmente rechaza cada operación sin permiso.
      .catch(() => !cancelado && setPermitido(true));
    return () => {
      cancelado = true;
    };
  }, [menu]);

  if (permitido === null) return <p className="aviso">Cargando…</p>;
  return permitido ? <>{children}</> : <Navigate to="/" replace />;
}
