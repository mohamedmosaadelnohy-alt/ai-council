/* بناء البرومبتات — منطق نقي بلا اعتماد على Supabase، مشترك بين الواجهة والفنكشن.
   أي تعديل هنا لازم يتطابق مع supabase/functions/push/prompts.ts (فيه اختبار بيقارن الاتنين). */
import type { Msg } from './types2';
import type { SessionRow } from './types';

const ANTI_SYCOPHANCY = `ميثاق منع المجاملة: رأي المستخدم أو ميله لعضو معين هو فرضية للاختبار، لا أمر بالموافقة. ممنوع التراجع عن رأيك إلا بدليل منطقي أقوى. اذكر بوضوح ما تعارضه ولماذا، ولا تجامل.`;

/* حدّ حجم رد الجولة الأولى: يقلّل التوكنز وزمن الرد واستهلاك الحصة المجانية */
const ROUND0_LENGTH_LINE = `حجم الرد: من 200 إلى 300 كلمة كحد أقصى. ابدأ بالقرار المباشر، ثم الأرقام أو الدليل الذي يسنده، ثم أكبر خطر على المشروع. بلا حشو ولا مقدمة.`;

/* الآراء السابقة تُختصر: مقتطف 500 حرف، والكتلة كلها تحت 4000 حرف */
const PRIOR_EXCERPT_FULL = 500;
const PRIOR_EXCERPT_TIGHT = 300;
const PRIOR_BUDGET = 4000;

export type PromptFlags = { incognito?: boolean; neutral?: boolean };
export type ChatLine = { at: string; name: string; text: string; mine?: boolean };
export type PromptOpts = { honesty?: 'balanced' | 'strict'; guidance?: string; flags?: PromptFlags; targets?: string[]; chatLog?: ChatLine[] };

function shortenAnswer(text: string, limit: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= limit) return flat;
  const head = flat.slice(0, limit);
  const space = head.lastIndexOf(' ');
  const cut = space > 0 ? head.slice(0, space) : head;
  return cut.replace(/[\s،,.;:]+$/, '') + '…';
}

function priorGroups(prior: Msg[]): Msg[][] {
  const order: string[] = [];
  const byRound = new Map<string, Msg[]>();
  for (const m of prior) {
    const key = m.round_id ?? '';
    if (!byRound.has(key)) { byRound.set(key, []); order.push(key); }
    byRound.get(key)!.push(m);
  }
  return order.map((k) => byRound.get(k)!);
}

function renderPrior(groups: Msg[][], limit: number): string {
  return groups.map((g) => g.map((m) => `• ${m.member_key}: ${shortenAnswer(m.content, limit)}`).join('\n')).join('\n');
}

export function buildPriorBlock(prior: Msg[]): string {
  let groups = priorGroups(prior);
  if (!groups.length) return '';
  // الحالة الشائعة: مقتطف 500 حرف لكل رد
  let text = renderPrior(groups, PRIOR_EXCERPT_FULL);
  if (text.length < PRIOR_BUDGET) return text;
  // فوق الميزانية: نقصّر كل المقتطفات إلى 300 حرف مع إبقاء كل الجولات
  text = renderPrior(groups, PRIOR_EXCERPT_TIGHT);
  // آخر حل فقط: نحذف أقدم جولة
  while (text.length >= PRIOR_BUDGET && groups.length > 1) {
    groups = groups.slice(1);
    text = renderPrior(groups, PRIOR_EXCERPT_TIGHT);
  }
  return text;
}

