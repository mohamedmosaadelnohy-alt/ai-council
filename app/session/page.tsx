'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { Attachments } from '@/components/Attachments';
import { Sheet } from '@/components/Sheet';
import { memberByKey } from '@/lib/types';
import { AccountMenu } from '@/components/AccountMenu';
import { supabase } from '@/lib/supabase';
import type { SessionRow } from '@/lib/types';
import type { Attachment, Job, Msg, Round } from '@/lib/types2';
import * as store2 from '@/lib/store2';
import { deriveTitle, isDerivedTitle } from '@/lib/title';
import { isDemo } from '@/lib/store';
import { LockButton } from '@/components/LockButton';
import { MemberLogo } from '@/components/MemberLogo';
import { useLock } from '@/lib/lock';
import * as vault from '@/lib/vault';
import { Markdown, plain, cardParts } from '@/lib/md';
import { PushToggle } from '@/components/PushToggle';
import { PasswordBox } from '@/components/PasswordBox';
import { peekShare, takeShare, cleanShareParams, rememberLastSession } from '@/lib/share';
import * as offline from '@/lib/offline';
import { sinceLabel } from '@/lib/time';
import { TelegramChat } from '@/components/views/TelegramChat';
import { msgCode } from '@/lib/prompt';
import { cut } from '@/lib/chattext';

type Honesty = 'balanced' | 'strict';
/** رقم نسخة الـservice worker — بيتغيّر مع public/sw.js */
const SW_VERSION = 'v47';
type View = 'compare' | 'thread' | 'vs' | 'consensus' | 'table' | 'chat';

const fmt = (iso?: string | null) => {
  if (!iso) return '';
  try { return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)); }
  catch { return ''; }
};
const CONF: Record<string, string> = { confirmed: 'مؤكد', estimated: 'تقديري', needs_check: 'يحتاج تحقق' };

/** اقتراح Gemini الهادئ: يعتمد على شكل المهمة لا على تخمين مزاج. */
function suggestView(task: string, rounds: number): View {
  const t = task || '';
  const conversational = /فيديو|عنوان|سكربت|محتوى|تصميم|قصة|نص|رسالة|إعلان/.test(t);
  const structural = /قرار|ميزانية|مقارنة|خطة|تكلفة|أرقام|اختيار|جدوى/.test(t);
  if (conversational && !structural) return 'thread';
  if (structural && !conversational) return 'compare';
  return rounds > 2 ? 'compare' : 'thread';
}

const VIEWS: { key: View; label: string }[] = [
  { key: 'chat', label: 'شات تليجرام' },
  { key: 'compare', label: 'مقارنة متوازية' },
  { key: 'thread', label: 'نقاش متسلسل' },
  { key: 'vs', label: 'مواجهة الحسم VS' },
  { key: 'consensus', label: 'قائمة التوافق' },
  { key: 'table', label: 'طاولة المجلس' }
];
const VIEW_LABEL: Record<View, string> = VIEWS.reduce((acc, v) => ({ ...acc, [v.key]: v.label }), {} as Record<View, string>);

const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const ar = (x: number) => String(x).split('').map((d) => AR_DIGITS[Number(d)] ?? d).join('');
/** اسم مختصر للتبويب فقط (لا يغيّر اسم العضو في الكروت): «Gemini Pro» -> «Gemini» */
const tabName = (name: string) => name.replace(/\s+Pro$/i, '');

/** عنوان الكارت: أول جملة من الرد، مقصوصة عند حدّ كلمة */
function headline(text: string): string {
  const flat = (text || '').replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  const m = flat.match(/^(.{20,90}?[.؟!؛])\s/);
  const head = m ? m[1] : flat;
  if (head.length <= 90) return head;
  const cut = head.slice(0, 90);
  const sp = cut.lastIndexOf(' ');
  return (sp > 40 ? cut.slice(0, sp) : cut).replace(/[\s،,.;:]+$/, '') + '…';
}
const excerpt = (text: string, n = 56) => {
  const flat = (text || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= n) return flat;
  const cut = flat.slice(0, n);
  const sp = cut.lastIndexOf(' ');
  return (sp > 20 ? cut.slice(0, sp) : cut).replace(/[\s،,.;:]+$/, '') + '…';
};

/** حالة العضو: من الردود والمهام الحقيقية، بلا تخمين */
function memberState(key: string, roundMsgs: Msg[], jobs: Job[]): { label: string; tone: 'done' | 'live' | 'wait' } {
  if (roundMsgs.some((m) => m.member_key === key)) return { label: 'ردّ ✓', tone: 'done' };
  const job = jobs.find((j) => j.member_key === key && (j.status === 'running' || j.status === 'queued'));
  if (job?.status === 'running') return { label: 'يكتب…', tone: 'live' };
  if (job?.status === 'queued') return { label: 'بانتظار', tone: 'wait' };
  return { label: 'جاهز', tone: 'wait' };
}

type IconName = 'crown' | 'moon' | 'paper' | 'gear' | 'scales' | 'up' | 'down';
/** أيقونات SVG خفيفة بدل الإيموجي (الإيموجي بيطلع مربع على أجهزة بدون خط إيموجي) */
function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  if (name === 'crown') return (
    <svg {...common}><path d="M3 8l4.2 3.2L12 5l4.8 6.2L21 8l-1.6 10.2H4.6L3 8z" /><path d="M4.6 18.2h14.8" /></svg>
  );
  if (name === 'moon') return (
    <svg {...common}><path d="M20.5 14.4A8.6 8.6 0 0 1 9.6 3.5 8.6 8.6 0 1 0 20.5 14.4z" /></svg>
  );
  if (name === 'paper') return (
    <svg {...common}><path d="M6 3.5h8.5L19 8v12.5H6z" /><path d="M14.2 3.6V8H19" /><path d="M9 12.5h7M9 16h5" /></svg>
  );
  if (name === 'down') return (
    <svg {...common}><path d="M6 9.5l6 6 6-6" /></svg>
  );
  if (name === 'up') return (
    <svg {...common}><path d="M6 14.5l6-6 6 6" /></svg>
  );
  if (name === 'gear') return (
    <svg {...common}><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v2.4M12 18.8v2.4M4.5 12H2.1M21.9 12h-2.4M6.4 6.4 4.7 4.7M19.3 19.3l-1.7-1.7M6.4 17.6l-1.7 1.7M19.3 4.7l-1.7 1.7" /></svg>
  );
  return (
    <svg {...common}><path d="M12 3.5v16M5 19.5h14M7 8.5h10M7 8.5l-2.6 6h5.2L7 8.5zM17 8.5l-2.6 6h5.2L17 8.5z" /></svg>
  );
}

/** شريط المراحل: مشتق من حالة الجلسة الحقيقية */
function Stepper({ phase }: { phase: number }) {
  const steps = ['الطرح', 'المناظرة', 'التعديل', 'القرار النهائي'];
  return (
    <div className="stepper" aria-label="مراحل الجلسة">
      {steps.map((s, i) => {
        const n = i + 1;
        const state = n < phase ? 'done' : n === phase ? 'now' : 'next';
        return (
          <span key={s} className={`step ${state}`}>
            <span className="step-n">{state === 'done' ? '✓' : state === 'now' ? '◉' : '○'}</span>
            <span className="step-l">{ar(n)}: {s}</span>
            {n < steps.length && <span className="step-a">←</span>}
          </span>
        );
      })}
    </div>
  );
}

