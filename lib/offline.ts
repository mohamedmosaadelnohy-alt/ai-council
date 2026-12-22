/* قراءة أوفلاين: نسخة محلية في IndexedDB لآخر الجلسات والمجلدات وكل جولاتها وردودها.
   تُكتب بعد كل تحميل ناجح، وتُقرأ لما النت يقطع. لا تعتمد على Supabase ولا على الشبكة. */

const DB_NAME = 'ai-council-offline';
const DB_VERSION = 1;
const KV = 'kv';
const BUNDLES = 'bundles';

export type SavedList = {
  sessions: any[];
  folders: any[];
  overview: Record<string, any>;
  saved_at: string;
};

export type SavedBundle = {
  session: any;
  rounds: any[];
  messages: any[];
  attachments: any[];
  report: string | null;
  jobs?: any[];
  /** رسائلي في الشات — عشان الجلسة القديمة تتقري كاملة أوفلاين */
  chat?: any[];
  saved_at: string;
};

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no-idb')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV);
      if (!db.objectStoreNames.contains(BUNDLES)) db.createObjectStore(BUNDLES);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('idb-open'));
  });
}

async function put(store: string, key: string, value: unknown): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('idb-put'));
  });
  db.close();
}

async function get<T>(store: string, key: string): Promise<T | null> {
  const db = await openDB();
  const out = await new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve((req.result ?? null) as T | null);
    req.onerror = () => reject(req.error ?? new Error('idb-get'));
  });
  db.close();
  return out;
}

async function keys(store: string): Promise<string[]> {
  const db = await openDB();
  const out = await new Promise<string[]>((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAllKeys();
    req.onsuccess = () => resolve((req.result ?? []).map(String));
    req.onerror = () => reject(req.error ?? new Error('idb-keys'));
  });
  db.close();
  return out;
}

/* ---------- قائمة الجلسات والمجلدات ---------- */
export async function saveList(list: Omit<SavedList, 'saved_at'>): Promise<void> {
  try { await put(KV, 'list', { ...list, saved_at: new Date().toISOString() }); } catch { /* لا نكسر التطبيق */ }
}

export async function readList(): Promise<SavedList | null> {
  try { return await get<SavedList>(KV, 'list'); } catch { return null; }
}

/* ---------- جلسة كاملة بجولاتها وردودها ---------- */
export async function saveBundle(id: string, bundle: Omit<SavedBundle, 'saved_at'>): Promise<void> {
  try { await put(BUNDLES, id, { ...bundle, saved_at: new Date().toISOString() }); } catch { /* ignore */ }
}

export async function readBundle(id: string): Promise<SavedBundle | null> {
  try { return await get<SavedBundle>(BUNDLES, id); } catch { return null; }
}

export async function listBundles(): Promise<string[]> {
  try { return await keys(BUNDLES); } catch { return []; }
}

/** الجلسات المحفوظة محليًا (لعرضها أوفلاين حتى لو مفتوحتش قبل كده) */
export async function hasBundle(id: string): Promise<boolean> {
  try { return !!(await get<SavedBundle>(BUNDLES, id)); } catch { return false; }
}

/* ---------- الحالة ---------- */
export function offlineNow(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** وقت آخر حفظ بشكل مقروء */
export function savedAgo(iso?: string | null): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const diff = Math.max(0, Date.now() - t);
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'الآن';
  if (min < 60) return `منذ ${min} د`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `منذ ${hr} س`;
  return `منذ ${Math.floor(hr / 24)} يوم`;
}
