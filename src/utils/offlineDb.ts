import type { DisasterType, SupportedLanguage } from '../types/domain';

const DB_NAME = 'reliefnet_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'pending_reports';

export interface OfflineQueuedReport {
  clientRequestId: string;
  title: string;
  description: string;
  disasterType: DisasterType;
  locationText: string | null;
  state: string;
  district: string;
  region: string;
  latitude: number | null;
  longitude: number | null;
  peopleAffected: number | null;
  language: SupportedLanguage;
  contactNote: string;
  originalTimestamp: string;
  syncStatus: 'pending' | 'syncing' | 'failed';
  lastError: string | null;
  attempts: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'clientRequestId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function enqueueOfflineReport(
  report: Omit<OfflineQueuedReport, 'syncStatus' | 'lastError' | 'attempts'>
): Promise<OfflineQueuedReport> {
  const db = await openDb();
  const record: OfflineQueuedReport = {
    ...report,
    syncStatus: 'pending',
    lastError: null,
    attempts: 0,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  // Register Background Sync where browser supports it
  try {
    if ('serviceWorker' in navigator && 'SyncManager' in window) {
      const reg = await navigator.serviceWorker.ready;
      await (reg as ServiceWorkerRegistration & { sync: { register: (tag: string) => Promise<void> } }).sync.register(
        'reliefnet-sync-reports'
      );
    }
  } catch {
    // Graceful fallback: online event listener in AuthContext handles syncing
  }

  return record;
}

export async function listOfflineReports(): Promise<OfflineQueuedReport[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const list = (req.result as OfflineQueuedReport[]) || [];
      list.sort(
        (a, b) => new Date(b.originalTimestamp).getTime() - new Date(a.originalTimestamp).getTime()
      );
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function updateOfflineReportStatus(
  clientRequestId: string,
  patch: Partial<Pick<OfflineQueuedReport, 'syncStatus' | 'lastError' | 'attempts'>>
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(clientRequestId);
    getReq.onsuccess = () => {
      const existing = getReq.result as OfflineQueuedReport | undefined;
      if (existing) {
        store.put({ ...existing, ...patch });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeOfflineReport(clientRequestId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(clientRequestId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
