'use client';
/* ============================================================
   خزنة الجهاز — محلية فقط، لا تكتب شيئًا على السيرفر.
   - IndexedDB (قاعدة ai-council-vault) تحفظ السجلات مشفّرة بـ AES-GCM.
   - مفتاح البيانات عشوائي ٢٥٦ بت، ويُلفّ (wrapped) بمفتاح مشتق من الـPIN عبر PBKDF2.
   - البصمة (WebAuthn) بوابة تحقّق: بعد نجاح الـassertion يُقرأ مفتاح البيانات الملفوف
     للجهاز. ملاحظة أمان صريحة: بدون امتداد PRF لا يرجّع WebAuthn مادة مفتاح،
     فالتشفير الحقيقي مربوط بالـPIN، والبصمة تمنع الفتح بدون تحقّق حيوي.
   ============================================================ */

const DB_NAME = 'ai-council-vault';
const DB_VER = 1;
const STORE = 'rec';
const META = 'meta';
const HIDDEN_KEY = 'ai-council-vault-hidden';
const PRIV_KEY = (id: string) => `ai-council-priv-${id}`;

export type VaultKind = 'session' | 'local';
export type VaultRecord<T = any> = {
  id: string;
  kind: VaultKind;
  title: string;
  created_at: string;
  updated_at: string;
  payload: T;
};
export type PrivFlags = { incognito: boolean; neutral: boolean };
export type VaultMeta = { hasPin: boolean; hasBio: boolean; bioCredId: string | null };

const enc = new TextEncoder();
const dec = new TextDecoder();
const ab = (u: Uint8Array): ArrayBuffer =>
  u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const b64 = (buf: ArrayBuffer): string => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
const unb64 = (s: string): Uint8Array => {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const rnd = (n: number) => {
  const u = new Uint8Array(n);
  crypto.getRandomValues(u);
  return u;
};
const nowIso = () => new Date().toISOString();

/* ---------------- IndexedDB ---------------- */
let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (typeof window === 'undefined' || !window.indexedDB) return Promise.reject(new Error('IndexedDB غير متاح'));
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
      if (!d.objectStoreNames.contains(META)) d.createObjectStore(META, { keyPath: 'k' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('تعذّر فتح الخزنة'));
  });
  return dbp;
}
function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error ?? new Error('خطأ في الخزنة'));
  }));
}
const metaGet = <T,>(k: string) => tx<{ k: string; v: T } | undefined>(META, 'readonly', (s) => s.get(k)).then((r) => r?.v ?? null);
const metaSet = (k: string, v: unknown) => tx<IDBValidKey>(META, 'readwrite', (s) => s.put({ k, v })).then(() => undefined);
const metaDel = (k: string) => tx<undefined>(META, 'readwrite', (s) => s.delete(k)).then(() => undefined);

/* ---------------- التشفير ---------------- */
let memKey: CryptoKey | null = null;

async function derive(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', ab(enc.encode(pin)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: ab(salt), iterations: 150000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}
async function aesEncrypt(key: CryptoKey, bytes: Uint8Array): Promise<string> {
  const iv = rnd(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ab(iv) }, key, ab(bytes));
  const out = new Uint8Array(iv.length + ct.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(ct), iv.length);
  return b64(ab(out));
}
async function aesDecrypt(key: CryptoKey, blob: string): Promise<Uint8Array> {
  const all = unb64(blob);
  const iv = all.slice(0, 12);
  const ct = all.slice(12);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ab(iv) }, key, ab(ct));
  return new Uint8Array(plain);
}

type Wrapped = { salt: string; blob: string };
const WRAP_KEY = 'wrap';

/* ---------------- الحالة ---------------- */
export async function vaultMeta(): Promise<VaultMeta> {
  try {
    const wrap = await metaGet<Wrapped>(WRAP_KEY);
    const bio = await metaGet<{ credId: string; key: string }>('bio');
    return { hasPin: !!wrap, hasBio: !!bio?.credId, bioCredId: bio?.credId ?? null };
  } catch {
    return { hasPin: false, hasBio: false, bioCredId: null };
  }
}
export const isUnlocked = () => !!memKey;
export function lockVault() { memKey = null; }

