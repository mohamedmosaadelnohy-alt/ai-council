/* سطرين خلاصة سريعة لنتيجة الجولة — تُبنى من الداتابيز وقت بناء الإشعار، بلا أي تخمين.
   الحالة نفسها تيجي من session_overview (members / answered / decided / needs_human). */

const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
export const ar = (n: number): string => String(n).split('').map((d) => AR[Number(d)] ?? d).join('');

const NAMES: Record<string, string> = {
  instinct: 'Instinct', gemini: 'Gemini Pro', chatgpt: 'ChatGPT', claude: 'Claude', deepseek: 'DeepSeek'
};

/** أول جملة كاملة (أو حدّ كلمة) من نص طويل */
export function firstSentence(text: string, limit = 90): string {
  const flat = (text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*_>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!flat) return '';
  const m = flat.match(/^(.{1,400}?[.!؟?])(\s|$)/);
  const base = (m ? m[1] : flat).trim();
  if (base.length <= limit) return base;
  const head = base.slice(0, limit);
  const sp = head.lastIndexOf(' ');
  return (sp > limit * 0.5 ? head.slice(0, sp) : head).replace(/[\s،,.;:]+$/, '') + '…';
}

export type SummaryState = 'waiting' | 'blocked' | 'done' | 'running' | 'draft';

export type SummaryInput = {
  state: SummaryState;
  members: number;
  answered: number;
  roundIdx: number;
  verdict?: string | null;
  lastAnswer?: { member_key: string; content: string } | null;
};

/** خلاصة من سطر لسطرين: عدّاد الجولة + آخر مداخلة أو القرار */
export function buildSummary(i: SummaryInput): string {
  const members = Math.max(0, i.members);
  const answered = Math.max(0, i.answered);
  const round = `الجولة ${ar(Math.max(0, i.roundIdx))}`;

  if (i.state === 'done') {
    const v = i.verdict ? firstSentence(i.verdict, 100) : '';
    return v ? `القرار النهائي جاهز\n«${v}»` : 'القرار النهائي جاهز — افتح الخلاصة';
  }
  if (i.state === 'blocked') {
    return `${round}: فيه عضو محتاج تدخّلك عشان يكمّل`;
  }
  if (i.state === 'draft') {
    return 'الجلسة لسه مسودة — محتاجة تبدأ';
  }
  if (members > 0 && answered >= members) {
    const last = i.lastAnswer ? firstSentence(i.lastAnswer.content, 80) : '';
    const who = i.lastAnswer ? (NAMES[i.lastAnswer.member_key] ?? i.lastAnswer.member_key) : '';
    const head = `${round}: ${ar(answered)} من ${ar(members)} ردّوا`;
    return last ? `${head}\nآخر مداخلة (${who}): «${last}»` : head;
  }
  const missing = Math.max(0, members - answered);
  return `${round}: ${ar(answered)} من ${ar(members)} ردّوا — فاضل ${ar(missing)}`;
}
