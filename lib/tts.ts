'use client';
/* صوت مسرح المجلس: Gemini TTS من دالة السيرفر + كاش لكل جلسة على الجهاز.
   - الكاش IndexedDB بمفتاح hash للنص: النص بيتولّد مرة واحدة لكل جلسة ولو اتكرر مفيش طلب جديد.
   - لو الدالة رجّعت no_key/429 أو الشبكة وقعت: بنرجّع سبب واضح والواجهة تكمّل بصوت الجهاز.
   - مفيش أي مفتاح هنا؛ المفتاح سيرفر فقط. */
import { supabase } from './supabase';

const DB = 'ai-council-audio-v2';   // نسخة جديدة: أي كاش قديم (Kore/Orus) ميتقرأش خلاص
export const DEFAULT_VOICE = 'Charon';
export const VOICES = ['Charon', 'Achernar'] as const;   // رجالي افتراضي + نسائي بديل
export type Voice = typeof VOICES[number];
const STORE = 'tts';
const VERSION = 1;

export type TtsResult = { url: string | null; cached: boolean; error?: 'no_key' | 'quota' | 'offline' | 'provider' | 'demo' | 'empty' };

/** بصمة النص: FNV-1a كفاية للكاش المحلي */
export function hashText(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + '-' + s.length.toString(36);
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const req = indexedDB.open(DB, VERSION);
      req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

async function cacheGet(key: string): Promise<Blob | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      tx.onsuccess = () => resolve((tx.result as Blob) ?? null);
      tx.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

async function cachePut(key: string, blob: Blob): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try { db.transaction(STORE, 'readwrite').objectStore(STORE).put(blob, key); } catch { /* الكاش مش حرج */ }
}

function b64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime || 'audio/wav' });
}

/** صوت لنص واحد: كاش أولًا، وبعدين دالة tts. بيرجّع URL للـBlob أو سبب الفشل. */
export async function ttsFor(sessionId: string, text: string, opts: { demo?: boolean; voice?: string } = {}): Promise<TtsResult> {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length < 2) return { url: null, cached: false, error: 'empty' };
  const voice = opts.voice ?? DEFAULT_VOICE;
  // الكاش مربوط بالنص والصوت مع بعض: ملف بصوت تاني ميتقرأش بالغلط
  const key = `${sessionId}:${voice}:${hashText(clean)}`;
  const hit = await cacheGet(key);
  if (hit) return { url: URL.createObjectURL(hit), cached: true };
  if (opts.demo || !supabase) return { url: null, cached: false, error: 'demo' };
  try {
    const { data, error } = await supabase.functions.invoke('tts', { body: { session_id: sessionId, text: clean, voice } });
    const payload = data as any;
    if (error) {
      const status = (error as any)?.context?.status ?? 0;
      const code = payload?.error ?? '';
      return { url: null, cached: false, error: code === 'no_key' ? 'no_key' : status === 429 || code === 'quota' ? 'quota' : 'provider' };
    }
    if (!payload?.audio) return { url: null, cached: false, error: payload?.error === 'no_key' ? 'no_key' : 'provider' };
    const blob = b64ToBlob(payload.audio, payload.mime);
    await cachePut(key, blob);
    return { url: URL.createObjectURL(blob), cached: false };
  } catch {
    return { url: null, cached: false, error: 'offline' };
  }
}

/** مسح كاش الصوت المحفوظ */
export async function clearTtsCache(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try { db.transaction(STORE, 'readwrite').objectStore(STORE).clear(); } catch { /* ignore */ }
}

export const TTS_REASON: Record<string, string> = {
  no_key: 'صوت Gemini مش مفعّل بعد (المفتاح مش محفوظ) — بنقرأ بصوت الجهاز.',
  quota: 'كوتا صوت Gemini خلصت — بنقرأ بصوت الجهاز.',
  offline: 'مفيش اتصال — بنقرأ بصوت الجهاز.',
  provider: 'خدمة الصوت مش متاحة دلوقتي — بنقرأ بصوت الجهاز.',
  demo: 'وضع المعاينة: صوت الجهاز بس.',
  empty: 'مفيش نص يتقرأ.'
};
