import { Outlet } from "react-router-dom";
import { useRecojer } from "../recojer";
import BarraPestanas from "./BarraPestanas";

/** Marco de RECOJER: pestañas Recojer (lista y detalle) y Resumen (lo preparado), y acceso al menú. */
export default function LayoutRecojer() {
  const { items } = useRecojer();
  return (
    <>
      <div className="con-pestanas">
        <Outlet />
      </div>
      <BarraPestanas base="/recojer" etiqueta="Recojer" cantidad={items.length} />
    </>
  );
}
