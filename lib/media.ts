/* ================= v60: ميديا رسائل الشات =================
   - رفع حقيقي على bucket خاص (chat-media) + signed URL للعرض (الملف نفسه مش عام).
   - تسجيل صوتي → WAV 16kHz أحادي → تفريغ عربي عبر الفنكشن transcribe (المفتاح في السرّ، مش هنا).
   - كل الدوال هنا بتفشل بأمان: لو مفيش اتصال أو Supabase، بترجّع null/رسالة، مش بترمي.
   ========================================================= */
import { supabase } from './supabase';

export const BUCKET = 'chat-media';
export const MAX_BYTES = 50 * 1024 * 1024;

export type MediaKind = 'audio' | 'image' | 'video' | 'file';

/** عنصر ميديا محفوظ في chat_messages.media (jsonb) */
export type MediaItem = {
  id: string;
  kind: MediaKind;
  path: string;          // مسار الملف في الـbucket (خاص)
  mime: string;
  size: number;
  name: string;
  duration?: number;     // ثواني (صوت/فيديو)
  transcript?: string;   // تفريغ عربي حقيقي (صوت بس)
  url?: string;          // signed URL مؤقت — بيتولّد وقت العرض، مش بيتحفظ
};

export function kindOf(mime: string, name = ''): MediaKind {
  const m = (mime || '').toLowerCase();
  if (m.startsWith('audio/')) return 'audio';
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (/\.(mp3|m4a|wav|ogg|opus|webm|aac|amr)$/i.test(name) && !m.startsWith('video/')) return 'audio';
  return 'file';
}

export function fmtDur(sec?: number | null): string {
  const s = Math.max(0, Math.round(sec ?? 0));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function fmtSize(n?: number | null): string {
  const v = n ?? 0;
  if (!v) return '';
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${Math.round(v / 1024)} KB`;
  return `${(v / (1024 * 1024)).toFixed(1)} MB`;
}

function extOf(mime: string, name: string): string {
  const fromName = /\.([a-z0-9]{2,5})$/i.exec(name || '')?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const map: Record<string, string> = {
    'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
    'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov',
    'application/pdf': 'pdf'
  };
  return map[mime] ?? 'bin';
}

const uid = () => (globalThis.crypto?.randomUUID?.() ?? `m${Date.now()}${Math.random().toString(36).slice(2, 8)}`);

/** رفع فعلي على Storage. بيرجّع عنصر الميديا بالمسار، أو null لو فشل. */
export async function uploadMedia(sessionId: string, blob: Blob, opts: { name: string; mime?: string; kind?: MediaKind; duration?: number; transcript?: string }): Promise<MediaItem | null> {
  if (!supabase) return null;
  const mime = opts.mime || blob.type || 'application/octet-stream';
  const name = opts.name || `ملف-${Date.now()}`;
  if (blob.size > MAX_BYTES) throw new Error('الملف أكبر من ٥٠ ميجا');
  const path = `${sessionId}/${uid()}.${extOf(mime, name)}`;
  const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: mime, upsert: false });
  if (up.error) throw new Error(up.error.message);
  return {
    id: uid(), kind: opts.kind ?? kindOf(mime, name), path, mime, size: blob.size, name,
    duration: opts.duration, transcript: opts.transcript
  };
}

/** signed URLs لمجموعة مسارات (bucket خاص). الـURL صالح ٧ أيام، والملف نفسه مش عام. */
export async function signPaths(paths: string[], days = 7): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!supabase || !paths.length) return out;
  const uniq = [...new Set(paths.filter(Boolean))];
  if (!uniq.length) return out;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(uniq, 60 * 60 * 24 * Math.max(1, Math.min(30, days)));
  if (error || !data) return out;
  for (const row of data as { path: string | null; signedUrl?: string; signedURL?: string }[]) {
    const p = row.path ?? '';
    const u = row.signedUrl ?? row.signedURL ?? '';
    if (p && u) out[p] = u;
  }
  return out;
}

/* ---------- صوت → WAV 16kHz أحادي (عشان Gemini يقبل الملف) ---------- */
function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as unknown as number[]);
  }
  return btoa(out);
}

function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE');
  w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, samples.length * 2, true);
  let o = 44;
  for (let i = 0; i < samples.length; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

/** فك ترميز أي تسجيل (webm/opus أو mp4/aac) وتحويله WAV 16k أحادي.
    بيرجّع base64 + المدة. لو فشل الفك، بيرجّع null (ونبعت الملف الأصلي بدلاً منه). */
export async function toWav16k(blob: Blob): Promise<{ base64: string; mime: string; duration: number } | null> {
  try {
    const AC: typeof AudioContext = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
    if (!AC) return null;
    const raw = await blob.arrayBuffer();
    const ac = new AC();
    const decoded = await ac.decodeAudioData(raw.slice(0));
    try { await ac.close(); } catch { /* ignore */ }
    const rate = 16000;
    const frames = Math.max(1, Math.ceil(decoded.duration * rate));
    const Offline: typeof OfflineAudioContext = (window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext);
    const off = new Offline(1, frames, rate);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const rendered = await off.startRendering();
    const pcm = rendered.getChannelData(0);
    return { base64: bytesToBase64(encodeWav(pcm, rate)), mime: 'audio/wav', duration: decoded.duration };
  } catch {
    return null;
  }
}

/** تفريغ عربي حقيقي عبر الفنكشن. بيرجّع {ok,text,error}. */
export async function transcribe(blob: Blob): Promise<{ ok: boolean; text?: string; error?: string; model?: string }> {
  if (!supabase) return { ok: false, error: 'مفيش اتصال بقاعدة البيانات' };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
  const { data: sess } = await supabase.auth.getSession();
  const token = sess?.session?.access_token;
  if (!token) return { ok: false, error: 'الجلسة منتهية — سجّل الدخول تاني' };

  const wav = await toWav16k(blob);
  const body = wav
    ? { audio: wav.base64, mime: wav.mime }
    : { audio: bytesToBase64(new Uint8Array(await blob.arrayBuffer())), mime: blob.type || 'audio/webm' };

  try {
    const res = await fetch(`${url}/functions/v1/transcribe`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, apikey: key, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    const out = await res.json().catch(() => null) as { ok?: boolean; text?: string; error?: string; model?: string } | null;
    if (!res.ok || !out?.ok) return { ok: false, error: out?.error ?? `فشل التفريغ (${res.status})` };
    return { ok: true, text: out.text ?? '', model: out.model };
  } catch (e) {
    return { ok: false, error: (e as Error).message || 'فشل الاتصال بالتفريغ' };
  }
}

/** مدة ملف صوتي/فيديو من المتصفح مباشرة (من غير رفع) */
export function probeDuration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    try {
      const el = document.createElement('video');
      const url = URL.createObjectURL(blob);
      const done = (d: number) => { URL.revokeObjectURL(url); resolve(Number.isFinite(d) ? d : 0); };
      el.preload = 'metadata';
      el.onloadedmetadata = () => done(el.duration);
      el.onerror = () => done(0);
      el.src = url;
      window.setTimeout(() => done(el.duration || 0), 2500);
    } catch { resolve(0); }
  });
}
