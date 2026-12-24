'use client';
import { supabase } from './supabase';

/** خطأ شبكة/قاعدة برسالة مفهومة وكود حقيقي */
export class NetError extends Error {
  code: string;
  constructor(message: string, code = 'network') { super(message); this.code = code; }
}

/** سقف زمني لكل نداء: ما فيش طلب يعلّق الواجهة للأبد */
export function withTimeout<T>(p: PromiseLike<T> | Promise<T>, ms = 15000, label = 'الطلب'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new NetError(`${label} لم يستجب خلال ${Math.round(ms / 1000)} ثانية`, 'timeout')), ms);
    Promise.resolve(p).then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); }
    );
  });
}

/** نص الخطأ كما هو من Supabase/الشبكة، بكوده */
export function describeError(e: any): string {
  if (!e) return 'خطأ غير معروف';
  const code = e.code ?? e.status ?? e.name;
  const msg = e.message ?? e.error_description ?? String(e);
  if (e.code === '23503') return `مرجع غير موجود (${e.code}): ${msg}`;
  if (e.code === '42501' || e.status === 401 || e.status === 403) return `مرفوض من الصلاحيات (${code}): ${msg}`;
  return code && !msg.includes(String(code)) ? `${code}: ${msg}` : msg;
}

/** محاولة واحدة إضافية عند فشل الشبكة/المهلة فقط */
export async function retryOnce<T>(fn: () => PromiseLike<T> | Promise<T>, ms = 15000, label = 'الطلب'): Promise<T> {
  try {
    return await withTimeout(fn(), ms, label);
  } catch (e: any) {
    const retriable = e?.code === 'timeout' || e instanceof TypeError || e?.name === 'TypeError' || e?.status === 0;
    if (!retriable) throw e;
    await new Promise((r) => setTimeout(r, 700));
    return withTimeout(fn(), ms, label);
  }
}

/** تأكيد وجود جلسة دخول صالحة قبل أي حفظ (بدون تعليق) */
export async function ensureAuth(): Promise<{ ok: boolean; email?: string | null; offline?: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'إعدادات Supabase غير موجودة' };
  /* v65-9: أوفلاين = ممنوع أي رسالة «سجّل الدخول» أو مسح للجلسة المحلية */
  const offlineNow = () => typeof navigator !== 'undefined' && navigator.onLine === false;
  const netFail = (e: any) => offlineNow() || e instanceof TypeError || e?.name === 'TypeError'
    || e?.code === 'timeout' || e?.status === 0 || e instanceof NetError;
  try {
    const { data } = await withTimeout(supabase.auth.getSession(), 10000, 'فحص الجلسة');
    const s = data?.session;
    if (!s) {
      if (offlineNow()) return { ok: true, offline: true };
      return { ok: false, error: 'انتهت جلسة الدخول. سجّل الدخول من جديد ثم أعد المحاولة.' };
    }
    const exp = (s.expires_at ?? 0) * 1000;
    if (exp && exp < Date.now() - 60_000) {
      try {
        const { data: r } = await withTimeout(supabase.auth.refreshSession(), 12000, 'تجديد الجلسة');
        if (!r?.session) {
          /* التوكن منتهي والنت فاصل: نكمل بالجلسة المخبّأة بدل طرد المستخدم */
          if (netFail(null)) return { ok: true, offline: true, email: s.user?.email ?? null };
          return { ok: false, error: 'انتهت جلسة الدخول ولم يتم تجديدها. سجّل الدخول من جديد.' };
        }
      } catch (e: any) {
        if (netFail(e)) return { ok: true, offline: true, email: s.user?.email ?? null };
        return { ok: false, error: describeError(e) };
      }
    }
    return { ok: true, email: s.user?.email ?? null };
  } catch (e: any) {
    if (netFail(e)) return { ok: true, offline: true };
    return { ok: false, error: describeError(e) };
  }
}
