import { supabase } from './supabase';
import { isDemo, createSession, type NewSessionInput } from './store';

/** إنشاء الصف فقط (بلا بدء تشغيل) — عشان نقدر نفصل الفشل بين الحفظ والتشغيل */
export const createSessionOnly = createSession;
import { MEMBERS, memberByKey } from './types';
import { withTimeout, describeError } from './net';
import type { Attachment, Job, Msg, Round } from './types2';
import type { SessionRow } from './types';
import { buildPrompt, buildFinalPrompt, routeAudience, type PromptOpts, type ChatLine } from './prompt';
import { resolveAudience, audienceFor, roundsToClose } from './mentions';
import * as media from './media';
import type { MediaItem } from './media';
import { buildReportMarkdown } from './report';
export { buildReportMarkdown } from './report';

/* ---------- وضع المعاينة: بيانات جلسة محلية ---------- */
const DKEY = (id: string) => `ai-council-demo-session-${id}`;
type DemoState = { rounds: Round[]; messages: Msg[]; attachments: Attachment[]; report: string | null };
const now = () => new Date().toISOString();
function demoState(id: string): DemoState {
  if (typeof window === 'undefined') return { rounds: [], messages: [], attachments: [], report: null };
  const raw = localStorage.getItem(DKEY(id));
  if (raw) { try { return JSON.parse(raw); } catch { /* ignore */ } }
  if (id !== 's1') {
    const empty: DemoState = { rounds: [], messages: [], attachments: [], report: null };
    localStorage.setItem(DKEY(id), JSON.stringify(empty));
    return empty;
  }
  const r0: Round = { id: 'r0', session_id: id, idx: 0, kind: 'round0', started_at: now(), closed_at: null };
  const r1: Round = { id: 'r1', session_id: id, idx: 1, kind: 'debate', started_at: now(), closed_at: null };
  const seed: DemoState = {
    rounds: [r0, r1],
    messages: [
      { id: 'm1', session_id: id, round_id: 'r0', member_key: 'instinct', role: 'answer', content: 'أرى أن نبدأ بثلاثة فيديوهات قصيرة أسبوعيًا، لأن الخوارزمية تفضل الانتظام، والميزانية تسمح.', sources: ['تقدير داخلي'], confidence: 'estimated', source_mode: 'browser', captured_at: now() },
      { id: 'm2', session_id: id, round_id: 'r0', member_key: 'gemini', role: 'answer', content: 'الانتظام مهم، لكن ٣ فيديوهات أسبوعيًا بجودة عالية تحتاج ١٥ ساعة عمل. أنصح بفيديو واحد أسبوعيًا مع مقطعين قصيرين.', sources: ['تقرير متوسط الإنتاج'], confidence: 'confirmed', source_mode: 'browser', captured_at: now() },
      { id: 'm3', session_id: id, round_id: 'r1', member_key: 'chatgpt', role: 'answer', content: 'أتفق مع جيميناي في عبء الوقت. مقترحي: فيديو أسبوعي + ٣ مقاطع قصيرة مقتطعة منه، فلا عمل إضافي.', sources: [], confidence: 'estimated', source_mode: 'browser', captured_at: now() },
      { id: 'm4', session_id: id, round_id: 'r1', member_key: 'claude', role: 'answer', content: 'المقاطع المقتطعة هي الحل الأذكى. أضيف أن العنوان هو ما يحدد النجاح، فلنختبر عنوانين لكل فيديو.', sources: [], confidence: 'estimated', source_mode: 'browser', captured_at: now() }
    ],
    attachments: [{
      id: 'a1', session_id: id, kind: 'video', source: 'youtube', title: 'مرجع: قناة مشابهة — ٣ فيديوهات أسبوعيًا',
      url: 'https://youtube.com/watch?v=demo', storage_path: null, mime_type: null, size_bytes: null,
      status: 'ready', instinct_transcript: 'تفريغ إنستنكت: المتحدث يشرح أن الانتظام أهم من الكمية، ويذكر أن ٧٠٪ من مشاهداته جاءت من المقاطع القصيرة.',
      gemini_review: 'مراجعة جيميناي: صحّحت رقمًا واحدًا (٦٥٪ لا ٧٠٪) وأضفت أن القناة تنشر منذ ٣ سنوات.',
      final_text: 'النسخة المعتمدة: الانتظام أهم من الكمية؛ نحو ٦٥٪ من المشاهدات من المقاطع القصيرة؛ القناة تنشر منذ ٣ سنوات.',
      auto_approve_at: new Date(Date.now() + 24000).toISOString(), timer_paused: false, approved_at: null,
      approved_by: null, cleaned_at: null, created_at: now()
    }],
    report: null
  };
  localStorage.setItem(DKEY(id), JSON.stringify(seed));
  return seed;
}
function demoWrite(id: string, s: DemoState) { localStorage.setItem(DKEY(id), JSON.stringify(s)); }

/* ---------- قراءة ---------- */
export async function getSession(id: string): Promise<SessionRow | null> {
  if (isDemo()) {
    const db = JSON.parse(localStorage.getItem('ai-council-demo-v1') || '{}');
    return (db.sessions || []).find((s: SessionRow) => s.id === id) ?? null;
  }
  if (!supabase) return null;
  const { data, error } = await supabase.from('sessions').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as SessionRow | null;
}

export async function closeFinishedRounds(sessionId: string, rounds: Round[], jobs: Job[]): Promise<Round[]> {
  const ids = roundsToClose(rounds, jobs);
  if (!ids.length) return rounds;
  const stamp = now();
  const merged = rounds.map((r) => (ids.includes(r.id) ? { ...r, closed_at: stamp } : r));
  if (isDemo()) {
    const st = demoState(sessionId);
    st.rounds = st.rounds.map((r) => (ids.includes(r.id) ? { ...r, closed_at: stamp } : r));
    demoWrite(sessionId, st);
    return merged;
  }
  if (!supabase) return rounds;
  const { error } = await supabase.from('rounds').update({ closed_at: stamp }).in('id', ids).is('closed_at', null);
  if (error) return rounds;   /* ما نكسرش الشاشة لو الصلاحية رفضت */
  return merged;
}

export async function getRounds(id: string): Promise<Round[]> {
  if (isDemo()) return demoState(id).rounds;
  if (!supabase) return [];
  const { data, error } = await supabase.from('rounds').select('*').eq('session_id', id).order('idx');
  if (error) throw error;
  return data as Round[];
}

export async function getMessages(id: string): Promise<Msg[]> {
  if (isDemo()) return demoState(id).messages;
  if (!supabase) return [];
  const { data, error } = await supabase.from('messages').select('*').eq('session_id', id).order('captured_at');
  if (error) throw error;
  return data as Msg[];
}

export async function getAttachments(id: string): Promise<Attachment[]> {
  if (isDemo()) { try { await supabase?.rpc('approve_due_attachments'); } catch { /* ignore */ } return demoState(id).attachments; }
  if (!supabase) return [];
  // الاعتماد التلقائي يُنفَّذ في قاعدة البيانات؛ هذا النداء يجعل الجلسة تتقدم حتى لو لم يعمل pg_cron
  try { await supabase.rpc('approve_due_attachments'); } catch { /* ignore */ }
  const { data, error } = await supabase.from('session_attachments').select('*').eq('session_id', id).order('created_at');
  if (error) throw error;
  const rows = (data ?? []) as Attachment[];
  /* v64: مرفقات رسايل الشات كانت بتتسجل في session_attachments، وبسبب CHECK قديم على
     source/kind الإنserت كان بيفشل في صمت (العدّاد فضل ٠ على جلسات حقيقية). دلوقتي
     بنقرا chat_messages.media كمان — فالصور القديمة اللي اتشاتت بتظهر من غير أي كتابة. */
  const chatRows = await chatMediaAsAttachments(id, rows).catch(() => [] as Attachment[]);
  return [...rows, ...chatRows];
}

