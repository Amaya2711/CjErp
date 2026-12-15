import httpClient from "./httpClient";

export type DniLado = "FRENTE" | "REVERSO";
export type DniEstado = { idEmpleado: number; tieneFrente: boolean; tieneReverso: boolean };
export type DniPendientes = { frente: File | null; reverso: File | null };

export const DNI_VACIO: DniPendientes = { frente: null, reverso: null };

/** esContrata: la clave es ContrataPersona.IdContrata (ruta propia de contratas) en vez de EmpleadoCj.IdEmpleado. */
const url = (id: number, esContrata = false) =>
  esContrata ? `/mantenimiento/contratas/personas/${id}/dni` : `/empleados/${id}/dni`;

export async function obtenerEstadoDni(idEmpleado: number, esContrata = false): Promise<DniEstado> {
  return httpClient.get<DniEstado>(url(idEmpleado, esContrata));
}

export async function subirDni(idEmpleado: number, lado: DniLado, archivo: File, esContrata = false): Promise<DniEstado> {
  const formData = new FormData();
  formData.append("lado", lado);
  formData.append("archivo", archivo);
  return httpClient.post<DniEstado>(url(idEmpleado, esContrata), formData, { timeout: 120000 });
}

/** Sube las imágenes elegidas (las que existan). Devuelve el mensaje de error si alguna falla; el empleado ya está guardado. */
export async function subirDniPendientes(idEmpleado: number, pendientes: DniPendientes, esContrata = false): Promise<string | null> {
  try {
    if (pendientes.frente) await subirDni(idEmpleado, "FRENTE", pendientes.frente, esContrata);
    if (pendientes.reverso) await subirDni(idEmpleado, "REVERSO", pendientes.reverso, esContrata);
    return null;
  } catch (err) {
    const e = err as { response?: { data?: { message?: string } }; message?: string };
    return e?.response?.data?.message || e?.message || "No se pudo cargar la imagen del DNI.";
  }
}

export async function abrirDni(idEmpleado: number, lado: DniLado, esContrata = false): Promise<void> {
  const blob = await httpClient.get<Blob>(`${url(idEmpleado, esContrata)}/archivo`, { params: { lado }, responseType: "blob" });
  const objectUrl = URL.createObjectURL(blob);
  window.open(objectUrl, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
}
