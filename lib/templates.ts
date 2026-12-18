export type Template = {
  key: string;
  name: string;
  desc: string;
  rounds: number;
  members: string[];
  task: string;
};

/** القوالب التشغيلية السبعة. تُعدّل نصوصها هنا فقط، ولا تحتاج أي تغيير في الكود.
 *  عندما ترسل القوالب الرسمية، استبدل هذا المصفوفة حرفيًا. */
export const TEMPLATES: Template[] = [
  { key: 'decision', name: 'قرار تنفيذي', desc: 'قرار بميزانية أو أولوية، مع خيارات ومخاطر.', rounds: 2,
    members: ['instinct','gemini','chatgpt','claude','deepseek'],
    task: 'القرار المطلوب: ...\nالخيارات: ١) ... ٢) ... ٣) ...\nالميزانية/الوقت: ...\nالقيود: ...' },
  { key: 'research', name: 'بحث وتحقّق', desc: 'سؤال يحتاج مصادر وأرقامًا وتحققًا.', rounds: 2,
    members: ['instinct','gemini','chatgpt','deepseek'],
    task: 'السؤال البحثي: ...\nما نعرفه الآن: ...\nالمصادر المتوقعة: ...' },
  { key: 'content', name: 'محتوى وفيديو', desc: 'عنوان أو سكربت أو خطة نشر.', rounds: 2,
    members: ['instinct','gemini','chatgpt','claude'],
    task: 'المحتوى المطلوب: ...\nالجمهور: ...\nالمنصة والمدة: ...\nالنبرة: ...' },
  { key: 'technical', name: 'قرار تقني', desc: 'اختيار تقنية أو مقارنة حلول.', rounds: 3,
    members: ['instinct','gemini','chatgpt','deepseek'],
    task: 'المشكلة التقنية: ...\nالخيارات: ...\nالقيود (ميزانية/خبرة/وقت): ...' },
  { key: 'review', name: 'مراجعة عمل', desc: 'مراجعة نص أو خطة أو تصميم قبل النشر.', rounds: 2,
    members: ['instinct','chatgpt','claude','gemini'],
    task: 'العمل المطلوب مراجعته: ...\nالمعايير: ...\nالجمهور: ...' },
  { key: 'crisis', name: 'أزمة وقرار سريع', desc: 'موقف يحتاج قرارًا سريعًا بمخاطر عالية.', rounds: 1,
    members: ['instinct','gemini','chatgpt','claude','deepseek'],
    task: 'الموقف: ...\nما حدث حتى الآن: ...\nالوقت المتاح: ...\nأسوأ سيناريو: ...' },
  { key: 'learning', name: 'تعلّم ومسار', desc: 'خطة تعلّم أو مقارنة مسارات.', rounds: 2,
    members: ['instinct','gemini','chatgpt','claude'],
    task: 'الهدف التعليمي: ...\nالوقت المتاح أسبوعيًا: ...\nالمستوى الحالي: ...' }
];
