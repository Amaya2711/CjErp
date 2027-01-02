/** Montos siempre en la moneda REAL del recibo (nunca convertidos a soles). */
const SIMBOLO: Record<number, string> = { 1: "S/", 2: "US$", 3: "€", 4: "RD$", 5: "COP$" };

export const simboloMoneda = (tipo: number | null) => (tipo != null ? SIMBOLO[tipo] ?? `M${tipo}` : "");

export const fmtMonto = (v: number | null | undefined, tipo: number | null = null) =>
  v == null ? "—" : `${simboloMoneda(tipo)} ${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`.trim();

/** Convierte lo tipeado ("1,234.50" o "1234,5") a número; vacío = null; inválido = NaN. */
export function parseMonto(texto: string): number | null {
  const t = texto.trim().replace(/\s/g, "");
  if (!t) return null;
  const normal = /,\d{1,4}$/.test(t) && !t.includes(".") ? t.replace(",", ".") : t.replace(/,/g, "");
  return /^\d+(\.\d+)?$/.test(normal) ? Number(normal) : Number.NaN;
}
