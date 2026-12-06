import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system';

const TRACKING_DIRECTORY = FileSystem.documentDirectory
  ? `${FileSystem.documentDirectory}asistencia-tracking/`
  : null;
const QUEUE_FILE = TRACKING_DIRECTORY ? `${TRACKING_DIRECTORY}routeQueue.json` : null;
const TRACKING_QUEUE_MAX_ENTRIES = 5000;

let memoryQueue = [];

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
    console.warn('[trackingRouteQueue.web][getLimaDateTime]', error?.message || error);
  }

  return date.toISOString();
};

const ensureDirectoryAsync = async () => {
  if (!TRACKING_DIRECTORY) return false;
  const info = await FileSystem.getInfoAsync(TRACKING_DIRECTORY);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(TRACKING_DIRECTORY, { intermediates: true });
  }
  return true;
};

const readQueueFromFile = async () => {
  if (!QUEUE_FILE) return memoryQueue;
  try {
    const info = await FileSystem.getInfoAsync(QUEUE_FILE);
    if (!info.exists) return [];
    const content = await FileSystem.readAsStringAsync(QUEUE_FILE);
    return content ? JSON.parse(content) : [];
  } catch (error) {
    console.warn('[trackingRouteQueue.web][read]', error?.message || error);
    return [];
  }
};

const writeQueueToFile = async (queue) => {
  if (!QUEUE_FILE) {
    memoryQueue = Array.isArray(queue) ? queue : [];
    return;
  }
  await ensureDirectoryAsync();
  await FileSystem.writeAsStringAsync(QUEUE_FILE, JSON.stringify(queue));
};

const getQueue = async () => readQueueFromFile();

const normalizePoint = (session, point) => {
  const latitud = Number(point?.latitud);
  const longitud = Number(point?.longitud);
  const capturedAtMs = Number.isFinite(Number(point?.capturedAtMs)) ? Number(point.capturedAtMs) : Date.now();
  return {
    PointId: String(point?.PointId || `${capturedAtMs}-${Math.random().toString(16).slice(2)}`),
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
    Intentos: Number.isFinite(Number(point?.Intentos)) ? Number(point.Intentos) : 0,
    UltimoError: point?.UltimoError ?? null,
  };
};

export const queueTrackingPoints = async ({ session, points = [] }) => {
  const current = await getQueue();
  const normalized = Array.isArray(points)
    ? points.map((point) => normalizePoint(session, point)).filter((point) => point.SessionId && Number.isFinite(Number(point.Latitud)) && Number.isFinite(Number(point.Longitud)))
    : [];

  if (normalized.length === 0) {
    return { queuedCount: 0, totalCount: Array.isArray(current) ? current.length : 0 };
  }

  const next = [...current, ...normalized].slice(-TRACKING_QUEUE_MAX_ENTRIES);
  await writeQueueToFile(next);
  return { queuedCount: normalized.length, totalCount: next.length };
};

export const getQueuedTrackingPoints = async ({ sessionId } = {}) => {
  const queue = await getQueue();
  const sessionIdValue = sessionId === null || typeof sessionId === 'undefined' ? null : String(sessionId);
  const rows = Array.isArray(queue) ? queue : [];
  if (!sessionIdValue) {
    return rows;
  }
  return rows.filter((row) => String(row.SessionId || '') === sessionIdValue);
};

export const getQueuedTrackingCount = async ({ sessionId } = {}) => {
  const rows = await getQueuedTrackingPoints({ sessionId });
  return Array.isArray(rows) ? rows.length : 0;
};

export const deleteQueuedTrackingPoints = async (pointIds = []) => {
  const ids = Array.isArray(pointIds) ? pointIds.map((value) => String(value)) : [];
  if (ids.length === 0) {
    return { deletedCount: 0 };
  }
  const queue = await getQueue();
  const next = queue.filter((row) => !ids.includes(String(row.PointId)));
  await writeQueueToFile(next);
  return { deletedCount: queue.length - next.length };
};

export const markQueuedTrackingPointsFailed = async (pointIds = [], errorMessage = null) => {
  const ids = Array.isArray(pointIds) ? pointIds.map((value) => String(value)) : [];
  if (ids.length === 0) {
    return { updatedCount: 0 };
  }
  const queue = await getQueue();
  const next = queue.map((row) => {
    if (!ids.includes(String(row.PointId))) return row;
    return {
      ...row,
      Intentos: Number.isFinite(Number(row.Intentos)) ? Number(row.Intentos) + 1 : 1,
      UltimoError: String(errorMessage || 'Error al sincronizar tracking').slice(0, 250),
    };
  });
  await writeQueueToFile(next);
  return { updatedCount: ids.length };
};

export const clearQueuedTrackingPoints = async ({ sessionId } = {}) => {
  const queue = await getQueue();
  const sessionIdValue = sessionId === null || typeof sessionId === 'undefined' ? null : String(sessionId);
  const next = sessionIdValue
    ? queue.filter((row) => String(row.SessionId || '') !== sessionIdValue)
    : [];
  await writeQueueToFile(next);
  return { deletedCount: queue.length - next.length };
};

export const isNativeTrackingQueue = Platform.OS === 'android' || Platform.OS === 'ios';

