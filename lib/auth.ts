'use client';
/* الدخول بكلمة المرور جانب رابط البريد.
   الحد الأدنى ٨ حروف، والاستعادة بترجع للأصل مع ?type=recovery عشان شاشة كلمة مرور جديدة. */
import { supabase } from '@/lib/supabase';

export const MIN_PW = 8;
/** نفس الرقم بأرقام عربية للعرض: «٨ حروف على الأقل» */
export const MIN_PW_LABEL = String(MIN_PW).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
export const RECOVERY_FLAG = 'ai-council-recovery';

/** رسالة الخطأ أو null لو كلمة المرور مقبولة */
export function pwError(pw: string, confirm?: string): string | null {
  if (pw.trim().length < MIN_PW) return `كلمة المرور لازم ${MIN_PW_LABEL} حروف على الأقل.`;
  if (confirm !== undefined && pw !== confirm) return 'الكلمتين مش متطابقتين.';
  return null;
}

/** دخول بالبريد وكلمة المرور — مفيش إيميل ولا حدود إرسال */
export async function signInWithPassword(email: string, pw: string): Promise<string | null> {
  if (!supabase) return 'إعدادات المشروع ناقصة.';
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: pw });
  if (!error) return null;
  const m = (error.message || '').toLowerCase();
  if (m.includes('invalid login') || m.includes('invalid credentials')) return 'البريد أو كلمة المرور مش صح.';
  if (m.includes('email not confirmed')) return 'البريد لسه مش متأكد. ادخل برابط البريد مرة واحدة.';
  return error.message;
}

/** تعيين/تغيير كلمة المرور للمستخدم الحالي */
export async function setNewPassword(pw: string): Promise<string | null> {
  if (!supabase) return 'إعدادات المشروع ناقصة.';
  const bad = pwError(pw);
  if (bad) return bad;
  const { error } = await supabase.auth.updateUser({ password: pw });
  return error ? error.message : null;
}

/** إرسال رابط استعادة — بيرجع للأصل بعلامة recovery */
export async function sendResetLink(email: string): Promise<string | null> {
  if (!supabase) return 'إعدادات المشروع ناقصة.';
  const redirectTo = `${window.location.origin}/?type=recovery`;
  try { localStorage.setItem(RECOVERY_FLAG, '1'); } catch { /* ignore */ }
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo });
  if (error) {
    try { localStorage.removeItem(RECOVERY_FLAG); } catch { /* ignore */ }
    const m = (error.message || '').toLowerCase();
    if (m.includes('rate limit') || m.includes('too many')) return 'حد إرسال الإيميلات اتعدّى. جرّب بعد ساعة أو ادخل برابط البريد.';
    return error.message;
  }
  return null;
}

/** هل إحنا راجعين من رابط استعادة؟ */
export function cameFromRecovery(): boolean {
  try {
    if (localStorage.getItem(RECOVERY_FLAG) === '1') return true;
    const u = new URL(window.location.href);
    return u.searchParams.get('type') === 'recovery' || /(^|[#&?])type=recovery/.test(u.hash);
  } catch { return false; }
}

export function clearRecoveryMark() {
  try { localStorage.removeItem(RECOVERY_FLAG); } catch { /* ignore */ }
  try {
    const u = new URL(window.location.href);
    if (u.searchParams.has('type') || u.searchParams.has('code')) {
      u.searchParams.delete('type');
      u.searchParams.delete('code');
      window.history.replaceState({}, '', u.pathname + (u.search ? u.search : '') + u.hash);
    }
  } catch { /* ignore */ }
}
