'use client';
/* شات المجلس الحي: أقرب ما يكون لجروب تليجرام حقيقي.
   - شريط حالة: عدد الأعضاء والمتصلين، ولما حد يشتغل يتحول لمؤشر كتابة بالأسماء.
   - حالة اتصال حقيقية لكل عضو من جدول المهام (running = يكتب، queued = بانتظار، failed = غير متصل).
   - رسائلي بلون ذهبي في الجهة المقابلة مع التوقيت وعلامات الحالة (🕒 / ✓ / ✓✓).
   - فقاعات الأعضاء: صورة واسم ملون ودور وتوقيت ونقطة اتصال، مع «رد» لاقتباس رسالة.
   - شريط كتابة سفلي ثابت: خانة + إرسال + «حسم الرئيس».
   كل الحالة محسوبة من بيانات الجلسة على الجهاز — الشات نفسه مش بيعمل أي طلب. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey, MEMBERS } from '@/lib/types';
import { plainText, plainLines, cut } from '@/lib/views';
import * as store2 from '@/lib/store2';
import type { Job, Msg, Round } from '@/lib/types2';

const time = (iso?: string | null) => {
  if (!iso) return '';
  try { return new Intl.DateTimeFormat('ar-EG', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso)); } catch { return ''; }
};

type Live = 'typing' | 'waiting' | 'offline' | 'online' | 'unknown';

/** حالة العضو الحقيقية من آخر مهمة له — ولو مفيش بيانات خالص: «غير معروف» مش «متصل» */
function liveOf(jobs: Job[], key: string): Live {
  const mine = jobs.filter((j) => j.member_key === key);
  if (mine.length) {
    const last = mine[mine.length - 1];
    if (last.status === 'running') return 'typing';
    if (last.status === 'queued') return 'waiting';
    if (last.status === 'failed' || last.status === 'needs_human' || last.status === 'cancelled') return 'offline';
    if (last.status === 'done') return 'online';
  }
  // مفيش أي مهمة للعضو = الحالة غير معروفة (مينفعش نفترض إنه متصل)
  return 'unknown';
}

const LIVE_LABEL: Record<Live, string> = {
  typing: 'يكتب الآن', waiting: 'بانتظار دوره', offline: 'غير متصل', online: 'متصل', unknown: 'غير معروف'
};

/** أقرب عضو مذكور في النص (للاقتباس التلقائي) */
function quotedMember(text: string, self: string): string | null {
  const t = plainText(text);
  for (const m of MEMBERS) {
    if (m.key === self) continue;
    if (t.includes(m.name) || t.includes(m.ar)) return m.key;
  }
  return null;
}

/** الأعضاء المذكورين بـ @ في النص — أساس التوجيه الذكي */
function mentionedKeys(raw: string, keys: string[]): string[] {
  const text = raw.replace(/[\u2066\u2069]/g, '');
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const out: string[] = [];
  for (const k of keys) {
    const m = memberByKey(k);
    if (!m) continue;
    const byName = new RegExp('@\\s*' + esc(m.name), 'i').test(text);
    const byAr = !!m.ar && text.includes('@' + m.ar);
    if (byName || byAr) out.push(k);
  }
  return out;
}

/** عزل علامة @ وحدها جوه خانة الكتابة عشان مايتقلبش وسط النص العربي */
function isoAt(v: string): string {
  return v.replace(/[\u2066\u2069]/g, '').replace(/@[^\u0600-\u06FF@]*/g, (m) => {
    const core = m.replace(/\s+$/, '');
    return '\u2066' + core + '\u2069' + m.slice(core.length);
  });
}
const stripIso = (v: string) => v.replace(/[\u2066\u2069]/g, '');

/** يعزل @الاسم اتجاهيًا عشان علامة @ مايتقلبش وسط النص العربي */
function isoMentions(t: string): string {
  let out = t;
  for (const m of MEMBERS) out = out.split('@' + m.name).join('\u2066@' + m.name + '\u2069');
  return out;
}

type SentMsg = { id: string; sid?: string | null; roundId: string | null; text: string; at: string; quote?: string | null; quoteId?: string | null; targets?: string[]; edited?: boolean };

/** صف السيرفر → شكل الواجهة */
function fromRow(r: store2.ChatRow): SentMsg {
  return {
    id: r.id, sid: r.id, roundId: r.round_id, text: r.body, at: r.created_at,
    quote: r.quote_member, quoteId: r.quote_id, targets: r.targets ?? [], edited: !!r.edited_at
  };
}

