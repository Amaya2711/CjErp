/** dd/mm/aaaa a partir de una fecha ISO (yyyy-mm-dd); vacío si no hay fecha. */
export function fmtFecha(iso?: string | null): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("es-PE");
}

/** Fecha local como yyyy-mm-dd (para <input type="date">). */
export function isoLocal(d: Date): string {
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mes}-${dia}`;
}

export const hoyIso = () => isoLocal(new Date());

/** Hace n días como yyyy-mm-dd. */
export function haceDiasIso(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoLocal(d);
}

const SIMBOLO: Record<string, string> = {
  SOLES: "S/",
  DOLARES: "US$",
  "DÓLARES": "US$",
  EUROS: "€",
  "PESO DOMINICANO": "RD$",
  "PESO COLOMBIANO": "COL$",
};

/** Símbolo para el nombre de moneda que devuelve el servidor (o el nombre tal cual si no se reconoce). */
export function simboloMoneda(moneda: string): string {
  const k = (moneda ?? "").trim().toUpperCase();
  return SIMBOLO[k] ?? (moneda || "");
}

/** Monto en la moneda real, p. ej. «S/ 1,234.50». Nunca convierte. */
export function fmtMonto(valor: number | null | undefined, moneda: string): string {
  return fmtConSimbolo(valor, simboloMoneda(moneda));
}

/** Monto cuando ya se conoce el símbolo (S/, US$, …). */
export function fmtConSimbolo(valor: number | null | undefined, simbolo: string): string {
  const s = Number(valor ?? 0).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return simbolo ? `${simbolo} ${s}` : s;
}

export const fmtPct = (v: number | null | undefined) =>
  v == null ? "-" : `${Number(v).toLocaleString("es-PE", { maximumFractionDigits: 1 })} %`;

/** Semáforo del % Ficticio: verde < 50, ámbar 50–70, rojo > 70 (los mismos cortes que pagos_v2). */
export function nivelFicticio(p: number): "bajo" | "medio" | "alto" {
  return p > 70 ? "alto" : p >= 50 ? "medio" : "bajo";
}
