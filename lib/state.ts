/* حالة الجلسة — تُحسب من بيانات حقيقية (status + عدد ردود الجولة + وجود حسم + need_human)، بلا تخمين. */

export type Overview = {
  id: string;
  status: string;
  members: number;
  answered: number;
  decided: boolean;
  needs_human: boolean;
};

export type SessionState = 'draft' | 'running' | 'waiting' | 'done' | 'blocked' | 'stale';

export type StateInfo = {
  key: SessionState;
  label: string;
  /** نبضة متحركة على النقطة */
  pulse: boolean;
};

/** الحالة المعروضة. الترتيب مهم: التدخّل المطلوب يغلب، وبعده الحسم، وبعده المسودة. */
export function deriveState(o?: Overview | null, fallbackStatus?: string, stale = false): StateInfo {
  const status = o?.status ?? fallbackStatus ?? 'draft';
  const members = o?.members ?? 0;
  const answered = o?.answered ?? 0;

  /* v65-10: الحالة كلمة واحدة بدون عدّاد ردود ولا كسر (طلب محمد: مفيش عدّاد) */
  if (o?.needs_human) return { key: 'blocked', label: 'محتاجة تدخّل', pulse: false };
  if (o?.decided || status === 'done') return { key: 'done', label: 'منتهية', pulse: false };
  if (status === 'draft') return { key: 'draft', label: 'مسودة', pulse: false };
  /* v65-10: جلسة شغالة من غير نشاط > 20 دقيقة = «متوقفة» (عرض فقط) */
  if (stale) return { key: 'stale', label: 'متوقفة', pulse: false };
  if (members > 0 && answered >= members) return { key: 'waiting', label: 'بانتظار ردّك', pulse: false };
  return { key: 'running', label: 'جاري النقاش', pulse: true };
}