export function TelegramChat({ rounds, msgs, taskText, memberKeys, jobs, sessionId, onSend, onUndo, onFinal, busy, offline }: {
  rounds: Round[];
  msgs: Msg[];
  taskText: string;
  memberKeys: string[];
  jobs: Job[];
  sessionId: string;
  onSend: (text: string, targets?: string[]) => Promise<void> | void;
  onUndo?: (roundId: string | null) => Promise<'ok' | 'answered' | 'none'>;
  onFinal: () => void;
  busy: boolean;
  offline: boolean;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [sent, setSent] = useState<SentMsg[]>([]);
  const storeKey = `ai-council-chat-${sessionId}`;
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number } | null>(null);
  const dragRef = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const longRef = useRef<number | null>(null);
  const [editText, setEditText] = useState('');
  const [note, setNote] = useState('');

  // المصدر الأساسي: القاعدة. النسخة المحلية للقراءة بس لو الطلب فشل (أوفلاين)
  useEffect(() => {
    let alive = true;
    (async () => {
      const rows = await store2.listChat(sessionId);
      if (!alive) return;
      if (rows && rows.length) {
        const mapped = rows.map(fromRow);
        setSent(mapped);
        try { localStorage.setItem(storeKey, JSON.stringify(mapped.slice(-40))); } catch { /* ignore */ }
        return;
      }
      if (rows && !rows.length) { setSent([]); return; } // السيرفر شغال ومفيش رسائل
      try {
        const raw = localStorage.getItem(storeKey);
        setSent(raw ? (JSON.parse(raw) as SentMsg[]) : []);
      } catch { setSent([]); }
    })();
    return () => { alive = false; };
  }, [storeKey, sessionId]);

  const ordered = useMemo(() => [...msgs].sort((a, b) => (a.captured_at < b.captured_at ? -1 : 1)), [msgs]);
  const live = useMemo(() => Object.fromEntries(memberKeys.map((k) => [k, liveOf(jobs, k)])) as Record<string, Live>, [jobs, memberKeys]);
  const typing = memberKeys.filter((k) => live[k] === 'typing');
  const onlineCount = memberKeys.filter((k) => live[k] === 'online' || live[k] === 'typing').length;
  const unknownCount = memberKeys.filter((k) => live[k] === 'unknown').length;
  const offlineCount = memberKeys.filter((k) => live[k] === 'offline').length;
  const allOnline = memberKeys.length > 0 && onlineCount === memberKeys.length;
  // التوجيه الذكي: كل @اسم في الخانة بيحدد مين المطلوب منه رد
  const targets = useMemo(() => mentionedKeys(draft, memberKeys), [draft, memberKeys]);
  const acMatch = /@([^@]*)$/.exec(stripIso(draft));
  const acList = useMemo(() => {
    if (!acMatch) return [];
    const q = acMatch[1].trim().toLowerCase();
    return memberKeys
      .map((k) => memberByKey(k))
      .filter((m): m is NonNullable<typeof m> => !!m)
      .filter((m) => !q || m.name.toLowerCase().startsWith(q) || (m.ar ?? '').startsWith(q) || m.name.toLowerCase().includes(q))
      .slice(0, 5);
  }, [acMatch?.[1], memberKeys]);

  // دمج رسائلي المحفوظة محليًا مع ردود الأعضاء في خط زمني واحد
  const timeline = useMemo(() => {
    const items: ({ kind: 'msg'; at: string; m: Msg } | { kind: 'me'; at: string; s: SentMsg })[] = [
      ...ordered.map((m) => ({ kind: 'msg' as const, at: m.captured_at, m })),
      ...sent.map((s) => ({ kind: 'me' as const, at: s.at, s }))
    ];
    return items.sort((a, b) => (a.at < b.at ? -1 : 1));
  }, [ordered, sent]);

  const roundOf = (id: string | null) => rounds.find((r) => r.id === id) ?? null;
  const roundLabel = (r: Round | null) => (r?.kind === 'round0' ? 'الطرح الأول' : r?.kind === 'final' ? 'قرار الحسم' : `الجولة ${(r?.idx ?? 0) + 1}`);

  /** علامات الحالة: 🕒 لسه، ✓ اتبعت للوكيل، ✓✓ وصل الرد */
  const ticksOf = (s: SentMsg) => {
    if (!s.roundId) return '🕒';
    const answered = ordered.some((m) => m.round_id === s.roundId);
    if (answered) return '✓✓';
    const hasJob = jobs.some((j) => j.round_id === s.roundId);
    return hasJob ? '✓' : '🕒';
  };

  /** هزة خفيفة على الموبايل بس */
  function haptic() {
    try { if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(8); } catch { /* ignore */ }
  }

  function startReply(m: Msg) {
    setReplyTo(m);
    haptic();
    boxRef.current?.focus();
  }

  /** السحب للرد: مقاومة ناعمة لحد ٦٠px، وأول ما تعدي الحد الفقاعة ترجع والاقتباس يفتح */
  function onDown(e: React.PointerEvent, m: Msg) {
    if (e.pointerType === 'mouse') {
      if (longRef.current) window.clearTimeout(longRef.current);
      longRef.current = window.setTimeout(() => startReply(m), 550);
      return;
    }
    dragRef.current = { id: m.id, x: e.clientX, y: e.clientY, moved: false };
  }
  function onMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dy) > Math.abs(dx) + 4) { dragRef.current = null; setDrag(null); return; }
    if (Math.abs(dx) < 8) return;
    d.moved = true;
    const pull = Math.sign(dx) * Math.min(60, Math.pow(Math.abs(dx), 0.9));
    setDrag({ id: d.id, dx: pull });
  }
  function onUp(e: React.PointerEvent, m: Msg) {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) >= 48) startReply(m);
  }
  function cancelLong() { if (longRef.current) { window.clearTimeout(longRef.current); longRef.current = null; } }

  function persist(next: SentMsg[]) {
    setSent(next);
    try { localStorage.setItem(storeKey, JSON.stringify(next.slice(-40))); } catch { /* ignore */ }
  }

  async function send() {
    const text = stripIso(draft).trim();
    if (!text || busy || offline) return;
    const roundId = rounds.length ? rounds[rounds.length - 1].id : null;
    const to = targets.length ? targets : undefined;
    const payload = replyTo ? `ردًا على ${memberByKey(replyTo.member_key)?.name ?? replyTo.member_key}: «${cut(plainText(replyTo.content), 90)}»\n${text}` : text;
    const entry: SentMsg = {
      id: 'me-' + Date.now(), roundId, text, at: new Date().toISOString(),
      quote: replyTo ? (memberByKey(replyTo.member_key)?.name ?? replyTo.member_key) : null, targets: to
    };
    setDraft(''); setReplyTo(null); setNote('');
    persist([...sent, entry]);
    // الحفظ على السيرفر (مصدر الحقيقة) — لو فشل تفضل النسخة المحلية للقراءة
    const saved = await store2.addChat(sessionId, {
      body: stripIso(text), roundId, targets: to ?? [],
      quote: replyTo ? { id: replyTo.id, member: replyTo.member_key, text: cut(plainText(replyTo.content), 90) } : null
    });
    if (saved) {
      persist([...sent, { ...entry, id: saved.id, sid: saved.id, at: saved.created_at }]);
    } else {
      setNote('الرسالة محفوظة على الجهاز بس — مفيش اتصال بالسيرفر دلوقتي.');
    }
    try { await onSend(payload, to); } catch { /* الرسالة محفوظة بالفعل */ }
  }

  async function saveEdit(id: string) {
    const clean = stripIso(editText).trim();
    if (!clean) return;
    const ok = await store2.editChat(id, clean);
    persist(sent.map((x) => (x.id === id ? { ...x, text: clean, edited: true } : x)));
    setEditing(null); setEditText('');
    if (!ok) setNote('التعديل محفوظ على الجهاز بس — السيرفر مش متاح.');
  }

  async function undo(s: SentMsg) {
    const res = onUndo ? await onUndo(s.roundId) : 'none';
    if (res === 'answered') { setNote('مش هينفع تراجع — وصلت ردود على التوجيه ده.'); return; }
    await store2.deleteChat(s.id);
    persist(sent.filter((x) => x.id !== s.id));
    setNote(res === 'ok' ? 'اتلغى التوجيه.' : '');
  }

  function pick(m: { name: string }) {
    setDraft((d) => stripIso(d).replace(/@([^@]*)$/, '\u2066@' + m.name + '\u2069 '));
    boxRef.current?.focus();
  }

  function mention(name: string) {
    const tag = '\u2066@' + name + '\u2069 ';
    setDraft((d) => (d.endsWith(' ') || !d ? d + tag : d + ' ' + tag));
    boxRef.current?.focus();
  }

  if (!ordered.length && !sent.length) return <p className="hint" style={{ marginTop: 12 }}>لا ردود بعد — اكتب أول رسالة أو ابدأ الجولة.</p>;

  return (
    <div className="tg">
      {/* شريط الحالة العلوي */}
      <div className="tg-head">
        <div className="tg-title">
          <span className={`tg-dot${allOnline ? '' : ' part'}`} aria-hidden />
          <b>المجلس</b>
          <span className="chip num" dir="ltr">{memberKeys.length}</span>
          <span className="chip">
            {allOnline
              ? 'كل الأعضاء متصلون'
              : unknownCount === memberKeys.length
                ? 'الحالة غير معروفة'
                : <>
                    <span className="num" dir="ltr">{onlineCount}</span> متصل
                    {unknownCount ? <> · <span className="num" dir="ltr">{unknownCount}</span> غير معروف</> : null}
                    {offlineCount ? <> · <span className="num" dir="ltr">{offlineCount}</span> غير متصل</> : null}
                  </>}
          </span>
        </div>
        <p className="tg-live">
          {typing.length
            ? <><span className="tg-typing"><i /><i /><i /></span>{typing.map((k) => memberByKey(k)?.name ?? k).join(' و ')} {typing.length === 1 ? 'يكتب الآن…' : 'يكتبون الآن…'}</>
            : <span className="tg-sub">{cut(plainText(taskText), 110)}</span>}
        </p>
        <div className="tg-chips" role="list">
          {memberKeys.map((k) => {
            const m = memberByKey(k);
            if (!m) return null;
            const l = live[k];
            return (
              <button key={k} type="button" role="listitem" className={`tg-chip ${l}`} style={{ ['--mc' as any]: m.color }}
                      title={`${m.name} — ${LIVE_LABEL[l]}`} onClick={() => mention(m.name)}>
                <MemberLogo k={k} size={14} />
                <span>{m.name}</span>
                <i className={`tg-cdot ${l}`} aria-hidden />
                <em>{LIVE_LABEL[l]}</em>
              </button>
            );
          })}
        </div>
      </div>

      {timeline.map((it, i) => {
        const prev = timeline[i - 1];
        if (it.kind === 'me') {
          const s = it.s;
          return (
            <div key={s.id} className="tg-me">
              <div className="tg-me-b">
                {s.quote && <div className="tg-me-q">↩ {s.quote}</div>}
                <p className="tg-me-tx">{isoMentions(plainLines(s.text))}</p>
                {editing === s.id ? (
                  <div className="tg-edit">
                    <textarea rows={2} value={editText} onChange={(e) => setEditText(e.target.value)} />
                    <div className="tg-edit-b">
                      <button type="button" onClick={() => void saveEdit(s.id)}>حفظ</button>
                      <button type="button" className="ghost" onClick={() => { setEditing(null); setEditText(''); }}>إلغاء</button>
                    </div>
                  </div>
                ) : (
                  <div className="tg-me-a">
                    <button type="button" onClick={() => { setEditing(s.id); setEditText(s.text); }}>تعديل</button>
                    <button type="button" onClick={() => void undo(s)}>تراجع</button>
                  </div>
                )}
                <div className="tg-me-f">
                  {s.targets?.length ? <span className="tg-to">{s.targets.map((k) => memberByKey(k)?.name ?? k).join(' · ')}</span> : null}
                  {s.edited ? <span className="tg-ed">معدّلة</span> : null}
                  <span>{time(s.at)}</span><span className="tg-ticks" aria-label="حالة الرسالة">{ticksOf(s)}</span>
                </div>
              </div>
            </div>
          );
        }
        const m = it.m;
        const mm = memberByKey(m.member_key);
        const r = roundOf(m.round_id);
        const newRound = !prev || (prev.kind === 'msg' ? prev.m.round_id : prev.s.roundId) !== m.round_id;
        const newRun = !prev || prev.kind !== 'msg' || prev.m.member_key !== m.member_key;
        const q = quotedMember(m.content, m.member_key);
        const qMsg = q ? [...ordered].reverse().find((x) => x.member_key === q && x.captured_at < m.captured_at) : null;
        const isOpen = !!open[m.id];
        const l = live[m.member_key] ?? 'online';
        return (
          <div key={m.id}>
            {newRound && <div className="tg-sep"><span>{roundLabel(r)}</span></div>}
            <div className={`tg-msg${newRun ? ' run' : ''}${drag?.id === m.id ? ' dragging' : ''}`}
                 style={{ ['--mc' as any]: mm?.color ?? 'var(--gold)' }}
                 onPointerDown={(e) => onDown(e, m)}
                 onPointerMove={onMove}
                 onPointerUp={(e) => onUp(e, m)}
                 onPointerCancel={() => { dragRef.current = null; setDrag(null); cancelLong(); }}
                 onDoubleClick={() => startReply(m)}
                 onContextMenu={(e) => { e.preventDefault(); startReply(m); }}>
              <span className={`tg-swipe-ico${drag?.id === m.id ? ' on' : ''}`} aria-hidden>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
                     strokeLinecap="round" strokeLinejoin="round"><path d="M9 7L4 12l5 5" /><path d="M4 12h9a6 6 0 0 1 6 6v1" /></svg>
              </span>
              <div className="tg-av">
                {newRun ? <span className="tg-avb"><MemberLogo k={m.member_key} size={18} /><i className={`tg-cdot ${l}`} aria-hidden /></span> : null}
              </div>
              <div className="tg-bubble" style={drag?.id === m.id ? { transform: `translateX(${drag.dx}px)` } : undefined}>
                {newRun && (
                  <div className="tg-name">
                    <b>{mm?.name ?? m.member_key}</b>
                    <span className="tg-tag">{mm?.tag}</span>
                    <span className={`tg-conn ${l}`} title={LIVE_LABEL[l]} aria-label={LIVE_LABEL[l]} />
                    <span className="tg-time">{time(m.captured_at)}</span>
                  </div>
                )}
                {qMsg && (
                  <div className="tg-quote" style={{ ['--qc' as any]: memberByKey(qMsg.member_key)?.color ?? 'var(--gold)' }}>
                    <b>{memberByKey(qMsg.member_key)?.name}</b>
                    <span>{cut(plainText(qMsg.content), 70)}</span>
                  </div>
                )}
                <p className={`tg-tx${isOpen ? ' open' : ''}`}>{isoMentions(plainLines(m.content))}</p>
                <div className="tg-actions">
                  {plainLines(m.content).length > 260 && (
                    <button className="tg-more" onClick={() => setOpen((o) => ({ ...o, [m.id]: !isOpen }))}>{isOpen ? 'عرض أقل' : 'عرض المزيد'}</button>
                  )}
                  <span style={{ flex: 1 }} />
                  <span className="tg-hintswipe">اسحب للرد</span>
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {/* شريط الكتابة السفلي */}
      <div className="tg-composer">
        {replyTo && (
          <div className="tg-qbar">
            <span>رد على <b>{memberByKey(replyTo.member_key)?.name ?? replyTo.member_key}</b>: {cut(plainText(replyTo.content), 48)}</span>
            <button aria-label="إلغاء الاقتباس" onClick={() => setReplyTo(null)}>✕</button>
          </div>
        )}
        {acList.length ? (
          <div className="tg-ac">
            {acList.map((m) => (
              <button key={m.key} type="button" onClick={() => pick(m)}>
                <MemberLogo k={m.key} size={13} /><span>{m.name}</span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="tg-route">
          {targets.length ? (
            <>
              <span>يوجَّه إلى</span>
              {targets.map((k) => (
                <b key={k} style={{ ['--mc' as any]: memberByKey(k)?.color ?? 'var(--gold)' }}>{memberByKey(k)?.name ?? k}</b>
              ))}
              <span className="tg-route-n">الباقي مش هيرد</span>
            </>
          ) : (
            <span className="tg-route-all">إلى كل الأعضاء — اكتب @اسم لتوجيه عضو بعينه</span>
          )}
          {note ? <span className="tg-note">{note}</span> : null}
        </div>
        <div className="tg-crow">
          <textarea ref={boxRef} className="tg-input" rows={1} value={draft} placeholder="اكتب توجيهك للمجلس…"
                    onChange={(e) => setDraft(isoAt(e.target.value))}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />
          <button className="tg-send" aria-label="إرسال" disabled={!draft.trim() || busy || offline} onClick={() => void send()}>
            {busy ? <span className="spin" /> : '➤'}
          </button>
          <button className="tg-crown" aria-label="حسم الرئيس" onClick={onFinal} title="حسم الرئيس">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
                 strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M3 8l4.2 3.2L12 5l4.8 6.2L21 8l-1.6 10.2H4.6L3 8z" /><path d="M4.6 18.2h14.8" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
