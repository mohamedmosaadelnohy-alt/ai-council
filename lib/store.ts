import { supabase } from './supabase';
import type { Folder, Preset, SessionRow } from './types';
import { deriveTitle } from './title';
import { withTimeout, retryOnce, describeError } from './net';

export type NewSessionInput = {
  folder_id: string | null;
  title: string;
  task_text: string;
  rounds: number;
  member_keys: string[];
};

const DEMO_KEY = 'ai-council-demo-v1';
export const isDemo = () =>
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === '1';

/* ---------------- وضع المعاينة المحلي (للمراجعة فقط) ----------------
   يعمل فقط عند إضافة ?demo=1، ويخزّن في localStorage، ولا يلمس Supabase.
   لإزالته: احذف هذا الفرع من كل دالة (أو اتركه، فهو لا يُفعّل تلقائيًا). */
type DemoDB = { folders: Folder[]; sessions: SessionRow[]; presets: Preset[] };
const now = () => new Date().toISOString();
function demoRead(): DemoDB {
  if (typeof window === 'undefined') return { folders: [], sessions: [], presets: [] };
  const raw = localStorage.getItem(DEMO_KEY);
  if (raw) { try { return JSON.parse(raw) as DemoDB; } catch { /* ignore */ } }
  const seed: DemoDB = {
    folders: [
      { id: 'd1', name: 'قنوات يوتيوب', created_at: now() },
      { id: 'd2', name: 'دراسة', created_at: now() },
      { id: 'd3', name: 'عام', created_at: now() }
    ],
    sessions: [
      { id: 's1', folder_id: 'd1', title: 'خطة نشر ٣ فيديوهات قصيرة في الأسبوع', task_text: 'هل ننشر ٣ فيديوهات قصيرة أسبوعيًا أم فيديو واحد طويل؟ مع أرقام من قنوات مشابهة.', rounds: 2, member_keys: ['instinct','gemini','chatgpt','claude','deepseek'], status: 'done', created_at: now(), updated_at: now() },
      { id: 's2', folder_id: 'd1', title: 'عنوان أفضل لحلقة عن الذكاء الاصطناعي', task_text: 'اقترح عنوانًا يجذب المشاهد العربي دون مبالغة.', rounds: 1, member_keys: ['instinct','gemini','claude'], status: 'draft', created_at: now(), updated_at: now() },
      { id: 's3', folder_id: 'd2', title: 'مقارنة خطة دراسة ٣ أشهر', task_text: 'أي خطة أنسب لتعلم تحليل البيانات في ٣ أشهر؟', rounds: 3, member_keys: ['instinct','chatgpt','deepseek'], status: 'draft', created_at: now(), updated_at: now() }
    ],
    presets: [{ id: 'p1', name: 'الخمسة كلهم', member_keys: ['instinct','gemini','chatgpt','claude','deepseek'] }]
  };
  localStorage.setItem(DEMO_KEY, JSON.stringify(seed));
  return seed;
}
function demoWrite(db: DemoDB) { localStorage.setItem(DEMO_KEY, JSON.stringify(db)); }
const uid = () => 'x-' + Math.random().toString(36).slice(2, 10);

/* ---------------- الواجهة العامة ---------------- */
export async function listFolders(): Promise<Folder[]> {
  if (isDemo()) return demoRead().folders;
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { data, error } = await supabase.from('folders').select('id,name,created_at').order('created_at');
  if (error) throw error;
  return data as Folder[];
}

export async function createFolder(name: string): Promise<Folder> {
  const clean = name.trim();
  if (!clean) throw new Error('اسم المجلد مطلوب');
  if (isDemo()) {
    const db = demoRead();
    const f: Folder = { id: uid(), name: clean, created_at: now() };
    db.folders.push(f); demoWrite(db); return f;
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { data, error } = await supabase.from('folders').insert({ name: clean }).select('id,name,created_at').single();
  if (error) throw error;
  return data as Folder;
}

export async function deleteFolder(id: string): Promise<void> {
  if (isDemo()) { const db = demoRead(); db.folders = db.folders.filter((f) => f.id !== id); db.sessions = db.sessions.map((s) => (s.folder_id === id ? { ...s, folder_id: null } : s)); demoWrite(db); return; }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { error } = await supabase.from('folders').delete().eq('id', id);
  if (error) throw error;
}

export async function listSessions(): Promise<SessionRow[]> {
  /* v65-8: الجلسات الخاصة ما تدخلش قائمة الجلسات خالص — الفلتر على السيرفر كمان */
  if (isDemo()) return demoRead().sessions.filter((s) => !s.is_private);
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { data, error } = await supabase
    .from('sessions')
    .select('id,folder_id,title,task_text,rounds,member_keys,status,created_at,updated_at,is_private')
    .eq('is_private', false)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as SessionRow[]).filter((s) => !s.is_private);
}

