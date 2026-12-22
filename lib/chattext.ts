/* أدوات نص صغيرة لشات المجلس فقط: تنضيف Markdown والتشكيل مع الحفاظ على الفقرات.
   مفصولة عن أي واجهة تانية عشان الشات ما يعتمدش على تحليل الردود أو على lib/views. */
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
