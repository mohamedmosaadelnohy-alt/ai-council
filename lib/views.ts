'use client';
/* واجهات عرض الجلسة: سجل الواجهات + تحليل محلي بحت للردود (بدون أي طلب سيرفر).
   التحليل استدلالي على النص: تكرار الأفكار = اتفاق، وجود علامة اعتراض = خلاف،
   كلمات الخطر = تحذير. كل نتيجة ليها زر يفتح الرد الخام عشان الحكم يفضل للمستخدم. */

export type ViewKey =
  | 'report' | 'merged' | 'chat' | 'paper' | 'cards' | 'compare'
  | 'arena' | 'branch' | 'audio' | 'control' | 'workspaces';

export type ViewMeta = { key: ViewKey; label: string; short: string; ready: boolean };

export const VIEW_META: ViewMeta[] = [
  { key: 'report', label: 'تقرير التوافق', short: 'التوافق', ready: true },
  { key: 'merged', label: 'الطاولة المدمجة', short: 'المدمجة', ready: true },
  { key: 'chat', label: 'شات تليجرام', short: 'تليجرام', ready: true },
  { key: 'compare', label: 'المقارنة الأفقية', short: 'المقارنة', ready: true },
  { key: 'paper', label: 'المقال الورقي', short: 'الورقي', ready: false },
  { key: 'cards', label: 'البطاقات الزجاجية', short: 'البطاقات', ready: false },
  { key: 'arena', label: 'أرينا الحسم', short: 'الأرينا', ready: true },
  { key: 'branch', label: 'الخريطة الذهنية', short: 'الخريطة', ready: true },
  { key: 'audio', label: 'مسرح الصوت', short: 'الصوت', ready: false },
  { key: 'control', label: 'مركز التحكم', short: 'التحكم', ready: false },
  { key: 'workspaces', label: 'مساحات العمل', short: 'المساحات', ready: false }
];

export const viewMeta = (k: ViewKey): ViewMeta => VIEW_META.find((v) => v.key === k) ?? VIEW_META[0];
export const DEFAULT_ORDER: ViewKey[] = ['report', 'chat', 'branch', 'merged'];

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

/** أعلى ٤ واجهات استخدامًا (والمتبقي بترتيب افتراضي معقول) */
export function topViews(usage: Partial<Record<ViewKey, number>>, n = 4): ViewKey[] {
  const ready = VIEW_META.filter((v) => v.ready).map((v) => v.key);
  const ranked = [...ready].sort((a, b) => (usage[b] ?? 0) - (usage[a] ?? 0));
  const used = ranked.filter((k) => (usage[k] ?? 0) > 0);
  const rest = DEFAULT_ORDER.filter((k) => !used.includes(k));
  return [...used, ...rest].slice(0, n);
}

/* ---------------- تحليل الردود ---------------- */

export type Answer = { member: string; text: string; at?: string | null };
export type Point = { text: string; members: string[] };
export type Clash = { topic: string; sides: { member: string; text: string }[] };
export type Warn = { member: string; text: string };
export type Analysis = {
  agreements: Point[];
  clashes: Clash[];
  warnings: Warn[];
  nextStep: string;
  answered: number;
};

const AR_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const STOP = new Set(('في من على عن الى إلى مع هذا هذه ذلك التي الذي الذين ان أن إن كان كانت يكون تكون ما لا لم لن قد كل بعض غير بين بعد قبل عند حتى أو ثم هو هي هم انا أنا نحن انت أنت لكن كذلك أيضا أيضاً جدا جدًا مثل حول ضد دون بدون وهو وهي فيه فيها منه منها عليه عليها').split(/\s+/));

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

function tokens(s: string): string[] {
  return plainText(s)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => w.replace(/(ات|ون|ين|ها|هم|ية|ه|ي)$/u, ''));
}

function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const A = new Set(a); const B = new Set(b);
  let inter = 0;
  A.forEach((w) => { if (B.has(w)) inter++; });
  return inter / (A.size + B.size - inter);
}

/** جمل وعبارات مفيدة من رد واحد (بنفصل عند الفاصلة كمان عشان نطابق الأفكار بدقة) */
export function sentences(text: string): string[] {
  const base = (text || '')
    .split(/```[\s\S]*?```/g).join(' ')
    .split(/(?<=[.!؟])\s+|\n+|(?:^|\s)[-*•]\s+/g)
    .map((s) => plainText(s));
  const out: string[] = [];
  for (const s of base) {
    if (s.length <= 320 && s.length >= 24) out.push(s);
    if (s.length > 60) {
      for (const part of s.split(/[،؛]/)) {
        const c = part.trim();
        if (c.length >= 24 && c.length <= 220) out.push(c);
      }
    }
  }
  return [...new Set(out)];
}

const OPPOSE = /(أختلف|اختلف|لا أوافق|غير صحيح|غير دقيق|خطأ|مبالغ|لا أنصح|لا اتفق|لكن|إلا أن|في المقابل|على العكس|مش صحيح|مش دقيق|تحذير|خطر|مشكلة|خلل|عيب|ضعف|تجنب|احترس|انتبه)/;
const RISK = /(خطر|تحذير|احترس|انتبه|مشكلة|خلل|عيب|تكلفة مخفية|مخفي|لا أنصح|تجنّب|تجنب|كارثة|فشل|تعارض|ممنوع)/;