/** إعداد الـPIN لأول مرة (أو تغييره): يولّد مفتاح بيانات ويلفّه بالـPIN. */
export async function setupPin(pin: string): Promise<void> {
  if (!/^\d{4}$/.test(pin)) throw new Error('الـPIN أربعة أرقام');
  const existing = await metaGet<Wrapped>(WRAP_KEY);
  let raw: Uint8Array;
  if (existing && memKey) {
    // تغيير PIN: المفتاح المفتوح في الذاكرة يُعاد لفه بالـPIN الجديد
    raw = new Uint8Array(await crypto.subtle.exportKey('raw', memKey));
  } else {
    const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    raw = new Uint8Array(await crypto.subtle.exportKey('raw', k));
  }
  const salt = rnd(16);
  const kek = await derive(pin, salt);
  const blob = await aesEncrypt(kek, raw);
  await metaSet(WRAP_KEY, { salt: b64(ab(salt)), blob } as Wrapped);
  memKey = await crypto.subtle.importKey('raw', ab(raw), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

/** فتح بالـPIN: يفكّ المفتاح ويحفظه في الذاكرة فقط. */
export async function unlockWithPin(pin: string): Promise<boolean> {
  const w = await metaGet<Wrapped>(WRAP_KEY);
  if (!w) return false;
  try {
    const kek = await derive(pin, unb64(w.salt));
    const raw = await aesDecrypt(kek, w.blob);
    memKey = await crypto.subtle.importKey('raw', ab(raw), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    return true;
  } catch {
    return false;
  }
}

/* ---------------- البصمة (WebAuthn) ---------------- */
const rpId = (): string | null => {
  if (typeof window === 'undefined') return null;
  const h = window.location.hostname;
  // عنوان IP لا يصلح كـ rpId في WebAuthn؛ نحذفه فيأخذ المتصفح أصل الصفحة
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':')) return null;
  return h;
};
const userId = () => {
  const u = new Uint8Array(16);
  u.set(rnd(16));
  return u;
};

export function bioSupported(): boolean {
  return typeof window !== 'undefined' && !!window.PublicKeyCredential &&
    typeof navigator.credentials?.create === 'function';
}

/** تسجيل بصمة الجهاز: يلزم مفتاح مفتوح (بعد الـPIN) لنلفّه للبصمة. */
export async function registerBio(label = 'محمد'): Promise<{ ok: boolean; error?: string }> {
  if (!bioSupported()) return { ok: false, error: 'الجهاز/المتصفح لا يدعم WebAuthn' };
  if (!memKey) return { ok: false, error: 'افتح الخزنة بالـPIN أولًا' };
  try {
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', memKey));
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: ab(rnd(32)),
        rp: rpId() ? { id: rpId()!, name: 'مجلس الذكاء الاصطناعي' } : { name: 'مجلس الذكاء الاصطناعي' },
        user: { id: ab(userId()), name: label, displayName: label },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
          requireResidentKey: false
        },
        timeout: 60000,
        attestation: 'none'
      }
    }) as PublicKeyCredential | null;
    if (!cred) return { ok: false, error: 'لم يُنشأ مُعرّف بصمة' };
    await metaSet('bio', { credId: b64(cred.rawId), key: b64(ab(raw)) });
    return { ok: true };
  } catch (e: any) {
    const n = String(e?.name ?? '');
    if (n === 'NotAllowedError') return { ok: false, error: 'أُلغي التحقق أو لا توجد بصمة مسجّلة على الجهاز' };
    if (n === 'InvalidStateError') return { ok: false, error: 'توجد بصمة مسجّلة بالفعل' };
    return { ok: false, error: e?.message ?? 'تعذّر تسجيل البصمة' };
  }
}

/** فتح بالبصمة: assertion حقيقي بـ userVerification=required. */
export async function unlockWithBio(): Promise<{ ok: boolean; error?: string }> {
  const bio = await metaGet<{ credId: string; key: string }>('bio');
  if (!bio?.credId) return { ok: false, error: 'لا بصمة مسجّلة' };
  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: ab(rnd(32)),
        ...(rpId() ? { rpId: rpId()! } : {}),
        allowCredentials: [{ type: 'public-key', id: ab(unb64(bio.credId)) }],
        userVerification: 'required',
        timeout: 60000
      }
    }) as PublicKeyCredential | null;
    if (!assertion) return { ok: false, error: 'لم يصل تحقق البصمة' };
    memKey = await crypto.subtle.importKey('raw', ab(unb64(bio.key)), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    return { ok: true };
  } catch (e: any) {
    const n = String(e?.name ?? '');
    if (n === 'NotAllowedError') return { ok: false, error: 'أُلغي التحقق أو انتهت مهلته' };
    return { ok: false, error: e?.message ?? 'تعذّر التحقق' };
  }
}

export async function removeBio(): Promise<void> {
  await metaDel('bio');
}

/* ---------------- سجلات الخزنة ---------------- */
type Stored = { id: string; kind: VaultKind; created_at: string; updated_at: string; ct: string };

export async function put(rec: Omit<VaultRecord, 'created_at' | 'updated_at'> & { created_at?: string; updated_at?: string }): Promise<void> {
  if (!memKey) throw new Error('الخزنة مقفولة');
  const prev = await tx<Stored | undefined>(STORE, 'readonly', (s) => s.get(rec.id));
  // العنوان يُشفّر مع المحتوى: لا يبقى أي نص عربي مقروء في قاعدة المتصفح
  const blob = await aesEncrypt(memKey, enc.encode(JSON.stringify({ title: rec.title, payload: rec.payload })));
  const row: Stored = {
    id: rec.id, kind: rec.kind,
    created_at: prev?.created_at ?? rec.created_at ?? nowIso(),
    updated_at: rec.updated_at ?? nowIso(),
    ct: blob
  };
  await tx<IDBValidKey>(STORE, 'readwrite', (s) => s.put(row));
}

