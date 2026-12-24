'use client';
/* استقبال المشاركة من أندرويد (Web Share Target) — موجّه ذكي:
   ١) يفصل كلام محمد عن الرابط.
   ٢) كلامه يمشي زي ما هو (بلا قالب)، والرابط يتحط في سطر لوحده في الآخر لو مش موجود في كلامه.
   ٣) رابط لوحده → قالب حسب النوع: فيديو قصير / فيديو طويل / مقال.
   ٤) لو آخر جلسة مفتوحة على الجهاز عمرها أقل من ٣٠ دقيقة → الرابط يروح لنفس الجلسة بقالب الربط.
   ٥) النص يتحفظ لحد ما الدخول يتم، والـquery يتنضّف بعد الاستقبال. */

export type ShareKind = 'short' | 'long' | 'article';
export type ShareInput = { title?: string | null; text?: string | null; url?: string | null };

/* ---------- القوالب (نصوص ثابتة، تُعدّل هنا فقط) ---------- */
export const SHORT_VIDEO_PROMPT = `فكّكوا الفيديو ده بعين صانع محتوى ومونتير محترف:
- الهوك (أول ٣ ثواني): إيه اللي بيشد المشاهد بصرياً وصوتياً ونصياً، وهل نجح فعلاً ولا فيه فجوة؟
- التوقيت والإيقاع: توزيع المشاهد بالثانية، سرعة القطع، الانتقالات، واستخدام الصوت والموسيقى.
- السكريبت والعرض: قوة الفكرة، حركة النص على الشاشة (Typography)، ونقطة الذروة أو الـ Twist في النهاية.
- الحكم والتطبيق: ليه الفيديو ده ينجح أو يقع في الاحتفاظ بالمشاهد (Retention)؟ واقترحوا زاوية أو فكرة أقوى لتنفيذ نسخة أحسن منه عملياً.`;

export const LONG_VIDEO_PROMPT = `حلّلوا الفيديو ده واستخرجوا منه أكبر قيمة عملية ومحتوائية:
- الخلاصة المركّزة: الفكرة المحورية وأهم النقاط الفعلية بدون حشو.
- النقد السريع: إيه الأقوى في الطرح، وإيه المبالغات أو النقاط الناقصة؟
- خريطة المقاطع القصيرة (Reels/Shorts): استخرجوا أقوى ٣ إلى ٥ لحظات تصلح للقص (٣٠–٦٠ ثانية) مع توقيت البداية والنهاية بالظبط لكل مقطع، وسبب اختياره، وهوك افتتاحي جاهز لأول ٣ ثواني.
- الخطوة العملية: إيه القرار أو الفكرة اللي نقدر ننفذها فوراً من الفيديو ده؟`;

export const ARTICLE_PROMPT = `اقرأوا الصفحة بعقل ناقد وعملي وادوني:
- الزبدة: الفكرة الأساسية وأهم الأرقام أو الحقائق الجديدة في نقاط محددة.
- الفحص النقدي: فين القوة، وفين الثغرات أو الكلام العام أو المبالغات؟
- الاستفادة العملية: إيه الخطوات القابلة للتنفيذ فوراً، وهل فيه زاوية أو معلومة لافتة تصلح كفكرة محتوى أو هوك سريع؟`;

export const RELATED_LINK_PROMPT = `مرفق رابط جديد مرتبط مباشرة بموضوع جلستنا الحالية. اربطوا محتواه بما ناقشناه سابقاً، ووضّحوا هل بيدعم توصيتنا ولا بيعدّلها ولا بيكشف زاوية جديدة لازم نحسبها.`;

export const TEMPLATE_BY_KIND: Record<ShareKind, string> = {
  short: SHORT_VIDEO_PROMPT,
  long: LONG_VIDEO_PROMPT,
  article: ARTICLE_PROMPT
};

