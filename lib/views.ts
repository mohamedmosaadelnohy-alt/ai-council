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
  { key: 'paper', label: 'المقال الورقي', short: 'الورقي', ready: true },
  { key: 'cards', label: 'البطاقات الزجاجية', short: 'البطاقات', ready: true },
  { key: 'arena', label: 'أرينا الحسم', short: 'الأرينا', ready: true },
  { key: 'branch', label: 'الخريطة الذهنية', short: 'الخريطة', ready: true },
  { key: 'audio', label: 'مسرح الصوت', short: 'الصوت', ready: true },
  { key: 'control', label: 'مركز التحكم', short: 'التحكم', ready: true },
  { key: 'workspaces', label: 'مساحات العمل', short: 'المساحات', ready: true }
];

export const viewMeta = (k: ViewKey): ViewMeta => VIEW_META.find((v) => v.key === k) ?? VIEW_META[0];
export const DEFAULT_ORDER: ViewKey[] = ['chat', 'report', 'branch', 'merged'];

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

/** أعلى ٤ واجهات استخدامًا (والمتبقي بترتيب افتراضي معقول).
    الواجهة المفتوحة حاليًا بتفضل ظاهرة في الشريط دايمًا، وإلا الأربع يزحمونها. */
export function topViews(usage: Partial<Record<ViewKey, number>>, n = 4, current?: ViewKey): ViewKey[] {
  const ready = VIEW_META.filter((v) => v.ready).map((v) => v.key);
  const ranked = [...ready].sort((a, b) => (usage[b] ?? 0) - (usage[a] ?? 0));
  const used = ranked.filter((k) => (usage[k] ?? 0) > 0);
  const rest = DEFAULT_ORDER.filter((k) => !used.includes(k));
  const list = [...used, ...rest];
  const head = list.slice(0, n);
  if (current && ready.includes(current) && !head.includes(current)) {
    return [...list.filter((k) => k !== current).slice(0, n - 1), current];
  }
  return head;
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
      if (warnings.some((w) => w.member === p.member && jaccard(tokens(w.text), it.t) > 0.35)) continue;
      // نفس الجملة لو ظاهرة خلاص كموقف في «نقاط الخلاف» مش تتكرر في التحذيرات
      const shownAsClash = clashes.some((c) => c.sides.some((x) => x.member === p.member && jaccard(tokens(x.text), it.t) > 0.5));
      if (shownAsClash) continue;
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

/* ---------------- الأرينا: أقوى رأيين مختلفين + ترجيح محلي ---------------- */

const EVID = /(مصدر|مصادر|بيانات|دراسة|تقرير|إحصاء|رقم|أرقام|نسبة|%|تكلفة|ميزانية|سعر|جنيه|دولار|ساعة|ساعات|أسبوع|شهر)/;
const ACT = /(نبدأ|نبدا|ابدأ|الخطوة|مقترحي|أنصح|انصح|التوصية|القرار|سنبدأ|نختار|نركّز|نركز|خطة|ننشر|نجرب|نقيس|سننشر|سنقيس|نلتزم)/;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const digitsIn = (s: string) => (s.match(/[0-9٠-٩]/g) ?? []).length;

export type ArenaPart = { label: string; value: number; weight: number };
export type ArenaSide = { member: string; stance: string; points: string[]; parts: ArenaPart[]; score: number; text: string };
export type Arena = {
  a: ArenaSide; b: ArenaSide;
  pivot: string; pivotA: string; pivotB: string; pivotTerms: string[];
  winner: string | null; margin: number; converged: boolean;
};

/** قوة الرد: عدد النقاط + الدليل والأرقام + البدائل العملية (مفيش أي طلب سيرفر) */
function strength(text: string): number {
  const s = sentences(text);
  const flat = plainText(text);
  return 0.35 * clamp01(s.length / 6) + 0.3 * clamp01(s.filter((x) => EVID.test(x)).length / 3)
    + 0.2 * clamp01(digitsIn(flat) / 4) + 0.15 * clamp01(s.filter((x) => ACT.test(x)).length / 2);
}

/** أهم ٣ نقاط في الطرف: الأبعد عن كلام الخصم والأوضح دليلًا */
function sidePoints(mine: string[], other: string[]): string[] {
  const otherT = other.map((x) => tokens(x));
  const scored = mine.map((s) => {
    const t = tokens(s);
    const sim = otherT.length ? Math.max(...otherT.map((o) => jaccard(t, o))) : 0;
    const bonus = (EVID.test(s) ? 0.15 : 0) + (ACT.test(s) ? 0.12 : 0) + (digitsIn(s) ? 0.1 : 0);
    const len = s.length >= 30 && s.length <= 150 ? 0.1 : 0;
    return { s, v: 1 - sim + bonus + len };
  }).sort((x, y) => y.v - x.v);
  const out: string[] = [];
  for (const it of scored) {
    if (out.some((x) => x.includes(it.s) || it.s.includes(x))) continue;
    out.push(it.s);
    if (out.length === 3) break;
  }
  return out;
}

const GENERIC = new Set(['أنصح', 'انصح', 'أرى', 'أري', 'أفضل', 'الأفضل', 'مقترحي', 'أتفق', 'اتفق', 'أختلف', 'اختلف',
  'لازم', 'نبدأ', 'نبدا', 'الخطوة', 'ممكن', 'كذلك', 'لأن', 'لان', 'أساس', 'أهم', 'أهمية', 'شيء', 'حاجة', 'أكثر', 'اكثر',
  'أقل', 'اقل', 'نفس', 'كمان', 'برضه', 'يعني', 'لذلك', 'لكن']);

/** الكلمات المشتركة بين الطرفين = محور الخلاف (بدون الأفعال العامة) */
function sharedTerms(a: string[], b: string[], n = 3): string[] {
  const B = new Set(b);
  const count = new Map<string, number>();
  for (const w of a) {
    if (!B.has(w) || w.length <= 3 || GENERIC.has(w)) continue;
    count.set(w, (count.get(w) ?? 0) + 1);
  }
  for (const w of b) if (count.has(w)) count.set(w, (count.get(w) ?? 0) + 1);
  return [...count.entries()].sort((x, y) => y[1] - x[1]).map(([w]) => w).slice(0, n);
}

/** ترجيح محلي لكل طرف: ٤ أوزان ظاهرة للمستخدم */
function sideScore(member: string, text: string, all: Answer[], maxPoints: number): { parts: ArenaPart[]; score: number } {
  const s = sentences(text);
  const mine = tokens(text);
  const others = all.filter((x) => x.member !== member);
  // الدعم: متوسط أقرب جملة عند كل عضو تاني لجمل الطرف ده (تقدير متدرّج، مش 0/100)
  const mineItems = s.map((x) => tokens(x));
  const sims = others.map((o) => {
    const theirs = sentences(o.text).map((x) => tokens(x));
    let best = 0;
    for (const mt of mineItems) for (const ot of theirs) { const j = jaccard(mt, ot); if (j > best) best = j; }
    return best;
  });
  const support = sims.length ? sims.reduce((x, y) => x + y, 0) / sims.length : 0;
  const evid = s.filter((x) => EVID.test(x)).length;
  const act = s.filter((x) => ACT.test(x)).length;
  const parts: ArenaPart[] = [
    { label: 'دعم الأعضاء الآخرين', value: Math.round(clamp01(support / 0.25) * 100), weight: 35 },
    { label: 'الدليل والأرقام', value: Math.round(clamp01((evid + digitsIn(plainText(text)) / 2) / 4) * 100), weight: 30 },
    { label: 'تغطية النقاط', value: Math.round(clamp01(s.length / Math.max(1, maxPoints)) * 100), weight: 20 },
    { label: 'بدائل عملية', value: Math.round(clamp01(act / 2) * 100), weight: 15 }
  ];
  const score = Math.round(parts.reduce((acc, p) => acc + (p.value * p.weight) / 100, 0));
  return { parts, score };
}

export function arena(answers: Answer[]): Arena | null {
  const usable = answers.filter((a) => plainText(a.text).split(/\s+/).filter(Boolean).length >= 8);
  if (usable.length < 2) return null;
  const tk = usable.map((a) => tokens(a.text));

  let best: { i: number; j: number; v: number; div: number } | null = null;
  for (let i = 0; i < usable.length; i++) {
    for (let j = i + 1; j < usable.length; j++) {
      const div = 1 - jaccard(tk[i], tk[j]);
      const v = div * (0.6 + strength(usable[i].text) + strength(usable[j].text));
      if (!best || v > best.v) best = { i, j, v, div };
    }
  }
  if (!best) return null;
  const A = usable[best.i]; const B = usable[best.j];
  const sa = sentences(A.text); const sb = sentences(B.text);
  const pointsA = sidePoints(sa, sb); const pointsB = sidePoints(sb, sa);
  const maxPoints = Math.max(sa.length, sb.length);

  const scoredA = sideScore(A.member, A.text, usable, maxPoints);
  const scoredB = sideScore(B.member, B.text, usable, maxPoints);
  const margin = Math.abs(scoredA.score - scoredB.score);
  const winner = margin >= 4 ? (scoredA.score > scoredB.score ? A.member : B.member) : null;

  // نقطة الحسم: أولوية لخلاف صريح يخص الطرفين، وإلا أوضح جملة مشتركة بينهم
  let pivot = ''; let pivotA = ''; let pivotB = '';
  const clash = analyze(usable).clashes.find((c) => {
    const ms = c.sides.map((x) => x.member);
    return ms.includes(A.member) && ms.includes(B.member);
  });
  if (clash) {
    pivot = clash.topic;
    pivotA = clash.sides.find((x) => x.member === A.member)?.text ?? '';
    pivotB = clash.sides.find((x) => x.member === B.member)?.text ?? '';
  } else {
    let bestPair = -1;
    for (const x of sa) for (const y of sb) {
      const sc = jaccard(tokens(x), tokens(y));
      if (sc > bestPair) { bestPair = sc; pivotA = x; pivotB = y; }
    }
    const terms = sharedTerms(tokens(A.text), tokens(B.text));
    pivot = terms.length ? `محور الخلاف: ${terms.join(' · ')}` : (pivotA || pointsA[0] || '');
    if (bestPair < 0.08) pivotB = '';
  }
  if (!pivot) pivot = pointsA[0] ?? '';

  return {
    a: { member: A.member, stance: pointsA[0] ?? '', points: pointsA.slice(1), parts: scoredA.parts, score: scoredA.score, text: A.text },
    b: { member: B.member, stance: pointsB[0] ?? '', points: pointsB.slice(1), parts: scoredB.parts, score: scoredB.score, text: B.text },
    pivot, pivotA, pivotB, pivotTerms: sharedTerms(tokens(A.text), tokens(B.text)),
    winner, margin, converged: best.div < 0.45
  };
}

/* ---------------- نسبة التوافق (تقدير محلي من نص الردود) ---------------- */

export type Compat = { pct: number; shared: number; total: number; sim: number; members: number };

export function compat(answers: Answer[]): Compat {
  const usable = answers.filter((a) => plainText(a.text).trim().length > 0);
  if (usable.length < 2) return { pct: usable.length ? 100 : 0, shared: 0, total: 0, sim: 0, members: usable.length };
  const per = usable.map((a) => ({ member: a.member, items: sentences(a.text).map((s) => tokens(s)) }));
  let total = 0; let shared = 0;
  for (const p of per) {
    for (const it of p.items) {
      total++;
      if (per.some((q) => q.member !== p.member && q.items.some((o) => jaccard(it, o) >= 0.4))) shared++;
    }
  }
  let sum = 0; let n = 0;
  for (let i = 0; i < usable.length; i++) {
    for (let j = i + 1; j < usable.length; j++) { sum += jaccard(tokens(usable[i].text), tokens(usable[j].text)); n++; }
  }
  const sim = n ? sum / n : 0;
  const coverage = total ? shared / total : 0;
  const pct = Math.round(100 * (0.7 * coverage + 0.3 * clamp01(sim / 0.35)));
  return { pct: Math.max(0, Math.min(100, pct)), shared, total, sim, members: usable.length };
}

/* ---------------- نص الملخص لمسرح الصوت ---------------- */

export function summaryText(answers: Answer[], names: Record<string, string>, verdict?: string | null): string[] {
  const a = analyze(answers, verdict);
  const out: string[] = [];
  if (a.agreements.length) out.push('المتفق عليه: ' + a.agreements.slice(0, 3).map((p) => p.text).join(' — '));
  if (a.clashes.length) out.push('نقاط الخلاف: ' + a.clashes.slice(0, 2).map((c) => c.topic).join(' — '));
  if (a.warnings.length) out.push('تحذيرات: ' + a.warnings.slice(0, 2).map((w) => `${names[w.member] ?? w.member}: ${w.text}`).join(' — '));
  if (a.nextStep) out.push('الخطوة الجاهزة: ' + a.nextStep);
  return out.length ? out : ['لسه مفيش ردود كفاية لتلخيصها.'];
}
