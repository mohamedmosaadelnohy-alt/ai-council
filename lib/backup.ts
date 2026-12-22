/* نسخة احتياطية JSON — قراءة فقط: بتجمّع اللي محمّل في الذاكرة وتنزّله كملف.
   مفيش أي كتابة على السيرفر ولا تغيير في الشكل (schema) ولا أسرار. */
import type { Msg, Round, Attachment } from './types2';
import type { SessionRow } from './types';

export type BackupFile = {
  app: 'ai-council';
  version: 1;
  exported_at: string;
  session: { id: string; title: string; task_text: string; status: string; member_keys: string[]; rounds: number; created_at: string | null; started_at: string | null };
  rounds: { id: string; idx: number; kind: string; started_at?: string | null; closed_at?: string | null }[];
  answers: { round_id: string | null; member_key: string; captured_at: string; content: string }[];
  attachments: { id: string; name?: string; kind?: string; created_at?: string }[];
  note: string;
};

export function buildBackup(session: SessionRow, rounds: Round[], msgs: Msg[], atts: Attachment[]): BackupFile {
  return {
    app: 'ai-council',
    version: 1,
    exported_at: new Date().toISOString(),
    session: {
      id: session.id,
      title: session.title ?? '',
      task_text: session.task_text ?? '',
      status: session.status,
      member_keys: session.member_keys ?? [],
      rounds: session.rounds ?? 0,
      created_at: (session as unknown as { created_at?: string }).created_at ?? null,
      started_at: session.started_at ?? null
    },
    rounds: (rounds ?? []).map((r) => ({ id: r.id, idx: r.idx, kind: r.kind, started_at: r.started_at ?? null, closed_at: (r as unknown as { closed_at?: string }).closed_at ?? null })),
    answers: (msgs ?? []).map((m) => ({ round_id: m.round_id ?? null, member_key: m.member_key, captured_at: m.captured_at, content: m.content })),
    attachments: (atts ?? []).map((a) => ({ id: a.id, name: (a as unknown as { name?: string }).name, kind: (a as unknown as { kind?: string }).kind, created_at: (a as unknown as { created_at?: string }).created_at })),
    note: 'نسخة للقراءة فقط — الملف ده مخرَج تصدير، مش مدخل استيراد، ومفيهوش أي مفاتيح أو أسرار.'
  };
}

/** ينزّل الملف على الجهاز باسم واضح بالتاريخ */
export function downloadBackup(backup: BackupFile) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const name = `ai-council-${(backup.session.title || backup.session.id).slice(0, 24).replace(/[^\p{L}\p{N}\-_ ]/gu, '')}-${stamp}.json`;
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
