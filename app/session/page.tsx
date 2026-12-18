'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Attachments } from '@/components/Attachments';
import { Sheet } from '@/components/Sheet';
import { MEMBERS, memberByKey } from '@/lib/types';
import type { SessionRow } from '@/lib/types';
import type { Attachment, Msg, Round } from '@/lib/types2';
import * as store2 from '@/lib/store2';
import { isDemo } from '@/lib/store';

const fmt = (iso?: string | null) => {
  if (!iso) return '';
  try { return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)); }
  catch { return ''; }
};
const CONF: Record<string, string> = { confirmed: 'مؤكد', estimated: 'تقديري', needs_check: 'يحتاج تحقق' };

export default function SessionPage() {
  const [id, setId] = useState<string | null>(null);
  const [session, setSession] = useState<SessionRow | null>(null);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [report, setReport] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<{ m: string; k?: 'ok' | 'err' } | null>(null);
  const [paste, setPaste] = useState<{ roundId: string; memberKey: string } | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);

  const say = (m: string, k?: 'ok' | 'err') => { setToast({ m, k }); window.setTimeout(() => setToast(null), 3600); };

  useEffect(() => {
    setDemo(isDemo());
    const q = new URLSearchParams(window.location.search).get('id');
    setId(q);
  }, []);

  const load = useCallback(async (sid: string) => {
    const s = await store2.getSession(sid);
    if (!s) { setErr('الجلسة غير موجودة أو لا تملك صلاحية قراءتها.'); setLoading(false); return; }
    setSession(s);
    const [r, m, a, rep] = await Promise.all([store2.getRounds(sid), store2.getMessages(sid), store2.getAttachments(sid), store2.getReport(sid)]);
    setRounds(r); setMsgs(m); setAtts(a); setReport(rep);
    setLoading(false);
  }, []);

  useEffect(() => { if (id) { void load(id).catch((e) => { setErr(e?.message ?? 'تعذر التحميل'); setLoading(false); }); } }, [id, load]);

  const currentRound = rounds.length ? rounds[rounds.length - 1] : null;
  const answersInRound = useMemo(() => {
    if (!currentRound || !session) return new Map<string, Msg>();
    const map = new Map<string, Msg>();
    msgs.filter((m) => m.round_id === currentRound.id).forEach((m) => map.set(m.member_key, m));
    return map;
  }, [msgs, currentRound, session]);

  const complete = session ? session.member_keys.every((k) => answersInRound.has(k)) : false;
  const canNext = complete && currentRound && (currentRound.idx < session!.rounds);

  async function start() {
    if (!session) return;
    setBusy(true);
    try { await store2.startEngine(session); await load(session.id); say('بدأت الجلسة وأُرسلت مهام الجولة ٠ إلى الوكيل.', 'ok'); }
    catch (e: any) { say(e?.message ?? 'تعذر البدء', 'err'); } finally { setBusy(false); }
  }

  async function nextRound() {
    if (!session) return;
    setBusy(true);
    try { await store2.addRound(session, (currentRound?.idx ?? 0) + 1, msgs); await load(session.id); say('بدأت الجولة التالية.', 'ok'); }
    catch (e: any) { say(e?.message ?? 'تعذر الانتقال', 'err'); } finally { setBusy(false); }
  }

  async function makeReport() {
    if (!session) return;
    setBusy(true);
    try {
      const md = store2.buildReportMarkdown(session, msgs, atts);
      await store2.saveReport(session.id, md);
      setReport(md); say('أُنشئ التقرير وحُفظ.', 'ok');
    } catch (e: any) { say(e?.message ?? 'تعذر إنشاء التقرير', 'err'); } finally { setBusy(false); }
  }

  async function submitPaste() {
    if (!paste || !session) return;
    setBusy(true);
    try {
      await store2.submitAnswer(session.id, paste.roundId, paste.memberKey, pasteText.trim());
      setPaste(null); setPasteText(''); await load(session.id); say('حُفظ الرد.', 'ok');
    } catch (e: any) { say(e?.message ?? 'تعذر الحفظ', 'err'); } finally { setBusy(false); }
  }

  if (loading) return <div className="wrap" style={{ paddingTop: 70 }}><div className="skel" /><div className="skel" style={{ marginTop: 12 }} /></div>;
  if (err || !session) return (
    <div className="wrap" style={{ paddingTop: 70 }}>
      <div className="card"><h3>{err ?? 'جلسة غير موجودة'}</h3><p className="hint">ارجع إلى قائمة الجلسات واختر جلسة.</p>
        <Link className="btn" href="/">رجوع</Link></div>
    </div>
  );

  return (
    <>
      <header className="topbar no-print">
        <div className="wrap topbar-in">
          <div className="brand"><div className="crest">م</div><b>جلسة المجلس</b>{demo && <span className="demo-badge">معاينة محلية</span>}</div>
          <Link className="btn small ghost" href="/">رجوع للمجلدات</Link>
        </div>
      </header>

      <main className="wrap" style={{ paddingBottom: 100 }}>
        <section className="hero">
          <h2>{session.title || 'جلسة بلا عنوان'}</h2>
          <p>{session.task_text}</p>
          <div className="hero-row">
            <span className="chip gold">{session.rounds} جولات</span>
            <span className="chip">{session.member_keys.length} أعضاء</span>
            <span className="chip">{session.status === 'draft' ? 'مسودة' : session.status === 'done' ? 'مكتملة' : 'جارية'}</span>
            {session.started_at && <span className="chip">بدأت {fmt(session.started_at)}</span>}
          </div>
        </section>

        <div className="members" style={{ marginBottom: 12 }}>
          {session.member_keys.map((k) => {
            const m = memberByKey(k); if (!m) return null;
            const has = answersInRound.has(k);
            return (
              <span key={k} className="member" style={{ ['--mc' as any]: m.color }} aria-pressed={has}>
                <span className="dot" />{m.name}<span className="chip" style={{ marginInlineStart: 4 }}>{has ? 'ردّ' : 'بانتظار الوكيل'}</span>
              </span>
            );
          })}
        </div>

        {!rounds.length ? (
          <div className="card">
            <h3>لم تبدأ الجلسة بعد</h3>
            <p className="hint">عند البدء تُنشأ الجولة ٠ وتُرسل مهامها إلى الوكيل عبر جدول jobs، ويظهر رد كل عضو هنا عند وصوله. يمكنك دائمًا لصق رد يدويًا بدل الوكيل.</p>
            <button className="btn primary" onClick={start} disabled={busy}>ابدأ الجلسة</button>
          </div>
        ) : (
          <>
            {rounds.map((r) => (
              <section key={r.id} style={{ marginTop: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <h3 style={{ fontSize: 14, color: 'var(--gold)', margin: 0 }}>{r.kind === 'round0' ? 'الجولة ٠ — آراء مستقلة' : `الجولة ${r.idx} — مناظرة`}</h3>
                  <span className="chip">{msgs.filter((m) => m.round_id === r.id).length}/{session.member_keys.length}</span>
                </div>
                {session.member_keys.map((k) => {
                  const m = memberByKey(k); if (!m) return null;
                  const msg = msgs.find((x) => x.round_id === r.id && x.member_key === k);
                  return (
                    <div key={k} className="card" style={{ ['--mc' as any]: m.color, borderInlineStart: `3px solid ${m.color}`, marginBottom: 8, padding: 12 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <b style={{ fontSize: 13 }}>{m.name}</b>
                        <span className="chip">{msg ? (msg.source_mode === 'manual' ? 'يدوي' : 'وكيل') : 'بانتظار الوكيل'}</span>
                        {msg?.confidence && <span className="chip">{CONF[msg.confidence] ?? msg.confidence}</span>}
                        {msg && <span className="chip">{fmt(msg.captured_at)}</span>}
                        <span style={{ flex: 1 }} />
                        {!msg && r.id === currentRound?.id && (
                          <button className="btn small ghost" onClick={() => { setPaste({ roundId: r.id, memberKey: k }); setPasteText(''); }}>لصق رد يدوي</button>
                        )}
                      </div>
                      {msg && <p style={{ fontSize: 13, color: '#dbe4f2', margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{msg.content}</p>}
                      {msg && Array.isArray(msg.sources) && msg.sources.length > 0 && (
                        <p className="hint" style={{ marginTop: 6 }}>المصادر: {msg.sources.join(' · ')}</p>
                      )}
                    </div>
                  );
                })}
              </section>
            ))}

            <div className="card no-print" style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {canNext && <button className="btn primary" onClick={nextRound} disabled={busy}>الجولة التالية ({currentRound!.idx + 1})</button>}
              {!complete && <span className="hint">بانتظار {session.member_keys.length - answersInRound.size} ردًا في هذه الجولة.</span>}
              {complete && currentRound!.idx >= session.rounds && <button className="btn primary" onClick={makeReport} disabled={busy}>أنشئ التقرير النهائي</button>}
              {report && <button className="btn" onClick={() => window.print()}>تصدير PDF</button>}
            </div>
          </>
        )}

        <Attachments sessionId={session.id} items={atts} onChange={() => void load(session.id)} say={say} />

        {report && (
          <section className="card" id="report" style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>التقرير النهائي</h3>
              <span style={{ flex: 1 }} />
              <button className="btn small no-print" onClick={() => window.print()}>تصدير PDF</button>
              <button className="btn small ghost no-print" onClick={() => { void navigator.clipboard?.writeText(report); say('نُسخ التقرير.', 'ok'); }}>نسخ</button>
            </div>
            <pre className="report-body">{report}</pre>
          </section>
        )}
      </main>

      {paste && (
        <Sheet title={`لصق رد ${memberByKey(paste.memberKey)?.name ?? ''}`} onClose={() => setPaste(null)}>
          <p className="hint">استخدم هذا المسار عند تعذّر الوكيل. النص يُحفظ كما هو مع وسم «يدوي».</p>
          <textarea className="area" style={{ minHeight: 160 }} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="الصق رد العضو هنا…" />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn primary" onClick={submitPaste} disabled={busy || !pasteText.trim()}>حفظ</button>
            <button className="btn ghost" onClick={() => setPaste(null)}>إلغاء</button>
          </div>
        </Sheet>
      )}

      {toast && <div className="toast"><div className={toast.k ?? ''}>{toast.m}</div></div>}
    </>
  );
}
