/* بناء البرومبتات — منطق نقي بلا اعتماد على Supabase، مشترك بين الواجهة والفنكشن.
   أي تعديل هنا لازم يتطابق مع supabase/functions/push/prompts.ts (فيه اختبار بيقارن الاتنين). */
import type { Msg } from './types2';
import type { SessionRow } from './types';

const ANTI_SYCOPHANCY = `ميثاق منع المجاملة: رأي المستخدم أو ميله لعضو معين هو فرضية للاختبار، لا أمر بالموافقة. ممنوع التراجع عن رأيك إلا بدليل منطقي أقوى. اذكر بوضوح ما تعارضه ولماذا، ولا تجامل.`;

/* كود قصير للرسالة: ٦ حروف من أول المعرّف — يتكتب في البرومبت ويتقرأ في الواجهة */
export function msgCode(id: string): string {
  /* كود ثابت من ٦ حروف لأي معرّف — يشتغل مع العربي ومع الـuuid بنفس الشكل */
  const s = String(id ?? '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36).padStart(6, '0').slice(0, 6);
}

/* الآراء السابقة تُختصر: مقتطف 500 حرف، والكتلة كلها تحت 4000 حرف */
const PRIOR_EXCERPT_FULL = 500;
const PRIOR_EXCERPT_TIGHT = 300;
const PRIOR_BUDGET = 4000;

export type PromptFlags = { incognito?: boolean; neutral?: boolean };
export type ChatLine = { at: string; name: string; text: string; mine?: boolean; id?: string; member?: string };
/** الرد على رسالة بعينها: العضو ده لوحده يرد، أو المجلس كله يبني على المقتبس */
export type ReplyRef = { id: string; name: string; member?: string; text: string; scope: 'member' | 'council' };
export type PromptOpts = { honesty?: 'balanced' | 'strict'; guidance?: string; flags?: PromptFlags; targets?: string[]; chatLog?: ChatLine[]; replyTo?: ReplyRef };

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

/* ---------- وضع الجروب: أسلوب الشات الطبيعي بدون أي قوالب ---------- */

const CHAT_STYLE = `إنت عضو في جروب تليجرام اسمه «المجلس» مع محمد وباقي الأعضاء. الجو جروب صحاب شغالين على حاجة مع بعض: كلام عادي، مش تقرير ومش منصة.

قواعد الرد:
- ردّ قصير طبيعي زي أي حد في جروب: من ٢ إلى ٥ جمل، وبحد أقصى ٧٠ كلمة.
- ممنوع تمامًا القوالب: ممنوع «القرار المباشر:» أو «درجة الثقة:» أو «الخلاصة:» أو «أولًا/ثانيًا» أو أي عناوين أو قوائم مرقّمة أو نقاط.
- اقرأ اللي قبلك: لو حد قال حاجة صح قول «عندك حق» وكمّل عليها، ولو حد غلط قول «كلامك غلط» واشرح ليه في سطر. سمّي العضو باسمه.
- لو طلب محمد واضح، ابدأ التنفيذ العملي في نفس الرد: أول خطوة فعلية إنت هتعملها، بدل ما تسأل إذن أو تقول «ممكن نعمل».
- لو محتاج توضيح، اسأل سؤال واحد قصير بس.
- لو بترد على رسالة معينة، ابدأ ردك بسطر أول فيه كود الرسالة بالشكل ده بالظبط: ↩#abc123 — وبعدها ردك على طول. كود واحد بس، ولو ردك عام على الجروب ما تكتبش كود خالص.`;

/** سطر واحد لكل رسالة في السجل: الكود + صاحبها + نصها */
function renderChatLog(lines: ChatLine[], limit = 400): string {
  return lines.map((l) => {
    const code = l.id ? `[#${msgCode(l.id)}] ` : '';
    return `${code}${l.mine ? 'محمد' : l.name}: ${shortenAnswer(l.text, limit)}`;
  }).join('\n');
}

/** سطر الرد على رسالة: الـid وصاحب الرسالة صريحين في البايلود */
function replyBlock(r: ReplyRef): string {
  const who = r.scope === 'member' ? 'العضو صاحب الرسالة لوحده هو اللي يرد، والباقي ما يتدخلوش.' : 'كل الأعضاء يردّوا، وكل واحد يبني على المقتبس.';
  return `[reply_to_message_id: ${r.id}] [author: ${r.name}]
محمد بيرد على رسالة ${r.name} دي: «${shortenAnswer(r.text, 400)}»
${who} ابدأ ردك بـ ↩#${msgCode(r.id)} عشان يبان إنك بترد على ${r.name}.`;
}

export function buildPrompt(session: SessionRow, kind: string, prior: Msg[] | null, opts: PromptOpts = {}): string {
  const strict = opts.honesty === 'strict';
  const rules = strict
    ? `${ANTI_SYCOPHANCY}\nدرجة الصراحة: الحقيقة الصارمة بلا مجاملة. إن وجدت إجماعًا مبكرًا فكلّف نفسك دور محامي الشيطان واذكر أضعف نقطة في الموقف السائد.`
    : ANTI_SYCOPHANCY;
  const guidance = opts.guidance ? `\nرسالة محمد الأخيرة: ${opts.guidance}` : '';
  const targets = opts.targets?.length ? `\nمحمد موجّه الكلام لـ: ${opts.targets.join('، ')} — ابدأ بردّ مباشر على اللي طلبه منهم تحديدًا.` : '';
  const reply = opts.replyTo ? `\n${replyBlock(opts.replyTo)}` : '';

  if (kind === 'round0') {
    /* أول ردود على سؤال محمد: الجروب لسه مفتوح، كل واحد يرد على السؤال نفسه */
    const qCode = msgCode(session.task_text);
    return `إنت عضو في جروب تليجرام اسمه «المجلس» مع محمد وباقي الأعضاء.
سؤال محمد اللي فتح الجلسة:
[#${qCode}] محمد: ${session.task_text}

${rules}
${guidance}${targets}${reply}

${CHAT_STYLE}
دي أول ردود في الجروب، فمحدش شاف رد التاني لسه: رد على سؤال محمد من زاويتك إنت. ابدأ ردك بـ ↩#${qCode} لأنك بترد على سؤال محمد.`;
  }

  /* وضع الشات: سجل المحادثة الأخير بأسماء أصحابه وأكواد رسايلهم */
  if (opts.chatLog?.length) {
    const log = renderChatLog(opts.chatLog.slice(-18));
    return `إنت عضو في جروب تليجرام اسمه «المجلس» مع محمد وباقي الأعضاء. موضوع الجلسة: ${session.task_text}

${rules}

دي آخر رسائل الجروب بالترتيب من الأقدم للأحدث، وقبل كل رسالة كودها:
${log}
${guidance}${targets}${reply}

${CHAT_STYLE}`;
  }

  const priorText = buildPriorBlock(prior ?? []);
  return `إنت عضو في جروب تليجرام اسمه «المجلس» مع محمد وباقي الأعضاء. موضوع الجلسة: ${session.task_text}

${rules}${guidance}${targets}${reply}

اللي الأعضاء قالوه قبل كده:
${priorText}

${CHAT_STYLE}`;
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
