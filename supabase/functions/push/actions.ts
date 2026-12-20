/* أوامر أزرار الإشعار: تُنفَّذ في الخلفية بمفتاح service_role بعد التحقق من التوكن.
   كل أمر بيعدّل جداول حقيقية بنفس منطق الواجهة (lib/store2.ts) — بلا أي كتابة مخمّنة. */

import { buildPrompt } from './prompts.ts';
import { buildReportMarkdown } from './report.ts';
import { ar } from './summary.ts';
import type { ActionKind } from './token.ts';

type DB = {
  from: (table: string) => any;
};

export type ActionOutcome = { ok: boolean; status: number; message: string; detail?: Record<string, unknown> };

/** أعلى idx في الجولات العادية (غير الحسم) */
const maxDebateIdx = (rounds: { idx: number; kind: string }[]): number =>
  rounds.filter((r) => r.kind !== 'final').reduce((m, r) => Math.max(m, r.idx), -1);

/** منع الضغط المكرر: جولة لسه فاضية وبدأت من أقل من دقيقتين */
const fresh = (iso: string | null | undefined, ms = 120000): boolean => {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) && Date.now() - t < ms;
};

async function loadSession(db: DB, sessionId: string) {
  const { data } = await db
    .from('sessions')
    .select('id,title,task_text,member_keys,status,current_round,rounds,completed_at')
    .eq('id', sessionId)
    .maybeSingle();
  return data;
}

async function loadMembers(db: DB, sessionId: string, fallback: string[]): Promise<string[]> {
  const { data } = await db.from('session_members').select('member_key,active').eq('session_id', sessionId);
  const active = (data ?? []).filter((r: any) => r.active !== false).map((r: any) => r.member_key);
  return active.length ? active : (fallback ?? []);
}

/** يبدأ جولة مناظرة جديدة + مهام لكل الأعضاء — نفس خطوات addRound في الواجهة */
async function startDebateRound(db: DB, session: any, opts: { extra: boolean }): Promise<ActionOutcome> {
  const { data: rounds } = await db.from('rounds').select('id,idx,kind,started_at').eq('session_id', session.id).order('idx');
  const list = (rounds ?? []) as { id: string; idx: number; kind: string; started_at?: string }[];
  const last = list.filter((r) => r.kind !== 'final').sort((a, b) => a.idx - b.idx).pop();

  // ضغط مكرر على نفس الزر: الجولة الأخيرة لسه فاضية وحديثة → مفيش جولة تانية
  if (last) {
    const { count } = await db.from('messages').select('id', { count: 'exact', head: true }).eq('round_id', last.id);
    if (!count && fresh(last.started_at)) {
      return { ok: true, status: 200, message: `تمام، الجولة ${ar(last.idx)} شغّالة خلاص…`, detail: { round_id: last.id, reused: true } };
    }
  }

  const idx = maxDebateIdx(list) + 1;
  if (idx > 4) return { ok: false, status: 409, message: 'الجلسة وصلت أقصى عدد جولات (٤)' };

  const { data: round, error: rErr } = await db
    .from('rounds')
    .insert({ session_id: session.id, idx, kind: 'debate', started_at: new Date().toISOString() })
    .select('id')
    .single();
  if (rErr) return { ok: false, status: 500, message: 'تعذر بدء الجولة', detail: { error: rErr.message } };

  const members = await loadMembers(db, session.id, session.member_keys ?? []);
  const { data: priorRows } = await db
    .from('messages')
    .select('member_key,content,round_id,captured_at')
    .eq('session_id', session.id)
    .eq('role', 'answer')
    .order('captured_at');
  const prompt = buildPrompt(
    { task_text: session.task_text ?? '', member_keys: session.member_keys ?? [] },
    'debate',
    (priorRows ?? []) as any,
    {}
  );

  const rows = members.map((k) => ({
    session_id: session.id, round_id: round.id, member_key: k, kind: 'member_answer', prompt, status: 'queued'
  }));
  if (rows.length) {
    const { error: jErr } = await db.from('jobs').insert(rows);
    if (jErr) return { ok: false, status: 500, message: 'تعذر إرسال المهام', detail: { error: jErr.message } };
  }

  await db
    .from('sessions')
    .update({
      status: 'running',
      completed_at: null,
      current_round: idx,
      rounds: Math.min(4, Math.max(session.rounds ?? 2, idx))
    })
    .eq('id', session.id);

  return {
    ok: true,
    status: 200,
    message: opts.extra ? `تمام، جولة إضافية بدأت (${ar(idx)})…` : `تمام، الجولة ${ar(idx)} بدأت…`,
    detail: { round_id: round.id, idx, jobs: rows.length }
  };
}

/** يبني التقرير النهائي ويحفظه ويقفل الجلسة — نفس makeReport + saveReport */
async function makeFinalReport(db: DB, session: any): Promise<ActionOutcome> {
  const { data: recent } = await db
    .from('reports')
    .select('id,created_at')
    .eq('session_id', session.id)
    .order('created_at', { ascending: false })
    .limit(1);
  const latest = (recent ?? [])[0];
  if (latest && fresh(latest.created_at, 60000)) {
    return { ok: true, status: 200, message: 'تمام، التقرير النهائي محفوظ خلاص…', detail: { report_id: latest.id, reused: true } };
  }

  const { data: msgs } = await db
    .from('messages')
    .select('member_key,content,round_id,captured_at')
    .eq('session_id', session.id)
    .eq('role', 'answer')
    .order('captured_at');
  // اعتماد المرفقات المستحقة الأول (زي ما الواجهة بتعمل)، بعدها نقرأها
  try { await db.rpc('approve_due_attachments'); } catch { /* مش حرج */ }
  const { data: atts } = await db
    .from('session_attachments')
    .select('kind,title,url,status,final_text')
    .eq('session_id', session.id);

  const markdown = buildReportMarkdown(
    { title: session.title ?? '', task_text: session.task_text ?? '', member_keys: session.member_keys ?? [] },
    (msgs ?? []) as any,
    (atts ?? []) as any
  );

  const { data: allReports } = await db.from('reports').select('version').eq('session_id', session.id);
  const version = (allReports ?? []).reduce((m: number, r: any) => Math.max(m, r.version ?? 0), 0) + 1;
  const members: string[] = session.member_keys ?? [];

  const { data: saved, error } = await db
    .from('reports')
    .insert({
      session_id: session.id,
      markdown,
      generated_by: members.includes('gemini') ? 'gemini' : (members[0] ?? null),
      version
    })
    .select('id')
    .single();
  if (error) return { ok: false, status: 500, message: 'تعذر حفظ التقرير', detail: { error: error.message } };

  await db.from('sessions').update({ status: 'done', completed_at: new Date().toISOString() }).eq('id', session.id);

  return {
    ok: true,
    status: 200,
    message: 'تمام، التقرير النهائي اتحفظ…',
    detail: { report_id: saved?.id, version, messages: (msgs ?? []).length }
  };
}

export async function runAction(db: DB, action: ActionKind, sessionId: string): Promise<ActionOutcome> {
  const session = await loadSession(db, sessionId);
  if (!session) return { ok: false, status: 404, message: 'الجلسة مش موجودة' };

  if (action === 'report') return makeFinalReport(db, session);
  return startDebateRound(db, session, { extra: action === 'extra' });
}
