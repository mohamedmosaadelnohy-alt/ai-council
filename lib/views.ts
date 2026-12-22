'use client';
/* واجهات عرض الجلسة: سجل الواجهات الستة + أدوات النص اللي شات تليجرام بيستخدمها.
   منقول حرفيًا من 21114ef — الجزء المطلوب بس (السجل + الأدوات). محرك تحليل الردود
   بتاع الواجهات التانية مااتنقلش. */

export type ViewKey = 'chat' | 'compare' | 'thread' | 'vs' | 'consensus' | 'table';

export type ViewMeta = { key: ViewKey; label: string; short: string; ready: boolean };

export const VIEW_META: ViewMeta[] = [
  { key: 'chat', label: 'شات تليجرام', short: 'تليجرام', ready: true },
  { key: 'compare', label: 'مقارنة متوازية', short: 'المقارنة', ready: true },
  { key: 'thread', label: 'نقاش متسلسل', short: 'النقاش', ready: true },
  { key: 'vs', label: 'مواجهة الحسم VS', short: 'VS', ready: true },
  { key: 'consensus', label: 'قائمة التوافق', short: 'التوافق', ready: true },
  { key: 'table', label: 'طاولة المجلس', short: 'الطاولة', ready: true }
];

export const viewMeta = (k: ViewKey): ViewMeta => VIEW_META.find((v) => v.key === k) ?? VIEW_META[0];
export const DEFAULT_ORDER: ViewKey[] = ['chat', 'compare', 'thread'];

/* ---------------- عدّاد الاستخدام المحلي ---------------- */

const USE_KEY = 'ai-council-view-use';

export function readUsage(): Partial<Record<ViewKey, number>> {
  try { return JSON.parse(localStorage.getItem(USE_KEY) || '{}'); } catch { return {}; }
}

export function bumpUsage(k: ViewKey) {
  try {
    const u = readUsage();
    u[k] = (u[k] ?? 0) + 1;
    localStorage.setItem(USE_KEY, JSON.stringify(u));
  } catch { /* ignore */ }
}

/* ---------------- أدوات النص (منقولة حرفيًا) ---------------- */

const AR_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

/** نص نضيف: بدون Markdown ولا تشكيل ولا رموز */
export function plainText(s: string): string {
  return (s || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~\-]+/g, ' ')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(AR_DIACRITICS, '')
    .replace(/[•·]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** نص نضيف بسطر وفواصل محفوظة (للفقاعات): بيشيل Markdown والتشكيل ويسيب الفقرات */
export function plainLines(s: string): string {
  return (s || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~]+/g, ' ')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(AR_DIACRITICS, '')
    .replace(/[•·]/g, ' ')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** قصّ نضيف عند حد كلمة (مش في نص الكلمة) */
export function cut(s: string, n: number): string {
  const flat = (s || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= n) return flat;
  const head = flat.slice(0, n);
  const sp = head.lastIndexOf(' ');
  return (sp > Math.floor(n * 0.4) ? head.slice(0, sp) : head).replace(/[\s،,.;:]+$/, '') + '…';
}
