import { useEffect, useState, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { consultarMenus, type MenusTi } from "../api/tiApi";

/** Deja entrar a una opción de TI solo si el usuario tiene el permiso de menú; si no, vuelve al inicio. La seguridad real está en el servidor. */
export default function GuardaMenu({ menu, children }: { menu: keyof MenusTi; children: ReactNode }) {
  const [permitido, setPermitido] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelado = false;
    consultarMenus()
      .then((m) => !cancelado && setPermitido(m[menu]))
      .catch(() => !cancelado && setPermitido(false));
    return () => {
      cancelado = true;
    };
  }, [menu]);
  if (permitido === null) return <p className="aviso">Cargando…</p>;
  return permitido ? <>{children}</> : <Navigate to="/" replace />;
}
