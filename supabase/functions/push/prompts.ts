/* بناء البرومبتات — منطق نقي بلا اعتماد على Supabase، مشترك بين الواجهة والفنكشن.
   أي تعديل هنا لازم يتطابق مع supabase/functions/push/prompts.ts (فيه اختبار بيقارن الاتنين). */
/* نسخة الفنكشن: كل حاجة من سطر ANTI_SYCOPHANCY لآخر الملف نسخة حرفية من lib/prompt.ts.
   الفرق الوحيد المسموح: lib/prompt.ts بتستورد Msg وSessionRow وMEMBERS من lib/types2.ts
   وlib/types.ts، وهنا متعرّفة محليًا لأن الفنكشن مش بتستورد من مجلد التطبيق. */
export type Msg = { member_key: string; content: string; round_id?: string | null };
export type SessionRow = { task_text: string; member_keys: string[] };
export type Member = { key: string; name: string; ar: string };
const MEMBERS: Member[] = [
  { key: 'instinct', name: 'Instinct', ar: 'إنستنكت' },
  { key: 'gemini',   name: 'Gemini Pro', ar: 'جيميناي برو' },
  { key: 'chatgpt',  name: 'ChatGPT', ar: 'شات جي بي تي' },
  { key: 'claude',   name: 'Claude', ar: 'كلود' },
  { key: 'deepseek', name: 'DeepSeek', ar: 'ديب سيك' }
];

const ANTI_SYCOPHANCY = `ميثاق منع المجاملة: رأي المستخدم أو ميله لعضو معين هو فرضية للاختبار، لا أمر بالموافقة. ممنوع التراجع عن رأيك إلا بدليل منطقي أقوى. اذكر بوضوح ما تعارضه ولماذا، ولا تجامل.`;

/* قاعدة المصدر: ممنوع ادعاء قراءة لينك أو صورة أو ملف مش متأكد إنك فتحته.
   جت بعد واقعة جولة ادّعى فيها أعضاء إنهم قرأوا بوست إنستجرام وهو ما اتفتحش أصلًا. */
const SOURCE_HONESTY = `قاعدة المصدر (إلزامية): لو مش متأكد إنك فتحت اللينك أو الصورة أو الملف بنفسك، قول ده صريح من الأول ومتخمّنش. ممنوع تكتب محتوى أو أسماء أو أرقام أو تفاصيل كأنك قرأتها من مصدر ما شفتهوش. اللي جايبه من معرفتك العامة قول عليه صراحة «ده من معرفتي العامة، مش من اللينك»، ولو المرفق مش ظاهر قدامك قول «مش شايف المرفق». الاعتراف بالنقص أولى من معلومة مخترعة، ومحاولة تغطية الفجوة بتخمين أسوأ من قول «مش عارف».`;

/* v65: جلسة خاصة — مفيش سياق من جلسات تانية ومفيش حفظ */
const PRIVATE_NOTE = `وضع خاص محفوظ (إلزامي): دي جلسة خاصة جوه خزنة محمد الخاصة، محفوظة ومستمرة. تاريخ المحادثة كله فوق بالترتيب. الأعضاء يفتكروا تفاصيلها الكاملة جواها بس: ممنوع تنقل أي معلومة من جلسة عادية لهنا، وممنوع تطلع أي حرف من هنا لأي جلسة تانية أو لأي ذاكرة مشتركة. كمّل النقاش من حيث وقف، وابنِ على اللي الأعضاء قالوه قبل كده بأسمائهم.`;

