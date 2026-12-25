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

/* أي رابط http/https بيفضل حرفيًا زي ما هو: مفيش شيل Markdown ولا تشكيل ولا تحويل _ أو - لمسافة.
   utm_source تفضل utm_source، والرابط يتنسخ صح. التنسيق بيتطبق على الكلام اللي بره الروابط بس. */
const URL_SPLIT = /(https?:\/\/[^\s]+)/g;

/* علامات تنسيق ملتزقة بآخر اللينك (** أو ~~) بتتشال من الطرف بس، واللينك نفسه يفضل حرفي */
const trimUrlMarks = (u: string) => u.replace(/[*~`]+$/, '');

function outsideUrls(s: string, fn: (chunk: string) => string): string {
  return s.split(URL_SPLIT).map((c, i) => (i % 2 ? trimUrlMarks(c) : fn(c))).join('');
}

/* خطوات مشتركة قبل حماية الروابط: كتل الكود تتشال، ولينك Markdown [نص](رابط) يفضل نصه */
const preClean = (s: string) => (s || '')
  .replace(/```[\s\S]*?```/g, ' ')
  .replace(/\[(.*?)\]\(.*?\)/g, '$1');

/* v62: الشرطة (-) بتفضل زي ما هي في النص العادي («5-10 ثواني» ما تبقاش «5 10 ثواني»).
   بنشيل بس علامات الماركداون، وبنشيل شرطة/نجمة/نقطة البند لو جاية في أول السطر كعلامة قائمة. */
const LIST_MARK = /^[ \t]*[-*+•][ \t]+/gm;
const stripMarks = (t: string) => t
  .replace(LIST_MARK, '')
  .replace(/[#>*_`~]+/g, ' ')
  .replace(AR_DIACRITICS, '')
  .replace(/[•·]/g, ' ');

/* v65-11: أكواد المراجع الداخلية (#d59e9h / #1pulgp) ممنوع تظهر في نص الرسالة.
   الكود ٦ حروف base36 بين مسافتين أو حدود السطر — بنشيله من العرض بس، النص الأصلي ما بيتغيّرش. */
const REF_CODE = /(^|[\s(\[{،؛:.!؟-])#[0-9a-z]{6}(?=$|[\s)\]}،؛:.!؟-])/gi;
export function stripRefs(s: string): string {
  return (s || '').replace(REF_CODE, '$1').replace(/[ \t]{2,}/g, ' ');
}

/** نص نضيف: بدون Markdown ولا تشكيل ولا رموز — والروابط حرفية */
export function plainText(s: string): string {
  return stripRefs(outsideUrls(preClean(s), stripMarks))
    .replace(/\s+/g, ' ')
    .trim();
}

/** نص نضيف بسطر وفواصل محفوظة (للفقاعات): بيشيل Markdown والتشكيل ويسيب الفقرات — والروابط حرفية */
export function plainLines(s: string): string {
  return stripRefs(preClean(s))
    .split('\n')
    .map((line) => outsideUrls(line, stripMarks))
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* ---------------- شريط الاقتباس في الشات ---------------- */

/** مرجع رسالة ممكن تتقتبس: محمد (mine) أو عضو (member) */
export type QuoteView = { id: string; name: string; member?: string; text: string; mine?: boolean };

/** أي شريط اقتباس يظهر لرسالة عضو:
    - رسالة محمد → تظهر زي ما هي.
    - رسالة زميل → مسموحة وتظهر زي ما هي (Claude يقتبس Instinct).
    - اقتباس ذاتي (العضو يقتبس نفسه) → ممنوع، بنعرض مكانه رسالة محمد اللي قبله.
    - وراثة الاقتباس اللي جوّه رسالة محمد (الكود بيرجع للرسالة اللي محمد رد عليها) → ممنوع برضه.
    - كود مش معروف → مفيش شريط خالص. */
export function pickQuote<T extends QuoteView>(raw: T | null | undefined, author: string, meBefore?: T | null, inheritedId?: string | null): T | null {
  if (!raw) return null;
  if (raw.mine) return raw;
  const self = !!raw.member && raw.member === author;
  const inherited = !!inheritedId && raw.id === inheritedId;
  if (self || inherited) return meBefore ?? null;
  return raw;
}

/** قصّ نضيف عند حد كلمة (مش في نص الكلمة) */
export function cut(s: string, n: number): string {
  const flat = (s || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= n) return flat;
  const head = flat.slice(0, n);
  const sp = head.lastIndexOf(' ');
  return (sp > Math.floor(n * 0.4) ? head.slice(0, sp) : head).replace(/[\s،,.;:]+$/, '') + '…';
}
