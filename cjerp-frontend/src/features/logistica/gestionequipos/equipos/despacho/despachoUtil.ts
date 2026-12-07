import { ingresoStyles } from "../ingreso/ingresoComun";

export const hoyIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const horaActual = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** Clave de una línea de solicitud (nroSolicitud|posicion). */
export const claveFila = (l: { nroSolicitud: string; posicion: string }) => `${l.nroSolicitud}|${l.posicion}`;

export const estilosPanel = {
  campo: { display: "flex", flexDirection: "column" as const, gap: 3, fontSize: 12, color: "#475569" },
  aviso: { color: "#92400E", background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 8, padding: "6px 10px", fontSize: 12 },
  fila: { display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" as const },
  botonMini: {
    border: "1px solid #1F6F8B",
    background: "#FFFFFF",
    color: "#1F6F8B",
    borderRadius: 6,
    padding: "1px 10px",
    fontSize: 11,
    fontWeight: 600,
    cursor: "pointer",
  },
  base: ingresoStyles,
};

/** Reduce la foto (lado mayor 1600 px, JPEG) para subirla rápido; el servidor admite hasta 10 MB. */
export async function reducirImagen(archivo: File, maxLado = 1600): Promise<File> {
  if (!archivo.type.startsWith("image/")) return archivo;
  const bitmap = await createImageBitmap(archivo).catch(() => null);
  if (!bitmap) return archivo;
  const escala = Math.min(1, maxLado / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.8));
  return blob ? new File([blob], "foto.jpg", { type: "image/jpeg" }) : archivo;
}