/** صور/ملفات الشات في شكل مرفقات للقراءة فقط (id بيبدأ بـchat:) */
async function chatMediaAsAttachments(sessionId: string, have: Attachment[]): Promise<Attachment[]> {
  if (!supabase) return [];
  const { data } = await supabase.from('chat_messages')
    .select('id,created_at,media').eq('session_id', sessionId).is('deleted_at', null).order('created_at');
  const known = new Set(have.map((a) => a.storage_path).filter(Boolean) as string[]);
  const out: Attachment[] = [];
  for (const r of ((data ?? []) as { id: string; created_at: string; media: MediaItem[] | null }[])) {
    for (const m of (r.media ?? [])) {
      if (!m.path || known.has(m.path)) continue;
      out.push({
        id: `chat:${r.id}:${m.path}`, session_id: sessionId, kind: m.kind, source: 'chat',
        title: m.name ?? 'مرفق من الشات', url: null, storage_path: m.path, mime_type: m.mime ?? null,
        size_bytes: m.size ?? null, status: 'ready', instinct_transcript: m.transcript ?? null,
        gemini_review: null, final_text: null, auto_approve_at: null, timer_paused: false,
        approved_at: null, approved_by: null, cleaned_at: null, created_at: r.created_at
      });
    }
  }
  return out;
}

export async function getJobs(id: string): Promise<Job[]> {
  if (isDemo()) return [];
  if (!supabase) return [];
  const { data, error } = await supabase.from('jobs').select('id,session_id,round_id,member_key,kind,status,prompt,created_at').eq('session_id', id).order('created_at');
  if (error) throw error;
  return data as Job[];
}

export async function getReport(id: string): Promise<string | null> {
  if (isDemo()) return demoState(id).report;
  if (!supabase) return null;
  const { data, error } = await supabase.from('reports').select('markdown').eq('session_id', id).order('created_at', { ascending: false }).limit(1);
  if (error) throw error;
  return data?.[0]?.markdown ?? null;
}

/* ---------- أعلام الخصوصية على المهام ---------- */
export type JobFlags = { incognito?: boolean; neutral?: boolean };

/** إدخال مهام: يكتب العلمين لو الأعمدة موجودة، ويرجع للكتابة العادية لو الهجرة لسه ما اتنفذتش */
async function insertJobs(rows: any[]): Promise<void> {
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const full = rows.map((r) => ({ ...r, incognito: !!r.incognito, neutral_context: !!r.neutral_context }));
  let res = await supabase.from('jobs').insert(full);
  if (res.error && /incognito|neutral_context/i.test(res.error.message)) {
    res = await supabase.from('jobs').insert(rows.map((r) => {
      const { incognito, neutral_context, ...rest } = r;
      void incognito; void neutral_context;
      return rest;
    }));
  }
  if (res.error) throw res.error;
}

/* ---------- المحرك ---------- */
export async function startEngine(session: SessionRow, flags: JobFlags = {}): Promise<void> {
  if (isDemo()) {
    const st = demoState(session.id);
    if (!st.rounds.length) {
      st.rounds.push({ id: 'r0', session_id: session.id, idx: 0, kind: 'round0', started_at: now(), closed_at: null });
      demoWrite(session.id, st);
    }
    try {
      const db = JSON.parse(localStorage.getItem('ai-council-demo-v1') || '{}');
      const row = (db.sessions || []).find((x: SessionRow) => x.id === session.id);
      if (row) { row.status = 'running'; row.started_at = now(); localStorage.setItem('ai-council-demo-v1', JSON.stringify(db)); }
    } catch { /* ignore */ }
    return;
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');

  /* idempotent: لو الجولة موجودة نكمّل الناقص فقط، وما نكرّرش أي مهمة */
  const rounds = await getRounds(session.id);
  let roundId: string;
  if (rounds.length) {
    roundId = rounds[0].id;
  } else {
    const { data: r, error } = await withTimeout(supabase.from('rounds')
      .insert({ session_id: session.id, idx: 0, kind: 'round0', started_at: now() })
      .select('id').single(), 15000, 'إنشاء الجولة');
    if (error) throw new Error(describeError(error));
    roundId = r.id;
  }

  const jobs = await getJobs(session.id);
  const have = new Set(jobs.filter((j) => j.round_id === roundId).map((j) => j.member_key));
  /* v65-21: سؤال الافتتاح لو فيه @منشن، الجوبات تتعمل للممنشنين بس.
     كان الباج هنا: الجوبات كانت بتتعمل لكل session.member_keys مهما كان المنشن،
     فجولة @منشن واحدة كانت بتطلع ٥ جوبات (واحد done و٤ cancelled) — ده اللي حصل في b7710495.
     مفيش @منشن؟ audience = كل الأعضاء، فالسلوك العادي ما اتغيرش. */
  const audience = audienceFor(session, { guidance: session.task_text });
  const narrowed = audience.length < session.member_keys.length;
  const missing = audience.filter((k) => !have.has(k));
  if (missing.length) {
    /* v65-8: الجلسة الخاصة ما تشوفش فهرس الجلسات العادية، وبتاخد ملاحظة الوضع الخاص */
    const sessionIndex = session.is_private ? [] : await recentSessionIndex(session.id).catch(() => []);
    const prompt = buildPrompt(session, 'round0', null, { sessionIndex, privateSession: !!session.is_private, targets: narrowed ? audience : undefined });
    await insertJobs(missing.map((k) => ({
      session_id: session.id, round_id: roundId, member_key: k, kind: 'member_answer', prompt, status: 'queued',
      incognito: !!flags.incognito, neutral_context: !!flags.neutral
    })));
  }

  if (session.status !== 'running') {
    const { error: sErr } = await withTimeout(supabase.from('sessions')
      .update({ status: 'running', started_at: session.started_at ?? now(), current_round: 0 })
      .eq('id', session.id), 15000, 'تحديث حالة الجلسة');
    if (sErr) throw new Error(describeError(sErr));
  }
}

/** إكمال تشغيل جلسة محفوظة كمسودة (نفس المحرك، بلا تكرار) */
export async function resumeSession(session: SessionRow, flags: JobFlags = {}): Promise<void> {
  await startEngine(session, flags);
}

export async function submitAnswer(sessionId: string, roundId: string, memberKey: string, content: string, sources: string[] = [], mode: 'manual' | 'browser' = 'manual', flags: JobFlags = {}): Promise<void> {
  if (!content.trim()) throw new Error('النص مطلوب');
  if (isDemo()) {
    const st = demoState(sessionId);
    st.messages.push({ id: 'm' + Math.random(), session_id: sessionId, round_id: roundId, member_key: memberKey, role: 'answer', content, sources, confidence: 'estimated', source_mode: mode, captured_at: now() });
    demoWrite(sessionId, st); return;
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { error } = await supabase.from('messages').insert({
    session_id: sessionId, round_id: roundId, member_key: memberKey, role: 'answer',
    content, sources, confidence: 'estimated', source_mode: mode
  });
  if (error) throw error;
  await supabase.from('jobs').update({ status: 'done', finished_at: now() }).eq('session_id', sessionId).eq('round_id', roundId).eq('member_key', memberKey);
  if (!flags.incognito) {
    await supabase.from('audit_log').insert({ session_id: sessionId, actor: 'user', action: 'answer_recorded', detail: { member: memberKey, round: roundId, mode } });
  }
}

/** سجل الشات الأخير بأسماء أصحابه وأكواد رسائله — أساس وضع الشات والاقتباس الحقيقي.
    v65-8: الجلسة الخاصة بتاخد سجلها الكامل (مش آخر ١٨ سطر) عشان الأعضاء يفتكروا كل حاجة جواها. */
export async function recentChatLog(session: SessionRow): Promise<ChatLine[]> {
  if (isDemo() || !supabase) return [];
  const full = !!session.is_private;
  const cap = full ? 400 : 18;
  const [{ data: chat }, { data: ans }] = await Promise.all([
    supabase.from('chat_messages').select('id,body,created_at,deleted_at,quote_member,quote_text,targets,media').eq('session_id', session.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(cap),
    supabase.from('messages').select('id,member_key,content,captured_at').eq('session_id', session.id).eq('role', 'answer').order('captured_at', { ascending: false }).limit(cap)
  ]);
  /* v60: المرفقات (والتفريغ الصوتي) بتدخل سياق الأعضاء بنصها. بنوقّع لها URLs مؤقتة
     عشان الأعضاء يقدروا يفتحوا الصورة/الملف اللي محمد بعته، والـbucket يفضل خاص. */
  const rows = (chat ?? []) as { id: string; body: string; created_at: string; quote_member: string | null; quote_text: string | null; targets: string[] | null; media: MediaItem[] | null }[];
  const paths = rows.flatMap((r) => (r.media ?? []).map((m) => m.path)).filter(Boolean);
  /* v63: ٣٠ يوم — الرابط fallback نصي بس، والمرفق نفسه بيتقرا من attachment_id */
  const signed = paths.length ? await media.signPaths(paths, 30).catch(() => ({} as Record<string, string>)) : {};
  const lines: ChatLine[] = [
    // سؤال محمد اللي فتح الجلسة: معرّفه هو نصه، فالكود ثابت ومطابق للبرومبت
    { at: session.created_at, name: 'محمد', text: session.task_text, mine: true, id: session.task_text },
    ...rows.map((r) => ({
      at: r.created_at, name: 'محمد', text: r.body, mine: true, id: r.id,
      quoteName: r.quote_member ? (r.quote_member === 'user' ? 'محمد' : (memberByKey(r.quote_member)?.name ?? r.quote_member)) : undefined,
      quoteText: r.quote_text ?? undefined,
      targets: (r.targets ?? []).map((k) => memberByKey(k)?.name ?? k),
      media: (r.media ?? []).map((m) => ({ kind: m.kind, name: m.name, duration: m.duration, transcript: m.transcript, url: signed[m.path] }))
    })),
    ...((ans ?? []) as { id: string; member_key: string; content: string; captured_at: string }[])
      .filter((r) => !isSkipText(r.content))
      .map((r) => ({
        at: r.captured_at, name: memberByKey(r.member_key)?.name ?? r.member_key, text: r.content, id: r.id, member: r.member_key
      }))
  ].sort((a, b) => (a.at < b.at ? -1 : 1)).slice(-cap);
  /* v64: آخر رسالة من محمد هي اللي فتحت الجولة دي — بنعلّمها عشان البرومبت يقول
     بوضوح إن مرفقها هو «المرفق الحالي»، ولينكات الصور القديمة تتشال من سجل المحادثة. */
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i].mine) { lines[i] = { ...lines[i], current: true }; break; }
  }
  return lines;
}

