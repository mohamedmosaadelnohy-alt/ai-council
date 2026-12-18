'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Attachments } from '@/components/Attachments';
import { Sheet } from '@/components/Sheet';
import { memberByKey } from '@/lib/types';
import { AccountMenu } from '@/components/AccountMenu';
import { supabase } from '@/lib/supabase';
import type { SessionRow } from '@/lib/types';
import type { Attachment, Msg, Round } from '@/lib/types2';
import * as store2 from '@/lib/store2';
import { deriveTitle, isDerivedTitle } from '@/lib/title';
import { isDemo } from '@/lib/store';

type Mode = 'full' | 'chat';
type Honesty = 'balanced' | 'strict';

const fmt = (iso?: string | null) => {
  if (!iso) return '';
  try { return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)); }
  catch { return ''; }
};
const CONF: Record<string, string> = { confirmed: 'مؤكد', estimated: 'تقديري', needs_check: 'يحتاج تحقق' };
const MODE_LABEL: Record<Mode, string> = { full: 'المجلس الشامل', chat: 'الدردشة الجماعية' };

/** اقتراح Gemini الهادئ: يعتمد على شكل المهمة لا على تخمين مزاج. */
function suggestMode(task: string, rounds: number): Mode {
  const t = task || '';
  const conversational = /فيديو|عنوان|سكربت|محتوى|تصميم|قصة|نص|رسالة|إعلان/.test(t);
  const structural = /قرار|ميزانية|مقارنة|خطة|تكلفة|أرقام|اختيار|جدوى/.test(t);
  if (conversational && !structural) return 'chat';
  if (structural && !conversational) return 'full';
  return rounds > 2 ? 'full' : 'chat';
}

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
  const [starting, setStarting] = useState(false);
  const [demo, setDemo] = useState(false);
  const [mode, setMode] = useState<Mode>('full');
  const [honesty, setHonesty] = useState<Honesty>('balanced');
  const [dismissed, setDismissed] = useState(false);
  const [guide, setGuide] = useState<{ intent: 'guide' | 'critique' } | null>(null);
  const [guideText, setGuideText] = useState('');

  const say = (m: string, k?: 'ok' | 'err') => { setToast({ m, k }); window.setTimeout(() => setToast(null), 3600); };

  useEffect(() => {
    setDemo(isDemo());
    const q = new URLSearchParams(window.location.search).get('id');
    setId(q);
    if (q) {
      setMode((localStorage.getItem('ai-council-mode-' + q) as Mode) || 'full');
      setHonesty((localStorage.getItem('ai-council-honesty-' + q) as Honesty) || 'balanced');
    }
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
    const map = new Map<string, Msg>();
    if (!currentRound) return map;
    msgs.filter((m) => m.round_id === currentRound.id).forEach((m) => map.set(m.member_key, m));
    return map;
  }, [msgs, currentRound]);
  const answeredEarlier = useCallback((k: string) => msgs.some((m) => m.member_key === k), [msgs]);
  const complete = session ? session.member_keys.every((k) => answersInRound.has(k)) : false;
  const canNext = complete && currentRound && session ? currentRound.idx < session.rounds : false;
  const suggestion = useMemo(() => (session ? suggestMode(session.task_text, session.rounds) : 'full'), [session]);

  function switchMode(next: Mode) {
    setMode(next);
    if (id) localStorage.setItem('ai-council-mode-' + id, next);
  }
  function switchHonesty(next: Honesty) {
    setHonesty(next);
    if (id) localStorage.setItem('ai-council-honesty-' + id, next);
  }

  async function start() {
    if (!session) return;
    setStarting(true);
    try { await store2.startEngine(session); await load(session.id); say('بدأت الجلسة، وأُرسلت مهام الجولة ٠ إلى الوكيل.', 'ok'); }
    catch (e: any) { say(e?.message ?? 'تعذر البدء', 'err'); } finally { setStarting(false); }
  }

  async function nextRound(guidance?: string) {
    if (!session) return;
    setBusy(true);
    try {
      await store2.addRound(session, (currentRound?.idx ?? 0) + 1, msgs, { honesty, guidance });
      await load(session.id);
      say(guidance ? 'بدأت جولة بتوجيهك.' : 'بدأت الجولة التالية.', 'ok');
    } catch (e: any) { say(e?.message ?? 'تعذر الانتقال', 'err'); } finally { setBusy(false); }
  }

  async function makeReport() {
    if (!session) return;
    setBusy(true);
    try {
      const md = store2.buildReportMarkdown(session, msgs, atts);
      await store2.saveReport(session.id, md); setReport(md); say('أُنشئ التقرير وحُفظ.', 'ok');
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
      <div className="card"><h3>{err ?? 'جلسة غير موجودة'}</h3><p className="hint">ارجع إلى قائمة الجلسات واختر جلسة.</p><Link className="btn" href="/">رجوع</Link></div>
    </div>
  );

  return (
    <>
      <header className="topbar no-print">
        <div className="wrap topbar-in">
          <div className="brand"><div className="crest">م</div>{demo && <span className="demo-badge">معاينة محلية</span>}</div>
          <Link className="btn small ghost" href="/">رجوع</Link>
          <AccountMenu email={null} demo={demo} onSignOut={async () => {
            if (demo) { window.location.href = '/'; return; }
            await supabase?.auth.signOut(); window.location.href = '/';
          }} />
        </div>
      </header>

      <main className="wrap" style={{ paddingBottom: 110 }}>
        <section className="hero">
          <h2>{isDerivedTitle(session.title, session.task_text) ? deriveTitle(session.task_text, 64) : (session.title || 'جلسة بلا عنوان')}</h2>
          {!isDerivedTitle(session.title, session.task_text) && <p>{session.task_text}</p>}
          <div className="hero-row">
            <span className="chip gold">{session.rounds} جولات</span>
            <span className="chip">{session.member_keys.length} أعضاء</span>
            <span className="chip">{session.status === 'draft' ? 'مسودة' : session.status === 'done' ? 'مكتملة' : 'جارية'}</span>
            {session.started_at && <span className="chip">بدأت {fmt(session.started_at)}</span>}
          </div>
        </section>

        <div className="modeswitch" role="tablist" aria-label="وضع العرض">
          {(['full', 'chat'] as Mode[]).map((m) => (
            <button key={m} role="tab" aria-pressed={mode === m} onClick={() => switchMode(m)}>{MODE_LABEL[m]}</button>
          ))}
        </div>

        {suggestion !== mode && !dismissed && rounds.length > 0 && (
          <div className="suggest">
            <span className="chip gold">اقتراح</span>
            <span><b>Gemini Pro</b>: وضع {MODE_LABEL[suggestion]} أنسب لموضوع الجلسة.</span>
            <button className="btn small primary" onClick={() => {
              switchMode(suggestion); setDismissed(true);
              say('تم التحويل إلى وضع ' + MODE_LABEL[suggestion], 'ok');
            }}>موافق</button>
            <button className="x" aria-label="إخفاء الاقتراح" onClick={() => setDismissed(true)}>✕</button>
          </div>
        )}

        <div className="card" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: 12 }}>
          <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>درجة الصراحة</span>
          <div className="seg" style={{ maxWidth: 320 }}>
            <button aria-pressed={honesty === 'balanced'} onClick={() => switchHonesty('balanced')}>متوازن</button>
            <button aria-pressed={honesty === 'strict'} onClick={() => switchHonesty('strict')}>الحقيقة الصارمة</button>
          </div>
          <span className="hint">تُحقن في برومبت كل عضو. الصارم يضيف محامي الشيطان عند الإجماع.</span>
        </div>

        <div className="members memberstrip" style={{ margin: '12px 0' }}>
          {session.member_keys.map((k) => {
            const m = memberByKey(k); if (!m) return null;
            const has = answersInRound.has(k);
            const label = has ? 'ردّ في هذه الجولة' : (answeredEarlier(k) ? 'ردّ في جولة سابقة' : 'بانتظار الوكيل');
            return (
              <span key={k} className="member" style={{ ['--mc' as any]: m.color }} aria-pressed={has}>
                <span className="dot" />{m.name}<span className="chip" style={{ marginInlineStart: 4 }}>{label}</span>
              </span>
            );
          })}
        </div>

        {!rounds.length ? (
          <div className="card">
            <h3>لم تبدأ الجلسة بعد</h3>
            <p className="hint">عند البدء تُنشأ الجولة ٠ العمياء وتُرسل مهامها إلى الوكيل. يمكنك لصق رد يدويًا بدل الوكيل في أي وقت.</p>
            <button className="btn primary" onClick={start} disabled={starting}>
              {starting ? <><span className="spin" /> جارٍ البدء…</> : 'ابدأ الجلسة'}
            </button>
          </div>
        ) : mode === 'full' ? (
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
                    <div key={k} className="card" style={{ borderInlineStart: `3px solid ${m.color}`, marginBottom: 8, padding: 12 }}>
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
                      {msg && <p className="reply">{msg.content}</p>}
                      {msg && Array.isArray(msg.sources) && msg.sources.length > 0 && (
                        <p className="hint" style={{ marginTop: 6 }}>المصادر: {msg.sources.join(' · ')}</p>
                      )}
                    </div>
                  );
                })}
              </section>
            ))}
          </>
        ) : (
          <div className="chat">
            {msgs.length === 0 && <p className="hint">لا رسائل بعد.</p>}
            {msgs.map((m) => {
              const mm = memberByKey(m.member_key);
              return (
                <div key={m.id} className="bubble">
                  <div className="who"><span className="dot" style={{ background: mm?.color ?? 'var(--gold)' }} />{mm?.name ?? m.member_key}<span className="chip">{m.source_mode === 'manual' ? 'يدوي' : 'وكيل'}</span></div>
                  <div className="txt">{m.content}</div>
                  {Array.isArray(m.sources) && m.sources.length > 0 && <div className="src">المصادر: {m.sources.join(' · ')}</div>}
                </div>
              );
            })}
            {currentRound && !complete && (
              <p className="hint">بانتظار {session.member_keys.length - answersInRound.size} ردًا في هذه الجولة.</p>
            )}
          </div>
        )}

        {rounds.length > 0 && answersInRound.size > 0 && (
          <div className="card no-print" style={{ marginTop: 14 }}>
            <div className="round-tools">
              {canNext && <button className="btn primary" onClick={() => nextRound()} disabled={busy}>الجولة التالية ({currentRound!.idx + 1})</button>}
              <button className="btn" onClick={() => { setGuide({ intent: 'guide' }); setGuideText(''); }}>وجّه النقاش</button>
              <button className="btn" onClick={() => { setGuide({ intent: 'critique' }); setGuideText(''); }}>اختبروا رأيي وانتقدوه</button>
              {complete && currentRound!.idx >= session.rounds && <button className="btn primary" onClick={makeReport} disabled={busy}>أنشئ التقرير النهائي</button>}
              {report && <button className="btn ghost" onClick={() => window.print()}>تصدير PDF</button>}
            </div>
            {!complete && <p className="hint" style={{ marginTop: 8 }}>توجيه النقاش أو نقد رأيك يفتح جولة جديدة فورًا، ولا يمس ردود الجولة الحالية.</p>}
          </div>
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

      {guide && (
        <Sheet title={guide.intent === 'guide' ? 'وجّه النقاش' : 'اختبروا رأيي وانتقدوه'} onClose={() => setGuide(null)}>
          <p className="hint">
            {guide.intent === 'guide'
              ? 'اكتب ما تريد أن يناقشه المجلس في الجولة القادمة: نقطة أهملتها، رقم تريد التحقق منه، أو زاوية تريد فحصها.'
              : 'اكتب رأيك. يُرسل بوصفه فرضية للاختبار والنقد، لا أمرًا بالموافقة، ولن يُجامل عليه أي عضو.'}
          </p>
          <textarea className="area" style={{ minHeight: 150 }} value={guideText} onChange={(e) => setGuideText(e.target.value)}
                    placeholder={guide.intent === 'guide' ? 'مثال: ناقشوا تكلفة الوقت لا المال فقط…' : 'مثال: أرى أن فيديو واحد أسبوعيًا أفضل…'} />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn primary" disabled={busy || guideText.trim().length < 3} onClick={async () => {
              const text = guide.intent === 'critique' ? `المستخدم يعرض رأيه التالي للاختبار والنقد: «${guideText.trim()}»` : guideText.trim();
              const intent = guide.intent; setGuide(null); setGuideText('');
              await nextRound(text);
              if (intent === 'critique') say('أُرسل رأيك للاختبار في جولة جديدة.', 'ok');
            }}>أرسل وابدأ جولة</button>
            <button className="btn ghost" onClick={() => setGuide(null)}>إلغاء</button>
          </div>
        </Sheet>
      )}

      {toast && <div className="toast"><div className={toast.k ?? ''}>{toast.m}</div></div>}
    </>
  );
}