/** صف الأفاتارات: إطار مضيء بلون العضو + دوره + حالته الحقيقية */
function Avatars({ memberKeys, roundMsgs, jobs }: { memberKeys: string[]; roundMsgs: Msg[]; jobs: Job[] }) {
  return (
    <div className="avatars" role="list">
      {memberKeys.map((k) => {
        const m = memberByKey(k); if (!m) return null;
        const st = memberState(k, roundMsgs, jobs);
        return (
          <div key={k} className="av" role="listitem" style={{ ['--mc' as any]: m.color }}>
            <span className="av-ring"><MemberLogo k={k} size={22} /></span>
            <span className="av-n">{tabName(m.name)}</span>
            <span className="av-r">{m.tag}</span>
            <span className={`av-s ${st.tone}`}>{st.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/** مؤشر الاكتمال: رقم حقيقي من الردود، لا نسبة توافق مخترعة */
function CompletionBar({ answered, total, done, since, nowMs }: { answered: number; total: number; done?: boolean; since?: string | null; nowMs?: number }) {
  const pct = total ? Math.round((answered / total) * 100) : 0;
  const elapsed = since ? sinceLabel(since, nowMs ?? Date.now()) : '';
  return (
    <div className="consensus">
      <div className="consensus-t">
        <span>اكتمال الجولة: {ar(answered)} من {ar(total)}</span>
        <b className="cpct">{ar(pct)}٪</b>
        <span className="chip">
          {pct === 100 || done ? `ردّ ${ar(answered)}/${ar(total)}` : `ردّ ${ar(answered)}/${ar(total)}`}
          {elapsed ? ` • منذ ${elapsed}` : ''}
        </span>
      </div>
      <div className="cbar"><span style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/** كارت الرد الزجاجي */
function GlassCard({ memberKey, msg, round, isCurrent, isActive, expanded, onToggle, onPaste }: {
  memberKey: string; msg?: Msg; round: Round; isCurrent: boolean; isActive: boolean;
  expanded: boolean; onToggle: () => void;
  onPaste: (roundId: string, memberKey: string) => void;
}) {
  const m = memberByKey(memberKey);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);

  // نقيس الفايض في الوضع المطوي فقط، فنعرف نظهر «عرض المزيد» والتدرج ولا لأ
  useEffect(() => {
    if (expanded) return;
    const el = bodyRef.current;
    if (!el) return;
    const check = () => setOverflowing(el.scrollHeight > el.clientHeight + 6);
    check();
    const t = window.setTimeout(check, 160);
    return () => window.clearTimeout(t);
  }, [msg?.id, expanded]);

  if (!m) return null;
  const sources: string[] = msg && Array.isArray(msg.sources) ? msg.sources : [];
  const parts = msg ? cardParts(msg.content) : { title: '', body: '' };
  return (
    <article className={`gcard${isActive ? ' on' : ''}${expanded ? ' expanded' : ''}`} style={{ ['--mc' as any]: m.color }}
             data-member={m.key} id={`gcard-${m.key}`}>
      <header className="gcard-h">
        <span className="gdot" />
        <div className="gcard-t">
          <b>رأي {m.name} • {m.tag}</b>
          <span className="chip">{msg ? `ردّ • ${round.kind === 'round0' ? 'الطرح الأول' : `الجولة ${ar(round.idx)}`}` : 'بانتظار'}</span>
        </div>
      </header>

      {msg ? (
        <>
          <div className="gcard-scroll" ref={bodyRef}>
            <h4 className="gcard-title">{parts.title}</h4>
            {parts.body ? (
              <details className="acc" open>
                <summary><span>✓</span> الرؤية الأساسية</summary>
                <Markdown className="acc-b" text={parts.body} />
              </details>
            ) : null}
            {expanded && (
              <>
                <details className="acc">
                  <summary><span>▾</span> المصادر والدليل{sources.length ? ` • ${ar(sources.length)}` : ''}</summary>
                  <div className="acc-b">{sources.length ? sources.join(' · ') : 'لا مصادر مذكورة في هذا الرد.'}</div>
                </details>
                <details className="acc">
                  <summary><span>▾</span> درجة الثقة</summary>
                  <div className="acc-b">{CONF[msg.confidence ?? ''] ?? 'غير محددة'} — {msg.source_mode === 'manual' ? 'رد يدوي' : 'رد الوكيل'}.</div>
                </details>
              </>
            )}
            {overflowing && !expanded && <span className="gcard-fade" aria-hidden />}
          </div>
          {overflowing && (
            <button className="more-btn" onClick={onToggle} aria-expanded={expanded}>
              {expanded ? 'عرض أقل ▴' : 'عرض المزيد ▾'}
            </button>
          )}
          <footer className="gcard-f">
            <span>درجة الثقة: {CONF[msg.confidence ?? ''] ?? '—'}</span>
            <span>•</span>
            <span>{msg.source_mode === 'manual' ? 'يدوي' : 'وكيل'}</span>
            <span>•</span>
            <span>{fmt(msg.captured_at)}</span>
          </footer>
        </>
      ) : (
        <div className="gcard-empty">
          <p>بانتظار رد {m.name} في هذه الجولة.</p>
          {isCurrent && <button className="btn small ghost" onClick={() => onPaste(round.id, memberKey)}>لصق رد يدوي</button>}
        </div>
      )}
    </article>
  );
}

/** جولة واحدة في وضع المقارنة: تبويبات + سحب أفقي + نقاط تصفح */
function RoundStrip({ round, memberKeys, msgs, jobs, currentRoundId, onPaste }: {
  round: Round; memberKeys: string[]; msgs: Msg[]; jobs: Job[]; currentRoundId: string | null;
  onPaste: (roundId: string, memberKey: string) => void;
}) {
  const [active, setActive] = useState(0);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const cards = useRef<(HTMLDivElement | null)[]>([]);
  const raf = useRef(0);
  const n = memberKeys.length;

  // لما يتغيّر العضو المعروض (سحب أو تاب) الكارت المفتوح يرجع يطوي
  useEffect(() => { setOpenKey(null); }, [active]);
  const answered = msgs.filter((m) => m.round_id === round.id).length;

  const measure = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const box = strip.getBoundingClientRect();
    const mid = box.left + box.width / 2;
    let best = 0;
    let bestD = Number.POSITIVE_INFINITY;
    cards.current.forEach((el, i) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      const d = Math.abs(r.left + r.width / 2 - mid);
      if (d < bestD) { bestD = d; best = i; }
    });
    setActive(best);
  }, []);

  useEffect(() => { measure(); }, [measure, n]);
  useEffect(() => () => { if (raf.current) window.cancelAnimationFrame(raf.current); }, []);

  function onScroll() {
    if (raf.current) return;
    raf.current = window.requestAnimationFrame(() => { raf.current = 0; measure(); });
  }
  function go(i: number) {
    const strip = stripRef.current;
    const el = cards.current[i];
    if (!strip || !el) return;
    const s = strip.getBoundingClientRect();
    const c = el.getBoundingClientRect();
    strip.scrollBy({ left: (c.left + c.width / 2) - (s.left + s.width / 2), behavior: 'smooth' });
    setActive(i);
  }

  return (
    <section className="round">
      <div className="rhead">
        <h3>{round.kind === 'round0' ? 'الطرح الأول — آراء مستقلة' : `الجولة ${ar(round.idx)} — مناظرة`}</h3>
        <span className="chip">{answered}/{n}</span>
        <span style={{ flex: 1 }} />
        <span className="rnum" aria-label={`العضو ${active + 1} من ${n}`}>{ar(active + 1)}/{ar(n)}</span>
      </div>

      <div className="rtabs" role="tablist" aria-label="أعضاء الجولة">
        {memberKeys.map((k, i) => {
          const m = memberByKey(k); if (!m) return null;
          return (
            <button key={k} role="tab" aria-selected={i === active} className={`rtab${i === active ? ' on' : ''}`}
                    style={{ ['--mc' as any]: m.color }} onClick={() => go(i)} title={m.name}>{tabName(m.name)}</button>
          );
        })}
      </div>

      <div className="rstrip" ref={stripRef} onScroll={onScroll}>
        {memberKeys.map((k, i) => {
          const msg = msgs.find((x) => x.round_id === round.id && x.member_key === k);
          return (
            <div key={k} ref={(el) => { cards.current[i] = el; }} className="rslot">
              <GlassCard memberKey={k} msg={msg} round={round} isCurrent={round.id === currentRoundId}
                         isActive={i === active} expanded={openKey === k}
                         onToggle={() => setOpenKey(openKey === k ? null : k)} onPaste={onPaste} />
            </div>
          );
        })}
      </div>

      <div className="dots" role="tablist" aria-label="نقاط التصفح">
        {memberKeys.map((k, i) => (
          <button key={k} role="tab" aria-selected={i === active} aria-label={`العضو ${i + 1}`}
                  className={`dot-btn${i === active ? ' on' : ''}`} onClick={() => go(i)} />
        ))}
      </div>
      <p className="swipe-hint">← اسحب للمقارنة بين الأعضاء →</p>
    </section>
  );
}

/** نقاش متسلسل: كل الردود بالترتيب الزمني */
function ThreadView({ rounds, msgs }: { rounds: Round[]; msgs: Msg[] }) {
  const ordered = [...msgs].sort((a, b) => (a.captured_at < b.captured_at ? -1 : 1));
  if (!ordered.length) return <p className="hint" style={{ marginTop: 12 }}>لا ردود بعد.</p>;
  return (
    <div className="thread">
      {ordered.map((m) => {
        const mm = memberByKey(m.member_key);
        const r = rounds.find((x) => x.id === m.round_id);
        return (
          <article key={m.id} className="titem" style={{ ['--mc' as any]: mm?.color ?? 'var(--gold)' }}>
            <div className="titem-h">
              <span className="gdot" />
              <b>{mm?.name ?? m.member_key}</b>
              {r && <span className="chip">{r.kind === 'round0' ? 'الطرح الأول' : `الجولة ${ar(r.idx)}`}</span>}
              <span className="chip">{m.source_mode === 'manual' ? 'يدوي' : 'وكيل'}</span>
              <span style={{ flex: 1 }} />
              <span className="hint" style={{ margin: 0 }}>{fmt(m.captured_at)}</span>
            </div>
            <Markdown className="reply" text={m.content} />
          </article>
        );
      })}
    </div>
  );
}

/** مواجهة الحسم: عضوان جنبًا إلى جنب في الجولة الحالية */
function VsView({ round, memberKeys, msgs }: { round: Round | null; memberKeys: string[]; msgs: Msg[] }) {
  if (!round) return <p className="hint" style={{ marginTop: 12 }}>لم تبدأ الجولة بعد.</p>;
  const answered = memberKeys.filter((k) => msgs.some((m) => m.round_id === round.id && m.member_key === k));
  const pair = (answered.length >= 2 ? answered : memberKeys).slice(0, 2);
  const c1 = memberByKey(pair[0])?.color ?? 'var(--gold)';
  const c2 = memberByKey(pair[1])?.color ?? 'var(--gold)';
  return (
    <div className="vs" style={{ ['--c1' as any]: c1, ['--c2' as any]: c2 }}>
      {pair.map((k) => {
        const m = memberByKey(k); if (!m) return null;
        const msg = msgs.find((x) => x.round_id === round.id && x.member_key === k);
        return (
          <div key={k} className="vs-side" style={{ ['--mc' as any]: m.color }}>
            <div className="vs-h"><span className="gdot" /><b>{m.name}</b><span className="chip">{m.tag}</span></div>
            {msg ? (
              <>
                <p className="vs-title">{headline(plain(msg.content))}</p>
                <p className="reply" style={{ fontSize: 13.5 }}>{excerpt(plain(msg.content), 240)}</p>
                <div className="gcard-f"><span>{CONF[msg.confidence ?? ''] ?? '—'}</span><span>•</span><span>{fmt(msg.captured_at)}</span></div>
              </>
            ) : <p className="hint">بانتظار الرد.</p>}
          </div>
        );
      })}
      {pair.length === 2 && <span className="vs-badge" aria-hidden>VS</span>}
    </div>
  );
}

/** قائمة التوافق: صف لكل عضو بما لديه فعلًا (ثقة، مصادر، مقتطف) */
function ConsensusView({ round, memberKeys, msgs, jobs }: { round: Round | null; memberKeys: string[]; msgs: Msg[]; jobs: Job[] }) {
  const roundMsgs = round ? msgs.filter((m) => m.round_id === round.id) : [];
  return (
    <div className="clist">
      {memberKeys.map((k) => {
        const m = memberByKey(k); if (!m) return null;
        const msg = roundMsgs.find((x) => x.member_key === k);
        const st = memberState(k, roundMsgs, jobs);
        const src = msg && Array.isArray(msg.sources) ? msg.sources.length : 0;
        return (
          <div key={k} className="crow" style={{ ['--mc' as any]: m.color }}>
            <span className="gdot" />
            <b>{m.name}</b>
            <span className="chip">{m.tag}</span>
            <span className={`av-s ${st.tone}`}>{st.label}</span>
            <span style={{ flex: 1 }} />
            {msg ? <span className="crow-open" aria-label="عرض الرد">←</span> : <span className="hint" style={{ margin: 0 }}>—</span>}
          </div>
        );
      })}
      {roundMsgs.length === 0 && <p className="hint">لا ردود في هذه الجولة بعد.</p>}
    </div>
  );
}

/** طاولة المجلس: طاولة دائرية زجاجية + كراسي مديرين + موجات على العضو المختار فقط */
function RoundTableView({ round, memberKeys, msgs, title }: {
  round: Round | null; memberKeys: string[]; msgs: Msg[]; title: string;
}) {
  const [sel, setSel] = useState(0);
  if (!round) return <p className="hint" style={{ marginTop: 12 }}>لم تبدأ الجولة بعد.</p>;
  const n = memberKeys.length;
  // عجلة الحظ: الحلقة تلف عشان العضو المختار يجي مكان القمة (زاوية ‎-90)
  const rot = -(360 / n) * Math.min(sel, n - 1);
  const roundMsgs = msgs.filter((m) => m.round_id === round.id);
  const activeKey = memberKeys[Math.min(sel, n - 1)];
  const active = memberByKey(activeKey);
  const msg = roundMsgs.find((m) => m.member_key === activeKey);
  const sources: string[] = msg && Array.isArray(msg.sources) ? msg.sources : [];

  return (
    <section className="rtablewrap">
      <div className="rtable" style={{ ['--n' as any]: n }}>
        <svg className="rtable-svg" viewBox="0 0 200 200" aria-hidden>
          <defs>
            <radialGradient id="tglass" cx="36%" cy="26%" r="82%">
              <stop offset="0%" stopColor="rgba(255,255,255,.18)" />
              <stop offset="52%" stopColor="rgba(28,34,46,.94)" />
              <stop offset="100%" stopColor="rgba(13,17,24,.98)" />
            </radialGradient>
          </defs>
          <circle cx="100" cy="100" r="68" fill="url(#tglass)" stroke="rgba(212,175,55,.55)" strokeWidth="1.3" />
          <ellipse cx="100" cy="74" rx="38" ry="13" fill="rgba(255,255,255,.06)" />
        </svg>

        <span className="rtable-notch" aria-hidden />
        <div className="rtable-ring" style={{ transform: `rotate(${rot}deg)` }}>
          {memberKeys.map((k, i) => {
            const m = memberByKey(k); if (!m) return null;
            const a = (360 / n) * i - 90;
            const rad = (a * Math.PI) / 180;
            const cx = 50 + 34 * Math.cos(rad);
            const cy = 50 + 34 * Math.sin(rad);
            const on = i === sel;
            const answered = roundMsgs.some((x) => x.member_key === k);
            return (
              <button key={k} type="button" title={m.name} aria-pressed={on}
                      className={`seat${on ? ' on' : ''}${answered ? ' done' : ''}`}
                      style={{ left: `${cx}%`, top: `${cy}%`, ['--mc' as any]: m.color,
                               transform: `translate(-50%,-50%) rotate(${-rot}deg) scale(${on ? 1.16 : 1})` }}
                      onClick={() => setSel(i)}>
                {on && <><span className="ring" /><span className="ring d2" /></>}
                <span className="seat-i"><MemberLogo k={k} size={17} /></span>
                <span className="seat-n">{tabName(m.name)}</span>
              </button>
            );
          })}
        </div>

        <div className="rtable-disc">
          <span className="rtable-kicker">طاولة المجلس</span>
          <b className="rtable-topic">{excerpt(title, 60)}</b>
          <span className="rtable-round">{round.kind === 'round0' ? 'الطرح الأول' : `الجولة ${ar(round.idx)}`} • {ar(roundMsgs.length)}/{ar(n)}</span>
        </div>
      </div>

      <div className="rtable-panel" style={{ ['--mc' as any]: active?.color ?? 'var(--gold)' }}>
        <div className="rtable-panel-h">
          <span className="gdot" />
          <b>{active?.name ?? ''}</b>
          <span className="chip">{active?.tag ?? ''}</span>
          <span className="chip">{msg ? 'ردّ' : 'بانتظار'}</span>
          <span style={{ flex: 1 }} />
          {msg && <span className="hint" style={{ margin: 0 }}>{CONF[msg.confidence ?? ''] ?? '—'}</span>}
        </div>
        {msg ? (
          <>
            <p className="rtable-title">{headline(plain(msg.content))}</p>
            <Markdown className="reply" text={msg.content} />
            {sources.length > 0 && <p className="hint" style={{ marginTop: 6 }}>المصادر: {sources.join(' · ')}</p>}
          </>
        ) : <p className="hint" style={{ marginTop: 8 }}>بانتظار رد {active?.name} في هذه الجولة.</p>}
      </div>
    </section>
  );
}

export default function SessionPage() {
  const [id, setId] = useState<string | null>(null);
  const [session, setSession] = useState<SessionRow | null>(null);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [report, setReport] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<{ m: string; k?: 'ok' | 'err' } | null>(null);
  const [paste, setPaste] = useState<{ roundId: string; memberKey: string } | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [demo, setDemo] = useState(false);
  const [view, setView] = useState<View>('chat');
  const [honesty, setHonesty] = useState<Honesty>('balanced');
  const [dismissed, setDismissed] = useState(false);
  const [guide, setGuide] = useState<{ intent: 'guide' | 'critique' } | null>(null);
  const [guideText, setGuideText] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatSheet, setChatSheet] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [titleBusy, setTitleBusy] = useState(false);
  const [netOffline, setNetOffline] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [focusMember, setFocusMember] = useState<string | null>(null);
  const offlineMode = netOffline || fromCache;
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [attOpen, setAttOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'warm'>('dark');
  const [zoom, setZoom] = useState<'sm' | 'md' | 'lg'>('md');
  const [finalJobMember, setFinalJobMember] = useState<string | null>(null);
  const [finalOpen, setFinalOpen] = useState(false);
  const [finalText, setFinalText] = useState('');
  const [finalMember, setFinalMember] = useState('instinct');
  const [priv, setPriv] = useState<vault.PrivFlags>({ incognito: false, neutral: false });
  const [inVault, setInVault] = useState(false);
  const lock = useLock();
  const flags: store2.JobFlags = { incognito: priv.incognito, neutral: priv.neutral };

  const say = (m: string, k?: 'ok' | 'err') => { setToast({ m, k }); window.setTimeout(() => setToast(null), 3600); };

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    setDemo(isDemo());
    const q = new URLSearchParams(window.location.search).get('id');
    setId(q);
    if (q) {
      // v46: الشات هو الافتراضي عند فتح أي جلسة
      setView('chat');
      setHonesty((localStorage.getItem('ai-council-honesty-' + q) as Honesty) || 'balanced');
    }
    if (q) setPriv(vault.getPriv(q));
    setTheme((localStorage.getItem('ai-council-theme') as 'dark' | 'warm') || 'dark');
    setZoom((localStorage.getItem('ai-council-zoom') as 'sm' | 'md' | 'lg') || 'md');
    // وصول من مشاركة أندرويد: نظّف الـquery، والنص يتطبق بعد ما الجلسة تتحمّل
    if (new URLSearchParams(window.location.search).get('share') === '1') cleanShareParams();
  }, []);

  // آخر جلسة مفتوحة على الجهاز: مرجع قرار «رابط في جلسة جارية» (٣٠ دقيقة)
  useEffect(() => {
    if (!id) return;
    const touch = () => rememberLastSession(id, isDemo());
    touch();
    const t = window.setInterval(touch, 5 * 60 * 1000);
    const onVis = () => { if (document.visibilityState === 'visible') touch(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [id]);

  const applyLook = (t: 'dark' | 'warm', z: 'sm' | 'md' | 'lg') => {
    setTheme(t); setZoom(z);
    localStorage.setItem('ai-council-theme', t);
    localStorage.setItem('ai-council-zoom', z);
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.setAttribute('data-zoom', z);
  };

  // رابط مشارك مع جلسة جارية: يفتح مربع التوجيه مليان، جاهز لضغطة «أرسل وابدأ جولة»
  const applyPendingShare = useCallback(() => {
    const st = takeShare();
    if (!st || !st.text) return;
    setGuide({ intent: 'guide' });
    setGuideText(st.text);
  }, []);

  // وصول من زر «أضف توجيه» في الإشعار: نفتح مربع التوجيه جاهز للكتابة
  useEffect(() => {
    if (!session || inVault) return;
    const u = new URL(window.location.href);
    if (u.searchParams.get('guide') !== '1') return;
    u.searchParams.delete('guide');
    window.history.replaceState({}, '', u.pathname + u.search + u.hash);
    setGuide({ intent: 'guide' });
    setGuideText('');
  }, [session, inVault]);

  // وصول من زر «افتح الخلاصة»: ننزل على قسم التقرير
  useEffect(() => {
    if (!report) return;
    if (window.location.hash !== '#report') return;
    const el = document.getElementById('report');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [report]);

  const load = useCallback(async (sid: string) => {
    const wantVault = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('vault') === '1';
    if (wantVault) {
      // جلسة داخل الخزنة: تُقرأ من نسخة الجهاز المشفّرة فقط، بلا أي نداء للسيرفر
      const rec = await vault.get<store2.SessionSnapshot>(sid);
      if (!rec) {
        // لسه مقفولة: نطلب فتح الخزنة، وبعد الفتح يُعاد النداء تلقائيًا
        if (!vault.isUnlocked()) { setLoading(true); setErr(null); lock.requireVault(); return; }
        setErr('هذه الجلسة غير موجودة في الخزنة.'); setLoading(false); return;
      }
      const snap = rec.payload;
      setSession(snap.session); setRounds(snap.rounds); setMsgs(snap.messages);
      setAtts(snap.attachments ?? []); setReport(snap.report ?? null); setJobs([]);
      setInVault(true); setErr(null); setLoading(false);
      applyPendingShare();
      return;
    }
    const s = await store2.getSession(sid);
    if (!s) {
      // جلسة مش موجودة (أو الدخول انتهى) ومعانا رابط مشارك: الرئيسية تكمّله بعد الدخول
      if (peekShare()) { window.location.replace('/?share=1' + (isDemo() ? '&demo=1' : '')); return; }
      // مفيش وصول للسيرفر؟ نفتح النسخة المحلية في وضع القراءة بدل شاشة خطأ
      const cached = await loadFromCache(sid);
      if (cached) return;
      setErr('الجلسة غير موجودة أو لا تملك صلاحية قراءتها.'); setLoading(false); return;
    }
    setSession(s);
    const [r, m, a, rep, j] = await Promise.all([
      store2.getRounds(sid), store2.getMessages(sid), store2.getAttachments(sid), store2.getReport(sid), store2.getJobs(sid)
    ]);
    setRounds(r); setMsgs(m); setAtts(a); setReport(rep); setJobs(j);
    setLoading(false);
    setFromCache(false);
    // نسخة محلية للقراءة أوفلاين (IndexedDB)
    void offline.saveBundle(sid, { session: s, rounds: r, messages: m, attachments: a, report: rep, jobs: j });
    setSavedAt(new Date().toISOString());
    applyPendingShare();
  }, [applyPendingShare]);

  /** فشل الشبكة: نقرأ النسخة المحفوظة ونفتح وضع القراءة */
  const loadFromCache = useCallback(async (sid: string) => {
    const saved = await offline.readBundle(sid);
    if (!saved) return false;
    setSession(saved.session); setRounds(saved.rounds ?? []); setMsgs(saved.messages ?? []);
    setAtts(saved.attachments ?? []); setReport(saved.report ?? null); setJobs(saved.jobs ?? []);
    setFromCache(true); setSavedAt(saved.saved_at); setErr(null); setLoading(false);
    return true;
  }, []);

  useEffect(() => {
    if (!id) return;
    void load(id).catch(async (e) => {
      // انقطاع شبكة؟ النسخة المحلية تفتح في وضع القراءة بدل شاشة خطأ
      const cached = await loadFromCache(id);
      if (!cached) { setErr(e?.message ?? 'تعذر التحميل'); setLoading(false); }
    });
  }, [id, load, loadFromCache, lock.tick]);

  const debateRounds = useMemo(() => rounds.filter((r) => r.kind !== 'final'), [rounds]);
  const finalRound = useMemo(() => {
    const finals = rounds.filter((r) => r.kind === 'final').sort((a, b) => a.idx - b.idx);
    return finals.length ? finals[finals.length - 1] : null;
  }, [rounds]);
  // جولة إضافية بعد الحسم: الجولة العادية الأحدث بدأت بعد آخر حسم → الجلسة رجعت مفتوحة
  const reopened = useMemo(
    () => !!finalRound && rounds.some((r) => r.kind !== 'final' && (r.started_at ?? '') > (finalRound.started_at ?? '')),
    [rounds, finalRound]
  );
  const verdict = useMemo(() => (finalRound ? msgs.find((m) => m.round_id === finalRound.id) ?? null : null), [finalRound, msgs]);
  const currentRound = debateRounds.length ? debateRounds[debateRounds.length - 1] : null;
  const answersInRound = useMemo(() => {
    const map = new Map<string, Msg>();
    if (!currentRound) return map;
    msgs.filter((m) => m.round_id === currentRound.id).forEach((m) => map.set(m.member_key, m));
    return map;
  }, [msgs, currentRound]);
  const answeredEarlier = useCallback((k: string) => msgs.some((m) => m.member_key === k), [msgs]);
  const complete = session ? session.member_keys.every((k) => answersInRound.has(k)) : false;
  const canNext = complete && currentRound && session ? currentRound.idx < session.rounds : false;
  const suggestion = useMemo(() => (session ? suggestView(session.task_text, session.rounds) : 'compare'), [session]);
  const anyRoundComplete = useMemo(() => {
    if (!session) return false;
    return debateRounds.some((r) => session.member_keys.every((k) => msgs.some((m) => m.round_id === r.id && m.member_key === k)));
  }, [debateRounds, msgs, session]);
  const decided = (!!verdict || session?.status === 'done') && !reopened;
  const finalPending = !!finalRound && !reopened && !verdict;
  const canFinal = anyRoundComplete && !decided && !finalPending;

  // أوفلاين/أونلاين: وضع القراءة + مزامنة تلقائية أول ما النت يرجع
  useEffect(() => {
    const goOffline = () => setNetOffline(true);
    const goOnline = () => {
      setNetOffline(false);
      if (id) void load(id).catch(() => { /* لسه مفيش نت فعليًا */ });
    };
    const onVis = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && id) {
        void load(id).catch(() => { /* تجاهل */ });
      }
    };
    if (offline.offlineNow()) setNetOffline(true);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [id, load]);

  // عدّاد الوقت: يتحدّث كل ثانية عشان «منذ ٤٥ ث» تفضل حقيقية
  useEffect(() => {
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // زر عائم زجاجي: ينزّل لآخر الجلسة لو أنت فوق، ويطلّعك لأولها لو أنت تحت
  const [atBottom, setAtBottom] = useState(false);
  const [scrollable, setScrollable] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const h = document.documentElement.scrollHeight - window.innerHeight;
      setScrollable(h > 220);
      setAtBottom(y >= h - 120);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, [msgs.length, atts.length, report, view]);
  const jump = () => {
    const h = document.documentElement.scrollHeight;
    window.scrollTo({ top: atBottom ? 0 : h, behavior: 'smooth' });
  };

  // تخفّي محلي: نحدّث النسخة المحلية المشفّرة مع كل تحديث للجلسة
  useEffect(() => {
    if (!priv.incognito || inVault || !lock.unlocked || !session) return;
    void saveToVault('local');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priv.incognito, inVault, lock.unlocked, session?.id, msgs.length, atts.length, report]);

  // أي شيت مفتوح: نخفي شريط الأسفل والزر العائم تحته (كانا يغطّون زر الإرسال)
  const sheetOpen = !!(settingsOpen || attOpen || paste || guide || finalOpen || actionsOpen);

  // المرحلة الحقيقية: طرح -> مناظرة -> تعديل -> قرار
  const phase = !rounds.length ? 1 : decided ? 4 : (complete && currentRound && currentRound.idx >= (session?.rounds ?? 1) - 1) ? 3 : 2;

  // بعد وصول قرار الحسم: الجلسة تُغلق وتتوقف المتابعة
  useEffect(() => {
    if (!verdict || !session || session.status === 'done') return;
    void store2.markSessionDone(session.id).then(() => load(session.id)).catch(() => { /* ignore */ });
  }, [verdict, session, load]);

  // من يكتب الحسم؟ من مهمة الجولة، لا تخمينًا
  useEffect(() => {
    if (!id || !finalRound || verdict) { setFinalJobMember(null); return; }
    let alive = true;
    void store2.getJobs(id).then((js) => {
      if (!alive) return;
      setFinalJobMember(js.find((j) => j.round_id === finalRound.id)?.member_key ?? null);
    }).catch(() => { /* ignore */ });
    return () => { alive = false; };
  }, [id, finalRound, verdict]);

  // انتظار قرار الحسم من الوكيل: متابعة خفيفة تتوقف فور وصوله
  useEffect(() => {
    if (!id || demo || !finalRound || verdict) return;
    const t = window.setInterval(() => { void load(id); }, 10000);
    return () => window.clearInterval(t);
  }, [id, demo, finalRound, verdict, load]);

  /* الشات واجهة مقفولة على الشاشة: بنفكّها وبنرجّع الواجهة اللي قبله */
  const prevView = useRef<View>('compare');
  useEffect(() => {
    const root = document.documentElement;
    if (view === 'chat') root.classList.add('chat-lock');
    else root.classList.remove('chat-lock');
    return () => root.classList.remove('chat-lock');
  }, [view]);

  function switchView(next: View) {
    if (next === 'chat' && view !== 'chat') prevView.current = view;
    setView(next);
    if (id) localStorage.setItem('ai-council-view-' + id, next);
  }
  function switchHonesty(next: Honesty) {
    setHonesty(next);
    if (id) localStorage.setItem('ai-council-honesty-' + id, next);
  }

  async function start() {
    if (!session) return;
    if (offlineMode) { say('أوفلاين — وضع القراءة. الإرسال متوقف لحد ما النت يرجع.', 'err'); return; }
    setStarting(true);
    try { await store2.startEngine(session, flags); await load(session.id); say('بدأت الجلسة، وأُرسلت مهام الجولة ٠ إلى الوكيل.', 'ok'); }
    catch (e: any) { say(e?.message ?? 'تعذر البدء', 'err'); } finally { setStarting(false); }
  }

  async function nextRound(guidance?: string) {
    if (!session) return;
    if (offlineMode) { say('أوفلاين — وضع القراءة. الإرسال متوقف لحد ما النت يرجع.', 'err'); return; }
    setBusy(true);
    try {
      await store2.addRound(session, (currentRound?.idx ?? 0) + 1, msgs, { honesty, guidance, flags });
      await load(session.id);
      say(guidance ? 'بدأت جولة بتوجيهك.' : 'بدأت الجولة التالية.', 'ok');
    } catch (e: any) { say(e?.message ?? 'تعذر الانتقال', 'err'); } finally { setBusy(false); }
  }

  /* ---------- شات المجلس: الرسالة بتتحوّل جولة موجّهة لنفس الأعضاء ---------- */
  async function sendChat(text: string, targets: string[] | undefined,
                          reply: { id: string; name: string; member?: string; text: string; scope: 'member' | 'council' } | null) {
    if (!session) return;
    if (offlineMode) { say('أوفلاين — وضع القراءة. الإرسال متوقف لحد ما النت يرجع.', 'err'); return; }
    const audience = targets && targets.length ? targets.filter((k) => session.member_keys.includes(k)) : session.member_keys;
    const code = reply ? msgCode(reply.id) : '';
    const quote = reply
      ? `محمد بيرد على رسالة ${reply.name} [#${code}]: «${cut(reply.text, 140)}»\nابدأ ردك بـ ↩#${code} عشان يبان إنك بترد على ${reply.name}.\n`
      : '';
    const guidance = `${quote}رسالة محمد في شات الجروب: «${text}»\nردّ زي ما بترد في جروب صحاب: كلام طبيعي مباشر، ٥ جمل أو ٧٠ كلمة كحد أقصى، بلا عناوين ولا قوالب ولا فواصل جولات وبلا مقدمات.`;
    setBusy(true);
    try {
      await store2.addRound(session, (currentRound?.idx ?? 0) + 1, msgs, { honesty, guidance, flags }, audience);
      await load(session.id);
    } catch (e: any) { say(e?.message ?? 'تعذر إرسال الرسالة', 'err'); } finally { setBusy(false); }
  }

  async function confirmFinal() {
    if (!session) return;
    if (offlineMode) { say('أوفلاين — وضع القراءة. الإرسال متوقف لحد ما النت يرجع.', 'err'); return; }
    if (finalText.trim().length < 3) { say('اكتب توجيه الرئيس / الشرط الحاسم.', 'err'); return; }
    setBusy(true);
    try {
      await store2.startFinal(session, msgs, { directive: finalText.trim(), memberKey: finalMember, honesty, flags });
      setFinalOpen(false); setFinalText('');
      await load(session.id);
      say('أُرسل الحسم إلى ' + (memberByKey(finalMember)?.name ?? finalMember) + ' لتوليد القرار والخطة.', 'ok');
    } catch (e: any) { say(e?.message ?? 'تعذر إنشاء الحسم', 'err'); } finally { setBusy(false); }
  }

  async function makeReport() {
    if (!session) return;
    setBusy(true);
    try {
      const md = store2.buildReportMarkdown(session, msgs, atts);
      await store2.saveReport(session.id, md); setReport(md); say('أُنشئ التقرير وحُفظ.', 'ok');
    } catch (e: any) { say(e?.message ?? 'تعذر إنشاء التقرير', 'err'); } finally { setBusy(false); }
  }

  /* ---------- الخصوصية والخزنة ---------- */
  const docTitle = () => (session ? (isDerivedTitle(session.title, session.task_text) ? deriveTitle(session.task_text, 64) : (session.title || 'جلسة بلا عنوان')) : 'جلسة');

  function needLock(): boolean {
    if (!lock.hasPin) { say('اضبط القفل أولًا (PIN + بصمة) من أيقونة القفل في الأعلى.', 'err'); return false; }
    if (!lock.unlocked) { say('افتح الخزنة أولًا بالبصمة أو بالـPIN.', 'err'); return false; }
    return true;
  }

  /** نسخة مشفّرة على الجهاز فقط */
  async function saveToVault(kind: 'session' | 'local') {
    if (!session || !lock.unlocked) return false;
    try {
      const snap = inVault ? null : await store2.snapshot(session.id);
      const payload = snap ?? { session, rounds, messages: msgs, attachments: atts, report, saved_at: new Date().toISOString() };
      await vault.put({ id: session.id, kind, title: docTitle(), payload });
      return true;
    } catch { return false; }
  }

  /** تنقّل سريع بين الأعضاء: التبويبات أو السابق/التالي — والسحب شغال زي ما هو */
  function jumpToMember(key: string) {
    setFocusMember(key);
    const el = document.getElementById(`gcard-${key}`) ?? document.querySelector(`.gcard[data-member="${key}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function stepMember(dir: -1 | 1) {
    if (!session) return;
    const keys = session.member_keys;
    const i = focusMember ? keys.indexOf(focusMember) : -1;
    const next = keys[(i + dir + keys.length) % keys.length];
    jumpToMember(next);
  }

  /** تعديل العنوان بإيد محمد: بنعلّمه title_manual عشان مفيش تغيير تلقائي بعد كده */
  async function saveTitle() {
    if (!session) return;
    const next = titleDraft.trim();
    if (!next || next === session.title) return;
    setTitleBusy(true);
    try {
      await store2.renameSession(session.id, next);
      await load(session.id);
      say('تم تعديل العنوان.', 'ok');
    } catch (e: any) { say(e?.message ?? 'تعذر تعديل العنوان', 'err'); }
    finally { setTitleBusy(false); }
  }

  async function toggleIncognito() {
    if (!session) return;
    if (!priv.incognito && !needLock()) return;
    const next = vault.setPriv(session.id, { incognito: !priv.incognito });
    setPriv(next);
    if (next.incognito) {
      vault.hideId(session.id);
      const ok = await saveToVault('local');
      say(ok ? 'تخفّي محلي مفعّل: نسخة على جهازك فقط، والجسر لن يؤرشف ردود هذه الجلسة.' : 'فُعّل التخفّي، لكن النسخة المحلية لم تُحفظ. افتح الخزنة وحاول مرة أخرى.', ok ? 'ok' : 'err');
    } else {
      vault.showId(session.id);
      say('أُلغي التخفّي المحلي. الجلسة رجعت للقائمة العادية.', 'ok');
    }
  }

  function toggleNeutral() {
    if (!session) return;
    const next = vault.setPriv(session.id, { neutral: !priv.neutral });
    setPriv(next);
    say(next.neutral ? 'جلسة محايدة: الأعضاء يردّون بدون بطاقتك الشخصية أو مشاريعك السابقة.' : 'أُلغي الوضع المحايد.', 'ok');
  }

  async function moveToVault() {
    if (!session) return;
    if (!needLock()) return;
    const ok = await saveToVault('session');
    if (!ok) { say('تعذّر تجهيز نسخة الجلسة للخزنة.', 'err'); return; }
    vault.hideId(session.id);
    setInVault(true);
    say('نُقلت إلى الخزنة الخاصة: اختفت من القائمة، ولا تُفتح إلا بعد فك القفل.', 'ok');
  }

  async function restoreFromVault() {
    if (!session) return;
    await vault.remove(session.id);
    vault.showId(session.id);
    setInVault(false);
    say('أُخرجت من الخزنة الخاصة.', 'ok');
    if (new URLSearchParams(window.location.search).get('vault') === '1') {
      window.location.href = '/session/?id=' + session.id;
    }
  }

  async function purgeServer() {
    if (!session) return;
    if (!needLock()) return;
    const ok = await saveToVault('local');
    if (!ok) { say('احفظ نسخة محلية أولًا قبل المسح.', 'err'); return; }
    try {
      await store2.purgeSession(session.id);
      vault.hideId(session.id);
      say('مُسحت نسخة السيرفر، والنسخة المشفّرة باقية على جهازك.', 'ok');
      window.location.href = '/';
    } catch (e: any) { say(e?.message ?? 'تعذّر المسح', 'err'); }
  }

  async function submitPaste() {
    if (!paste || !session) return;
    setBusy(true);
    try {
      if (inVault) {
        // جلسة داخل الخزنة: الرد يُحفظ محليًا فقط، بلا أي كتابة على السيرفر
        const rec = await vault.get<store2.SessionSnapshot>(session.id);
        if (!rec) throw new Error('الخزنة مقفولة');
        const snap = rec.payload;
        snap.messages = [...snap.messages, {
          id: 'v-' + Date.now(), session_id: session.id, round_id: paste.roundId, member_key: paste.memberKey,
          role: 'answer', content: pasteText.trim(), sources: [], confidence: 'estimated', source_mode: 'manual',
          captured_at: new Date().toISOString()
        }];
        snap.saved_at = new Date().toISOString();
        await vault.put({ id: session.id, kind: rec.kind, title: rec.title, payload: snap, created_at: rec.created_at });
        setMsgs(snap.messages);
        setPaste(null); setPasteText('');
        say('حُفظ الرد داخل الخزنة على جهازك فقط.', 'ok');
        return;
      }
      await store2.submitAnswer(session.id, paste.roundId, paste.memberKey, pasteText.trim(), [], 'manual', flags);
      setPaste(null); setPasteText(''); await load(session.id); say('حُفظ الرد.', 'ok');
    } catch (e: any) { say(e?.message ?? 'تعذر الحفظ', 'err'); } finally { setBusy(false); }
  }

  if (loading) return <div className="wrap" style={{ paddingTop: 70 }}><div className="skel" /><div className="skel" style={{ marginTop: 12 }} /></div>;
  if (err || !session) return (
    <div className="wrap" style={{ paddingTop: 70 }}>
      <div className="card"><h3>{err ?? 'جلسة غير موجودة'}</h3><p className="hint">ارجع إلى قائمة الجلسات واختر جلسة.</p><Link className="btn" href="/">رجوع</Link></div>
    </div>
  );

  const openSettings = () => {
    setSettingsOpen(true); setAttOpen(true);
    window.setTimeout(() => document.getElementById('attachments')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  };

  const title = isDerivedTitle(session.title, session.task_text) ? deriveTitle(session.task_text, 64) : (session.title || 'جلسة بلا عنوان');
  const roundMsgs = currentRound ? msgs.filter((m) => m.round_id === currentRound.id) : [];

  return (
    <>
      {mounted && view === 'chat' && createPortal(
        <div className="chatwrap">
          <header className="chathead no-print">
            <Link className="chathead-back" href="/" aria-label="رجوع لقائمة الجلسات">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2}
                   strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 6l6 6-6 6" /></svg>
            </Link>
            <div className="chathead-t">
              <b>{title}</b>
              <span className="chathead-n">{ar(session.member_keys.length)} أعضاء · شات المجلس</span>
            </div>
            <button type="button" className="chathead-ic" onClick={() => setChatSheet(true)}
                    aria-label="الواجهات والإعدادات" title="الواجهات والإعدادات">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9}
                   strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 7h16M4 12h16M4 17h16" /><circle cx="9" cy="7" r="2" /><circle cx="15" cy="12" r="2" /><circle cx="8" cy="17" r="2" />
              </svg>
              <span>الواجهات والإعدادات</span>
            </button>
          </header>
          {!rounds.length ? (
            <div className="chatstart">
              <div className="card">
                <h3>لم تبدأ الجلسة بعد</h3>
                <p className="hint">الشات بيفتح بعد ما الجلسة تبدأ، عشان الأعضاء يبقى ليهم حاجة يردّوا عليها.</p>
                <button className="btn primary" onClick={start} disabled={starting || offlineMode}>
                  {starting ? <><span className="spin" /> جارٍ البدء…</> : 'ابدأ الجلسة'}
                </button>
              </div>
            </div>
          ) : (
            <TelegramChat msgs={msgs} taskText={session.task_text} memberKeys={session.member_keys}
                          jobs={jobs} sessionId={session.id} initialChat={null}
                          busy={busy} offline={offlineMode}
                          onSend={sendChat}
                          onUndo={async (rid) => (rid ? store2.undoRound(session.id, rid) : 'none')}
                          onFinal={() => { setFinalOpen(true); setFinalText(''); setFinalMember('instinct'); }}
                          locked={inVault} onUnlock={() => void restoreFromVault()} />
          )}
        </div>,
        document.body
      )}

      {chatSheet && (
        <Sheet title="الواجهات والإعدادات" onClose={() => setChatSheet(false)}>
          <div className="vsgrid" role="tablist" aria-label="شكل العرض">
            {VIEWS.map((v) => (
              <button key={v.key} role="tab" aria-selected={view === v.key} className={view === v.key ? 'on' : ''}
                      onClick={() => { setChatSheet(false); switchView(v.key); }}>{v.label}</button>
            ))}
          </div>
          <label className="field" style={{ marginTop: 14 }}>
            <span className="lbl">عنوان الجلسة</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input" value={titleDraft} placeholder={session.title || 'عنوان الجلسة'}
                     onChange={(e) => setTitleDraft(e.target.value)}
                     onFocus={() => { if (!titleDraft) setTitleDraft(session.title || ''); }} />
              <button className="btn small" disabled={titleBusy || !titleDraft.trim() || titleDraft.trim() === session.title}
                      onClick={() => void saveTitle()}>حفظ</button>
            </div>
          </label>
          <div style={{ marginTop: 12 }}><PasswordBox /></div>
          <div style={{ marginTop: 12 }}><PushToggle compact /></div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 14 }}>
            <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>درجة الصراحة</span>
            <div className="seg" style={{ maxWidth: 320 }}>
              <button aria-pressed={honesty === 'balanced'} onClick={() => switchHonesty('balanced')}>متوازن</button>
              <button aria-pressed={honesty === 'strict'} onClick={() => switchHonesty('strict')}>الحقيقة الصارمة</button>
            </div>
          </div>
          <p className="hint swver">نسخة التطبيق: {SW_VERSION}</p>
        </Sheet>
      )}

      {view !== 'chat' && (<header className="topbar no-print">
        <div className="wrap topbar-in">
          <div className="brand"><div className="crest">م</div>{demo && <span className="demo-badge">معاينة محلية</span>}</div>
          <Link className="btn small ghost" href="/">رجوع</Link>
          <AccountMenu email={null} demo={demo} onSignOut={async () => {
            if (demo) { window.location.href = '/'; return; }
            await supabase?.auth.signOut(); window.location.href = '/';
          }} />
        </div>
      </header>)}

      {view !== 'chat' && (
      <main className="wrap" style={{ paddingBottom: 150 }}>
        <>
        {offlineMode && (
          <div className="offlinebar" role="status" aria-live="polite">
            <span className="ob-dot" aria-hidden />
            <b>أوفلاين — وضع القراءة</b>
            {savedAt && <span className="ob-sub">آخر تحديث {offline.savedAgo(savedAt)}</span>}
            <span style={{ flex: 1 }} />
            <span className="ob-sub">الإرسال متوقف</span>
          </div>
        )}
        <section className="statusbar">
          <div className="sb-right">
            <div className="sb-title">مجلس الذكاء الاصطناعي <span className="sb-badge"><Icon name="crown" size={12} /></span></div>
            <div className="sb-sub">{VIEW_LABEL[view]} • {title}</div>
          </div>
          <div className="sb-left">
            <div className="zoomctl">
              <button onClick={() => applyLook(theme, zoom === 'lg' ? 'md' : 'sm')} aria-label="تصغير الخط">أ−</button>
              <button onClick={() => applyLook(theme, zoom === 'sm' ? 'md' : 'lg')} aria-label="تكبير الخط">أ+</button>
            </div>
            <button className="themebtn" aria-label="تبديل المظهر" onClick={() => applyLook(theme === 'dark' ? 'warm' : 'dark', zoom)}>
              <Icon name={theme === 'dark' ? 'moon' : 'paper'} size={13} />
              <span className="tlabel">{theme === 'dark' ? 'زجاجي فخم' : 'ورقي دافئ'}</span> <span className="sw">⇄</span>
            </button>
            <button className="sb-gear" aria-label="مرفقات وإعدادات" onClick={openSettings}><Icon name="gear" size={14} /></button>
            <LockButton sessionId={session.id} priv={priv} inVault={inVault}
                        onToggleIncognito={() => void toggleIncognito()}
                        onToggleNeutral={toggleNeutral}
                        onMoveToVault={() => void moveToVault()}
                        onRestoreFromVault={() => void restoreFromVault()} />
          </div>
        </section>

        <div className="metarow">
          <span className="chip gold">{ar(session.rounds)} جولات</span>
          <span className="chip">{ar(session.member_keys.length)} أعضاء</span>
          <span className="chip">{session.status === 'draft' ? 'مسودة' : session.status === 'done' ? 'مكتملة' : 'جارية'}</span>
          {session.started_at && <span className="chip">بدأت {fmt(session.started_at)}</span>}
        </div>

        {(priv.incognito || priv.neutral || inVault) && (
          <div className="badgebar">
            {inVault && <span className="chip gold">خزنة خاصة</span>}
            {priv.incognito && <span className="chip">تخفّي محلي</span>}
            {priv.neutral && <span className="chip">محايد</span>}
            <span style={{ flex: 1 }} />
            {priv.incognito && !inVault && (
              <button className="btn small ghost" onClick={() => void purgeServer()}>مسح نسخة السيرفر</button>
            )}
            {inVault && <span className="hint" style={{ margin: 0 }}>هذه النسخة على جهازك فقط، والتعديلات تُحفظ محليًا.</span>}
          </div>
        )}

        <Stepper phase={phase} />

        <Avatars memberKeys={session.member_keys} roundMsgs={roundMsgs} jobs={jobs} />
        <CompletionBar answered={answersInRound.size} total={session.member_keys.length} done={session.status === 'done'}
                       since={currentRound?.started_at ?? null} nowMs={nowTick} />

        <div className="membernav" role="group" aria-label="تنقّل بين الأعضاء">
          <button type="button" className="mn-arrow" onClick={() => stepMember(-1)} aria-label="العضو السابق">‹</button>
          <div className="mn-tabs">
            {session.member_keys.map((k) => {
              const m = memberByKey(k);
              const has = answersInRound.has(k);
              return (
                <button key={k} type="button" className={`mn-tab${focusMember === k ? ' on' : ''}${has ? ' has' : ''}`}
                        style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}
                        onClick={() => jumpToMember(k)}>{m?.name ?? k}</button>
              );
            })}
          </div>
          <button type="button" className="mn-arrow" onClick={() => stepMember(1)} aria-label="العضو التالي">›</button>
        </div>

        <div className="viewswitch" role="tablist" aria-label="شكل العرض">
          {VIEWS.map((v) => (
            <button key={v.key} role="tab" aria-selected={view === v.key} className={view === v.key ? 'on' : ''}
                    onClick={() => switchView(v.key)}>{v.label}{view === v.key ? ' ◉' : ''}</button>
          ))}
        </div>

        {!rounds.length ? (
          <div className="card">
            <h3>لم تبدأ الجلسة بعد</h3>
            <p className="hint">عند البدء تُنشأ الجولة ٠ العمياء وتُرسل مهامها إلى الوكيل. يمكنك لصق رد يدويًا بدل الوكيل في أي وقت.</p>
            <button className="btn primary" onClick={start} disabled={starting || offlineMode}>
              {starting ? <><span className="spin" /> جارٍ البدء…</> : 'ابدأ الجلسة'}
            </button>
          </div>
        ) : view === 'compare' ? (
          debateRounds.map((r) => (
            <RoundStrip key={r.id} round={r} memberKeys={session.member_keys} msgs={msgs} jobs={jobs}
                        currentRoundId={currentRound?.id ?? null}
                        onPaste={(rid, k) => { setPaste({ roundId: rid, memberKey: k }); setPasteText(''); }} />
          ))
        ) : view === 'thread' ? (
          <ThreadView rounds={debateRounds} msgs={msgs} />
        ) : view === 'vs' ? (
          <VsView round={currentRound} memberKeys={session.member_keys} msgs={msgs} />
        ) : view === 'consensus' ? (
          <ConsensusView round={currentRound} memberKeys={session.member_keys} msgs={msgs} jobs={jobs} />
        ) : (
          <RoundTableView round={currentRound} memberKeys={session.member_keys} msgs={msgs} title={title} />
        )}

        {finalRound && !verdict && (
          <div className="card no-print" style={{ marginTop: 14 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span className="spin" />
              <b style={{ fontSize: 13 }}>جارٍ توليد قرار الحسم…</b>
            </div>
            <p className="hint" style={{ marginTop: 6 }}>
              يكتبه {memberByKey(finalJobMember ?? '')?.name ?? 'العضو المختار'} في مهمة واحدة. تُحدَّث الصفحة تلقائيًا كل ١٠ ثوانٍ حتى يصل القرار، ثم تتوقف المتابعة.
            </p>
          </div>
        )}

        {verdict && (
          <section className="verdict" id="verdict">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="verdict-seal"><Icon name="scales" size={15} /></span>
              <h3>قرار الحسم النهائي</h3>
              <span style={{ flex: 1 }} />
              <span className="chip gold">{memberByKey(verdict.member_key)?.name ?? verdict.member_key}</span>
              <span className="chip">{fmt(verdict.captured_at)}</span>
            </div>
            <Markdown className="verdict-body" text={verdict.content} />
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }} className="no-print">
              <button className="btn small ghost" onClick={() => { void navigator.clipboard?.writeText(verdict.content); say('نُسخ قرار الحسم.', 'ok'); }}>نسخ القرار</button>
              <button className="btn small ghost" onClick={() => window.print()}>تصدير PDF</button>
            </div>
          </section>
        )}

        {settingsOpen && (
          <section className="settings-body card" style={{ marginTop: 14 }}>
            <PushToggle compact />
            <label className="field" style={{ marginTop: 12 }}>
              <span className="lbl">عنوان الجلسة</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input" value={titleDraft} placeholder={session.title || 'عنوان الجلسة'}
                       onChange={(e) => setTitleDraft(e.target.value)} onFocus={() => { if (!titleDraft) setTitleDraft(session.title || ''); }} />
                <button className="btn small" disabled={titleBusy || !titleDraft.trim() || titleDraft.trim() === session.title}
                        onClick={() => void saveTitle()}>حفظ</button>
              </div>
              <span className="hint">أي تعديل هنا يمنع أي تغيير تلقائي للعنوان بعد كده.</span>
            </label>
            <PasswordBox />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>اعتماد المرفقات تلقائيًا</span>
              <button className={`btn small${session.auto_approve ? ' primary' : ''}`} disabled={offlineMode || busy}
                      onClick={async () => {
                        const next = !session.auto_approve;
                        setBusy(true);
                        try {
                          await store2.setAutoApprove(session.id, next);
                          await load(session.id);
                          say(next ? 'الاعتماد التلقائي اتفعّل (٣٠ ثانية).' : 'الاعتماد التلقائي اتقفل — المراجعة يدوية.', 'ok');
                        } catch (e: any) { say(e?.message ?? 'تعذر التغيير', 'err'); }
                        finally { setBusy(false); }
                      }}>{session.auto_approve ? 'مفعّل — ٣٠ ث' : 'مقفول (يدوي)'}</button>
            </div>
            <p className="hint" style={{ marginTop: 6 }}>الافتراضي يدوي: المرفق يستنى مراجعتك. لو فعّلته، أقصر مدة ٣٠ ثانية.</p>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>درجة الصراحة</span>
              <div className="seg" style={{ maxWidth: 320 }}>
                <button aria-pressed={honesty === 'balanced'} onClick={() => switchHonesty('balanced')}>متوازن</button>
                <button aria-pressed={honesty === 'strict'} onClick={() => switchHonesty('strict')}>الحقيقة الصارمة</button>
              </div>
            </div>
            <p className="hint" style={{ marginTop: 6 }}>تُحقن في برومبت كل عضو. الصارم يضيف محامي الشيطان عند الإجماع.</p>
            <div className="members memberstrip" style={{ margin: '10px 0 0' }}>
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
          </section>
        )}

        <Attachments sessionId={session.id} items={atts} onChange={() => void load(session.id)} say={say}
                     open={attOpen} onToggle={() => setAttOpen((v) => !v)} />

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
        </>
      </main>
      )}

      {inVault && (
        <div className="vaultbar no-print">
          <span className="chip gold">خزنة خاصة</span>
          <span className="hint" style={{ margin: 0 }}>نسخة محلية مشفّرة — لا تُرسل مهام للجسر من هنا.</span>
          <span style={{ flex: 1 }} />
          <button className="btn small ghost" onClick={() => void restoreFromVault()}>إخراج من الخزنة</button>
        </div>
      )}

      {!inVault && !sheetOpen && (
      <div className={`bottombar no-print${decided ? ' no-primary' : ''}`}>
        {!decided && (
          <button className={`bb-primary${canFinal ? '' : ' off'}`} disabled={!canFinal || offlineMode}
                  onClick={() => { setFinalOpen(true); setFinalText(''); setFinalMember('instinct'); }}>
            <Icon name="crown" size={16} /> حسم الرئيس
          </button>
        )}
        <button className="bb-secondary" onClick={() => setActionsOpen(true)} disabled={offlineMode}>+ جولة جديدة / توجيه</button>
      </div>
      )}

      {!inVault && !sheetOpen && scrollable && (
        <button className="scrollfab no-print" onClick={jump}
                aria-label={atBottom ? 'لأول الجلسة' : 'لآخر الجلسة'}>
          <Icon name={atBottom ? 'up' : 'down'} size={19} />
        </button>
      )}

      {paste && (
        <Sheet title={`لصق رد ${memberByKey(paste.memberKey)?.name ?? ''}`} onClose={() => setPaste(null)}>
          <p className="hint">استخدم هذا المسار عند تعذّر الوكيل. النص يُحفظ كما هو مع وسم «يدوي».</p>
          <textarea className="area" style={{ minHeight: 160 }} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="الصق رد العضو هنا…" />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn primary" onClick={submitPaste} disabled={busy || offlineMode || !pasteText.trim()}>حفظ</button>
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
            <button className="btn primary" disabled={busy || offlineMode || guideText.trim().length < 3} onClick={async () => {
              const text = guide.intent === 'critique' ? `المستخدم يعرض رأيه التالي للاختبار والنقد: «${guideText.trim()}»` : guideText.trim();
              const intent = guide.intent; setGuide(null); setGuideText('');
              await nextRound(text);
              if (intent === 'critique') say('أُرسل رأيك للاختبار في جولة جديدة.', 'ok');
            }}>أرسل وابدأ جولة</button>
            <button className="btn ghost" onClick={() => setGuide(null)}>إلغاء</button>
          </div>
        </Sheet>
      )}

      {finalOpen && (
        <Sheet title="حسم الرئيس" onClose={() => setFinalOpen(false)}>
          <p className="hint">اكتب الشرط الذي يحسم الخلاف: أولوية، ساعات متاحة، أو خيار تريد اعتماده. يُبنى القرار عليه، لا على رأي الأغلبية.</p>
          <label className="field">
            <span className="lbl">توجيه الرئيس / الشرط الحاسم <span className="req">*</span></span>
            <textarea className="area" style={{ minHeight: 120 }} value={finalText} onChange={(e) => setFinalText(e.target.value)}
                      placeholder="مثال: عندي ٦ ساعات أسبوعيًا فقط، والأولوية للعائد السريع لا للتوسّع." />
          </label>
          <label className="field">
            <span className="lbl">من يكتب القرار؟</span>
            <select className="input" value={finalMember} onChange={(e) => setFinalMember(e.target.value)}>
              {session.member_keys.map((k) => <option key={k} value={k}>{memberByKey(k)?.name ?? k}</option>)}
            </select>
            <span className="hint">عضو واحد فقط يكتب القرار، بمهمة واحدة على جولة الحسم.</span>
          </label>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn primary" onClick={confirmFinal} disabled={busy || offlineMode || finalText.trim().length < 3}>
              {busy ? 'جارٍ الإرسال…' : 'اعتماد الحسم وتوليد الخطة'}
            </button>
            <button className="btn ghost" onClick={() => setFinalOpen(false)}>إلغاء</button>
          </div>
        </Sheet>
      )}

      {actionsOpen && (
        <Sheet title="جولة جديدة / توجيه" onClose={() => setActionsOpen(false)}>
          <div className="actionlist">
            {canNext && (
              <button className="btn primary" disabled={busy} onClick={async () => { setActionsOpen(false); await nextRound(); }}>
                جولة جديدة بدون توجيه ({ar((currentRound?.idx ?? 0) + 1)})
              </button>
            )}
            <button className="btn" onClick={() => { setActionsOpen(false); setGuide({ intent: 'guide' }); setGuideText(''); }}>وجّه النقاش</button>
            <button className="btn" onClick={() => { setActionsOpen(false); setGuide({ intent: 'critique' }); setGuideText(''); }}>اختبروا رأيي وانتقدوه</button>
            {complete && currentRound && currentRound.idx >= session.rounds && (
              <button className="btn" disabled={busy} onClick={async () => { setActionsOpen(false); await makeReport(); }}>أنشئ التقرير النهائي</button>
            )}
            {report && <button className="btn ghost" onClick={() => { setActionsOpen(false); window.print(); }}>تصدير PDF</button>}
          </div>
          {!canNext && <p className="hint" style={{ marginTop: 10 }}>التوجيه أو نقد رأيك يفتح جولة جديدة فورًا، ولا يمس ردود الجولة الحالية.</p>}
        </Sheet>
      )}

      {toast && <div className="toast"><div className={toast.k ?? ''}>{toast.m}</div></div>}
    </>
  );
}