/** رد SKIP مش بيتعرض ولا بيتحسب ولا بيتبعت عليه إشعار */
export function isSkipText(raw?: string | null): boolean {
  const t = String(raw ?? '')
    .replace(/↩\s*#[\w-]+/g, ' ')
    .replace(/[\s\u200f\u200e.,،;:!«»"'()]+/g, ' ')
    .trim()
    .toUpperCase();
  return t === 'SKIP' || t === 'تخطي';
}


/* ---------- v63: الوعي عبر الجلسات ---------- */
export type SessionIndexItem = { title: string; summary: string };

/** فهرس خفيف بأحدث الجلسات التانية (عنوان + ملخص) — يدخل البرومبت كسياق */
export async function recentSessionIndex(excludeId: string, limit = 6): Promise<SessionIndexItem[]> {
  /* v65: الجلسات الخاصة خارج الوعي عبر الجلسات تمامًا */
  const flat = (t?: string | null) => (t || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  if (isDemo()) {
    try {
      const db = JSON.parse(localStorage.getItem('ai-council-demo-v1') || '{}');
      return ((db.sessions ?? []) as { id: string; title: string; task_text: string; is_private?: boolean }[])
        .filter((x) => x.id !== excludeId && !x.is_private).slice(0, limit)
        .map((x) => ({ title: x.title, summary: flat(x.task_text) }));
    } catch { return []; }
  }
  if (!supabase) return [];
  const { data } = await supabase.from('sessions').select('id,title,task_text,updated_at,is_private')
    .neq('id', excludeId).eq('is_private', false).order('updated_at', { ascending: false }).limit(limit);
  return ((data ?? []) as { title: string; task_text: string }[]).map((x) => ({ title: x.title, summary: flat(x.task_text) }));
}

/** تطبيع عربي للمقارنة: همزات/تاء مربوطة/ألف مقصورة/تشكيل + مسافات */
export function normAr(raw?: string | null): string {
  return String(raw ?? '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0649/g, '\u064A')
    .replace(/[\u00AB\u00BB"'\u201C\u201D.,\u060C;:!?()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** كلمات مفتاحية: من غير «ال» ومن غير كلمات الوقف */
const STOP_WORDS = new Set(['في', 'من', 'على', 'عن', 'الى', 'الي', 'مع', 'هو', 'هي', 'ده', 'دي', 'دا', 'اللي', 'التي', 'الذي', 'كان', 'كانت', 'كل', 'بس', 'او', 'يا', 'لو', 'ما', 'لا', 'ان', 'انا', 'احنا', 'كنت', 'بتاع', 'بتاعت', 'ازاي', 'ايه']);
export function keywordsOf(raw?: string | null): string[] {
  return normAr(raw)
    .split(' ')
    .map((w) => w.replace(/^(ال)/, '').trim())
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

/** كلمتين مفتاحيتين مشتركتين على الأقل = نفس الموضوع (مثال: مواقع + انستجرام) */
export function sharesTopic(a?: string | null, b?: string | null, need = 2): boolean {
  const A = new Set(keywordsOf(a));
  if (!A.size) return false;
  let hits = 0;
  for (const w of new Set(keywordsOf(b))) if (A.has(w)) hits += 1;
  return hits >= need;
}
export async function linkedSessionContext(
  session: SessionRow, guidance?: string, linkedId?: string | null
): Promise<{ title: string; lines: { name: string; text: string }[] } | null> {
  const said = normAr(guidance ?? '');
  if (linkedId && linkedId !== session.id) {
    const picked = await sessionById(linkedId);
    if (picked) return { title: picked.title, lines: await sessionLines(picked.id) };
  }
  if (said.length >= 4) {
    const idx = await recentSessionIndex(session.id, 8);
    /* v64: تطبيع عربي + تقاطع كلمتين مفتاحيتين بدل التطابق الحرفي */
    const hit = idx.find((x) => {
      const title = normAr(x.title);
      if (title && said.includes(title)) return true;
      return sharesTopic(guidance, `${x.title} ${x.summary}`);
    });
    if (hit) {
      const found = await sessionByTitle(session.id, hit.title);
      if (found) return { title: found.title, lines: await sessionLines(found.id) };
    }
  }
  return null;
}

async function sessionById(id: string): Promise<{ id: string; title: string } | null> {
  if (isDemo()) {
    try {
      const db = JSON.parse(localStorage.getItem('ai-council-demo-v1') || '{}');
      const row = (db.sessions ?? []).find((x: { id: string }) => x.id === id);
      return row ? { id: row.id, title: row.title } : null;
    } catch { return null; }
  }
  if (!supabase) return null;
  const { data } = await supabase.from('sessions').select('id,title').eq('id', id).maybeSingle();
  return (data as { id: string; title: string } | null) ?? null;
}

async function sessionByTitle(excludeId: string, title: string): Promise<{ id: string; title: string } | null> {
  if (isDemo()) {
    try {
      const db = JSON.parse(localStorage.getItem('ai-council-demo-v1') || '{}');
      const row = (db.sessions ?? []).find((x: { id: string; title: string; is_private?: boolean }) => x.id !== excludeId && !x.is_private && x.title === title);
      return row ? { id: row.id, title: row.title } : null;
    } catch { return null; }
  }
  if (!supabase) return null;
  const { data } = await supabase.from('sessions').select('id,title').neq('id', excludeId).eq('title', title).eq('is_private', false).limit(1);
  const row = ((data ?? []) as { id: string; title: string }[])[0];
  return row ?? null;
}

/** آخر رسايل جلسة سابقة (شات + ردود) بشكل مختصر يدخل سياق الجولة */
async function sessionLines(id: string, limit = 20): Promise<{ name: string; text: string }[]> {
  const cut = (t: string, n = 220) => (t || '').replace(/\s+/g, ' ').trim().slice(0, n);
  if (isDemo()) {
    try {
      const st = demoState(id);
      return st.messages.filter((m) => m.role === 'answer').map((m) => ({ name: memberByKey(m.member_key)?.name ?? m.member_key, text: cut(m.content) })).slice(-limit);
    } catch { return []; }
  }
  if (!supabase) return [];
  const [{ data: chat }, { data: ans }] = await Promise.all([
    supabase.from('chat_messages').select('body,created_at').eq('session_id', id).is('deleted_at', null).order('created_at', { ascending: false }).limit(limit),
    supabase.from('messages').select('member_key,content,captured_at').eq('session_id', id).eq('role', 'answer').order('captured_at', { ascending: false }).limit(limit)
  ]);
  const rows = [
    ...((chat ?? []) as { body: string; created_at: string }[]).map((r) => ({ at: r.created_at, name: 'محمد', text: cut(r.body) })),
    ...((ans ?? []) as { member_key: string; content: string; captured_at: string }[]).map((r) => ({ at: r.captured_at, name: memberByKey(r.member_key)?.name ?? r.member_key, text: cut(r.content) }))
  ].sort((a, b) => (a.at < b.at ? -1 : 1));
  return rows.map(({ name, text }) => ({ name, text })).slice(-limit);
}

/** v65-10: تقرير نهائي اختياري — يطلب من عضو واحد يكتب تقرير منظّم من سجل الجلسة */
export async function requestSessionReport(session: SessionRow, memberKey: string, prior: Msg[], opts: PromptOpts = {}): Promise<void> {
  const directive = 'اكتب «التقرير النهائي للجلسة»: خلاصة النقاش، أهم النقاط والاتفاقات، الفروق بين الآراء، والخطوات العملية المقترحة. منظّم ومختصر بدون حشو.';
  const chatLog = opts.chatLog ?? await recentChatLog(session).catch(() => []);
  if (isDemo()) {
    const st = demoState(session.id);
    st.messages.push({
      id: 'rep' + Math.random(), session_id: session.id, round_id: null, member_key: memberKey,
      role: 'answer', content: 'التقرير النهائي للجلسة\n\nخلاصة: (نسخة المعاينة)\nالخطوات: ١) … ٢) …', sources: [],
      confidence: 'estimated', source_mode: 'manual', captured_at: now()
    } as Msg);
    demoWrite(session.id, st);
    return;
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const prompt = buildFinalPrompt(session, prior, directive, { ...opts, chatLog, privateSession: !!session.is_private });
  const { error } = await supabase.from('jobs').insert({
    session_id: session.id, round_id: null, member_key: memberKey, kind: 'report',
    prompt, status: 'queued', incognito: !!opts.flags?.incognito, neutral_context: !!session.is_private
  });
  if (error) throw error;
}

export async function addRound(session: SessionRow, idx: number, prior: Msg[], opts: PromptOpts = {}): Promise<string> {
  if (isDemo()) { const st = demoState(session.id); st.rounds.push({ id: 'r' + idx, session_id: session.id, idx, kind: 'debate', started_at: now(), closed_at: null }); demoWrite(session.id, st); return 'r' + idx; }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  /* v65-21: بنحفظ نص رسالة محمد مع الجولة نفسها — لو صف chat_messages فشل، الشات لسه يعرف يعرضها.
     ولو العمود لسه ما اتضافش على القاعدة، بنرجع للإدخال القديم من غير ما نكسر أي حاجة. */
  let roundRow = await supabase.from('rounds')
    .insert({ session_id: session.id, idx, kind: 'debate', started_at: now(), user_text: opts.guidance ?? null })
    .select('id').single();
  if (roundRow.error && /user_text/i.test(roundRow.error.message ?? '')) {
    roundRow = await supabase.from('rounds')
      .insert({ session_id: session.id, idx, kind: 'debate', started_at: now() })
      .select('id').single();
  }
  const data = roundRow.data;
  const error = roundRow.error;
  if (error) throw error;
  if (!data) throw new Error('تعذر إنشاء الجولة — مفيش معرّف رجع من السيرفر');
  await supabase.from('sessions').update({ current_round: idx }).eq('id', session.id);
  /* التوجيه: صاحب الرسالة المقتبسة (أو الممنشن) هو الأساسي في الرد، وأي عضو اتذكر بالاسم
     جوه رسالة محمد أو جوه الرسالة المقتبسة بياخد دور تعقيب واحد في نفس الجولة عشان يصحح
     لو حاجة نسبتله. غير كده الرسالة للجروب كله. */
  const reply = opts.replyTo;
  const all = session.member_keys;
  /* v65-17: الممنشنين بس هم اللي ياخدوا جوبات. لو فيه @منشن في نص الرسالة ومفيش شيبس مختارة
     يدويًا، الجمهور هو الممنشنين فقط — وممنوع إنشاء جوبات لأعضاء ما اتذكرناش. */
  const audience = audienceFor(session, opts);
  const narrowed = audience.length < all.length;
  const chatLog = opts.chatLog ?? await recentChatLog(session).catch(() => []);
  /* v63: وعي عبر الجلسات — فهرس خفيف + تفاصيل الجلسة اللي محمد بيشاور عليها */
  /* v65: الجلسة الخاصة ما بتشوفش أي جلسة تانية */
  const sessionIndex = session.is_private ? [] : (opts.sessionIndex ?? await recentSessionIndex(session.id).catch(() => []));
  const linkedSession = session.is_private ? null : (opts.linkedSession !== undefined
    ? opts.linkedSession
    : await linkedSessionContext(session, opts.guidance, opts.linkedId).catch(() => null));
  const peers = all.map((k) => ({ key: k, name: memberByKey(k)?.name ?? k }));
  await insertJobs(
    audience.map((k) => ({
      session_id: session.id, round_id: data.id, member_key: k, kind: 'member_answer', status: 'queued',
      prompt: buildPrompt(session, 'debate', prior, {
        ...opts, chatLog, replyTo: reply, sessionIndex, linkedSession, privateSession: !!session.is_private,
        targets: narrowed ? audience : undefined,
        self: { key: k, name: memberByKey(k)?.name ?? k },
        peers
      }),
      /* v63: مرفقات الرسالة بترتبط بالـjob — الـrunner بيقراها كصورة فعلية مش لينك نص */
      attachment_id: opts.attachmentIds?.[0] ?? null,
      incognito: !!opts.flags?.incognito, neutral_context: !!opts.flags?.neutral
    }))
  );
  return data.id;
}

/* ---------- رسائل الشات المحفوظة على السيرفر ---------- */
export type ChatRow = {
  id: string; session_id: string; round_id: string | null; body: string;
  quote_id: string | null; quote_member: string | null; quote_text: string | null;
  targets: string[]; edited_at: string | null; deleted_at: string | null; created_at: string;
  /** v60: مرفقات الرسالة (صوت/صورة/فيديو/ملف) */
  media?: MediaItem[];
};

/** رسائلي من القاعدة. null = مفيش سيرفر/فشل الطلب، فالواجهة تقرأ النسخة المحلية كـfallback للقراءة بس */
export async function listChat(sessionId: string): Promise<ChatRow[] | null> {
  /* v65-9: الديمو بيحاكي chat_messages في مخزنه المحلي — عشان الشات الخاص يبقى قابل للقراءة أوفلاين */
  if (isDemo()) {
    const st = demoState(sessionId) as DemoState & { chat?: ChatRow[] };
    return (st.chat ?? []) as ChatRow[];
  }
  if (!supabase) return null;
  const { data, error } = await supabase.from('chat_messages')
    .select('id,session_id,round_id,body,quote_id,quote_member,quote_text,targets,edited_at,deleted_at,created_at,media')
    .eq('session_id', sessionId).is('deleted_at', null)
    .order('created_at', { ascending: true }).limit(200);
  if (error) return null;
  return (data ?? []) as ChatRow[];
}

/** v65-18: نتيجة الإدخال بالتفصيل — عشان الخطأ ما يفضلش صامت زي الأول */
export type AddChatResult = { row: ChatRow | null; error: string | null };

export async function addChat(sessionId: string, input: {
  body: string; roundId?: string | null; targets?: string[];
  quote?: { id: string; member: string; text: string } | null;
  /** v60: مرفقات مرفوعة فعلاً على Storage */ media?: MediaItem[];
}): Promise<AddChatResult> {
  if (isDemo()) {
    const st = demoState(sessionId) as DemoState & { chat?: ChatRow[] };
    const row: ChatRow = {
      id: 'c' + Math.random().toString(36).slice(2, 10), session_id: sessionId,
      round_id: input.roundId ?? null, body: input.body,
      quote_id: input.quote?.id ?? null, quote_member: input.quote?.member ?? null, quote_text: input.quote?.text ?? null,
      targets: input.targets ?? [], edited_at: null, deleted_at: null, created_at: now(), media: input.media ?? []
    };
    st.chat = [...(st.chat ?? []), row];
    demoWrite(sessionId, st);
    return { row, error: null };
  }
  if (!supabase) return { row: null, error: 'إعدادات المشروع غير مكتملة' };
  const row = {
    session_id: sessionId, round_id: input.roundId ?? null, body: input.body,
    targets: input.targets ?? [], quote_id: input.quote?.id ?? null,
    quote_member: input.quote?.member ?? null, quote_text: input.quote?.text ?? null,
    media: input.media ?? []
  };
  /* v65-20: انقطاع الشبكة في نص الطلب بيرمي استثناء مش بيرجّع error —
     بنمسكه هنا عشان الرسالة تتحفظ محليًا وتترفع لوحدها بدل ما تضيع. */
  let data: unknown = null;
  let error: { code?: string; message?: string; details?: string; hint?: string } | null = null;
  try {
    const out = await supabase.from('chat_messages').insert(row).select('*').single();
    data = out.data; error = out.error;
  } catch (e) {
    return { row: null, error: `الشبكة قطعت قبل الحفظ · ${(e as Error).message || 'fetch failed'}` };
  }
  if (error) {
    /* v65-18: بنطلّع كود/نص الخطأ بدل null صامت — ده اللي كان بيخلي رسايل محمد تتحفظ محليًا بس */
    const msg = [error.code, error.message, error.details, error.hint].filter(Boolean).join(' · ');
    return { row: null, error: msg || 'فشل الحفظ على السيرفر' };
  }
  return { row: data as ChatRow, error: null };
}

/* v62: مرفقات الشات (chat-media) بتتسجّل كمان في session_attachments
   عشان تظهر في قسم وعدّاد «المرفقات والمراجعة المزدوجة» جوه شيت الجلسة. */
export async function registerChatMedia(sessionId: string, items: MediaItem[]): Promise<string[]> {
  if (!items.length) return [];
  if (isDemo()) {
    const st = demoState(sessionId);
    items.forEach((it, i) => st.attachments.push({
      id: 'cm' + Date.now() + i, session_id: sessionId, kind: it.kind, source: 'chat', title: it.name,
      url: null, storage_path: it.path, mime_type: it.mime, size_bytes: it.size,
      status: it.kind === 'audio' && !it.transcript ? 'transcribing' : 'ready',
      instinct_transcript: it.transcript ?? null, gemini_review: null, final_text: null,
      auto_approve_at: null, timer_paused: false, approved_at: null, approved_by: null, cleaned_at: null,
      created_at: now()
    }));
    demoWrite(sessionId, st);
    return st.attachments.slice(-items.length).map((a) => a.id);
  }
  if (!supabase) return [];
  const rows = items.map((it) => ({
    session_id: sessionId, kind: it.kind, source: 'chat', title: it.name, url: null,
    storage_path: it.path, mime_type: it.mime, size_bytes: it.size,
    status: it.kind === 'audio' && !it.transcript ? 'transcribing' : 'ready',
    instinct_transcript: it.transcript ?? null
  }));
  const { data, error } = await supabase.from('session_attachments').insert(rows).select('id');
  if (error) throw error;
  return ((data ?? []) as { id: string }[]).map((r) => r.id);
}

/* ---------- v65-23: «حذف من عند الجميع» ----------
   بيلغي الجوبات اللي لسه queued على الجولة المرتبطة بالرسالة — وبس.
   أي job بحالة running/done/cancelled/skipped، وأي جولة مقفولة، ما بيتلمسوش خالص. */
export async function cancelQueuedJobs(roundId: string | null | undefined): Promise<number> {
  if (!roundId) return 0;
  if (isDemo()) {
    try {
      const db = JSON.parse(localStorage.getItem('ai-council-demo-v1') || '{}');
      for (const s of db.sessions || []) {
        const st = JSON.parse(localStorage.getItem(`ai-council-demo-session-${s.id}`) || '{}');
        let n = 0;
        for (const j of st.jobs || []) {
          if (j.round_id === roundId && j.status === 'queued') { j.status = 'cancelled'; j.finished_at = now(); n++; }
        }
        if (n) localStorage.setItem(`ai-council-demo-session-${s.id}`, JSON.stringify(st));
      }
    } catch { /* ignore */ }
    return 0;
  }
  if (!supabase) return 0;
  /* الجولة المقفولة ما تتلمسش */
  try {
    const { data: r } = await supabase.from('rounds').select('closed_at').eq('id', roundId).single();
    if (r && (r as { closed_at?: string | null }).closed_at) return 0;
  } catch { /* ignore */ }
  const { data, error } = await supabase.from('jobs')
    .update({ status: 'cancelled', finished_at: now() })
    .eq('round_id', roundId)
    .eq('status', 'queued')
    .select('id');
  if (error) throw error;
  return ((data ?? []) as { id: string }[]).length;
}

/** v65-23: تعديل نص رسالة محمد المرتبطة بجولة — بيتحدّث في rounds.user_text كمان */
export async function editRoundUserText(roundId: string | null | undefined, text: string): Promise<boolean> {
  if (!roundId) return false;
  if (isDemo()) return true;
  if (!supabase) return false;
  try {
    const { error } = await supabase.from('rounds').update({ user_text: text }).eq('id', roundId);
    return !error;
  } catch { return false; }
}

/* ---------- v65-24: ريكورد صوتي يدوي لرد عضو (بالطلب فقط) ----------
   التطبيق بيعمل جوب TTS على الجسر (kind='tts')، والرنر هو اللي بيولّد MP3
   ويرفعه على Storage ويكتب messages.audio_url. التطبيق بيقرأ المسار ويشغّله،
   وأي تشغيل تاني بيشتغل من الملف المحفوظ من غير توليد جديد. */
export async function requestTts(sessionId: string, msg: { id: string; member_key: string; round_id?: string | null; content: string }): Promise<{ jobId: string | null; error: string | null }> {
  const text = (msg.content || '').trim();
  if (!text) return { jobId: null, error: 'الرسالة فاضية' };
  if (isDemo()) {
    const st = demoState(sessionId) as DemoState & { tts?: Record<string, string> };
    st.tts = st.tts || {};
    demoWrite(sessionId, st);
    return { jobId: 'tts-demo-' + msg.id, error: null };
  }
  if (!supabase) return { jobId: null, error: 'إعدادات المشروع غير مكتملة' };
  try {
    /* v65-24: منع التكرار — لو فيه جوب صوت شغال لنفس الرسالة (نفس الجولة + نفس العضو)
       ما بنعملش جوب جديد، بنستخدم اللي شغال. */
    const { data: active } = await supabase.from('jobs')
      .select('id,status').eq('session_id', sessionId).eq('kind', 'tts')
      .eq('member_key', msg.member_key)
      .eq('round_id', msg.round_id ?? null)
      .in('status', ['queued', 'generating', 'running'])
      .order('created_at', { ascending: false }).limit(1);
    const act = ((active ?? []) as { id: string }[])[0];
    if (act) return { jobId: act.id, error: null };
    const { data, error } = await supabase.from('jobs').insert({
      session_id: sessionId,
      round_id: msg.round_id ?? null,
      member_key: msg.member_key,
      kind: 'tts',
      status: 'queued',
      prompt: text,
      attachment_id: null
    }).select('id').single();
    if (error) return { jobId: null, error: [error.code, error.message].filter(Boolean).join(' · ') };
    return { jobId: (data as { id: string }).id, error: null };
  } catch (e) {
    return { jobId: null, error: (e as Error).message || 'فشل إنشاء جوب الصوت' };
  }
}

/** حالة جوبات الصوت + مسار الصوت المخزّن لكل رسالة */
/* v65-24: استلام صوت الجوب من الرنر (base64) ورفعه على Storage بجلسة المستخدم،
   وبعدها حفظ المسار مع الرسالة (caching: أي تشغيل بعد كده من الملف نفسه). */
export async function takeTtsResult(sessionId: string, msg: { id: string; member_key: string; round_id?: string | null }): Promise<{ url: string | null; error: string | null }> {
  if (isDemo() || !supabase) return { url: null, error: null };
  /* v65-25: أي فشل في مسار الرفع يتكتب كمان في jobs.error بصيغة client:<السبب>
     عشان يتشاف من قاعدة البيانات من غير ما حد يقرا الشاشة. */
  let jobId: string | null = null;
  const mark = async (code: string) => {
    if (!jobId) return;
    try { await supabase!.from('jobs').update({ error: 'client:' + String(code).slice(0, 400) }).eq('id', jobId); } catch { /* ignore */ }
  };
  try {
    /* لو الرسالة عندها مسار محفوظ أصلًا، مفيش رفع جديد */
    const { data: row } = await supabase.from('messages').select('audio_url').eq('id', msg.id).single();
    const have = (row as { audio_url?: string | null } | null)?.audio_url;
    if (have) return { url: have, error: null };
    /* v65-27: الجوب لازم يكون بنفس الجولة — قبل كده كان الربط بـmember_key بس،
       فصوت جولة قديمة اتعلّق على رسالة جولة جديدة. */
    const { data: jobs } = await supabase.from('jobs')
      .select('id,status,result,error,round_id')
      .eq('session_id', sessionId).eq('kind', 'tts').eq('member_key', msg.member_key)
      .order('created_at', { ascending: false }).limit(6);
    const all = (jobs ?? []) as { id: string; status: string; round_id?: string | null; result?: { audio_base64?: string; mime?: string } | null }[];
    const wantRound = msg.round_id ?? null;
    const list = all.filter((j) => (j.round_id ?? null) === wantRound);
    const job = list.find((j) => j.status === 'done' && j.result && j.result.audio_base64);
    /* v65-24: أي فشل بيتقال بالنص بدل ما يتبلع — عشان محمد يشوف السبب */
    if (!job) {
      const doneNoPayload = list.some((j) => j.status === 'done');
      return { url: null, error: doneNoPayload ? 'الجوب خلص من غير ملف صوت' : null };
    }
    jobId = job.id;
    const b64 = String(job.result!.audio_base64 || '');
    const mime = String(job.result!.mime || 'audio/mpeg');
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: mime });
    const ext = mime.includes('wav') ? 'wav' : 'mp3';
    const path = `${sessionId}/${msg.id}.${ext}`;
    const up = await supabase.storage.from('voice').upload(path, blob, { upsert: true, contentType: mime });
    if (up.error) { await mark('upload ' + (up.error.message || up.error.name || 'unknown')); return { url: null, error: `رفع الصوت فشل: ${up.error.message}` }; }
    const pub = supabase.storage.from('voice').getPublicUrl(path);
    const url = pub.data.publicUrl;
    const meta = (job.result || {}) as { voice?: string; engine?: string };
    const voiceLabel = [meta.engine, meta.voice].filter(Boolean).join(' · ') || null;
    await supabase.from('messages').update({ audio_url: url, ...(voiceLabel ? { audio_voice: voiceLabel } : {}) }).eq('id', msg.id);
    /* v65-24: بعد الرفع بنصفّر الـbase64 من صف الجوب عشان القاعدة ما تكبرش —
       المسار على Storage بقى هو المصدر، والجوب بيفضل عليه cached/uploaded. */
    try {
      const kept = { ...(job.result || {}) } as Record<string, unknown>;
      delete kept.audio_base64;
      await supabase.from('jobs').update({ result: { ...kept, uploaded: true } }).eq('id', job.id);
    } catch { /* ignore */ }
    return { url, error: null };
  } catch (e) {
    const m = (e as Error).message || 'فشل فك/رفع الصوت';
    await mark(m);
    return { url: null, error: m };
  }
}

export async function ttsState(sessionId: string): Promise<{ jobs: Record<string, string>; audio: Record<string, string> }> {
  const out = { jobs: {} as Record<string, string>, audio: {} as Record<string, string> };
  if (isDemo()) {
    /* وضع المعاينة: الصوت بيتقرا من المخزن المحلي (مفتاحه round_id|member_key) */
    try {
      const st = demoState(sessionId) as DemoState & { tts?: Record<string, string>; ttsError?: Record<string, string> };
      out.audio = { ...(st.tts || {}) };
      out.jobs = { ...(st.ttsError || {}) };
    } catch { /* ignore */ }
    return out;
  }
  if (!supabase) return out;
  try {
    const { data: js } = await supabase.from('jobs')
      .select('id,member_key,round_id,status,error,created_at')
      .eq('session_id', sessionId).eq('kind', 'tts')
      .order('created_at', { ascending: false }).limit(50);
    for (const j of (js ?? []) as { id: string; round_id: string | null; member_key: string; status: string }[]) {
      const key = `${j.round_id ?? ''}|${j.member_key}`;
      if (!out.jobs[key]) out.jobs[key] = String(j.status);
    }
  } catch { /* ignore */ }
  try {
    const { data: ms } = await supabase.from('messages')
      .select('id,audio_url').eq('session_id', sessionId).not('audio_url', 'is', null);
    for (const m of (ms ?? []) as { id: string; audio_url: string }[]) {
      if (m.audio_url) out.audio[m.id] = m.audio_url;
    }
  } catch { /* ignore */ }
  return out;
}

/** v65-24: تعديل نص سؤال الافتتاح — يكتب في rounds.user_text للجولة 0 وفي sessions.task_text */
/** v65-24: هل سؤال الافتتاح اتعدّل؟ (rounds.user_text للجولة 0) */
export async function openingEditedState(sessionId: string, roundId: string): Promise<boolean> {
  if (isDemo()) return false;
  if (!supabase) return false;
  try {
    const { data } = await supabase.from('rounds').select('user_text').eq('id', roundId).single();
    const v = (data as { user_text?: string | null } | null)?.user_text;
    return !!(v && String(v).trim());
  } catch { return false; }
}

export async function editOpeningText(sessionId: string, roundId: string | null | undefined, text: string): Promise<boolean> {
  if (isDemo()) return true;
  if (!supabase) return false;
  try {
    if (roundId) await supabase.from('rounds').update({ user_text: text }).eq('id', roundId);
    const { error } = await supabase.from('sessions').update({ task_text: text }).eq('id', sessionId);
    return !error;
  } catch { return false; }
}

export async function editChat(id: string, body: string): Promise<boolean> {
  if (isDemo() || !supabase) return false;
  const { error } = await supabase.from('chat_messages').update({ body, edited_at: now() }).eq('id', id);
  return !error;
}

/** حذف ناعم: الرسالة تختفي من الشات ومفيش مسح بيانات فعلي */
export async function deleteChat(id: string): Promise<boolean> {
  if (isDemo() || !supabase) return false;
  const { error } = await supabase.from('chat_messages').update({ deleted_at: now() }).eq('id', id);
  return !error;
}

/* ---------- تراجع عن جولة ---------- */
/** تراجع عن توجيه: يلغي مهام الجولة ويشيلها — بشرط إن مفيش ردود وصلت */
export async function undoRound(sessionId: string, roundId: string): Promise<'ok' | 'answered'> {
  if (isDemo()) {
    const st = demoState(sessionId);
    if (st.messages.some((m) => m.round_id === roundId)) return 'answered';
    st.rounds = st.rounds.filter((r) => r.id !== roundId);
    demoWrite(sessionId, st);
    return 'ok';
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { data: ans } = await supabase.from('messages').select('id').eq('session_id', sessionId).eq('round_id', roundId).limit(1);
  if (ans && ans.length) return 'answered';
  await supabase.from('jobs').update({ status: 'cancelled', finished_at: now() })
    .eq('session_id', sessionId).eq('round_id', roundId).in('status', ['queued', 'running']);
  await supabase.from('rounds').delete().eq('id', roundId).eq('session_id', sessionId);
  const { data: last } = await supabase.from('rounds').select('idx').eq('session_id', sessionId)
    .neq('kind', 'final').order('idx', { ascending: false }).limit(1);
  await supabase.from('sessions').update({ current_round: last?.[0]?.idx ?? 0 }).eq('id', sessionId);
  return 'ok';
}


/* ---------- حسم الرئيس ---------- */
export async function startFinal(session: SessionRow, prior: Msg[], opts: { directive: string; memberKey: string; honesty?: 'balanced' | 'strict'; flags?: JobFlags }): Promise<string> {
  const directive = opts.directive.trim();
  if (directive.length < 3) throw new Error('اكتب توجيه الرئيس أولًا.');
  if (!session.member_keys.includes(opts.memberKey)) throw new Error('العضو المختار ليس في هذه الجلسة.');
  const prompt = buildFinalPrompt(session, prior, directive, { honesty: opts.honesty });
  if (isDemo()) {
    const st = demoState(session.id);
    const round: Round = { id: 'rf-' + Date.now(), session_id: session.id, idx: 1, kind: 'final', started_at: now(), closed_at: null };
    st.rounds.push(round);
    // وضع المعاينة فقط: لا وكيل هنا، فنضع قرار حسم نموذجيًا ليظهر الشكل النهائي
    st.messages.push({
      id: 'mf-' + Date.now(), session_id: session.id, round_id: round.id, member_key: opts.memberKey, role: 'answer',
      content: DEMO_VERDICT, sources: [], confidence: 'estimated', source_mode: 'browser', captured_at: now()
    });
    demoWrite(session.id, st);
    return round.id;
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  // رقم جولة الحسم: أعلى حسم سابق + ١ (بعد «جولة إضافية» مسموح حسم جديد)
  const { data: prevFinal } = await supabase.from('rounds')
    .select('idx').eq('session_id', session.id).eq('kind', 'final')
    .order('idx', { ascending: false }).limit(1);
  const finalIdx = ((prevFinal?.[0]?.idx as number | undefined) ?? 0) + 1;
  const { data, error } = await supabase.from('rounds')
    .insert({ session_id: session.id, idx: finalIdx, kind: 'final', started_at: now() })
    .select('id').single();
  if (error) throw error;
  // مهمة واحدة فقط: العضو المختار يكتب القرار
  await insertJobs([{
    session_id: session.id, round_id: data.id, member_key: opts.memberKey, kind: 'member_answer', prompt, status: 'queued',
    incognito: !!opts.flags?.incognito, neutral_context: !!opts.flags?.neutral
  }]);
  await supabase.from('sessions').update({ current_round: 1 }).eq('id', session.id);
  return data.id;
}

/* ---------- العنوان اليدوي ---------- */
/** محمد عدّل العنوان بنفسه: نحفظه وبنعلّمه title_manual عشان مفيش تغيير تلقائي بعد كده */
export async function renameSession(sessionId: string, title: string): Promise<void> {
  const clean = String(title || '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('العنوان فاضي');
  if (isDemo()) {
    try {
      const db = JSON.parse(localStorage.getItem('ai-council-demo-v1') || '{}');
      const row = (db.sessions || []).find((x: SessionRow) => x.id === sessionId);
      if (row) { row.title = clean; row.title_manual = true; localStorage.setItem('ai-council-demo-v1', JSON.stringify(db)); }
    } catch { /* ignore */ }
    return;
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { error } = await supabase.from('sessions').update({ title: clean, title_manual: true }).eq('id', sessionId);
  if (error) throw error;
}

export async function markSessionDone(sessionId: string): Promise<void> {
  if (isDemo()) {
    try {
      const db = JSON.parse(localStorage.getItem('ai-council-demo-v1') || '{}');
      const row = (db.sessions || []).find((x: SessionRow) => x.id === sessionId);
      if (row && row.status !== 'done') { row.status = 'done'; row.completed_at = now(); localStorage.setItem('ai-council-demo-v1', JSON.stringify(db)); }
    } catch { /* ignore */ }
    return;
  }
  if (!supabase) return;
  await supabase.from('sessions').update({ status: 'done', completed_at: now() }).eq('id', sessionId);
}

const DEMO_VERDICT = `🎯 ١. القرار النهائي المعتمد (بناءً على توجيه الرئيس)
نبدأ بحيّ واحد (المعادي) و٥٠ مطعمًا فقط، بفيديو واحد أسبوعيًا، ونؤجل التوسّع حتى تظهر إشارة العودة في الأسبوع الثاني.

🤝 ٢. نقاط الاتفاق وأصل الخلاف الذي تم حسمه
اتفقنا على ضيق الميزانية وأهمية جودة البيانات. الخلاف كان على عدد الفيديوهات أسبوعيًا؛ حُسم لصالح فيديو واحد لأن وقتك المتاح ٦ ساعات أسبوعيًا، ولأن الانقطاع أسوأ من البطء.

🗺️ ٣. خطة تنفيذية عملية للأيام القادمة (خطوات مرتبة تناسب أجهزتي ووقتي)
١) غدًا: قائمة ٢٠ مطعمًا في المعادي بأرقامها وأسعارها.
٢) خلال ٣ أيام: صفحة هبوط ونموذج طلب بسيط.
٣) الأسبوع القادم: تصوير فيديو واحد ونشره مع رابط الصفحة.

📈 ٤. مؤشر اختبار واضح بعد ٧ أيام أعرف بيه أكمّل ولا أغيّر المسار
إذا طلب ٣٠ شخصًا من ٢٠٠ زيارة (١٥٪) أُكمل بنفس الخطة؛ وأقل من ١٠٪ يعني أن الزاوية خاطئة فنغيّرها إلى مقارنة الأسعار.`;

/* ---------- المرفقات ---------- */
export async function addLinkAttachment(sessionId: string, input: { kind: string; source: string; title: string; url: string }): Promise<void> {
  if (isDemo()) { const st = demoState(sessionId); st.attachments.push({ id: 'a' + Math.random(), session_id: sessionId, kind: input.kind, source: input.source, title: input.title, url: input.url, storage_path: null, mime_type: null, size_bytes: null, status: 'pending', instinct_transcript: null, gemini_review: null, final_text: null, auto_approve_at: null, timer_paused: false, approved_at: null, approved_by: null, cleaned_at: null, created_at: now() }); demoWrite(sessionId, st); return; }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { data, error } = await supabase.from('session_attachments').insert({ session_id: sessionId, kind: input.kind, source: input.source, title: input.title, url: input.url, status: 'pending' }).select('id').single();
  if (error) throw error;
  await supabase.from('jobs').insert({ session_id: sessionId, member_key: null, kind: input.kind === 'video' ? 'video_search' : 'transcribe', attachment_id: data.id, prompt: `${input.title}\n${input.url}`, status: 'queued' });
}

export async function uploadAttachment(sessionId: string, file: File): Promise<void> {
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const path = `${sessionId}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
  const { error: upErr } = await supabase.storage.from('session-attachments').upload(path, file, { upsert: false });
  if (upErr) throw upErr;
  const kind = file.type.startsWith('image/') ? 'image' : file.type === 'application/pdf' ? 'pdf' : 'doc';
  const { data, error } = await supabase.from('session_attachments').insert({
    session_id: sessionId, kind, source: 'upload', title: file.name, storage_path: path,
    mime_type: file.type, size_bytes: file.size, status: 'pending'
  }).select('id').single();
  if (error) throw error;
  await supabase.from('jobs').insert({ session_id: sessionId, member_key: null, kind: 'transcribe', attachment_id: data.id, prompt: file.name, status: 'queued' });
}

export async function requestVideoSearch(sessionId: string, query: string): Promise<void> {
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { data, error } = await supabase.from('session_attachments').insert({ session_id: sessionId, kind: 'video', source: 'search', title: query, status: 'pending' }).select('id').single();
  if (error) throw error;
  await supabase.from('jobs').insert({ session_id: sessionId, member_key: null, kind: 'video_search', attachment_id: data.id, prompt: query, status: 'queued' });
}

export async function approveAttachment(id: string, finalText?: string): Promise<void> {
  if (isDemo()) {
    const sid = 's1'; const st = demoState(sid);
    const a = st.attachments.find((x) => x.id === id);
    if (a) { a.status = 'approved'; a.approved_by = 'user'; a.approved_at = now(); if (finalText) a.final_text = finalText; demoWrite(sid, st); }
    return;
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  if (finalText) await supabase.from('session_attachments').update({ final_text: finalText }).eq('id', id);
  const { error } = await supabase.rpc('approve_attachment', { p_id: id });
  if (error) throw error;
}

/** الاعتماد التلقائي للمرفقات: مقفول افتراضيًا (يدوي)، ولو اتفعّل بياخد ٣٠ ثانية */
export async function setAutoApprove(sessionId: string, on: boolean): Promise<void> {
  if (isDemo()) {
    const st = demoState(sessionId);
    st.attachments.forEach((a) => { a.auto_approve_at = on && a.status === 'ready' ? new Date(Date.now() + 30000).toISOString() : null; });
    demoWrite(sessionId, st);
    return;
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { error } = await supabase.from('sessions').update({ auto_approve: on }).eq('id', sessionId);
  if (error) throw error;
  // تفعيل فوري للمرفقات الجاهزة اللي لسه ما اتعتمدتش
  if (on) {
    await supabase.from('session_attachments')
      .update({ auto_approve_at: new Date(Date.now() + 30000).toISOString() })
      .eq('session_id', sessionId).eq('status', 'ready').is('approved_at', null).is('auto_approve_at', null);
  } else {
    await supabase.from('session_attachments')
      .update({ auto_approve_at: null })
      .eq('session_id', sessionId).eq('status', 'ready').is('approved_at', null);
  }
}

export async function setTimerPaused(id: string, paused: boolean): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('session_attachments').update({ timer_paused: paused }).eq('id', id);
  if (error) throw error;
}

export async function cleanupAttachments(sessionId: string): Promise<number> {
  if (!supabase) return 0;
  const { data: rows } = await supabase.from('session_attachments').select('id,storage_path').eq('session_id', sessionId).not('storage_path', 'is', null);
  const paths = (rows ?? []).map((r: any) => r.storage_path).filter(Boolean);
  if (paths.length) await supabase.storage.from('session-attachments').remove(paths);
  const { data, error } = await supabase.rpc('cleanup_attachment_files', { p_session: sessionId });
  if (error) throw error;
  return (data as number) ?? paths.length;
}

/* ---------- التقرير ---------- */
export async function saveReport(sessionId: string, markdown: string): Promise<void> {
  if (isDemo()) { const st = demoState(sessionId); st.report = markdown; demoWrite(sessionId, st); return; }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { error } = await supabase.from('reports').insert({ session_id: sessionId, markdown, generated_by: 'gemini', version: 1 });
  if (error) throw error;
  await supabase.from('sessions').update({ status: 'done', completed_at: now() }).eq('id', sessionId);
}

/* ---------- نسخة كاملة للخزنة المحلية ---------- */
export type SessionSnapshot = {
  session: SessionRow; rounds: Round[]; messages: Msg[]; attachments: Attachment[];
  report: string | null; saved_at: string;
};

/** صورة كاملة من الجلسة تُحفظ في خزنة الجهاز (مشفّرة محليًا) */
export async function snapshot(id: string): Promise<SessionSnapshot | null> {
  const session = await getSession(id);
  if (!session) return null;
  const [rounds, messages, attachments, report] = await Promise.all([
    getRounds(id), getMessages(id), getAttachments(id), getReport(id)
  ]);
  return { session, rounds, messages, attachments, report, saved_at: now() };
}

/** مسح الجلسة من السيرفر نهائيًا (يُستخدم مع «تخفّي محلي» بعد نقلها للخزنة) */
export async function purgeSession(id: string): Promise<void> {
  if (isDemo()) {
    try {
      const db = JSON.parse(localStorage.getItem('ai-council-demo-v1') || '{}');
      db.sessions = (db.sessions || []).filter((x: SessionRow) => x.id !== id);
      localStorage.setItem('ai-council-demo-v1', JSON.stringify(db));
      localStorage.removeItem(`ai-council-demo-session-${id}`);
    } catch { /* ignore */ }
    return;
  }
  if (!supabase) return;
  // الحذف يتسلسل إلى rounds/messages/jobs/attachments/reports/audit_log
  const { error } = await supabase.from('sessions').delete().eq('id', id);
  if (error) throw error;
}

/** إنشاء الجلسة وبدء الجولة ٠ في خطوة واحدة: الحالة running + started_at + مهام كل عضو. */
export async function createAndStart(input: NewSessionInput): Promise<SessionRow> {
  const row = await createSession(input);
  await startEngine({ ...row, member_keys: input.member_keys });
  return row;
}