/* v64: Instinct يفتح اللينك الأول ويحكي اللي فيه، والباقي ما يخمّنوش */
const LINK_FIRST = `قاعدة اللينكات (إلزامية): لو في رسالة محمد لينك، Instinct هو اللي يفتحه الأول ويقول اللي فيه (محتوى أو سكرين شوت) قبل أي حد تاني. باقي الأعضاء: متدّعوش إنكم فتحتوه — استنوا ملخص Instinct وابنوا عليه، ولو لسه ما فتحهوش قولوا «مستني ملخص Instinct». ولو الموقع مقفول بتسجيل دخول (زي إنستجرام أو فيسبوك)، Instinct يقول بصراحة «اللينك مقفول بتسجيل دخول» ويطلب سكرين شوت من محمد، ومحدش يخمّن محتواه.`;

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
export type ChatMedia = { kind: 'audio' | 'image' | 'video' | 'file' | string; name?: string; duration?: number; transcript?: string; url?: string };
export type ChatLine = { at: string; name: string; text: string; mine?: boolean; id?: string; member?: string;
  /** v64: الرسالة اللي فتحت الجولة دي — مرفقها هو المرفق الحالي */ current?: boolean;
  /** الرسالة اللي اترد عليها */ quoteName?: string; quoteText?: string;
  /** مين معمول له منشن في الرسالة */ targets?: string[];
  /** v60: مرفقات الرسالة — التفريغ الصوتي والملفات بتدخل سياق الأعضاء هنا */ media?: ChatMedia[] };
/** الرد على رسالة بعينها: العضو ده لوحده يرد، أو المجلس كله يبني على المقتبس */
export type ReplyRef = { id: string; name: string; member?: string; text: string; scope: 'member' | 'council';
  /** رسالة محمد اللي بعتها دلوقتي: هي مرجع الاقتباس المسموح لردود الأعضاء */ selfId?: string | null; selfText?: string };
export type PromptOpts = { honesty?: 'balanced' | 'strict'; guidance?: string; flags?: PromptFlags; targets?: string[]; chatLog?: ChatLine[]; replyTo?: ReplyRef;
  /** العضو اللي البرومبت ده بيتكتب له + زمايله في الجروب */ self?: { key: string; name: string }; peers?: { key: string; name: string }[];
  /** v63: ids مرفقات الرسالة في session_attachments — تتسجّل في jobs.attachment_id */
  attachmentIds?: string[];
  /** v63: فهرس خفيف بأحدث الجلسات التانية (عنوان + ملخص) — وعي عبر الجلسات */
  sessionIndex?: { title: string; summary: string }[];
  /** v63: جلسة سابقة محمد بيشاور عليها — رسايلها المختصرة */
  linkedSession?: { title: string; lines: { name: string; text: string }[] } | null;
  /** v63: id الجلسة المربوطة صراحةً من واجهة «ربط جلسة سابقة» */
  linkedId?: string | null;
  /** v65: جلسة خاصة — صفر سياق وصفر حفظ */
  privateSession?: boolean };

