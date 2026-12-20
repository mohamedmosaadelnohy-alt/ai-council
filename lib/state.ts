/* حالة الجلسة — تُحسب من بيانات حقيقية (status + عدد ردود الجولة + وجود حسم + need_human)، بلا تخمين. */

export type Overview = {
  id: string;
  status: string;
  members: number;
  answered: number;
  decided: boolean;
  needs_human: boolean;
};

export type SessionState = 'draft' | 'running' | 'waiting' | 'done' | 'blocked';

export type StateInfo = {
  key: SessionState;
  label: string;
  /** عدّاد الردود في الجولة الحالية (لو متاح) */
  count: string | null;
  /** نبضة متحركة على النقطة */
  pulse: boolean;
};

const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const ar = (n: number) => String(n).split('').map((d) => AR[Number(d)] ?? d).join('');

/** الحالة المعروضة. الترتيب مهم: التدخّل المطلوب يغلب، وبعده الحسم، وبعده المسودة. */
export function deriveState(o?: Overview | null, fallbackStatus?: string): StateInfo {
  const status = o?.status ?? fallbackStatus ?? 'draft';
  const members = o?.members ?? 0;
  const answered = o?.answered ?? 0;
  const count = members > 0 ? `${ar(answered)}/${ar(members)}` : null;

  if (o?.needs_human) return { key: 'blocked', label: 'محتاجة تدخّل', count: null, pulse: false };
  if (o?.decided || status === 'done') return { key: 'done', label: 'منتهية', count: null, pulse: false };
  if (status === 'draft') return { key: 'draft', label: 'مسودة', count: null, pulse: false };
  if (members > 0 && answered >= members) return { key: 'waiting', label: 'بانتظار ردّك', count, pulse: false };
  return { key: 'running', label: 'جاري النقاش…', count, pulse: true };
}
