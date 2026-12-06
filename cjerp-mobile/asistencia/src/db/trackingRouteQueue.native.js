import * as SQLite from 'expo-sqlite';

const DATABASE_NAME = 'cj_movil.db';
const TABLE_NAME = 'TrackingRouteQueue';

let databasePromise = null;
let schemaPromise = null;

const getLimaDateTime = (timestamp = Date.now()) => {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString();
  }

  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });

    const parts = formatter.formatToParts(date);
    const values = {};
    parts.forEach((part) => {
      if (part.type !== 'literal') {
        values[part.type] = part.value;
      }
    });

    if (values.year && values.month && values.day && values.hour && values.minute && values.second) {
      return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}:${values.second}`;
    }
  } catch (error) {
    console.warn('[trackingRouteQueue.native][getLimaDateTime]', error?.message || error);
  }

  return date.toISOString();
};

const getDatabaseAsync = async () => {
  if (!databasePromise) {
    databasePromise = SQLite.openDatabaseAsync(DATABASE_NAME);
  }
  return databasePromise;
};

const ensureSchemaAsync = async () => {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const db = await getDatabaseAsync();
      await db.execAsync(`
        PRAGMA journal_mode = WAL;

        CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
          PointId INTEGER PRIMARY KEY AUTOINCREMENT,
          SessionId TEXT NOT NULL,
          CodEmp TEXT NULL,
          UsuarioAct TEXT NULL,
          FechaHora TEXT NOT NULL,
          CapturedAtMs INTEGER NOT NULL,
          Latitud REAL NOT NULL,
          Longitud REAL NOT NULL,
          Accuracy REAL NULL,
          Speed REAL NULL,
          Heading REAL NULL,
          Source TEXT NOT NULL,
          Intentos INTEGER NOT NULL DEFAULT 0,
          UltimoError TEXT NULL,
          CreatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UpdatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS IX_${TABLE_NAME}_SessionId_FechaHora
          ON ${TABLE_NAME} (SessionId, FechaHora);
      `);
      return db;
    })();
  }

  try {
    return await schemaPromise;
  } finally {
    schemaPromise = null;
  }
};

const normalizePoint = (session, point) => {
  const latitud = Number(point?.latitud);
  const longitud = Number(point?.longitud);
  const capturedAtMs = Number.isFinite(Number(point?.capturedAtMs)) ? Number(point.capturedAtMs) : Date.now();
  return {
    SessionId: String(session?.sessionId ?? ''),
    CodEmp: session?.codEmp !== null && typeof session?.codEmp !== 'undefined' ? String(session.codEmp) : null,
    UsuarioAct: session?.usuarioAct !== null && typeof session?.usuarioAct !== 'undefined' ? String(session.usuarioAct) : null,
    FechaHora: typeof point?.fechaHora === 'string' && point.fechaHora.trim() ? point.fechaHora.trim() : getLimaDateTime(capturedAtMs),
    CapturedAtMs: capturedAtMs,
    Latitud: Number.isFinite(latitud) ? latitud : null,
    Longitud: Number.isFinite(longitud) ? longitud : null,
    Accuracy: Number.isFinite(Number(point?.accuracy)) ? Number(point.accuracy) : null,
    Speed: Number.isFinite(Number(point?.speed)) ? Number(point.speed) : null,
    Heading: Number.isFinite(Number(point?.heading)) ? Number(point.heading) : null,
    Source: String(point?.source || 'background-task').slice(0, 50),
  };
};

const getRowsByIds = async (db, pointIds = []) => {
  const ids = Array.isArray(pointIds)
    ? pointIds.map((value) => Number(value)).filter((value) => Number.isFinite(value))
    : [];
  if (ids.length === 0) {
    return [];
  }

  const placeholders = ids.map(() => '?').join(',');
  return db.getAllAsync(
    `SELECT PointId, SessionId, CodEmp, UsuarioAct, FechaHora, CapturedAtMs, Latitud, Longitud, Accuracy, Speed, Heading, Source, Intentos, UltimoError, CreatedAt, UpdatedAt
     FROM ${TABLE_NAME}
     WHERE PointId IN (${placeholders})
     ORDER BY FechaHora ASC, PointId ASC`,
    ids
  );
};

export const queueTrackingPoints = async ({ session, points = [] }) => {
  const db = await ensureSchemaAsync();
  const normalizedPoints = Array.isArray(points)
    ? points.map((point) => normalizePoint(session, point)).filter((point) => point.SessionId && Number.isFinite(Number(point.Latitud)) && Number.isFinite(Number(point.Longitud)))
    : [];

  if (normalizedPoints.length === 0) {
    return { queuedCount: 0, totalCount: 0 };
  }

  await db.execAsync('BEGIN');
  try {
    for (const point of normalizedPoints) {
      await db.runAsync(
        `INSERT INTO ${TABLE_NAME}
          (SessionId, CodEmp, UsuarioAct, FechaHora, CapturedAtMs, Latitud, Longitud, Accuracy, Speed, Heading, Source, Intentos, UltimoError, UpdatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, CURRENT_TIMESTAMP)`,
        [
          point.SessionId,
          point.CodEmp,
          point.UsuarioAct,
          point.FechaHora,
          point.CapturedAtMs,
          point.Latitud,
          point.Longitud,
          point.Accuracy,
          point.Speed,
          point.Heading,
          point.Source,
        ]
      );
    }
    await db.execAsync('COMMIT');
    return { queuedCount: normalizedPoints.length, totalCount: normalizedPoints.length };
  } catch (error) {
    await db.execAsync('ROLLBACK');
    throw error;
  }
};

export const getQueuedTrackingPoints = async ({ sessionId } = {}) => {
  const db = await ensureSchemaAsync();
  const sessionIdValue = sessionId === null || typeof sessionId === 'undefined' ? null : String(sessionId);
  if (sessionIdValue) {
    return db.getAllAsync(
      `SELECT PointId, SessionId, CodEmp, UsuarioAct, FechaHora, CapturedAtMs, Latitud, Longitud, Accuracy, Speed, Heading, Source, Intentos, UltimoError, CreatedAt, UpdatedAt
       FROM ${TABLE_NAME}
       WHERE SessionId = ?
       ORDER BY FechaHora ASC, PointId ASC`,
      [sessionIdValue]
    );
  }

  return db.getAllAsync(
    `SELECT PointId, SessionId, CodEmp, UsuarioAct, FechaHora, CapturedAtMs, Latitud, Longitud, Accuracy, Speed, Heading, Source, Intentos, UltimoError, CreatedAt, UpdatedAt
     FROM ${TABLE_NAME}
     ORDER BY FechaHora ASC, PointId ASC`
  );
};

export const getQueuedTrackingCount = async ({ sessionId } = {}) => {
  const db = await ensureSchemaAsync();
  const sessionIdValue = sessionId === null || typeof sessionId === 'undefined' ? null : String(sessionId);
  const row = sessionIdValue
    ? await db.getFirstAsync(`SELECT COUNT(1) AS Total FROM ${TABLE_NAME} WHERE SessionId = ?`, [sessionIdValue])
    : await db.getFirstAsync(`SELECT COUNT(1) AS Total FROM ${TABLE_NAME}`);
  return Number(row?.Total ?? 0);
};

export const deleteQueuedTrackingPoints = async (pointIds = []) => {
  const db = await ensureSchemaAsync();
  const ids = Array.isArray(pointIds)
    ? pointIds.map((value) => Number(value)).filter((value) => Number.isFinite(value))
    : [];
  if (ids.length === 0) {
    return { deletedCount: 0 };
  }

  const placeholders = ids.map(() => '?').join(',');
  const result = await db.runAsync(
    `DELETE FROM ${TABLE_NAME}
     WHERE PointId IN (${placeholders})`,
    ids
  );

  return {
    deletedCount: Number(result?.changes ?? ids.length) || ids.length,
  };
};

export const markQueuedTrackingPointsFailed = async (pointIds = [], errorMessage = null) => {
  const db = await ensureSchemaAsync();
  const rows = await getRowsByIds(db, pointIds);
  const ids = rows.map((row) => Number(row.PointId)).filter((value) => Number.isFinite(value));
  if (ids.length === 0) {
    return { updatedCount: 0 };
  }

  const placeholders = ids.map(() => '?').join(',');
  const result = await db.runAsync(
    `UPDATE ${TABLE_NAME}
     SET Intentos = COALESCE(Intentos, 0) + 1,
         UltimoError = ?,
         UpdatedAt = CURRENT_TIMESTAMP
     WHERE PointId IN (${placeholders})`,
    [String(errorMessage || 'Error al sincronizar tracking').slice(0, 250), ...ids]
  );

  return {
    updatedCount: Number(result?.changes ?? ids.length) || ids.length,
  };
};

export const clearQueuedTrackingPoints = async ({ sessionId } = {}) => {
  const db = await ensureSchemaAsync();
  const sessionIdValue = sessionId === null || typeof sessionId === 'undefined' ? null : String(sessionId);
  if (!sessionIdValue) {
    const result = await db.runAsync(`DELETE FROM ${TABLE_NAME}`);
    return { deletedCount: Number(result?.changes ?? 0) || 0 };
  }

  const result = await db.runAsync(`DELETE FROM ${TABLE_NAME} WHERE SessionId = ?`, [sessionIdValue]);
  return { deletedCount: Number(result?.changes ?? 0) || 0 };
};