/** v65-8: الجلسات الخاصة المحفوظة في الخزنة — بتُقرأ بعد فتح القفل بس */
export async function listPrivateSessions(): Promise<SessionRow[]> {
  if (isDemo()) {
    return demoRead().sessions
      .filter((s) => !!s.is_private)
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { data, error } = await supabase
    .from('sessions')
    .select('id,folder_id,title,task_text,rounds,member_keys,status,created_at,updated_at,is_private')
    .eq('is_private', true)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SessionRow[];
}

/* ---------- نظرة سريعة على حالة كل جلسة (من الداتابيز، مش تخمين) ---------- */
export type OverviewRow = {
  id: string;
  status: string;
  members: number;
  answered: number;
  decided: boolean;
  needs_human: boolean;
};

/* ---------- v65-23: آخر نشاط لكل جلسة (آخر رد أو آخر رسالة) ----------
   بيستخدم لترتيب قائمة الجلسات زي تليجرام، ولحساب علامة «رد جديد». */
export async function lastActivity(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const bump = (sid?: string | null, at?: string | null) => {
    if (!sid || !at) return;
    if (!out[sid] || out[sid] < at) out[sid] = at;
  };
  if (isDemo()) {
    try {
      const db = demoRead();
      for (const s of db.sessions || []) {
        let st: any = {};
        try { st = JSON.parse(localStorage.getItem(`ai-council-demo-session-${s.id}`) || '{}'); } catch { st = {}; }
        for (const m of st.messages || []) bump(s.id, m.captured_at);
        for (const c of st.chat || []) bump(s.id, c.created_at);
      }
    } catch { /* ignore */ }
    return out;
  }
  if (!supabase) return out;
  try {
    const { data } = await supabase.from('messages').select('session_id,captured_at')
      .order('captured_at', { ascending: false }).limit(300);
    for (const r of (data ?? []) as { session_id?: string; captured_at?: string }[]) bump(r.session_id, r.captured_at);
  } catch { /* ignore */ }
  try {
    const { data } = await supabase.from('chat_messages').select('session_id,created_at')
      .order('created_at', { ascending: false }).limit(300);
    for (const r of (data ?? []) as { session_id?: string; created_at?: string }[]) bump(r.session_id, r.created_at);
  } catch { /* ignore */ }
  return out;
}

export async function listOverview(): Promise<OverviewRow[]> {
  if (isDemo()) {
    const db = demoRead();
    return (db.sessions || []).map((s) => {
      let rounds: any[] = [];
      let messages: any[] = [];
      let jobs: any[] = [];
      try {
        const st = JSON.parse(localStorage.getItem(`ai-council-demo-session-${s.id}`) || '{}');
        rounds = st.rounds || [];
        messages = st.messages || [];
        jobs = st.jobs || [];
      } catch { /* ignore */ }
      const debate = rounds.filter((r) => r.kind !== 'final').sort((a, b) => (a.idx ?? 0) - (b.idx ?? 0));
      const current = debate.length ? debate[debate.length - 1] : null;
      const answered = current ? new Set(messages.filter((m) => m.round_id === current.id).map((m) => m.member_key)).size : 0;
      const decided = rounds.some((r) => r.kind === 'final') || messages.some((m) => (rounds.find((r) => r.id === m.round_id) || {}).kind === 'final');
      return {
        id: s.id,
        status: s.status,
        members: (s.member_keys || []).length,
        answered,
        decided,
        needs_human: jobs.some((j: any) => j.status === 'needs_human')
      };
    });
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { data, error } = await supabase
    .from('session_overview')
    .select('id,status,members,answered,decided,needs_human');
  if (error) throw error;
  /* v65-8: الإحصائيات تستبعد الجلسات الخاصة تمامًا (الـview ما فيهاش is_private) */
  const { data: priv } = await supabase.from('sessions').select('id').eq('is_private', true);
  const privateIds = new Set(((priv ?? []) as { id: string }[]).map((r) => r.id));
  return ((data ?? []) as OverviewRow[]).filter((r) => !privateIds.has(r.id));
}

export async function createSession(input: NewSessionInput): Promise<SessionRow> {
  if (input.member_keys.length < 2) throw new Error('الحد الأدنى عضوان');
  if (!input.task_text.trim()) throw new Error('نص المهمة مطلوب');
  if (isDemo()) {
    const db = demoRead();
    const row: SessionRow = {
      id: uid(), folder_id: input.folder_id, title: input.title || deriveTitle(input.task_text),
      task_text: input.task_text, rounds: input.rounds, member_keys: input.member_keys,
      status: 'draft', created_at: now(), updated_at: now(),
      is_private: !!(input as { is_private?: boolean }).is_private
    };
    db.sessions.unshift(row); demoWrite(db); return row;
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  // ١) إنشاء الصف: سقف زمني + محاولة واحدة عند فشل الشبكة
  const { data, error } = await retryOnce(() => supabase!
    .from('sessions')
    .insert({
      folder_id: input.folder_id,
      title: input.title || deriveTitle(input.task_text),
      // عنوان كتبه محمد بنفسه → ممنوع أي تغيير تلقائي بعد كده
      title_manual: !!String(input.title || '').trim(),
      task_text: input.task_text,
      rounds: input.rounds,
      member_keys: input.member_keys,
      status: 'draft',
      /* v65: جلسة خاصة — خارج القوائم والذاكرة */
      is_private: !!(input as { is_private?: boolean }).is_private
    })
    .select('id,folder_id,title,task_text,rounds,member_keys,status,created_at,updated_at,is_private')
    .single(), 15000, 'حفظ الجلسة');
  if (error) throw new Error(describeError(error));
  const row = data as SessionRow;
  // ٢) لقطة الأعضاء وقت البدء (تمنع تعديل الأعضاء بعد البدء)
  const { error: mErr } = await withTimeout(supabase.from('session_members').insert(
    input.member_keys.map((k) => ({ session_id: row.id, member_key: k, mode: 'browser', active: true }))
  ), 15000, 'حفظ أعضاء الجلسة');
  if (mErr) {
    // الصف اتحفظ: نرجّعه ونبلّغ بالجزء الناقص بدل ما نضيّع الجلسة
    throw new Error(`حُفظت الجلسة (${row.id}) لكن أعضاؤها لم يُحفظوا — ${describeError(mErr)}`);
  }
  // ٣) قراءة تأكيد: نتأكد إن الصف موجود فعلًا قبل ما نكمل
  const { data: check, error: cErr } = await withTimeout(supabase!
    .from('sessions').select('id,status').eq('id', row.id).maybeSingle(), 15000, 'تأكيد الجلسة');
  if (cErr) throw new Error(describeError(cErr));
  if (!check) throw new Error('لم يُعثر على الجلسة بعد الحفظ. أعد المحاولة.');
  return row;
}

export async function deleteSession(id: string): Promise<void> {
  if (isDemo()) { const db = demoRead(); db.sessions = db.sessions.filter((s) => s.id !== id); demoWrite(db); return; }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { error } = await supabase.from('sessions').delete().eq('id', id);
  if (error) throw error;
}

export async function listPresets(): Promise<Preset[]> {
  if (isDemo()) return demoRead().presets;
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { data, error } = await supabase.from('member_presets').select('id,name,member_keys').order('created_at');
  if (error) throw error;
  return data as Preset[];
}

export async function savePreset(name: string, member_keys: string[]): Promise<Preset> {
  const clean = name.trim();
  if (!clean) throw new Error('اسم التشكيلة مطلوب');
  if (isDemo()) {
    const db = demoRead();
    const p: Preset = { id: uid(), name: clean, member_keys };
    db.presets.push(p); demoWrite(db); return p;
  }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { data, error } = await supabase.from('member_presets').insert({ name: clean, member_keys }).select('id,name,member_keys').single();
  if (error) throw error;
  return data as Preset;
}

export async function deletePreset(id: string): Promise<void> {
  if (isDemo()) { const db = demoRead(); db.presets = db.presets.filter((p) => p.id !== id); demoWrite(db); return; }
  if (!supabase) throw new Error('إعدادات Supabase غير موجودة');
  const { error } = await supabase.from('member_presets').delete().eq('id', id);
  if (error) throw error;
}