/* ---------- أدوات نصية ---------- */
const URL_RE = /https?:\/\/[^\s<>"'«»،؛]+/gi;
const norm = (s?: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
const isUrl = (s: string) => /^https?:\/\//i.test(s);

/** يشيل ترقيم ملتصق بالرابط في آخر النص العربي */
function cleanUrl(raw: string): string {
  const s = norm(raw).replace(/[.,;:!?،؛)»"'\]}]+$/g, '');
  return s;
}

/** يقبل «www.example.com/x» ويحوّله لرابط كامل */
function asUrl(raw: string): string {
  const s = norm(raw);
  if (!s) return '';
  if (isUrl(s)) return cleanUrl(s);
  if (/^[\w-]+(\.[\w-]+)+\//.test(s)) return cleanUrl('https://' + s);
  return '';
}

/** يفصل المشاركة إلى: كلام المستخدم (بلا روابط) + الرابط */
export function splitShare(input: ShareInput): { userText: string; link: string } {
  const text = norm(input.text);
  const found = (text.match(URL_RE) ?? []).map(cleanUrl);
  const link = asUrl(input.url ?? '') || found[0] || asUrl(input.title ?? '');
  const userText = norm(text.replace(URL_RE, ' '));
  return { userText, link };
}

/* ---------- تصنيف الرابط ---------- */
export function classifyLink(raw: string): ShareKind {
  let u: URL | null = null;
  try { u = new URL(asUrl(raw) || raw); } catch { return 'article'; }
  if (!u) return 'article';
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const path = u.pathname.toLowerCase();
  const onDomain = (d: string) => host === d || host.endsWith('.' + d);

  if (onDomain('youtube.com')) {
    if (/^\/shorts(\/|$)/.test(path)) return 'short';
    if (/^\/(watch|embed|live)(\/|$)/.test(path)) return 'long';
    return 'article';
  }
  if (host === 'youtu.be') return 'long';

  if (onDomain('tiktok.com')) return 'short';

  if (onDomain('instagram.com')) {
    if (/^\/(reel|reels|p)(\/|$)/.test(path)) return 'short';
    return 'article';
  }

  if (onDomain('facebook.com')) {
    if (/^\/(reel|watch|share\/r)(\/|$)/.test(path)) return 'short';
    return 'article';
  }
  if (host === 'fb.watch') return 'short';

  return 'article';
}

/* ---------- قرار التوجيه ---------- */
export type LastSession = { id: string; at: number; demo?: boolean };

export type ShareRoute = {
  mode: 'user' | 'template';
  kind: ShareKind | null;
  link: string;
  /** النص للجلسة الجديدة: كلام المستخدم زي ما هو، أو القالب حسب نوع الرابط */
  prompt: string;
  /** النص للجلسة الجارية: كلامه زي ما هو، أو قالب ربط الرابط بالجلسة */
  sessionPrompt: string;
};

export const KIND_LABEL: Record<ShareKind, string> = {
  short: 'فيديو قصير',
  long: 'فيديو طويل',
  article: 'مقال أو صفحة'
};

/** القرار كله في دالة واحدة: كلام المستخدم يمشي زي ما هو، والرابط لوحده ياخد قالب حسب نوعه */
export function routeShare(input: ShareInput): ShareRoute | null {
  const { userText, link } = splitShare(input);

  // ١) كلام محمد: يمشي حرفيًا، بلا أي قالب
  if (userText) {
    const prompt = link && !userText.includes(link) ? `${userText}\n${link}` : userText;
    return { mode: 'user', kind: link ? classifyLink(link) : null, link, prompt, sessionPrompt: prompt };
  }

  if (!link) return null;
  const kind = classifyLink(link);

  // ٢) رابط لوحده: قالب الجلسة الجديدة حسب النوع + قالب الربط للجلسة الجارية
  return {
    mode: 'template',
    kind,
    link,
    prompt: `${TEMPLATE_BY_KIND[kind]}\n${link}`,
    sessionPrompt: `${RELATED_LINK_PROMPT}\n${link}`
  };
}

/* ---------- الاقتراح السريع + التوجيه المخصص ---------- */
export type KindChoice = 'auto' | 'short' | 'long' | 'article' | 'none';

export const CHOICES: { key: KindChoice; label: string }[] = [
  { key: 'auto', label: 'تلقائي ذكي' },
  { key: 'short', label: 'فيديو قصير' },
  { key: 'long', label: 'فيديو طويل' },
  { key: 'article', label: 'مقال' },
  { key: 'none', label: 'بدون قالب' }
];

/** القالب الفعلي: «تلقائي» بيختار حسب نوع الرابط، والباقي صريح */
export function resolveKind(choice: KindChoice, link: string): ShareKind | null {
  if (choice === 'none') return null;
  if (choice === 'auto') return link ? classifyLink(link) : null;
  return choice;
}

/**
 * يبني النص النهائي:
 * - بدون كلام مخصص: القالب المختار + الرابط (أو الرابط بس لو «بدون قالب»).
 * - بكلام مخصص: كلامه فوق، والقالب تحته، والرابط في الآخر.
 * - للجلسة الجارية: «تلقائي» معناها قالب الربط بالجلسة.
 */
export function composePrompt(
  route: ShareRoute,
  opts: { choice?: KindChoice; custom?: string; target?: 'new' | 'session' } = {}
): string {
  const choice = opts.choice ?? 'auto';
  const target = opts.target ?? 'new';
  const custom = (opts.custom ?? '').replace(/\s+$/g, '').replace(/^\s+/g, '');
  const link = route.link;
  const kind = resolveKind(choice, link);

  // في الجلسة الجارية: «تلقائي» معناها قالب الربط بالجلسة، والاختيار الصريح بقالبه
  const sessionKind = choice === 'auto' ? null : kind;

  let base: string;
  if (target === 'session') base = sessionKind ? `${TEMPLATE_BY_KIND[sessionKind]}\n${link}` : `${RELATED_LINK_PROMPT}\n${link}`;
  else if (kind) base = `${TEMPLATE_BY_KIND[kind]}\n${link}`;
  else base = link;

  if (!custom) return base;
  // كلامه فوق القالب
  return `${custom}\n${base}`;
}

/* ---------- قراءة الـquery ---------- */
export function shareParamsFromSearch(search: string): ShareInput | null {
  const q = new URLSearchParams(search);
  const title = q.get('title');
  const text = q.get('text');
  const url = q.get('url');
  if (!title && !text && !url) return null;
  return { title, text, url };
}

/** النص المدموج (للتوافق مع أي استدعاء قديم) */
export function mergeShare(title?: string | null, text?: string | null, url?: string | null): string {
  const r = routeShare({ title, text, url });
  return r?.prompt ?? '';
}

/** ينضّف بارامترات المشاركة من العنوان، ويسيب أي بارامتر تاني (زي demo=1 أو id) */
export function cleanShareParams(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  let touched = false;
  ['title', 'text', 'url', 'share'].forEach((k) => { if (url.searchParams.has(k)) { url.searchParams.delete(k); touched = true; } });
  if (!touched) return;
  const qs = url.searchParams.toString();
  window.history.replaceState({}, '', url.pathname + (qs ? '?' + qs : '') + url.hash);
}

/* ---------- تخزين المشاركة لحد ما الدخول يتم ---------- */
const STASH = 'ai-council-pending-share';

export type ShareStash = { text: string; mode: 'new' | 'session'; sessionId?: string };

export function stashShare(v: ShareStash): void {
  try { sessionStorage.setItem(STASH, JSON.stringify(v)); } catch { /* ignore */ }
}
export function peekShare(): ShareStash | null {
  try {
    const raw = sessionStorage.getItem(STASH);
    if (!raw) return null;
    const v = JSON.parse(raw) as ShareStash;
    return v && typeof v.text === 'string' && v.text ? v : null;
  } catch { return null; }
}
export function takeShare(): ShareStash | null {
  const v = peekShare();
  try { sessionStorage.removeItem(STASH); } catch { /* ignore */ }
  return v;
}

/* ---------- آخر جلسة مفتوحة على الجهاز ---------- */
const LAST = 'ai-council-last-session';
export const RECENT_SESSION_MINUTES = 30;

export function rememberLastSession(id: string, demo = false): void {
  if (typeof window === 'undefined' || !id) return;
  try { localStorage.setItem(LAST, JSON.stringify({ id, at: Date.now(), demo } as LastSession)); } catch { /* ignore */ }
}
/** v65-5: زر < في أي جلسة يمسح كل مؤشر للجلسة النشطة (localStorage) */
export function forgetLastSession(): void {
  if (typeof window === 'undefined') return;
  try { localStorage.removeItem(LAST); } catch { /* ignore */ }
}
export function lastSession(): LastSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const v = JSON.parse(localStorage.getItem(LAST) ?? 'null') as LastSession | null;
    return v && typeof v.id === 'string' && typeof v.at === 'number' ? v : null;
  } catch { return null; }
}
/** آخر جلسة لو عمرها أقل من الحد المسموح، وإلا null */
export function recentSession(maxMinutes = RECENT_SESSION_MINUTES): LastSession | null {
  const v = lastSession();
  if (!v) return null;
  const age = Date.now() - v.at;
  if (age < 0 || age > maxMinutes * 60 * 1000) return null;
  return v;
}

/* ---------- v62: ملفات مشاركة أندرويد (share_target POST) ----------
   الـservice worker بيستقبل الفورم ويحفظ الملفات في كاش خاص، وهنا بنقراها مرة واحدة. */
export const SHARE_CACHE = 'ai-council-share-target-v1';
export type SharedPayload = { text: string; files: File[] };

export async function takeSharedMedia(): Promise<SharedPayload | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const metaRes = await cache.match('/__share/meta');
    if (!metaRes) return null;
    const meta = await metaRes.json() as { text?: string; url?: string; files?: { i: number; name: string; type: string }[] };
    const files: File[] = [];
    for (const f of meta.files ?? []) {
      const r = await cache.match('/__share/f' + f.i);
      if (!r) continue;
      const blob = await r.blob();
      files.push(new File([blob], f.name || `ملف-${f.i + 1}`, { type: f.type || blob.type || 'application/octet-stream' }));
      await cache.delete('/__share/f' + f.i);
    }
    await cache.delete('/__share/meta');
    const text = [meta.text, meta.url].filter(Boolean).join('\n').trim();
    if (!files.length && !text) return null;
    return { text, files };
  } catch { return null; }
}

