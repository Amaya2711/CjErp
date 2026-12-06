import { Outlet } from "react-router-dom";
import { useExcedentes } from "../excedentes";
import BarraPestanas from "./BarraPestanas";

/** Marco de EXCEDENTE: pestañas Excedente (lista y detalle) y Resumen (lo preparado, con la guía de retorno), y acceso al menú. */
export default function LayoutExcedente() {
  const { items } = useExcedentes();
  return (
    <>
      <div className="con-pestanas">
        <Outlet />
      </div>
      <BarraPestanas base="/excedente" etiqueta="Excedente" cantidad={items.length} />
    </>
  );
}