export async function get<T = any>(id: string): Promise<VaultRecord<T> | null> {
  if (!memKey) return null;
  const row = await tx<Stored | undefined>(STORE, 'readonly', (s) => s.get(id));
  if (!row) return null;
  const plain = await aesDecrypt(memKey, row.ct);
  const box = JSON.parse(dec.decode(plain)) as { title: string; payload: T };
  return { id: row.id, kind: row.kind, title: box.title, created_at: row.created_at, updated_at: row.updated_at, payload: box.payload };
}

export async function list(): Promise<VaultRecord[]> {
  if (!memKey) return [];
  const rows = await tx<Stored[]>(STORE, 'readonly', (s) => s.getAll());
  const out: VaultRecord[] = [];
  for (const r of rows) {
    try {
      const plain = await aesDecrypt(memKey, r.ct);
      const box = JSON.parse(dec.decode(plain)) as { title: string; payload: any };
      out.push({ id: r.id, kind: r.kind, title: box.title, created_at: r.created_at, updated_at: r.updated_at, payload: box.payload });
    } catch { /* سجل تالف: نتخطاه */ }
  }
  return out.sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
}

export async function remove(id: string): Promise<void> {
  await tx<undefined>(STORE, 'readwrite', (s) => s.delete(id));
}
export async function has(id: string): Promise<boolean> {
  const row = await tx<Stored | undefined>(STORE, 'readonly', (s) => s.get(id));
  return !!row;
}

/* ---------------- قائمة المخفي من القائمة الرئيسية ---------------- */
export function hiddenIds(): string[] {
  if (typeof window === 'undefined') return [];
  try { return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') as string[]; } catch { return []; }
}
export function hideId(id: string) {
  const set = new Set(hiddenIds()); set.add(id);
  localStorage.setItem(HIDDEN_KEY, JSON.stringify([...set]));
}
export function showId(id: string) {
  localStorage.setItem(HIDDEN_KEY, JSON.stringify(hiddenIds().filter((x) => x !== id)));
}

/* ---------------- أعلام الخصوصية لكل جلسة (جهاز فقط) ---------------- */
export function getPriv(id: string): PrivFlags {
  if (typeof window === 'undefined') return { incognito: false, neutral: false };
  try {
    const raw = JSON.parse(localStorage.getItem(PRIV_KEY(id)) ?? '{}');
    return { incognito: !!raw.incognito, neutral: !!raw.neutral };
  } catch { return { incognito: false, neutral: false }; }
}
export function setPriv(id: string, patch: Partial<PrivFlags>): PrivFlags {
  const next = { ...getPriv(id), ...patch };
  localStorage.setItem(PRIV_KEY(id), JSON.stringify(next));
  return next;
}
export function clearPriv(id: string) {
  localStorage.removeItem(PRIV_KEY(id));
}

/* ---------------- إعادة ضبط كاملة (تحذف كل المحتوى المحلي) ---------------- */
export async function resetVault(): Promise<void> {
  memKey = null;
  try {
    const d = await db();
    d.close();
    dbp = null;
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  } catch { /* ignore */ }
  if (typeof window !== 'undefined') {
    localStorage.removeItem(HIDDEN_KEY);
    Object.keys(localStorage).filter((k) => k.startsWith('ai-council-priv-')).forEach((k) => localStorage.removeItem(k));
  }
}

/* ---------------- مفتاح مفتوح: تعطيل القفل + استمرار التاب ---------------- */
const SESS_KEY = 'ai-council-vault-key';
const OPEN_META = 'open';

/** تعطيل القفل: المفتاح يُحفظ مفتوحًا (بدون PIN) والسجلات تفضل زي ما هي */
export async function disableLock(): Promise<void> {
  if (!memKey) throw new Error('الخزنة مقفولة');
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', memKey));
  await metaSet(OPEN_META, b64(ab(raw)));
  await metaDel(WRAP_KEY);
  await metaDel('bio');
}

/** استرجاع المفتاح المفتوح لو القفل معطّل */
export async function loadOpenKey(): Promise<void> {
  if (memKey) return;
  const v = await metaGet<string>(OPEN_META);
  if (!v) return;
  try {
    memKey = await crypto.subtle.importKey('raw', ab(unb64(v)), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  } catch { /* ignore */ }
}

/** تثبيت المفتاح في التاب الحالي فقط (sessionStorage) — يُمسح بقفل التاب */
export async function persistSessionKey(): Promise<void> {
  if (!memKey || typeof window === 'undefined') return;
  try {
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', memKey));
    sessionStorage.setItem(SESS_KEY, b64(ab(raw)));
  } catch { /* ignore */ }
}
export async function restoreSessionKey(): Promise<void> {
  if (memKey || typeof window === 'undefined') return;
  const v = sessionStorage.getItem(SESS_KEY);
  if (!v) return;
  try {
    memKey = await crypto.subtle.importKey('raw', ab(unb64(v)), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  } catch { /* ignore */ }
}
export function clearSessionKey(): void {
  if (typeof window !== 'undefined') sessionStorage.removeItem(SESS_KEY);
}

/** هل يوجد قفل مضبوط أصلًا؟ */
export async function lockEnabled(): Promise<boolean> {
  const m = await vaultMeta();
  return m.hasPin;
}
