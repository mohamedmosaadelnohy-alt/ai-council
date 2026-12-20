/* توكن الأوامر الموقّع — HMAC-SHA256 بمفتاح مشتق من PUSH_TRIGGER_SECRET.
   التوكن مربوط بجلسة واحدة + أمر واحد + وقت انتهاء. مفيش أي مفتاح في sw.js. */

const enc = new TextEncoder();

export type ActionKind = 'next' | 'report' | 'extra';
export const ACTION_KINDS: ActionKind[] = ['next', 'report', 'extra'];

export type TokenPayload = { s: string; a: ActionKind; e: number };

export type VerifyResult =
  | { ok: true; payload: TokenPayload }
  | { ok: false; reason: 'malformed' | 'bad_signature' | 'expired' };

const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const unb64url = (s: string): Uint8Array => {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad), (c) => c.charCodeAt(0));
};

/** مفتاح التوقيع مشتق من سر التشغيل: التوكن ما ينفعش يتقدّم كسر للـtrigger */
async function signingKey(secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const derived = await crypto.subtle.sign('HMAC', base, enc.encode('push-action-v1'));
  return crypto.subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function signAction(payload: TokenPayload, secret: string): Promise<string> {
  const raw = `${payload.s}.${payload.a}.${payload.e}`;
  const key = await signingKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(raw));
  return `${b64url(enc.encode(raw))}.${b64url(new Uint8Array(sig))}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function verifyAction(token: string, secret: string, nowMs: number = Date.now()): Promise<VerifyResult> {
  if (!token || !secret || !token.includes('.')) return { ok: false, reason: 'malformed' };
  const cut = token.lastIndexOf('.');
  const payloadB64 = token.slice(0, cut);
  const sigB64 = token.slice(cut + 1);
  if (!payloadB64 || !sigB64) return { ok: false, reason: 'malformed' };

  let raw: string;
  try { raw = new TextDecoder().decode(unb64url(payloadB64)); } catch { return { ok: false, reason: 'malformed' }; }
  const parts = raw.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed' };
  const [sessionId, action, expRaw] = parts;
  const exp = Number(expRaw);
  if (!UUID.test(sessionId) || !ACTION_KINDS.includes(action as ActionKind) || !Number.isFinite(exp)) {
    return { ok: false, reason: 'malformed' };
  }

  let sig: Uint8Array;
  try { sig = unb64url(sigB64); } catch { return { ok: false, reason: 'malformed' }; }

  const key = await signingKey(secret);
  const good = await crypto.subtle.verify('HMAC', key, sig, enc.encode(raw));
  if (!good) return { ok: false, reason: 'bad_signature' };
  if (exp * 1000 <= nowMs) return { ok: false, reason: 'expired' };

  return { ok: true, payload: { s: sessionId, a: action as ActionKind, e: exp } };
}
