import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";

/** Barra superior de las pantallas de TI con botón para volver al menú. */
export default function CabeceraPagina({ titulo, children }: { titulo: string; children?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <>
      <header className="barra">
        <div>
          <h1>{titulo}</h1>
        </div>
        <button type="button" className="sec" onClick={() => navigate("/")}>
          Menú
        </button>
      </header>
      {children}
    </>
  );
}