export function buildPrompt(session: SessionRow, kind: string, prior: Msg[] | null, opts: PromptOpts = {}): string {
  const strict = opts.honesty === 'strict';
  const base = `المهمة: ${session.task_text}`;
  const rules = strict
    ? `${ANTI_SYCOPHANCY}\nدرجة الصراحة: الحقيقة الصارمة بلا مجاملة. إن وجدت إجماعًا مبكرًا فكلّف نفسك دور محامي الشيطان واذكر أضعف نقطة في الموقف السائد.`
    : ANTI_SYCOPHANCY;
  const guidance = opts.guidance ? `\nتوجيه المستخدم لهذه الجولة: ${opts.guidance}` : '';
  const targets = opts.targets?.length ? `\nالتوجيه موجّه إلى: ${opts.targets.join('، ')} — ابدأ بردّ مباشر على ما طُلب منهم تحديدًا.` : '';
  if (kind === 'round0') {
    return `${base}\n\n${rules}${guidance}${targets}\n\nهذه جولة الرأي المستقل والعمياء: لا تعرف رأي المستخدم ولا ردود الأعضاء الآخرين. اكتب رأيك، وأرفق المصادر ودرجة الثقة (مؤكد / تقديري / يحتاج تحقق).\n${ROUND0_LENGTH_LINE}`;
  }
  /* وضع الشات: سجل المحادثة الأخير بأسماء أصحابه + أسلوب جروب طبيعي */
  if (opts.chatLog?.length) {
    const log = opts.chatLog.slice(-15).map((l) => `${l.mine ? 'محمد (صاحب الجلسة)' : l.name}: ${shortenAnswer(l.text, 400)}`).join('\n');
    return `${base}

${rules}

إنت عضو في جروب شات اسمه «المجلس» مع محمد وباقي الأعضاء. دي آخر الرسائل بالترتيب من الأقدم للأحدث:
${log}

${guidance ? `رسالة محمد الأخيرة: ${opts.guidance}\n` : ''}${targets}

اسلوب الرد (مهم):
- ردّ قصير طبيعي زي أي حد في جروب: من ٢ إلى ٥ جمل. بلا عناوين ولا أقسام.
- ممنوع تمامًا القوالب: ممنوع «القرار المباشر:» أو «درجة الثقة:» أو «الخلاصة:» أو ترقيم أكاديمي.
- اقرأ ردود الأعضاء اللي قبلك وابنِ عليها؛ لو بتختلف مع حد اذكر اسمه، ولو حد قال حاجة صح قول إنها صح.
- جاوب على اللي محمد سأله بالظبط، ولو السؤال ناقص اسأله سؤال واحد قصير.
- ممنوع تقتبس رسالة قديمة إلا لو بترد على رسالة بعينها وذكرتها بالاسم.
- ممنوع تكرر كلام عضو تاني؛ زوّد حاجة جديدة أو اعترض بسبب.

قيود صارمة على الشكل: أقصى ٥ جمل، وأقصى ٧٠ كلمة. ممنوع القوائم والنقط المرقّمة والعناوين («•»، «1.»، «الخلاصة:»، «القرار:»، «درجة الثقة:»). لو محتاج أرقام، حطها جوه الجملة نفسها.`;
  }
  const priorText = buildPriorBlock(prior ?? []);
  return `${base}\n\n${rules}${guidance}\n\nالآراء السابقة:\n${priorText}\n\nهذه جولة مناظرة. ردّ على الحجج بأرقام ومصادر، وحدد أين تتفق وأين تختلف.`;
}


export const FINAL_SECTIONS = [
  '1. القرار النهائي المعتمد (بناءً على توجيه الرئيس)',
  '2. نقاط الاتفاق وأصل الخلاف الذي تم حسمه',
  '3. خطة تنفيذية عملية للأيام القادمة (خطوات مرتبة تناسب أجهزتي ووقتي)',
  '4. مؤشر اختبار واضح بعد ٧ أيام أعرف بيه أكمّل ولا أغيّر المسار'
];

export function buildFinalPrompt(session: SessionRow, prior: Msg[], directive: string, opts: PromptOpts = {}): string {
  const strict = opts.honesty === 'strict';
  const rules = strict
    ? `${ANTI_SYCOPHANCY}\nدرجة الصراحة: الحقيقة الصارمة بلا مجاملة، حتى في القرار النهائي.`
    : ANTI_SYCOPHANCY;
  const priorText = buildPriorBlock(prior);
  const priorPart = priorText ? `الآراء السابقة:\n${priorText}\n\n` : '';
  return `المهمة: ${session.task_text}

${rules}

توجيه الرئيس / الشرط الحاسم:
${directive.trim()}

${priorPart}هذه جولة الحسم النهائي. اكتب قرارًا واحدًا قابلًا للتنفيذ الآن، يلتزم بتوجيه الرئيس أعلاه ولا يخالفه حتى لو خالف رأي الأغلبية.

اكتب أربعة أقسام قصيرة فقط، بهذا الترتيب وبنفس العناوين:
${FINAL_SECTIONS.join('\n')}

استخدم من ٣ إلى ٦ رموز تعبيرية فقط، رمزًا واحدًا في بداية كل عنوان. لا تتجاوز ٣٠٠ كلمة، ولا مقدمات ولا خاتمة.`;
}

