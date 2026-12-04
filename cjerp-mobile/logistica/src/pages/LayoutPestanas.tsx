import { Outlet } from "react-router-dom";
import { usePreparados } from "../preparados";
import BarraPestanas from "./BarraPestanas";

/** Marco de X DESPACHAR: pestañas Despacho (lista y detalle) y Resumen (lo preparado, con el validador), y acceso al menú. */
export default function LayoutPestanas() {
  const { items } = usePreparados();
  return (
    <>
      <div className="con-pestanas">
        <Outlet />
      </div>
      <BarraPestanas base="/despachar" etiqueta="Despacho" cantidad={items.length} />
    </>
  );
}
