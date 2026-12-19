import { supabase } from './supabase';
import { isDemo, createSession, type NewSessionInput } from './store';

/** إنشاء الصف فقط (بلا بدء تشغيل) — عشان نقدر نفصل الفشل بين الحفظ والتشغيل */
export const createSessionOnly = createSession;
import { MEMBERS } from './types';
import { withTimeout, describeError } from './net';
import type { Attachment, Job, Msg, Round } from './types2';
import type { SessionRow } from './types';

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
  return data as Attachment[];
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
  const missing = session.member_keys.filter((k) => !have.has(k));
  if (missing.length) {
    const prompt = buildPrompt(session, 'round0', null);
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

const ANTI_SYCOPHANCY = `ميثاق منع المجاملة: رأي المستخدم أو ميله لعضو معين هو فرضية للاختبار، لا أمر بالموافقة. ممنوع التراجع عن رأيك إلا بدليل منطقي أقوى. اذكر بوضوح ما تعارضه ولماذا، ولا تجامل.`;

/* حدّ حجم رد الجولة الأولى: يقلّل التوكنز وزمن الرد واستهلاك الحصة المجانية */
const ROUND0_LENGTH_LINE = `حجم الرد: من 200 إلى 300 كلمة كحد أقصى. ابدأ بالقرار المباشر، ثم الأرقام أو الدليل الذي يسنده، ثم أكبر خطر على المشروع. بلا حشو ولا مقدمة.`;

/* الآراء السابقة تُختصر: مقتطف 500 حرف، والكتلة كلها تحت 4000 حرف */
const PRIOR_EXCERPT_FULL = 500;
const PRIOR_EXCERPT_TIGHT = 300;
const PRIOR_BUDGET = 4000;

export type PromptOpts = { honesty?: 'balanced' | 'strict'; guidance?: string; flags?: JobFlags };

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
  if (kind === 'round0') {
    return `${base}\n\n${rules}${guidance}\n\nهذه جولة الرأي المستقل والعمياء: لا تعرف رأي المستخدم ولا ردود الأعضاء الآخرين. اكتب رأيك، وأرفق المصادر ودرجة الثقة (مؤكد / تقديري / يحتاج تحقق).\n${ROUND0_LENGTH_LINE}`;
  }
  const priorText = buildPriorBlock(prior ?? []);
  return `${base}\n\n${rules}${guidance}\n\nالآراء السابقة:\n${priorText}\n\nهذه جولة مناظرة. ردّ على الحجج بأرقام ومصادر، وحدد أين تتفق وأين تختلف.`;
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

export async function addRound(session: SessionRow, idx: number, prior: Msg[], opts: PromptOpts = {}): Promise<string> {
  if (isDemo()) { const st = demoState(session.id); st.rounds.push({ id: 'r' + idx, session_id: session.id, idx, kind: 'debate', started_at: now(), closed_at: null }); demoWrite(session.id, st); return 'r' + idx; }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { data, error } = await supabase.from('rounds').insert({ session_id: session.id, idx, kind: 'debate', started_at: now() }).select('id').single();
  if (error) throw error;
  await supabase.from('sessions').update({ current_round: idx }).eq('id', session.id);
  const prompt = buildPrompt(session, 'debate', prior, opts);
  await insertJobs(
    session.member_keys.map((k) => ({ session_id: session.id, round_id: data.id, member_key: k, kind: 'member_answer', prompt, status: 'queued', incognito: !!opts.flags?.incognito, neutral_context: !!opts.flags?.neutral }))
  );
  return data.id;
}

/* ---------- حسم الرئيس ---------- */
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
  const { data, error } = await supabase.from('rounds')
    .insert({ session_id: session.id, idx: 1, kind: 'final', started_at: now() })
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
export function buildReportMarkdown(session: SessionRow, msgs: Msg[], attachments: Attachment[]): string {
  const byMember = (k: string) => msgs.filter((m) => m.member_key === k);
  const name = (k: string) => MEMBERS.find((m) => m.key === k)?.name ?? k;
  const lines: string[] = [];
  lines.push(`# ${session.title || 'تقرير الجلسة'}`);
  lines.push('');
  lines.push(`**المهمة:** ${session.task_text}`);
  lines.push('');
  if (attachments.length) {
    lines.push('## المرفقات المعتمدة');
    attachments.filter((a) => a.status === 'approved' || a.status === 'cleaned').forEach((a) => {
      lines.push(`- **${a.title ?? a.kind}**${a.url ? ` — ${a.url}` : ''}`);
      if (a.final_text) lines.push(`  - ${a.final_text}`);
    });
    lines.push('');
  }
  lines.push('## آراء الأعضاء');
  session.member_keys.forEach((k) => {
    const own = byMember(k);
    if (!own.length) return;
    lines.push(`### ${name(k)}`);
    own.forEach((m) => lines.push(`- ${m.content}`));
    lines.push('');
  });
  lines.push('## نقاط الاتفاق');
  const allText = msgs.map((m) => m.content).join(' ');
  lines.push(allText.includes('أتفق') ? '- ظهر اتفاق صريح في بعض النقاط، راجع الاقتباسات أعلاه.' : '- لم يُسجَّل اتفاق صريح.');
  lines.push('');
  lines.push('## نقاط الاختلاف');
  lines.push('- راجع المواضع التي ردّ فيها الأعضاء على بعضهم في جولات المناظرة.');
  lines.push('');
  lines.push('## التوصية النهائية');
  lines.push(`- ${msgs.length ? 'بناءً على ' + msgs.length + ' مداخلة مسجّلة، والمصادر المرفقة.' : 'لا توجد مداخلات بعد.'}`);
  lines.push('');
  lines.push('## الخطوات العملية');
  lines.push('1. ...');
  lines.push('');
  lines.push('---');
  lines.push('_تقرير مُجمَّع من مداخلات الأعضاء كما هي، بلا تعديل._');
  return lines.join('\n');
}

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
