/* نصوص الإشعارات — تُختار عشوائيًا، وبدون أي عنوان جلسة (ما يبانش محتوى على شاشة القفل). */

export const ROUND_TEXTS = [
  'يا مدير، الرجالة خلّصوا الجولة وواقفين على قرارك',
  'يا أبو حميد، الطاولة ولعت ومحتاجين كلمتك عشان نكمّل',
  'يا ريّس، الكورة في ملعبك دلوقتي — أدّيهم التوجيه الجاي',
  'يا أبو مسعد، الرجالة شدّوا مع بعض ومحتاجين حسمك!',
  'يا كبير، الخمسة رموا ورقهم على الطاولة ومستنيينك',
  'يا باشا، فاضل لمستك عشان الجولة الجديدة تنطلق'
];

export const DONE_TEXTS = [
  'يا كبير، الرجالة خلّصوا وطالعينلك بالخلاصة النهائية',
  'يا أبو حميد، المجلس قفّل الجلسة والقرار جاهز على الطاولة',
  'يا مدير، الطبخة استوت! خش شوف النتيجة النهائية',
  'يا ريّس، المهمة تمت والرجالة رسيوا على برّ',
  'يا أبو مسعد، الحسم جاهز — تعالى استلم الشغل',
  'يا باشا، الطاولة خلّصت شغلها وكله تمام التمام'
];

/** بادئة نص الإشعار: فقاعة تفكير قبل الجملة الودودة */
export const BODY_PREFIX = '💭 ';

export type PushKind = 'round' | 'done';

/** نص عشوائي من القائمة المناسبة للحالة */
export function pickText(kind: PushKind, rand: () => number = Math.random): string {
  const list = kind === 'done' ? DONE_TEXTS : ROUND_TEXTS;
  const i = Math.floor(rand() * list.length) % list.length;
  return BODY_PREFIX + list[i];
}

/** مفاتيح الأعضاء — نفس مفاتيح lib/types.ts */
export const MEMBER_KEYS = ['instinct', 'gemini', 'chatgpt', 'claude', 'deepseek'];

/* أسماء العرض — نفس أسماء الواجهة (lib/types.ts) */
export const MEMBER_NAMES: Record<string, string> = {
  instinct: 'Instinct', gemini: 'Gemini Pro', chatgpt: 'ChatGPT', claude: 'Claude', deepseek: 'DeepSeek'
};
export const memberName = (k: string) => MEMBER_NAMES[k] ?? k;

/** عضو عشوائي (لما مفيش آخر عضو ردّ معروف) */
export function pickMember(rand: () => number = Math.random): string {
  const i = Math.floor(rand() * MEMBER_KEYS.length) % MEMBER_KEYS.length;
  return MEMBER_KEYS[i];
}
