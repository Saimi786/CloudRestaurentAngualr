/**
 * The till's on-device storage: one IndexedDB database with two stores. `http` keeps the
 * last good answer to the read requests the till needs to start up; `sales` keeps every
 * sale rung up without a connection until the server has confirmed it.
 */
const DB_NAME = 'cr-offline';
const STORES = ['http', 'sales'] as const;
export type OfflineStore = typeof STORES[number];

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = null; reject(req.error); };
  });
  return opening;
}

function run<T>(store: OfflineStore, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(db => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = work(tx.objectStore(store));
    // Resolve on the transaction, not the request: only then is a write really on disk.
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? req.error);
  }));
}

export const offlineDb = {
  get: <T>(store: OfflineStore, key: string) => run<T | undefined>(store, 'readonly', s => s.get(key)),
  put: (store: OfflineStore, key: string, value: unknown) => run(store, 'readwrite', s => s.put(value, key)).then(() => undefined),
  delete: (store: OfflineStore, key: string) => run(store, 'readwrite', s => s.delete(key)).then(() => undefined),
  all: <T>(store: OfflineStore) => run<T[]>(store, 'readonly', s => s.getAll())
};