/** v63: بلوك الوعي عبر الجلسات — فهرس قصير، وتفاصيل الجلسة المربوطة لو موجودة */
function crossSessionBlock(opts: PromptOpts): string {
  if (opts.privateSession) return '';
  const idx = (opts.sessionIndex ?? []).filter((x) => x.title).slice(0, 6);
  const linked = opts.linkedSession;
  if (!idx.length && !linked) return '';
  const lines: string[] = ['', 'جلسات تانية على نفس الجهاز (للسياق بس — متخلطهمش بجلسة النهارده):'];
  idx.forEach((x) => lines.push(`- «${x.title}»${x.summary ? ` — ${x.summary}` : ''}`));
  if (linked) {
    lines.push('', `محمد بيشاور جلسة سابقة اسمها «${linked.title}». دي آخر رسايلها:`);
    linked.lines.slice(-14).forEach((l) => lines.push(`  ${l.name}: ${l.text}`));
  }
  lines.push('لو محمد سأل عن جلسة تانية، استخدم اللي فوق، وقول بصراحة لو التفاصيل مش متاحة.');
  return lines.join('\n');
}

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
  return groups.map((g) => g
    .filter((m) => !/^(skip|تخطي)$/i.test(String(m.content ?? '').replace(/↩\s*#[\w-]+/g, ' ').replace(/[\s.,،;:!«»"'()]+/g, '')))
    .map((m) => `• ${m.member_key}: ${shortenAnswer(m.content, limit)}`).join('\n'))
    .filter(Boolean).join('\n');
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

/* ---------- وضع الجروب: أسلوب الشات الطبيعي + وعي بالهوية والتوجيه ---------- */

const CHAT_STYLE = `قواعد الجروب (اقرأها كلها قبل ما ترد):
- إنت شخص واحد بس. متتكلمش باسم حد تاني ولا تفترض رأيه.
- الأسلوب جروب صحاب: ٢ إلى ٥ سطور قصيرة (إلا لو محمد طلب تفصيل)، بلا عناوين رسمية، بلا «القرار المباشر:» أو «الخلاصة:» أو «درجة الثقة:» أو «أولًا/ثانيًا»، وبلا قوائم مرقّمة طويلة.
- نادي الناس بأسمائهم، وكلّم محمد باسمه.
- ممنوع تكرر كلام عضو قبلك لسه قاله. لو مش هتضيف حاجة جديدة، اسكت.
- الصمت هو الأصل: لو مش إنت المقصود بالكلام ومفيش سبب حقيقي تتدخل بيه، اكتب SKIP لوحدها من غير أي كلام تاني.

إمتى ترد:
- لو محمد بيرد على رسالتك إنت، أو معمول لك منشن (@اسمك)، أو محمد وجّه السؤال ليك بالاسم → إنت اللي ترد.
- لو محمد بيرد على رسالة عضو تاني، أو بيكلم الجروب كله: اسكت (SKIP) إلا لو واحد من دول حصل:
  (أ) محمد ذكر اسمك في الرسالة،
  (ب) فيه معلومة غلط أو خطأ واضح في كلام محمد أو في الرسالة المقتبسة ومحتاج تصحيح فوري،
  (ج) حد نسبلك كلام ما قلتهوش أو حرّف رأيك اللي قلته.
- لو أي حد (محمد أو عضو تاني) ذكر اسمك، أو نسبلك كلام ما قلتهوش، أو قال عنك معلومة غلط → لازم تتدخل فورًا وتصحح بصراحة وبساطة، من غير لف ولا مجاملة.
- لو محمد كلّم الجروب كله وسأل عضو معيّن بالاسم جوه جمله: العضو ده يرد، ومحدش يتقمص دوره أو يفتي مكانه.

الاقتباس: لو بترد على رسالة معينة، ابدأ ردك بسطر أول فيه كود الرسالة بالشكل ده بالظبط: ↩#abc123 — وبعدها ردك على طول. كود واحد بس، ولو ردك عام على الجروب ما تكتبش كود خالص.
- اقتباس زميلك مسموح عادي: لو بتصحّح كلامه أو بتكمّل على نقطة قالها، اقتبس رسالته هي بكودها (زي ما Claude يقتبس Instinct).
- ممنوع تقتبس رسالتك إنت (اقتباس ذاتي) مهما كان السبب.
- ممنوع تورث الاقتباس اللي جوّه رسالة محمد: لو محمد رد على رسالة وفيها اقتباس، إنت بترد على محمد — اقتبس رسالة محمد نفسها، مش الرسالة اللي جوّه اقتباسه.`;

/** مدة الميديا بالثواني: 0:07 */
function mmss(sec?: number): string {
  const s = Math.max(0, Math.round(sec ?? 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** سطر المرفقات: التفريغ الصوتي بنصه الكامل (مش مقتصر) عشان الأعضاء يردّوا على الكلام نفسه */
function renderMedia(l: ChatLine): string {
  const items = l.media ?? [];
  if (!items.length) return '';
  const out: string[] = [];
  for (const m of items) {
    const link = m.url ? ` — الملف: ${m.url}` : '';
    if (m.kind === 'audio') {
      const dur = m.duration ? ` (${mmss(m.duration)})` : '';
      const txt = m.transcript ? `«${String(m.transcript).slice(0, 2000)}»` : '(التفريغ مش متاح — استمع للملف)';
      out.push(`  🎙️ ملاحظة صوتية من محمد${dur}، تفريغها: ${txt}${link}`);
    } else if (m.kind === 'image') {
      out.push(l.current
        ? `  📷 الصورة المرفقة في الرسالة الحالية${m.name ? ` (${m.name})` : ''}${link} — دي الصورة اللي المفروض تتكلم عنها.`
        : `  📷 [صورة سابقة]${m.name ? ` (${m.name})` : ''} — في سجل المحادثة، مش مرفقة معاك دلوقتي ومش هتشوفها؛ متوصفهاش ومتخمنش اللي فيها.`);
    } else if (m.kind === 'video') {
      out.push(l.current
        ? `  🎬 فيديو مرفق في الرسالة الحالية${m.duration ? ` (${mmss(m.duration)})` : ''}${link}`
        : `  🎬 [فيديو سابق] — في سجل المحادثة، مش مرفق معاك دلوقتي.`);
    } else {
      out.push(l.current
        ? `  📎 ملف مرفق في الرسالة الحالية: ${m.name ?? 'ملف'}${link}`
        : `  📎 [ملف سابق]: ${m.name ?? 'ملف'} — في سجل المحادثة، مش مرفق معاك دلوقتي.`);
    }
  }
  return '\n' + out.join('\n');
}

/** سطر واحد لكل رسالة في السجل: الكود + صاحبها + الاقتباس + المنشن + نصها + مرفقاتها */
function renderChatLog(lines: ChatLine[], limit = 400, anon = false): string {
  return lines.map((l) => {
    const code = l.id ? `[#${msgCode(l.id)}] ` : '';
    const who = l.mine ? (anon ? 'المستخدم' : 'محمد') : l.name;
    const q = l.quoteName ? ` (ردًا على ${l.quoteName}: «${shortenAnswer(l.quoteText ?? '', 120)}»)` : '';
    const tg = l.targets?.length ? ` (منشن لـ ${l.targets.join('، ')})` : '';
    const body = l.text?.trim() ? shortenAnswer(l.text, limit) : (l.media?.length ? '(بدون نص — المرفقات تحت)' : '');
    return `${code}${who}${q}${tg}: ${body}${renderMedia(l)}`;
  }).join('\n');
}

/** سطر الرد على رسالة: الـid وصاحب الرسالة صريحين في البايلود */
function replyBlock(r: ReplyRef): string {
  const who = r.scope === 'member' ? 'العضو صاحب الرسالة لوحده هو اللي يرد، والباقي ما يتدخلوش.' : 'كل الأعضاء يردّوا، وكل واحد يبني على المقتبس.';
  /* الاقتباس بيرجع لرسالة محمد اللي بعتها دلوقتي (selfId)، مش للرسالة اللي هو رد عليها:
     كده رد العضو ما يورثش الاقتباس اللي جوه رسالة محمد، وما يطلعش رد على نفسه. */
  const shown = r.selfText ? ` (رسالة محمد: «${shortenAnswer(r.selfText, 140)}»)` : '';
  const quote = r.selfId
    ? `الاقتباس: اقتبس رسالة محمد نفسها — ابدأ ردك بـ ↩#${msgCode(r.selfId)}${shown}.`
    : 'الاقتباس: ما تحطّش كود اقتباس خالص — ردك يبان تحت رسالة محمد على طول.';
  return `[reply_to_message_id: ${r.id}] [author: ${r.name}]
محمد بيرد على رسالة ${r.name} دي: «${shortenAnswer(r.text, 400)}»
${who}
${quote} ممنوع تقتبس رسالتك إنت، وممنوع تقتبس الرسالة اللي محمد رد عليها (اللي جوّه اقتباسه). اقتباس زميل تاني مسموح لو بتصحّحه.`;
}

/** مين إنت ومين اللي بيكلمك دلوقتي — بيتكتب لكل عضو على حدة */
function identityBlock(opts: PromptOpts): string {
  const self = opts.self;
  if (!self) return '';
  const nameOf = (k: string) => (opts.peers ?? []).find((p) => p.key === k)?.name ?? (self.key === k ? self.name : k);
  const peers = (opts.peers ?? []).filter((p) => p.key !== self.key).map((p) => p.name);
  /* v65-10: جلسة خاصة = وضع مجهول إجباري — صفر اسم وصفر بطاقة شخصية */
  const anon = !!opts.privateSession;
  const owner = anon ? 'المستخدم' : 'محمد';
  const out = [
    `إنت ${self.name} — عضو في جروب «المجلس» على تليجرام.`,
    `${owner} صاحب الجروب وهو اللي بيسأل ويناقش.`,
    peers.length ? `باقي الأعضاء صحابك في الجروب: ${peers.join('، ')}.` : '',
    self.key === 'instinct'
      ? 'ودورك في اللينكات: إنت أول واحد يفتح أي لينك أو مرفق في رسالة المستخدم، وتقول اللي فيه بصراحة قبل الباقي.'
      : 'ولو في لينك في الرسالة: Instinct اللي يفتحه الأول — استنى ملخصه ومتخمّنش محتواه.'
  ].filter(Boolean);
  const r = opts.replyTo;
  const t = opts.targets ?? [];
  if (r) {
    out.push(r.scope === 'council'
      ? `${owner} بيرد على رسالة ${r.name} والكلام للمجلس كله — كل الأعضاء يردّوا ويبنوا على المقتبس.`
      : r.member === self.key
        ? `${owner} بيرد على رسالتك إنت — إنت الأساسي في الرد.`
        : `${owner} بيرد على رسالة ${r.name} — إنت مش صاحب الرسالة دي. القاعدة: SKIP إلا لو فيه سبب من الأسباب اللي تحت.`);
  }
  if (t.length) {
    out.push(t.includes(self.key)
      ? `${owner} موجّه الكلام ليك إنت${t.length > 1 ? ' ومعاك ' + t.filter((k) => k !== self.key).map(nameOf).join('، ') : ' بس'}.`
      : `${owner} موجّه الكلام لـ ${t.map(nameOf).join('، ')} — إنت مش معني بالرسالة دي: SKIP إلا لو فيه سبب حقيقي.`);
  } else if (!r) {
    out.push(`${owner} بيكلم الجروب كله دلوقتي.`);
  }
  return out.join('\n');
}


/* خطاب الجمع: «أنتوا/أنتم/كلكم/يا جماعة/يا شباب/رأيكم/مالكم» — رسالة محمد تبقى للمجلس كله
   حتى لو ساحب رسالة عضو معين ورد عليها. التشكيل والتطويل وأشكال الألف والياء بتتطبّع قبل المقارنة. */
const PLURAL_ADDRESS = /(?:^|[^\u0621-\u064A])(انتوا|انتم|كلكم|يا\s*جماعة|يا\s*شباب|رايكم|مالكم)(?![\u0621-\u064A])/;
export function isPluralAddress(text?: string | null): boolean {
  const t = String(text ?? '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي');
  return PLURAL_ADDRESS.test(t);
}

/** مين المفروض ياخد دور في الجولة دي — دالة نقية عشان تتختبر لوحدها.
    الأساس: صاحب الرسالة المقتبسة (أو الممنشن)، وأي عضو اتذكر بالاسم جوه رسالة محمد أو
    جوه الرسالة المقتبسة بياخد دور تعقيب واحد (يصحح لو حاجة نسبتله). غير كده الجروب كله. */
export function routeAudience(memberKeys: string[], opts: { guidance?: string; targets?: string[]; replyTo?: ReplyRef | null }): string[] {
  const text = `${opts.guidance ?? ''} ${opts.replyTo?.text ?? ''}`;
  /* المقارنة بتتجاهل المسافات عشان «ديب سيك» و«ديبسيك» يتحسبوا نفس الاسم */
  const flat = text.replace(/\s+/g, '');
  const named = memberKeys.filter((k) => {
    if (k === opts.replyTo?.member) return false;
    const m = MEMBERS.find((x) => x.key === k);
    if (!m) return false;
    return text.includes(m.name) || (!!m.ar && (text.includes(m.ar) || flat.includes(m.ar.replace(/\s+/g, ''))));
  });
  const reply = opts.replyTo;
  /* صاحب الاقتباس لوحده يرد فقط لو الكبسولة على «العضو ده» ومفيش خطاب جمع في رسالة محمد.
     «+ المجلس» أو خطاب جمع واضح = المجلس كله يبني على المقتبس. */
  const memberOnly = !!reply?.member && reply.scope !== 'council' && !isPluralAddress(opts.guidance);
  let out: string[];
  if (memberOnly && reply?.member) out = [reply.member, ...named];
  else if (opts.targets?.length) out = [...opts.targets];
  else if (reply) out = [...memberKeys];
  else if (named.length) out = named;
  else out = [...memberKeys];
  out = [...new Set(out.filter((k) => memberKeys.includes(k)))];
  return out.length ? out : [...memberKeys];
}

function buildPromptInner(session: SessionRow, kind: string, prior: Msg[] | null, opts: PromptOpts = {}): string {
  const strict = opts.honesty === 'strict';
  /* v64: مرفق الرسالة الحالية — معرّفه الحقيقي هو اللي في jobs.attachment_id */
  const attachBlock = opts.attachmentIds?.length
    ? `\nمرفق الرسالة الحالية: ${opts.attachmentIds.length} ملف مربوط بالجولة دي. ده الملف الوحيد المسموح تتكلم عنه كإنك شفته؛ لو مش ظاهر عندك قول «مش شايف المرفق».`
    : '';
  const rules = (strict
    ? `${ANTI_SYCOPHANCY}\nدرجة الصراحة: الحقيقة الصارمة بلا مجاملة. إن وجدت إجماعًا مبكرًا فكلّف نفسك دور محامي الشيطان واذكر أضعف نقطة في الموقف السائد.\n${SOURCE_HONESTY}`
    : `${ANTI_SYCOPHANCY}\n${SOURCE_HONESTY}`)
    + `\n${LINK_FIRST}${attachBlock}` + (opts.privateSession ? `\n${PRIVATE_NOTE}` : '');
  const guidance = opts.guidance ? `\nرسالة محمد الأخيرة: ${opts.guidance}` : '';
  const targets = opts.targets?.length ? `\nمحمد موجّه الكلام لـ: ${opts.targets.join('، ')} — ابدأ بردّ مباشر على اللي طلبه منهم تحديدًا.` : '';
  const reply = opts.replyTo ? `\n${replyBlock(opts.replyTo)}` : '';

  if (kind === 'round0') {
    /* أول ردود على سؤال محمد: الجروب لسه مفتوح، كل واحد يرد على السؤال نفسه */
    const qCode = msgCode(session.task_text);
    return `${identityBlock(opts)}

سؤال محمد اللي فتح الجلسة:
[#${qCode}] محمد: ${session.task_text}

${rules}
${guidance}${targets}${reply}${crossSessionBlock(opts)}

${CHAT_STYLE}

دي أول ردود في الجروب، فمحدش شاف رد التاني لسه: رد على سؤال محمد من زاويتك إنت. ابدأ ردك بـ ↩#${qCode} لأنك بترد على سؤال محمد.`;
  }

  /* وضع الشات: سجل المحادثة الأخير بأسماء أصحابه وأكواد رسايلهم */
  if (opts.chatLog?.length) {
    const log = renderChatLog(opts.chatLog.slice(opts.privateSession ? -400 : -18), 400, !!opts.privateSession);
    return `${identityBlock(opts)}

موضوع الجلسة: ${session.task_text}

${rules}

دي آخر رسائل الجروب بالترتيب من الأقدم للأحدث، وقبل كل رسالة كودها:
${log}
${guidance}${targets}${reply}${crossSessionBlock(opts)}

${CHAT_STYLE}`;
  }

  const priorText = buildPriorBlock(prior ?? []);
  return `${identityBlock(opts)}

موضوع الجلسة: ${session.task_text}

${rules}${guidance}${targets}${reply}${crossSessionBlock(opts)}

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

function buildFinalPromptInner(session: SessionRow, prior: Msg[], directive: string, opts: PromptOpts = {}): string {
  const strict = opts.honesty === 'strict';
  const rules = (strict
    ? `${ANTI_SYCOPHANCY}\nدرجة الصراحة: الحقيقة الصارمة بلا مجاملة، حتى في القرار النهائي.\n${SOURCE_HONESTY}`
    : `${ANTI_SYCOPHANCY}\n${SOURCE_HONESTY}`)
    + `\n${LINK_FIRST}` + (opts.privateSession ? `\n${PRIVATE_NOTE}` : '');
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

/* v65-10: الجلسة الخاصة = وضع مجهول إجباري. صفر اسم وصفر بطاقة شخصية في أي نص مبعوت للنموذج. */
const anonText = (s: string) => s.replace(/محمد مسعد/g, 'المستخدم').replace(/محمد/g, 'المستخدم');
export function buildPrompt(session: SessionRow, kind: any, prior: Msg[] | null, opts: PromptOpts = {}): string {
  const out = buildPromptInner(session, kind, prior, opts);
  return opts.privateSession ? anonText(out) : out;
}
export function buildFinalPrompt(session: SessionRow, prior: Msg[], directive: string, opts: PromptOpts = {}): string {
  const out = buildFinalPromptInner(session, prior, directive, opts);
  return opts.privateSession ? anonText(out) : out;
}
