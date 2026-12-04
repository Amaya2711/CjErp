import { Outlet } from "react-router-dom";
import { useEnviados } from "../enviados";
import BarraPestanas from "./BarraPestanas";

/** Marco de X ENVIAR: pestañas Envío (lista y detalle) y Resumen (lo preparado, con los datos de la guía de remisión), y acceso al menú. */
export default function LayoutEnvio() {
  const { items } = useEnviados();
  return (
    <>
      <div className="con-pestanas">
        <Outlet />
      </div>
      <BarraPestanas base="/enviar" etiqueta="Envío" cantidad={items.length} />
    </>
  );
}
