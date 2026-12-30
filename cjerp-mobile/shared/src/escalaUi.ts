/**
 * Tamaño de la interfaz (botones, textos, opciones). Se guarda en el dispositivo y se aplica con la
 * variable CSS --escala, que cada app usa en `#root { zoom: var(--escala) }`.
 * Es solo una preferencia visual del usuario; no interviene en reglas de negocio.
 */
const CLAVE = "cjerp.mobile.escalaUi";
export const ESCALA_MIN = 0.6;
export const ESCALA_MAX = 1.2;
export const ESCALA_PASO = 0.1;

function limitar(valor: number): number {
  if (!Number.isFinite(valor)) return 1;
  const redondeado = Math.round(valor * 10) / 10;
  return Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, redondeado));
}

export function leerEscalaUi(): number {
  try {
    const guardado = localStorage.getItem(CLAVE);
    return guardado === null ? 1 : limitar(Number(guardado));
  } catch {
    return 1;
  }
}

export function aplicarEscalaUi(escala: number): number {
  const valor = limitar(escala);
  document.documentElement.style.setProperty("--escala", String(valor));
  try {
    localStorage.setItem(CLAVE, String(valor));
  } catch {
    /* sin almacenamiento */
  }
  return valor;
}

/** Llamar una vez al arrancar la app (antes de renderizar) para recuperar el tamaño elegido. */
export function aplicarEscalaUiGuardada(): void {
  document.documentElement.style.setProperty("--escala", String(leerEscalaUi()));
}
