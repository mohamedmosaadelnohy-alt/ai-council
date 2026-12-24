'use client';
/* v65: قفل الشات الخاص — PIN متخزّن كـhash محلي (مش نص صريح) + بصمة WebAuthn اختيارية */

const PIN_KEY = 'ai-council-priv-pin';
const BIO_KEY = 'ai-council-priv-bio';
const UNLOCK_KEY = 'ai-council-priv-unlocked';

const enc = new TextEncoder();

function b64(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}
function unb64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

async function hashPin(pin: string, salt: Uint8Array): Promise<string> {
  const data = new Uint8Array([...salt, ...enc.encode(pin)]);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return b64(digest);
}

export function hasPin(): boolean {
  try { return !!localStorage.getItem(PIN_KEY); } catch { return false; }
}

export async function setPin(pin: string): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await hashPin(pin, salt);
  localStorage.setItem(PIN_KEY, JSON.stringify({ salt: b64(salt.buffer as ArrayBuffer), hash }));
}

export async function checkPin(pin: string): Promise<boolean> {
  try {
    const raw = localStorage.getItem(PIN_KEY);
    if (!raw) return false;
    const { salt, hash } = JSON.parse(raw) as { salt: string; hash: string };
    const got = await hashPin(pin, unb64(salt));
    return got === hash;
  } catch { return false; }
}

/* ---------- البصمة (WebAuthn / Platform Authenticator) ---------- */

export function bioSupported(): boolean {
  return typeof window !== 'undefined'
    && typeof PublicKeyCredential !== 'undefined'
    && !!(window as unknown as { PublicKeyCredential?: { isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean> } })
      .PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable;
}

export async function bioAvailable(): Promise<boolean> {
  try {
    if (!bioSupported()) return false;
    return await (window as unknown as { PublicKeyCredential: { isUserVerifyingPlatformAuthenticatorAvailable: () => Promise<boolean> } })
      .PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch { return false; }
}

export function bioEnabled(): boolean {
  try { return !!localStorage.getItem(BIO_KEY); } catch { return false; }
}

function randomId(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

/** تسجيل بصمة الجهاز — لو الجهاز/المتصفح مش داعم، بترجع سبب واضح */
export async function enableBio(): Promise<{ ok: boolean; reason?: string }> {
  if (!(await bioAvailable())) return { ok: false, reason: 'البصمة غير متاحة على المتصفح/الجهاز ده' };
  try {
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: randomId(),
        rp: { name: 'مجلس الذكاء الاصطناعي', id: location.hostname },
        user: { id: randomId(), name: 'council-private', displayName: 'الشات الخاص' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60000
      }
    }) as PublicKeyCredential | null;
    if (!cred) return { ok: false, reason: 'التسجيل ما اكتملش' };
    localStorage.setItem(BIO_KEY, b64(cred.rawId));
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: (e as Error)?.message || 'فشل تسجيل البصمة' };
  }
}

export async function verifyBio(): Promise<boolean> {
  try {
    const raw = localStorage.getItem(BIO_KEY);
    if (!raw) return false;
    const id = unb64(raw);
    const cred = await navigator.credentials.get({
      publicKey: {
        challenge: randomId(),
        allowCredentials: [{ id: id.buffer as ArrayBuffer, type: 'public-key' }],
        userVerification: 'required',
        timeout: 60000
      }
    }) as PublicKeyCredential | null;
    return !!cred;
  } catch { return false; }
}

export function disableBio(): void {
  try { localStorage.removeItem(BIO_KEY); } catch { /* ignore */ }
}

/* ---------- حالة الفتح: مقفول افتراضيًا، والفتح مرتبط بالجلسة الحالية ---------- */

export function markUnlocked(): void {
  try { sessionStorage.setItem(UNLOCK_KEY, '1'); } catch { /* ignore */ }
}
export function isUnlocked(): boolean {
  try { return sessionStorage.getItem(UNLOCK_KEY) === '1'; } catch { return false; }
}
export function lockNow(): void {
  try { sessionStorage.removeItem(UNLOCK_KEY); } catch { /* ignore */ }
}
