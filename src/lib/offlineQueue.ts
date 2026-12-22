import { openDB, type IDBPDatabase } from 'idb';

export type OfflineOpKind = 'booking_status' | 'item_state' | 'inspection_photo';

export interface OfflineQueueItem {
  id: string;
  shopId: string;
  kind: OfflineOpKind;
  targetId: string;
  targetLabel: string;
  payload: Record<string, unknown>;
  expectedUpdatedAt?: string;
  status: 'queued' | 'conflict' | 'failed';
  conflictMessage?: string;
  createdAt: string;
}

const DB_NAME = 'bridalvault-offline-queue';
const STORE_NAME = 'operations';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getQueueDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          const store = database.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('shopId', 'shopId', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      },
    });
  }
  return dbPromise;
}

export async function enqueueOfflineOp(item: Omit<OfflineQueueItem, 'id' | 'status' | 'createdAt'>): Promise<OfflineQueueItem> {
  const database = await getQueueDb();
  const entry: OfflineQueueItem = {
    ...item,
    id: `op_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    status: 'queued',
    createdAt: new Date().toISOString(),
  };
  await database.put(STORE_NAME, entry);
  return entry;
}

export async function listOfflineOps(shopId: string): Promise<OfflineQueueItem[]> {
  const database = await getQueueDb();
  const all = (await database.getAllFromIndex(STORE_NAME, 'shopId', shopId)) as OfflineQueueItem[];
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function updateOfflineOp(item: OfflineQueueItem): Promise<void> {
  const database = await getQueueDb();
  await database.put(STORE_NAME, item);
}

export async function removeOfflineOp(id: string): Promise<void> {
  const database = await getQueueDb();
  await database.delete(STORE_NAME, id);
}

export async function countOfflineOps(shopId: string): Promise<number> {
  const ops = await listOfflineOps(shopId);
  return ops.length;
}
