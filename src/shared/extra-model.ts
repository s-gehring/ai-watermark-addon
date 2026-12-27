import { extraModel } from '../../model.json';

const DATABASE = 'extra-model';
const STORE = 'files';

export const EXTRA_MODEL_MB = Math.round(extraModel.bytes / 1e6);

export const EXTRA_MODEL_URL = `https://huggingface.co/${extraModel.repo}/resolve/${extraModel.revision}/${extraModel.file}`;

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const opening = indexedDB.open(DATABASE, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const database = await done(opening);
  try {
    const transaction = database.transaction(STORE, mode);
    const finished = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    const [result] = await Promise.all([done(work(transaction.objectStore(STORE))), finished]);
    return result;
  } finally {
    database.close();
  }
}

/** The stored file, or null when this version of it was never downloaded or the browser cleared it. */
export async function readExtraModel(): Promise<Uint8Array | null> {
  const bytes = await withStore<ArrayBuffer | undefined>('readonly', (store) => store.get(extraModel.sha256));
  return bytes ? new Uint8Array(bytes) : null;
}

export async function hasExtraModel(): Promise<boolean> {
  return (await withStore('readonly', (store) => store.count(extraModel.sha256))) > 0;
}

export async function deleteExtraModel(): Promise<void> {
  await withStore('readwrite', (store) => store.clear());
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Downloads the file, checks it against the checksum shipped with the add-on and stores it. Reports the loaded share from 0 to 1. */
export async function downloadExtraModel(onProgress: (share: number) => void, signal?: AbortSignal): Promise<void> {
  const response = await fetch(EXTRA_MODEL_URL, { credentials: 'omit', cache: 'no-store', signal });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const bytes = new Uint8Array(extraModel.bytes);
  let loaded = 0;
  const reader = response.body.getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    if (loaded + part.value.length > bytes.length) {
      void reader.cancel();
      throw new Error('file is larger than expected');
    }
    bytes.set(part.value, loaded);
    loaded += part.value.length;
    onProgress(loaded / bytes.length);
  }
  if (loaded !== bytes.length || (await sha256(bytes)) !== extraModel.sha256) throw new Error('checksum mismatch');
  await withStore('readwrite', (store) => {
    store.clear();
    return store.put(bytes.buffer, extraModel.sha256);
  });
}
