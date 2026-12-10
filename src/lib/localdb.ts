// Low-level IndexedDB wrapper used to persist a local mirror of the Supabase
// tables plus a queue ("outbox") of changes made while offline.
// No external dependency: uses the native IndexedDB API directly.

const DB_NAME = 'estoque_offline_db';
const DB_VERSION = 1;

export const STORES = {
  produtos: 'cache_produtos',
  colaboradores: 'cache_colaboradores',
  usuarios: 'cache_usuarios',
  movimentacoes: 'cache_movimentacoes',
  outbox: 'outbox',
  meta: 'meta',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.produtos)) {
        db.createObjectStore(STORES.produtos, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.colaboradores)) {
        db.createObjectStore(STORES.colaboradores, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.usuarios)) {
        db.createObjectStore(STORES.usuarios, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.movimentacoes)) {
        db.createObjectStore(STORES.movimentacoes, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.outbox)) {
        db.createObjectStore(STORES.outbox, { keyPath: 'opId' });
      }
      if (!db.objectStoreNames.contains(STORES.meta)) {
        db.createObjectStore(STORES.meta, { keyPath: 'key' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  return dbPromise;
}

async function tx<T>(storeName: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAll<T = unknown>(storeName: string): Promise<T[]> {
  try {
    return await tx<T[]>(storeName, 'readonly', (s) => s.getAll());
  } catch {
    return [];
  }
}

export async function getOne<T = unknown>(storeName: string, key: string): Promise<T | undefined> {
  try {
    return await tx<T>(storeName, 'readonly', (s) => s.get(key));
  } catch {
    return undefined;
  }
}

export async function putOne(storeName: string, value: unknown): Promise<void> {
  await tx(storeName, 'readwrite', (s) => s.put(value));
}

export async function putMany(storeName: string, values: unknown[]): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    values.forEach((v) => store.put(v));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function replaceAll(storeName: string, values: unknown[]): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    store.clear();
    values.forEach((v) => store.put(v));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function deleteOne(storeName: string, key: string): Promise<void> {
  await tx(storeName, 'readwrite', (s) => s.delete(key));
}

export async function clearStore(storeName: string): Promise<void> {
  await tx(storeName, 'readwrite', (s) => s.clear());
}
