import * as SQLite from 'expo-sqlite';

// Preferencias simples del dispositivo (clave/valor) en una base SQLite propia; no toca cj_movil.db.
let dbPromise = null;
const getDb = () => {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('cj_prefs.db').then(async (db) => {
      await db.execAsync('CREATE TABLE IF NOT EXISTS Pref (Clave TEXT PRIMARY KEY NOT NULL, Valor TEXT NOT NULL);');
      return db;
    });
  }
  return dbPromise;
};

export async function leerPref(clave) {
  try {
    const db = await getDb();
    const fila = await db.getFirstAsync('SELECT Valor FROM Pref WHERE Clave = ?', [clave]);
    return fila ? fila.Valor : null;
  } catch {
    return null;
  }
}

export async function guardarPref(clave, valor) {
  try {
    const db = await getDb();
    await db.runAsync('INSERT OR REPLACE INTO Pref (Clave, Valor) VALUES (?, ?)', [clave, String(valor)]);
  } catch {
    /* sin almacenamiento */
  }
}
