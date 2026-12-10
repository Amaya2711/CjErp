export type AuthUser = {
  token: string;
  expiration?: string;
  sessionId?: string;
  /** Minutos de inactividad permitidos para este usuario (lo define el backend). */
  idleTimeoutMinutes?: number;
  nombre?: string;
  nombreEmpleado?: string;
  empleado?: string;
  correo?: string;
  email?: string;
  usuario?: string;
  userName?: string;
  username?: string;
  codEmp?: string | number;
  idEmpleado?: string | number;
  idCargo?: string | number;
  codVal?: string | number;
  cuadrilla?: string | number;
  idperfil?: number;
  idrol?: number;
};

const STORAGE_KEY = "authUser";
const LAST_ACTIVITY_KEY = "authLastActivityAt";

export function saveAuthUser(user: AuthUser) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  markAuthActivity();
}

export function getAuthUser(): AuthUser | null {
  const value = localStorage.getItem(STORAGE_KEY);
  if (!value) return null;

  try {
    return JSON.parse(value) as AuthUser;
  } catch {
    return null;
  }
}

export function clearAuthUser() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(LAST_ACTIVITY_KEY);
  sessionStorage.clear();
}

export const ID_ROL_ADMIN = 4;
export const ID_ROL_SISTEMAS = 5;

/** Rol 4 (ADMIN) o 5 (SISTEMAS) omiten restricciones de acciones internas de las páginas; el resto queda sujeto a sus permisos. */
export function hasFullPageActionAccess(user: AuthUser | null = getAuthUser()): boolean {
  const idRol = Number(user?.idrol);
  return idRol === ID_ROL_ADMIN || idRol === ID_ROL_SISTEMAS;
}

export const ID_PERFIL_ACCESO_TOTAL_PAGOS = 8;

/**
 * Acceso total en pagos_v2 (pestañas, botones y aprobación de OC): rol 4 (ADMIN) o 5 (SISTEMAS) Y además perfil 8.
 * Más estricto que hasFullPageActionAccess (que solo mira el rol); el resto queda sujeto a sus permisos.
 */
export function hasFullPagosV2Access(user: AuthUser | null = getAuthUser()): boolean {
  return hasFullPageActionAccess(user) && Number(user?.idperfil) === ID_PERFIL_ACCESO_TOTAL_PAGOS;
}

export function markAuthActivity(timestamp = Date.now()) {
  localStorage.setItem(LAST_ACTIVITY_KEY, timestamp.toString());
}

export function getLastAuthActivity(): number | null {
  const value = localStorage.getItem(LAST_ACTIVITY_KEY);
  if (!value) return null;

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
