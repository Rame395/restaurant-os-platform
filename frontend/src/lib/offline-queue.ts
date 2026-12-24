import { apiFetch } from './api-client';

export interface QueuedPosAction {
  id: string;
  idempotencyKey: string;
  endpoint: string;
  method: 'POST' | 'PUT';
  body: Record<string, unknown>;
  label: string;
  createdAt: string;
}

const DB_NAME = 'shabankyo_pos_offline';
const STORE_NAME = 'queued_actions';
const DB_VERSION = 1;

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open offline DB'));
  });
}

export async function enqueuePosAction(
  action: Omit<QueuedPosAction, 'id' | 'createdAt'>,
): Promise<QueuedPosAction> {
  const item: QueuedPosAction = {
    ...action,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to store offline action'));
  });
  db.close();
  return item;
}

export async function listQueuedPosActions(): Promise<QueuedPosAction[]> {
  try {
    const db = await openOfflineDb();
    const items = await new Promise<QueuedPosAction[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as QueuedPosAction[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Failed to read offline queue'));
    });
    db.close();
    return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export async function removeQueuedPosAction(id: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete offline action'));
  });
  db.close();
}

export async function flushPosQueue(): Promise<{ synced: number; remaining: number }> {
  const items = await listQueuedPosActions();
  let synced = 0;
  for (const item of items) {
    try {
      await apiFetch(item.endpoint, {
        method: item.method,
        body: item.body,
        headers: {
          'X-Idempotency-Key': item.idempotencyKey,
        },
      });
      await removeQueuedPosAction(item.id);
      synced += 1;
    } catch (err) {
      // Stop FIFO on connectivity errors; drop deterministic 4xx client rejections so queue cannot poison forever
      if (err instanceof TypeError) {
        break;
      }
      const status = (err as { status?: number })?.status;
      if (status && status >= 400 && status < 500) {
        await removeQueuedPosAction(item.id);
      } else {
        break;
      }
    }
  }
  const rest = await listQueuedPosActions();
  return { synced, remaining: rest.length };
}
