import { useState } from "react";
import { aplicarEscalaUi, ESCALA_MAX, ESCALA_MIN, ESCALA_PASO, leerEscalaUi } from "./escalaUi";

/** Botones A− / A+ para achicar o agrandar toda la interfaz (útil en celulares donde los botones se ven muy grandes). */
export function ControlTamano() {
  const [escala, setEscala] = useState(leerEscalaUi);
  const cambiar = (delta: number) => setEscala(aplicarEscalaUi(escala + delta));
  return (
    <div className="tamano" role="group" aria-label="Tamaño de la pantalla">
      <button type="button" className="sec" onClick={() => cambiar(-ESCALA_PASO)} disabled={escala <= ESCALA_MIN} aria-label="Achicar pantalla">A−</button>
      <button type="button" className="sec tamano-restablecer" onClick={() => setEscala(aplicarEscalaUi(1))} aria-label="Tamaño normal">{Math.round(escala * 100)}%</button>
      <button type="button" className="sec" onClick={() => cambiar(ESCALA_PASO)} disabled={escala >= ESCALA_MAX} aria-label="Agrandar pantalla">A+</button>
    </div>
  );
}