/* ---------- v64.1: قراءة الملفات المشاركة بدون استهلاك (شيت اختيار الوجهة) ---------- */
export type SharedPreview = { name: string; size: number; type: string; url: string | null };

/** نظرة على الملفات المشاركة من غير ما نمسحها — الوجهة اللي تختارها هي اللي تستهلكها */
export async function peekSharedMedia(): Promise<SharedPreview[]> {
  if (typeof caches === 'undefined') return [];
  try {
    const cache = await caches.open(SHARE_CACHE);
    const metaRes = await cache.match('/__share/meta');
    if (!metaRes) return [];
    const meta = await metaRes.json() as { files?: { i: number; name: string; type: string; size?: number }[] };
    const out: SharedPreview[] = [];
    for (const f of meta.files ?? []) {
      const r = await cache.match('/__share/f' + f.i);
      if (!r) continue;
      const blob = await r.blob();
      let url: string | null = null;
      try { url = URL.createObjectURL(blob); } catch { url = null; }
      out.push({ name: f.name || 'ملف-' + (f.i + 1), size: f.size ?? blob.size, type: f.type || blob.type || '', url });
    }
    return out;
  } catch { return []; }
}

/** مسح الملفات المؤقتة فورًا (إلغاء المشاركة أو قفل الشيت) */
export async function clearSharedMedia(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const keys = await cache.keys();
    await Promise.all(keys.map((k) => cache.delete(k)));
  } catch { /* ignore */ }
}
