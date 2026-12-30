import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { guardarPref, leerPref } from './prefsStorage';

// Tamano de la interfaz elegido por el usuario (botones, textos, opciones). Solo preferencia visual.
const CLAVE = 'escalaUi';
export const ESCALA_MIN = 0.6;
export const ESCALA_MAX = 1.2;
export const ESCALA_PASO = 0.1;

const limitar = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, Math.round(n * 10) / 10));
};

const EscalaUiContext = createContext({ escala: 1, cambiar: () => {}, restablecer: () => {} });
export const useEscalaUi = () => useContext(EscalaUiContext);

/**
 * Escala toda la app: el contenido se dibuja en un lienzo de (ancho/escala x alto/escala) y se
 * transforma a pantalla completa, asi con 80 % caben mas opciones y los botones se ven mas chicos.
 */
export function EscalaUiProvider({ children }) {
  const [escala, setEscala] = useState(1);
  const { width, height } = useWindowDimensions();

  useEffect(() => {
    let cancelado = false;
    leerPref(CLAVE).then((v) => {
      if (!cancelado && v !== null) setEscala(limitar(v));
    });
    return () => { cancelado = true; };
  }, []);

  const fijar = useCallback((valor) => {
    const v = limitar(valor);
    setEscala(v);
    guardarPref(CLAVE, v);
  }, []);
  const cambiar = useCallback((delta) => fijar(escala + delta), [escala, fijar]);
  const restablecer = useCallback(() => fijar(1), [fijar]);
  const valor = useMemo(() => ({ escala, cambiar, restablecer }), [escala, cambiar, restablecer]);

  const w = width / escala;
  const h = height / escala;
  return (
    <EscalaUiContext.Provider value={valor}>
      <View style={{ flex: 1, overflow: 'hidden' }}>
        <View
          style={{
            width: w,
            height: h,
            transform: [{ translateX: -(w - width) / 2 }, { translateY: -(h - height) / 2 }, { scale: escala }],
          }}
        >
          {children}
        </View>
      </View>
    </EscalaUiContext.Provider>
  );
}
