'use client';
/* إشعارات Web Push: تسجيل الاشتراك من الواجهة بعد إذن المستخدم.
   المفتاح العام مش سر (الخاص في Supabase secrets فقط). */
import { supabase, hasConfig } from './supabase';

/** المفتاح العام لـVAPID — آمن للعرض، والخاص لا يخرج من Supabase */
export const VAPID_PUBLIC_KEY = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || 'BL6rmL7hHqqo9N2DbYuGQZo1tldvRXvp9b0dWFw2vJnR569EQYc5bdSR5LP7kEtuI9c3w2O5halSkPH6AyEoHQM').trim();

export type PushState = 'unsupported' | 'off' | 'on' | 'denied' | 'error';

/** تحويل base64url إلى Uint8Array (صيغة applicationServerKey) */
function b64urlToBytes(s: string): Uint8Array {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushSupported(): boolean {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  try { return await navigator.serviceWorker.ready; } catch { return null; }
}

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration();
  if (!reg) return 'error';
  try {
    const sub = await reg.pushManager.getSubscription();
    return sub ? 'on' : 'off';
  } catch { return 'error'; }
}

/** يخزّن الاشتراك على حساب المستخدم (RLS: صاحب الاشتراك بس) */
async function saveSubscription(sub: PushSubscription): Promise<void> {
  if (!hasConfig || !supabase) throw new Error('إعدادات المشروع غير مكتملة');
  const j = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  const { error } = await supabase.from('push_subscriptions').upsert({
    endpoint: j.endpoint ?? sub.endpoint,
    p256dh: j.keys?.p256dh ?? '',
    auth: j.keys?.auth ?? '',
    ua: (navigator.userAgent || '').slice(0, 200),
    last_seen_at: new Date().toISOString()
  }, { onConflict: 'endpoint' });
  if (error) throw new Error(error.message);
}

/** تشغيل الإشعارات: إذن → subscribe → تخزين */
export async function enablePush(): Promise<{ ok: boolean; error?: string }> {
  if (!pushSupported()) return { ok: false, error: 'المتصفح لا يدعم إشعارات الويب.' };
  if (!hasConfig || !supabase) return { ok: false, error: 'إعدادات المشروع غير مكتملة.' };
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { ok: false, error: 'سجّل الدخول الأول، وبعدها فعّل الإشعارات.' };

  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, error: 'الإذن مرفوض. تسمح بيه من إعدادات الموقع في كروم بعدين.' };

  const reg = await registration();
  if (!reg) return { ok: false, error: 'الـservice worker مش جاهز. اقفل التطبيق وافتحه تاني.' };

  try {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(VAPID_PUBLIC_KEY) });
    }
    await saveSubscription(sub);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'تعذّر تسجيل الاشتراك.' };
  }
}

/** إيقاف الإشعارات على هذا الجهاز */
export async function disablePush(): Promise<{ ok: boolean; error?: string }> {
  const reg = await registration();
  if (!reg) return { ok: false, error: 'مفيش اشتراك.' };
  try {
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      if (hasConfig && supabase) await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
      await sub.unsubscribe();
    }
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'تعذّر إيقاف الإشعارات.' };
  }
}

/** مقارنة مفتاح الاشتراك بالمفتاح الحالي (بعد أي تدوير للمفاتيح) */
function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const cur = new Uint8Array(a);
  if (cur.length !== b.length) return false;
  for (let i = 0; i < cur.length; i++) if (cur[i] !== b[i]) return false;
  return true;
}

/**
 * مزامنة تلقائية بلا أي ضغطة زر: تُنادى عند فتح التطبيق وبعد تحديث الـservice worker.
 * - الإذن ممنوح؟ لو الاشتراك مش موجود أو بمفتاح قديم → subscribe من جديد.
 * - الصف على السيرفر يتحدّث دايماً (upsert بالمفتاح endpoint) فلو الـendpoint اتغيّر يظهر صف جديد.
 */
export async function syncPush(): Promise<'unsupported' | 'no-permission' | 'no-session' | 'error' | 'ok'> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission !== 'granted') return 'no-permission';
  if (!hasConfig || !supabase) return 'error';
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return 'no-session';
    const reg = await registration();
    if (!reg) return 'error';

    const want = b64urlToBytes(VAPID_PUBLIC_KEY);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options?.applicationServerKey as ArrayBuffer | undefined, want)) {
      // الاشتراك اتعمل بمفتاح تاني (تدوير مفاتيح) → نلغيه ونعمل واحد جديد
      try { await sub.unsubscribe(); } catch { /* ignore */ }
      sub = null;
    }
    if (!sub) {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
    }
    await saveSubscription(sub);
    return 'ok';
  } catch {
    return 'error';
  }
}
