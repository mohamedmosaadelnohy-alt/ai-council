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

type SentMsg = { id: string; roundId: string | null; text: string; at: string; quote?: string | null };

export function TelegramChat({ rounds, msgs, taskText, memberKeys, jobs, sessionId, onSend, onFinal, busy, offline }: {
  rounds: Round[];
  msgs: Msg[];
  taskText: string;
  memberKeys: string[];
  jobs: Job[];
  sessionId: string;
  onSend: (text: string) => Promise<void> | void;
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

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storeKey);
      setSent(raw ? (JSON.parse(raw) as SentMsg[]) : []);
    } catch { setSent([]); }
  }, [storeKey]);

  const ordered = useMemo(() => [...msgs].sort((a, b) => (a.captured_at < b.captured_at ? -1 : 1)), [msgs]);
  const live = useMemo(() => Object.fromEntries(memberKeys.map((k) => [k, liveOf(jobs, k)])) as Record<string, Live>, [jobs, memberKeys]);
  const typing = memberKeys.filter((k) => live[k] === 'typing');
  const onlineCount = memberKeys.filter((k) => live[k] === 'online' || live[k] === 'typing').length;
  const unknownCount = memberKeys.filter((k) => live[k] === 'unknown').length;
  const offlineCount = memberKeys.filter((k) => live[k] === 'offline').length;
  const allOnline = memberKeys.length > 0 && onlineCount === memberKeys.length;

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

  async function send() {
    const text = draft.trim();
    if (!text || busy || offline) return;
    const roundId = rounds.length ? rounds[rounds.length - 1].id : null;
    const payload = replyTo ? `ردًا على ${memberByKey(replyTo.member_key)?.name ?? replyTo.member_key}: «${cut(plainText(replyTo.content), 90)}»\n${text}` : text;
    const entry: SentMsg = { id: 'me-' + Date.now(), roundId, text, at: new Date().toISOString(), quote: replyTo ? (memberByKey(replyTo.member_key)?.name ?? replyTo.member_key) : null };
    setDraft(''); setReplyTo(null);
    try { await onSend(payload); } catch { /* الرسالة محفوظة محليًا على أي حال */ }
    const next = [...sent, entry];
    setSent(next);
    try { localStorage.setItem(storeKey, JSON.stringify(next.slice(-40))); } catch { /* ignore */ }
  }

  function mention(name: string) {
    setDraft((d) => (d.endsWith(' ') || !d ? d + '@' + name + ' ' : d + ' @' + name + ' '));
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
                <p className="tg-me-tx">{plainLines(s.text)}</p>
                <div className="tg-me-f"><span>{time(s.at)}</span><span className="tg-ticks" aria-label="حالة الرسالة">{ticksOf(s)}</span></div>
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
            <div className={`tg-msg${newRun ? ' run' : ''}`} style={{ ['--mc' as any]: mm?.color ?? 'var(--gold)' }}>
              <div className="tg-av">
                {newRun ? <span className="tg-avb"><MemberLogo k={m.member_key} size={18} /><i className={`tg-cdot ${l}`} aria-hidden /></span> : null}
              </div>
              <div className="tg-bubble">
                {newRun && (
                  <div className="tg-name">
                    <b>{mm?.name ?? m.member_key}</b>
                    <span className="tg-tag">{mm?.tag}</span>
                    <span className={`tg-conn ${l}`}>{LIVE_LABEL[l]}</span>
                    <span className="tg-time">{time(m.captured_at)}</span>
                  </div>
                )}
                {qMsg && (
                  <div className="tg-quote" style={{ ['--qc' as any]: memberByKey(qMsg.member_key)?.color ?? 'var(--gold)' }}>
                    <b>{memberByKey(qMsg.member_key)?.name}</b>
                    <span>{cut(plainText(qMsg.content), 70)}</span>
                  </div>
                )}
                <p className={`tg-tx${isOpen ? ' open' : ''}`}>{plainLines(m.content)}</p>
                <div className="tg-actions">
                  {plainLines(m.content).length > 260 && (
                    <button className="tg-more" onClick={() => setOpen((o) => ({ ...o, [m.id]: !isOpen }))}>{isOpen ? 'عرض أقل' : 'عرض المزيد'}</button>
                  )}
                  <span style={{ flex: 1 }} />
                  <button className="tg-reply" onClick={() => { setReplyTo(m); boxRef.current?.focus(); }}>رد</button>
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
        <div className="tg-crow">
          <textarea ref={boxRef} className="tg-input" rows={1} value={draft} placeholder="اكتب توجيهك للمجلس…"
                    onChange={(e) => setDraft(e.target.value)}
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