/** تحليل محلي: نقاط الاتفاق، نقاط الخلاف، التحذيرات، والخطوة الجاهزة */
export function analyze(answers: Answer[], verdict?: string | null): Analysis {
  const usable = answers.filter((a) => (a.text || '').trim().length > 0);
  const per = usable.map((a) => ({ member: a.member, items: sentences(a.text).map((s) => ({ s, t: tokens(s) })) }));

  // ١) تجميع الجمل المتشابهة عبر الأعضاء = اتفاق
  type Cluster = { rep: string; t: string[]; members: Set<string>; items: { member: string; s: string }[] };
  const clusters: Cluster[] = [];
  for (const p of per) {
    for (const it of p.items) {
      let best: Cluster | null = null; let bestScore = 0;
      for (const c of clusters) {
        if (c.members.has(p.member)) continue;
        const sc = Math.max(...c.items.map((x) => jaccard(it.t, tokens(x.s))));
        if (sc > bestScore) { bestScore = sc; best = c; }
      }
      if (best && bestScore >= 0.4) {
        best.members.add(p.member);
        best.items.push({ member: p.member, s: it.s });
        if (it.s.length < best.rep.length) { best.rep = it.s; best.t = it.t; }
      } else {
        clusters.push({ rep: it.s, t: it.t, members: new Set([p.member]), items: [{ member: p.member, s: it.s }] });
      }
    }
  }
  const agreements: Point[] = clusters
    .filter((c) => c.members.size >= 2)
    .sort((a, b) => b.members.size - a.members.size || a.rep.length - b.rep.length)
    .slice(0, 6)
    .map((c) => ({ text: c.rep, members: [...c.members] }));

  // ٢) الخلاف: جملة فيها علامة اعتراض + أقرب فكرة ليها عند عضو تاني
  const clashes: Clash[] = [];
  for (const p of per) {
    for (const it of p.items) {
      if (!OPPOSE.test(it.s)) continue;
      let topic = it.s; let bestScore = 0;
      for (const c of clusters) {
        if (c.members.has(p.member)) continue;
        const sc = jaccard(it.t, c.t);
        if (sc > bestScore) { bestScore = sc; topic = c.rep; }
      }
      const against = bestScore >= 0.18
        ? [...new Set(clusters.filter((c) => c.rep === topic).flatMap((c) => [...c.members]).filter((m) => m !== p.member))]
        : [];
      const existing = clashes.find((c) => jaccard(tokens(c.topic), tokens(topic)) > 0.5);
      const side = { member: p.member, text: it.s };
      if (existing) { if (!existing.sides.some((x) => x.member === side.member)) existing.sides.push(side); }
      else clashes.push({ topic, sides: [side] });
      void against;
    }
  }

  // ٣) التحذيرات
  const warnings: Warn[] = [];
  for (const p of per) {
    for (const it of p.items) {
      if (!RISK.test(it.s)) continue;
      if (warnings.some((w) => jaccard(tokens(w.text), it.t) > 0.5)) continue;
      warnings.push({ member: p.member, text: it.s });
    }
  }

  // ٤) الخطوة الجاهزة: قرار الحسم لو موجود، وإلا أقرب جملة فيها فعل تنفيذي
  const ACTION = /(نبدأ|نبدا|ابدأ|الخطوة|التالي|الأفضل|مقترحي|لازم|أنصح|انصح|التوصية|القرار|ننشر|نختار|نركّز|نركز|سنبدأ|خطتنا)/;
  let nextStep = '';
  if (verdict) {
    const parts = (verdict || '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
    const tail = [...parts].reverse().find((x) => ACTION.test(x));
    nextStep = plainText(tail || parts.slice(-2).join(' ')).slice(0, 420);
  }
  if (!nextStep) {
    const acts = per.flatMap((p) => p.items.map((it) => it.s)).filter((x) => ACTION.test(x));
    nextStep = acts.sort((x, y) => x.length - y.length)[0] ?? '';
  }
  if (!nextStep && agreements.length) nextStep = agreements[0].text;
  if (!nextStep && usable.length) nextStep = sentences(usable[0].text)[0] ?? '';

  return { agreements, clashes: clashes.slice(0, 4), warnings: warnings.slice(0, 3), nextStep, answered: usable.length };
}

/** نص التقرير للنسخ */
export function reportToText(title: string, a: Analysis, names: Record<string, string>): string {
  const L: string[] = [`تقرير التوافق — ${title}`, ''];
  L.push('المتفق عليه:');
  if (!a.agreements.length) L.push('- لا نقاط اتفاق واضحة في الردود الحالية.');
  a.agreements.forEach((p) => L.push(`- ${p.text}  (${p.members.map((m) => names[m] ?? m).join(' · ')})`));
  if (a.clashes.length) {
    L.push('', 'نقاط الخلاف:');
    a.clashes.forEach((c) => {
      L.push(`- ${c.topic}`);
      c.sides.forEach((s) => L.push(`   • ${names[s.member] ?? s.member}: ${s.text}`));
    });
  }
  if (a.warnings.length) {
    L.push('', 'تحذيرات:');
    a.warnings.forEach((w) => L.push(`- ${names[w.member] ?? w.member}: ${w.text}`));
  }
  L.push('', 'الخطوة الجاهزة:', a.nextStep || '—');
  return L.join('\n');
}
