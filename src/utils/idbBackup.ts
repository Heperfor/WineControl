import { WineryDatabaseState } from './supabaseSync';

const IDB_NAME = 'adegatrace_safety_db';
const IDB_VERSION = 1;
const STORE_NAME = 'snapshots';
const LATEST_KEY = 'latest_state';

const openBackupDb = (): Promise<IDBDatabase | null> => {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

export const saveIdbSafetySnapshot = async (state: WineryDatabaseState): Promise<void> => {
  const db = await openBackupDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(
        {
          savedAt: new Date().toISOString(),
          state,
        },
        LATEST_KEY
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore storage quota or private mode errors
  } finally {
    db.close();
  }
};

export const loadIdbSafetySnapshot = async (): Promise<WineryDatabaseState | null> => {
  const db = await openBackupDb();
  if (!db) return null;
  try {
    return await new Promise<WineryDatabaseState | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(LATEST_KEY);
      req.onsuccess = () => {
        const val = req.result as { state?: WineryDatabaseState } | undefined;
        resolve(val?.state ?? null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
};
