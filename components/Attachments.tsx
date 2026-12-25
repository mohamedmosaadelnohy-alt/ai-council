'use client';
import { useEffect, useRef, useState } from 'react';
import type { Attachment } from '@/lib/types2';
import * as store2 from '@/lib/store2';

const STATUS: Record<string, string> = {
  pending: 'بانتظار المعالجة', transcribing: 'جارٍ التفريغ', reviewing: 'قيد المراجعة',
  ready: 'جاهزة للاعتماد', approved: 'معتمدة', failed: 'فشلت', cleaned: 'نُظّفت الملفات'
};

function Countdown({ at, paused, onDone }: { at: string | null; paused: boolean; onDone: () => void }) {
  const [left, setLeft] = useState<number>(0);
  useEffect(() => {
    if (!at) { setLeft(0); return; }
    const tick = () => {
      const s = Math.max(0, Math.round((new Date(at).getTime() - Date.now()) / 1000));
      setLeft(paused ? s : s);
      if (s === 0) onDone();
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [at, paused, onDone]);
  if (!at) return null;
  return <span className="chip gold">{paused ? 'العدّاد موقوف · ' : 'اعتماد تلقائي بعد '}{left} ث</span>;
}

export function Attachments({ sessionId, items, onChange, say, open, onToggle }: {
  sessionId: string; items: Attachment[]; onChange: () => void; say: (m: string, k?: 'ok' | 'err') => void;
  open?: boolean; onToggle?: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [openState, setOpenState] = useState(false);
  const isOpen = open ?? openState;
  const toggle = onToggle ?? (() => setOpenState((v) => !v));
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  async function guard(fn: () => Promise<void>, okMsg: string) {
    setBusy(true);
    try { await fn(); await onChange(); say(okMsg, 'ok'); }
    catch (e: any) { say(e?.message ?? 'تعذّرت العملية', 'err'); }
    finally { setBusy(false); }
  }

  return (
    <section id="attachments" className={`collapse${isOpen ? ' open' : ''}`}>
      <button className="collapse-head" aria-expanded={isOpen} onClick={toggle}>
        <h3>المرفقات والمراجعة المزدوجة</h3>
        <span className="chip">{items.length}</span>
        <span className="chev">⌄</span>
      </button>

      {isOpen && (
      <div className="collapse-body">
        {items.length > 0 && <div style={{ display: 'flex', marginBottom: 10 }}>
          <button className="btn small ghost" disabled={busy} onClick={() => guard(async () => {
            const n = await store2.cleanupAttachments(sessionId); say(`نُظّفت ملفات ${n} مرفق. النص المعتمد باقٍ.`, 'ok');
          }, 'تم التنظيف')}>تنظيف المرفقات وتوفير المساحة</button>
        </div>}

      <div className="row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <button className="btn small" onClick={() => fileRef.current?.click()} disabled={busy}>رفع ملف</button>
        {/* v65-11: زرار «رفع ملف» مستندات بس — والصور من زر «صور من المعرض» في الشريط الموحّد */}
        <input ref={fileRef} type="file" hidden accept=".pdf,.doc,.docx,.txt,.csv,.xlsx,.zip" onChange={(e) => {
          const f = e.target.files?.[0]; if (!f) return;
          void guard(() => store2.uploadAttachment(sessionId, f), 'رُفع الملف وأُرسل للتفريغ.');
          e.target.value = '';
        }} />
        <input className="input" style={{ maxWidth: 190 }} placeholder="اسم الرابط أو الفيديو" value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} />
        <input className="input" style={{ maxWidth: 240 }} dir="ltr" placeholder="رابط Drive أو YouTube" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
        <button className="btn small ghost" disabled={busy || !linkUrl.trim()} onClick={() => guard(async () => {
          const isVideo = /youtu|drive\.google|vimeo/i.test(linkUrl);
          await store2.addLinkAttachment(sessionId, { kind: isVideo ? 'video' : 'link', source: /youtu/i.test(linkUrl) ? 'youtube' : /drive/i.test(linkUrl) ? 'drive' : 'link', title: linkTitle || linkUrl, url: linkUrl });
          setLinkTitle(''); setLinkUrl('');
        }, 'أُضيف الرابط وأُرسل للمعالجة.')}>إضافة رابط</button>
      </div>

      <div className="row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        <input className="input" style={{ maxWidth: 320 }} placeholder="ابحث عن فيديو بالاسم أو الوصف (بحث ذكي)" value={searchQ} onChange={(e) => setSearchQ(e.target.value)} />
        <button className="btn small ghost" disabled={busy || searchQ.trim().length < 3} onClick={() => guard(async () => {
          await store2.requestVideoSearch(sessionId, searchQ.trim()); setSearchQ('');
        }, 'أُرسل طلب البحث الذكي عن الفيديو.')}>بحث ذكي عن فيديو</button>
        <span className="hint">البحث والتفريغ ينفّذهما الوكيل عبر الجسر، ويظهران هنا عند وصولهما.</span>
      </div>

      {items.length === 0 ? <p className="hint">لا مرفقات بعد.</p> : items.map((a) => {
        /* v64: مرفقات رسايل الشات للقراءة بس — مفيش صف في session_attachments يتعمل عليه إجراء */
        const fromChat = a.id.startsWith('chat:');
        return (
        <div key={a.id} className="card" style={{ background: 'rgba(9,16,28,.6)', marginBottom: 10, padding: 13 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="chip gold">{a.kind}</span>
            <b style={{ fontSize: 13 }}>{a.title || a.url || a.kind}</b>
            {fromChat && <span className="chip">من الشات</span>}
            <span className="chip">{STATUS[a.status] ?? a.status}</span>
            {a.status === 'ready' && <Countdown at={a.auto_approve_at} paused={a.timer_paused} onDone={onChange} />}
            {a.approved_by === 'auto' && <span className="chip ok">اعتماد تلقائي</span>}
            {a.approved_by === 'user' && <span className="chip ok">اعتماد يدوي</span>}
            <span style={{ flex: 1 }} />
            {a.url && <a className="btn small ghost" href={a.url} target="_blank" rel="noreferrer">فتح</a>}
          </div>

          {(a.instinct_transcript || a.gemini_review) && (
            <details className="more" style={{ marginTop: 8, border: '1px solid var(--line)', borderRadius: 10, padding: '8px 11px' }}>
              <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--muted)' }}>النسختان: تفريغ Instinct ومراجعة Gemini</summary>
              <div style={{ marginTop: 8, display: 'grid', gap: 8 }}>
                <div><span className="chip">Instinct</span><p style={{ fontSize: 12.5, color: '#d6e0ef', margin: '5px 0 0', whiteSpace: 'pre-wrap' }}>{a.instinct_transcript || '—'}</p></div>
                <div><span className="chip ok">Gemini</span><p style={{ fontSize: 12.5, color: '#d6e0ef', margin: '5px 0 0', whiteSpace: 'pre-wrap' }}>{a.gemini_review || '—'}</p></div>
                <div><span className="chip gold">النسخة المعتمدة</span><p style={{ fontSize: 12.5, color: '#fff', margin: '5px 0 0', whiteSpace: 'pre-wrap' }}>{a.final_text || '—'}</p></div>
              </div>
            </details>
          )}

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 9 }}>
            {a.status === 'ready' && !fromChat && (
              <>
                <button className="btn small primary" disabled={busy} onClick={() => guard(() => store2.approveAttachment(a.id), 'اعتُمدت النسخة.')}>اعتماد وإرسال الآن</button>
                <button className="btn small ghost" disabled={busy} onClick={() => guard(() => store2.setTimerPaused(a.id, !a.timer_paused), a.timer_paused ? 'استؤنف العدّاد.' : 'أُوقف العدّاد مؤقتًا.')}>
                  {a.timer_paused ? 'استئناف العدّاد' : 'إيقاف مؤقت للعدّاد'}
                </button>
              </>
            )}
            {!fromChat && (
            <button className="btn small ghost" onClick={() => { setEditing(editing === a.id ? null : a.id); setEditText(a.final_text || a.gemini_review || a.instinct_transcript || ''); }}>
              تعديل النسخة
            </button>
            )}
          </div>

          {editing === a.id && (
            <div style={{ marginTop: 9 }}>
              <textarea className="area" style={{ minHeight: 90 }} value={editText} onChange={(e) => setEditText(e.target.value)} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button className="btn small primary" disabled={busy || !editText.trim()} onClick={() => guard(async () => {
                  await store2.approveAttachment(a.id, editText.trim()); setEditing(null);
                }, 'حُفظت النسخة المعدّلة واعتُمدت.')}>حفظ واعتماد</button>
                <button className="btn small ghost" onClick={() => setEditing(null)}>إلغاء</button>
              </div>
            </div>
          )}
        </div>
        );
      })}
      </div>
      )}
    </section>
  );
}
