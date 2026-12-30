export async function leerPref(clave) {
  try {
    return window.localStorage.getItem(clave);
  } catch {
    return null;
  }
}

export async function guardarPref(clave, valor) {
  try {
    window.localStorage.setItem(clave, String(valor));
  } catch {
    /* sin almacenamiento */
  }
}
