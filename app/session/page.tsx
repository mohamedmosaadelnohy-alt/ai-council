'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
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
import { peekShare, takeShare, cleanShareParams, rememberLastSession } from '@/lib/share';
import { ViewSwitcher } from '@/components/ViewSwitcher';
import { CompatReport } from '@/components/views/CompatReport';
import { MergedView } from '@/components/views/MergedView';
import { TelegramChat } from '@/components/views/TelegramChat';
import { ViewBoundary } from '@/components/ViewBoundary';
import { CompareView } from '@/components/views/CompareView';
import { buildBackup, downloadBackup } from '@/lib/backup';
import { PasswordBox } from '@/components/PasswordBox';
import { playReplyChime, soundEnabled, setSoundEnabled } from '@/lib/notifSound';
import { PaperView } from '@/components/views/PaperView';
import { CardsView } from '@/components/views/CardsView';
import { WorkspacesView } from '@/components/views/WorkspacesView';
import { ArenaView } from '@/components/views/ArenaView';
import { ControlView } from '@/components/views/ControlView';
import { AudioView } from '@/components/views/AudioView';
import { SessionStrip } from '@/components/SessionStrip';
import type { Digest } from '@/lib/digest';
import { readUsage, bumpUsage, viewMeta, VIEW_META } from '@/lib/views';
import type { ViewKey, Answer } from '@/lib/views';
import type { ReplyRef } from '@/lib/prompt';
import * as offline from '@/lib/offline';
import { sinceLabel } from '@/lib/time';

type Honesty = 'balanced' | 'strict';
type View = ViewKey;

/** مفاتيح قديمة محفوظة على الأجهزة → مفاتيح الواجهات الجديدة */
const LEGACY_VIEW: Record<string, View> = {
  thread: 'chat', vs: 'arena', table: 'merged', consensus: 'report', compare: 'compare', report: 'report', merged: 'merged', chat: 'chat'
};
const mapView = (raw: string | null | undefined): View => {
  if (!raw) return 'chat';
  if (LEGACY_VIEW[raw]) return LEGACY_VIEW[raw];
  return VIEW_META.some((v) => v.key === raw) ? (raw as View) : 'chat';
};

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
  if (conversational && !structural) return 'chat';
  if (structural && !conversational) return 'compare';
  return rounds > 2 ? 'compare' : 'chat';
}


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
    <svg {...common}><path d="M4 7h7M15.5 7H20M4 12h3.5M12 12h8M4 17h8M16 17h4" />
      <circle cx="13.2" cy="7" r="2.2" /><circle cx="9.7" cy="12" r="2.2" /><circle cx="14" cy="17" r="2.2" /></svg>
  );
  return (
    <svg {...common}><path d="M12 3.5v16M5 19.5h14M7 8.5h10M7 8.5l-2.6 6h5.2L7 8.5zM17 8.5l-2.6 6h5.2L17 8.5z" /></svg>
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
        <span className="rnum num" dir="ltr" aria-label={`العضو ${active + 1} من ${n}`}>{active + 1} / {n}</span>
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
  const answersSeen = useRef<number>(-1);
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
  const [usage, setUsage] = useState<Partial<Record<ViewKey, number>>>({});
  const [digest, setDigest] = useState<Digest | null>(null);
  const [digestModel, setDigestModel] = useState<string | null>(null);
  const [digestBusy, setDigestBusy] = useState(false);
  const [honesty, setHonesty] = useState<Honesty>('balanced');
  const [dismissed, setDismissed] = useState(false);
  const [guide, setGuide] = useState<{ intent: 'guide' | 'critique' } | null>(null);
  const [guideText, setGuideText] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsClosing, setSettingsClosing] = useState(false);
  const [suggestOn, setSuggestOn] = useState(true);
  const [chatCache, setChatCache] = useState<store2.ChatRow[] | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [titleDraft, setTitleDraft] = useState('');
  const [titleBusy, setTitleBusy] = useState(false);
  const [netOffline, setNetOffline] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const offlineMode = netOffline || fromCache;
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [attOpen, setAttOpen] = useState(false);
  const [chatSheet, setChatSheet] = useState(false);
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

  /* ---------- سحب الشيت لتحت للقفل (من الهاندل/الرأس بس) ---------- */
  const sheetRef = useRef<HTMLElement | null>(null);
  const sheetDrag = useRef<{ y0: number; dy: number; t0: number; active: boolean; raf: number } | null>(null);

  function sheetPull(dy: number): number {
    // مقاومة ناعمة: أول ١٤٠px بحركة شبه مباشرة، وبعدها بتتقل
    if (dy <= 0) return 0;
    return dy <= 140 ? dy * 0.92 : 128.8 + (dy - 140) * 0.55;
  }

  function sheetDown(e: React.PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    sheetDrag.current = { y0: e.clientY, dy: 0, t0: performance.now(), active: false, raf: 0 };
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }

  function sheetMove(e: React.PointerEvent) {
    const d = sheetDrag.current;
    if (!d) return;
    d.dy = e.clientY - d.y0;
    if (!d.active) {
      if (d.dy < 6) return;              // مفيش سحب لتحت لسه
      d.active = true;
      const el = sheetRef.current;
      if (el) { el.style.animation = 'none'; el.style.willChange = 'transform, opacity'; }
    }
    if (!d.raf) d.raf = window.requestAnimationFrame(() => {
      const el = sheetRef.current; const dd = sheetDrag.current;
      if (!el || !dd) return;
      dd.raf = 0;
      const p = sheetPull(dd.dy);
      el.style.transform = `translate3d(0,${p.toFixed(1)}px,0)`;
      el.style.opacity = String(Math.max(0.55, 1 - p / 700));
    });
  }

  function sheetUp() {
    const d = sheetDrag.current;
    sheetDrag.current = null;
    if (!d || !d.active) return;
    const el = sheetRef.current;
    if (!el) return;
    if (d.raf) { window.cancelAnimationFrame(d.raf); d.raf = 0; }
    const p = sheetPull(d.dy);
    const v = d.dy / Math.max(1, performance.now() - d.t0);   // px/ms
    if (p > 80 || v > 0.5) {
      el.style.transition = 'transform 180ms cubic-bezier(0.4,0,1,1), opacity 180ms linear';
      el.style.transform = 'translate3d(0,100%,0)';
      el.style.opacity = '0';
      window.setTimeout(() => closeSettings(), 170);
    } else {
      el.style.transition = 'transform 200ms cubic-bezier(0.22,1,0.36,1), opacity 200ms linear';
      el.style.transform = 'translate3d(0,0,0)';
      el.style.opacity = '1';
      window.setTimeout(() => {
        if (!sheetRef.current) return;
        const s2 = sheetRef.current;
        s2.style.transition = ''; s2.style.animation = ''; s2.style.transform = ''; s2.style.opacity = ''; s2.style.willChange = '';
      }, 210);
    }
  }

  useEffect(() => {
    setDemo(isDemo());
    const q = new URLSearchParams(window.location.search).get('id');
    setId(q);
    if (q) {
      // المعاينة تبدأ دايماً على تقرير التوافق وما تسجّلش اختيار
      const qv = new URLSearchParams(window.location.search).get('view');
      setView(isDemo() ? 'chat' : mapView(qv ?? localStorage.getItem('ai-council-view-' + q)));
      setUsage(readUsage());
      setHonesty((localStorage.getItem('ai-council-honesty-' + q) as Honesty) || 'balanced');
    }
    if (q) setPriv(vault.getPriv(q));
    setSoundOn(soundEnabled());
    try { setSuggestOn(localStorage.getItem('ai-council-gemini-suggest') !== '0'); } catch { /* ignore */ }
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
    const chat = await store2.listChat(sid).catch(() => null);
    if (chat) setChatCache(chat);
    void offline.saveBundle(sid, { session: s, rounds: r, messages: m, attachments: a, report: rep, jobs: j, chat: chat ?? [] });
    setSavedAt(new Date().toISOString());
    applyPendingShare();
  }, [applyPendingShare]);

  /** فشل الشبكة: نقرأ النسخة المحفوظة ونفتح وضع القراءة */
  const loadFromCache = useCallback(async (sid: string) => {
    const saved = await offline.readBundle(sid);
    if (!saved) return false;
    setSession(saved.session); setRounds(saved.rounds ?? []); setMsgs(saved.messages ?? []);
    setAtts(saved.attachments ?? []); setReport(saved.report ?? null); setJobs(saved.jobs ?? []);
    setChatCache((saved.chat ?? null) as store2.ChatRow[] | null);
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
  /** ردود التقرير: ردود الجولة الحالية، وإلا آخر رد لكل عضو عبر الجولات */
  const viewAnswers = useMemo<Answer[]>(() => {
    const keys = session?.member_keys ?? [];
    const perMember = (rid: string | null) => keys.map((k) => {
      const list = msgs.filter((m) => m.member_key === k && (!rid || m.round_id === rid));
      const last = [...list].sort((a, b) => (a.captured_at < b.captured_at ? -1 : 1)).pop();
      return last ? { member: k, text: last.content, at: last.captured_at } : null;
    }).filter(Boolean) as Answer[];
    const cur = currentRound ? perMember(currentRound.id) : [];
    return cur.length ? cur : perMember(null);
  }, [session, msgs, currentRound]);

  const answeredEarlier = useCallback((k: string) => msgs.some((m) => m.member_key === k), [msgs]);
  const complete = session ? session.member_keys.every((k) => answersInRound.has(k)) : false;
  const canNext = complete && currentRound && session ? currentRound.idx < session.rounds : false;
  const suggestion = useMemo(() => (session ? suggestView(session.task_text, session.rounds) : 'report'), [session]);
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
  const [fabOn, setFabOn] = useState(false);
  const fabTimer = useRef<number | null>(null);
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const h = document.documentElement.scrollHeight - window.innerHeight;
      setScrollable(h > 220);
      setAtBottom(y >= h - 120);
      // الزر العائم بيظهر مع السكرول ويختفي بهدوء بعد ثانيتين سكون
      setFabOn(true);
      if (fabTimer.current) window.clearTimeout(fabTimer.current);
      fabTimer.current = window.setTimeout(() => setFabOn(false), 700);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (fabTimer.current) window.clearTimeout(fabTimer.current);
    };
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

  // وضع الشات: نقفل الصفحة على ارتفاع الشاشة الفعلي، والسكرول يبقى جوه الرسائل بس
  useEffect(() => {
    const root = document.documentElement;
    if (view === 'chat' && !inVault) root.classList.add('chat-lock');
    else root.classList.remove('chat-lock');
    return () => root.classList.remove('chat-lock');
  }, [view, inVault]);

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

  // «حسم»: نقرا آخر تحليل محفوظ للجلسة (بدون أي طلب جديد)
  useEffect(() => {
    if (!id || demo) { setDigest(null); setDigestModel(null); return; }
    let alive = true;
    void store2.getDigest(id).then((d) => { if (alive) { setDigest(d.digest); setDigestModel(d.model); } }).catch(() => { /* ignore */ });
    return () => { alive = false; };
  }, [id, demo, msgs.length]);

  // زرار «تحديث التحليل»: نداء واحد يولد الـdigest (أو يرجّع المحفوظ)، والفشل بيرجّعنا للمسار المحلي
  async function refreshDigest(force = true) {
    if (!id) return;
    setDigestBusy(true);
    try {
      const r = await store2.requestDigest(id, force);
      if (r.digest) { setDigest(r.digest); setDigestModel(r.model ?? null); say('تحدّث تحليل «حسم».', 'ok'); }
      else say('تحليل «حسم» مش متاح دلوقتي — الشاشات شغالة بالتحليل المحلي.', 'err');
    } catch { say('تعذر تحديث التحليل.', 'err'); }
    finally { setDigestBusy(false); }
  }

  function switchView(next: View) {
    setView(next);
    if (demo) return;                 // وضع المعاينة: مفيش عدّاد ولا حفظ
    bumpUsage(next);
    setUsage(readUsage());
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

  async function nextRound(guidance?: string, targets?: string[], replyTo?: ReplyRef) {
    if (!session) return;
    if (offlineMode) { say('أوفلاين — وضع القراءة. الإرسال متوقف لحد ما النت يرجع.', 'err'); return; }
    setBusy(true);
    try {
      await store2.addRound(session, (currentRound?.idx ?? 0) + 1, msgs, { honesty, guidance, flags, targets, replyTo });
      await load(session.id);
      const who = replyTo?.scope === 'member' && replyTo.member ? (memberByKey(replyTo.member)?.name ?? replyTo.name) : null;
      say(who
        ? `الرد رايح لـ${who} لوحده.`
        : targets?.length
          ? `بدأت جولة موجّهة إلى ${targets.length === 1 ? 'عضو واحد' : targets.length + ' أعضاء'}.`
          : replyTo
            ? 'المجلس كله هيبني على الرسالة المقتبسة.'
            : guidance ? 'بدأت جولة بتوجيهك.' : 'بدأت الجولة التالية.', 'ok');
    } catch (e: any) { say(e?.message ?? 'تعذر الانتقال', 'err'); } finally { setBusy(false); }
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

  const closeSettings = () => {
    setSettingsClosing(true);
    window.setTimeout(() => { setSettingsOpen(false); setSettingsClosing(false); }, 200);
  };

  const openSettings = () => {
    setSettingsClosing(false);
    setSettingsOpen(true);
  };

  const title = isDerivedTitle(session.title, session.task_text) ? deriveTitle(session.task_text, 64) : (session.title || 'جلسة بلا عنوان');
  const roundMsgs = currentRound ? msgs.filter((m) => m.round_id === currentRound.id) : [];

  return (
    <>
      {view === 'chat' && (
        <header className="chathead no-print">
          <Link className="chathead-ic" href="/" aria-label="رجوع">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
                 strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
          </Link>
          <div className="chathead-t">
            <b>{title || 'المجلس'}</b>
            <span className="chathead-n">{session.member_keys.length} أعضاء</span>
          </div>
          <button className="chathead-ic" aria-label="الكروت والمرفقات والإعدادات" onClick={() => setChatSheet(true)}>
            <Icon name="gear" size={16} />
          </button>
        </header>
      )}
      {view !== 'chat' && (<header className="topbar no-print">
        <div className="wrap topbar-in">
          <div className="brand"><span className="crest crest-logo"><img src="/icon-192.png?v=3" alt="المجلس" /></span>{demo && <span className="demo-badge">معاينة محلية</span>}</div>
          <Link className="btn small ghost" href="/">رجوع</Link>
          <AccountMenu email={null} demo={demo} onSignOut={async () => {
            if (demo) { window.location.href = '/'; return; }
            await supabase?.auth.signOut(); window.location.href = '/';
          }} />
        </div>
      </header>)}

      <main className={`wrap${view === 'chat' ? ' chatmode' : ''}`} style={{ paddingBottom: view === 'chat' ? 0 : 150 }}>
        {offlineMode && (
          <div className="offchip" role="status" aria-live="polite" title={savedAt ? `آخر تحديث ${offline.savedAgo(savedAt)}` : 'وضع عدم الاتصال'}>
            <span className="oc-dot" aria-hidden />وضع عدم الاتصال
            {savedAt && <span className="oc-sub">· {offline.savedAgo(savedAt)}</span>}
          </div>
        )}
        {view !== 'chat' && (<section className="statusbar">
          <div className="sb-right">
            <div className="sb-title">مجلس الذكاء الاصطناعي <span className="sb-badge"><Icon name="crown" size={12} /></span></div>
            <div className="sb-sub">{viewMeta(view).label} • {title}</div>
            <div className="sb-meta">
              <span>{session.status === 'draft' ? 'مسودة' : session.status === 'done' ? 'مكتملة' : 'جارية'}</span>
              <span>· <b className="num" dir="ltr">{session.rounds}</b> جولات</span>
              <span>· <b className="num" dir="ltr">{session.member_keys.length}</b> أعضاء</span>
              {session.started_at && <span>· بدأت {fmt(session.started_at)}</span>}
            </div>
          </div>
          <div className="sb-left">
            <button className="sb-gear" aria-label="مرفقات وإعدادات" onClick={openSettings}><Icon name="gear" size={14} /></button>
          </div>
        </section>)}

        {view !== 'chat' && (priv.incognito || priv.neutral || inVault) && (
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

        {view !== 'chat' && <SessionStrip memberKeys={session.member_keys} roundMsgs={roundMsgs} jobs={jobs}
                      roundId={currentRound?.id ?? null}
                      answered={answersInRound.size} total={session.member_keys.length}
                      phase={phase} done={session.status === 'done'}
                      since={currentRound?.started_at ?? null} nowMs={nowTick}
                      showAvatars={view !== 'merged'} />}

        {view !== 'chat' && <ViewSwitcher view={view} onChange={switchView} usage={usage} />}

        {view !== 'chat' && suggestOn && suggestion !== view && (
          <div className="sugstrip">
            <span className="sug-ic" aria-hidden>✦</span>
            <span>Gemini يقترح <b>{viewMeta(suggestion).label}</b> لشكل المهمة دي</span>
            <span style={{ flex: 1 }} />
            <button className="btn small" onClick={() => switchView(suggestion)}>جرّبها</button>
          </div>
        )}

        {!!viewAnswers.length && view !== 'chat' && (
          <div className="hsmbar">
            <span className={`hsm-dot${digest ? ' on' : ''}`} aria-hidden />
            <b>حسم</b>
            <span className="hsm-sub">
              {digest
                ? <>تحليل منظم · {digestModel ?? 'gemini'}{digest.consensus_percent != null ? <> · توافق <span className="num" dir="ltr">{Math.round(digest.consensus_percent)}%</span></> : null}</>
                : 'لسه مفيش تحليل منظم — الشاشات شغالة بالتحليل المحلي'}
            </span>
            <span style={{ flex: 1 }} />
            <button className="btn small" disabled={digestBusy || offlineMode} onClick={() => void refreshDigest(true)}>
              {digestBusy ? 'جارٍ…' : digest ? 'تحديث التحليل' : 'توليد التحليل'}
            </button>
          </div>
        )}

        {!rounds.length ? (
          <div className="card">
            <h3>لم تبدأ الجلسة بعد</h3>
            <p className="hint">عند البدء تُنشأ الجولة ٠ العمياء وتُرسل مهامها إلى الوكيل. يمكنك لصق رد يدويًا بدل الوكيل في أي وقت.</p>
            <button className="btn primary" onClick={start} disabled={starting || offlineMode}>
              {starting ? <><span className="spin" /> جارٍ البدء…</> : 'ابدأ الجلسة'}
            </button>
          </div>
        ) : view === 'report' ? (
          <CompatReport title={title} answers={viewAnswers} verdict={verdict?.content ?? null} digest={digest} />
        ) : view === 'merged' ? (
          <MergedView answers={viewAnswers} verdict={verdict?.content ?? null} digest={digest} />
        ) : view === 'compare' ? (
          <ViewBoundary name="المقارنة" resetKey={`${view}-${session.id}`}>
            <CompareView rounds={debateRounds} msgs={msgs} memberKeys={session.member_keys} />
          </ViewBoundary>
        ) : view === 'chat' ? (
          <TelegramChat msgs={msgs} taskText={session?.task_text ?? ''}
                        memberKeys={session.member_keys} jobs={jobs} sessionId={session.id}
                        initialChat={chatCache}
                        busy={busy} offline={offlineMode}
                        onSend={async (text, targets, reply) => { await nextRound(text, targets, reply ?? undefined); }}
                        onUndo={async (roundId) => {
                          if (!session || !roundId) return 'none';
                          const res = await store2.undoRound(session.id, roundId);
                          await load(session.id);
                          return res;
                        }}
                        onFinal={() => { setFinalOpen(true); setFinalText(''); setFinalMember('instinct'); }} />
        ) : view === 'paper' ? (
          <PaperView title={title} taskText={session?.task_text ?? ''} answers={viewAnswers} verdict={verdict?.content ?? null} digest={digest} />
        ) : view === 'cards' ? (
          <CardsView answers={viewAnswers} />
        ) : view === 'workspaces' ? (
          <WorkspacesView answers={viewAnswers} digest={digest} />
        ) : view === 'arena' ? (
          <ArenaView answers={viewAnswers} verdict={verdict?.content ?? null} digest={digest} />
        ) : view === 'control' ? (
          <ControlView memberKeys={session.member_keys} answers={viewAnswers} jobs={jobs}
                       roundId={currentRound?.id ?? null} roundIdx={currentRound?.idx ?? 0}
                       roundsTotal={session.rounds} decided={decided} canNext={canNext} canFinal={canFinal}
                       busy={busy || starting} offline={offlineMode}
                       onNext={() => void nextRound()} onExtra={() => void nextRound()} onFinal={() => void makeReport()} />
        ) : view === 'audio' ? (
          <AudioView answers={viewAnswers} verdict={verdict?.content ?? null} digest={digest} sessionId={session?.id} />
        ) : (
          <div className="card" style={{ marginTop: 12 }}>
            <h3>{viewMeta(view).label}</h3>
            <p className="hint">الواجهة دي في نفس الدفعة ولسه بتتبني — هتظهر هنا أول ما تخلص.</p>
          </div>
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
          <div className={`ssheet-wrap${settingsClosing ? ' closing' : ''}`} role="dialog" aria-modal="true" aria-label="إعدادات الجلسة"
               onClick={(e) => { if (e.target === e.currentTarget) closeSettings(); }}>
          <section className="ssheet" ref={sheetRef}>
            <div className="ssheet-grabzone" onPointerDown={sheetDown} onPointerMove={sheetMove}
                 onPointerUp={sheetUp} onPointerCancel={sheetUp}>
              <span className="ssheet-grab" aria-hidden />
              <b className="st-title">إعدادات الجلسة</b>
              <span className="ssheet-hint" aria-hidden>اسحب لتحت للقفل</span>
            </div>
            <div className="settings-top">
              <div className="st-btns">
              <button className="btn small" aria-pressed={soundOn}
                      onClick={() => { const v = !soundOn; setSoundOn(v); setSoundEnabled(v); if (v) playReplyChime(); }}>
                صوت الردود: {soundOn ? 'مفعّل' : 'مقفول'}
              </button>
              <button className="btn small ghost" onClick={() => {
                try { downloadBackup(buildBackup(session, rounds, msgs, atts)); say('نزّلنا نسخة JSON للجلسة.', 'ok'); }
                catch { say('تعذر تصدير النسخة.', 'err'); }
              }}>نسخة JSON</button>
              <button className="btn small ghost" onClick={closeSettings} aria-label="إغلاق الإعدادات">إغلاق</button>
              </div>
            </div>
            {/* واجهات المجلس: تبديل مباشر من جوه الإعدادات */}
            <div className="sset">
              <div className="sset-h"><b>واجهات المجلس</b><span className="chip">{VIEW_META.filter((v) => v.ready).length}</span></div>
              <div className="sset-views">
                {VIEW_META.filter((v) => v.ready).map((v) => (
                  <button key={v.key} className={`sset-v${v.key === view ? ' on' : ''}`} aria-pressed={v.key === view}
                          onClick={() => { switchView(v.key); closeSettings(); }}>{v.label}</button>
                ))}
              </div>
            </div>

            {/* اقتراحات Gemini: تختار أفضل واجهة لشكل المهمة */}
            <div className="sset">
              <div className="sset-h">
                <b>اقتراحات Gemini لأفضل واجهة</b>
                <span style={{ flex: 1 }} />
                <button className={`btn small${suggestOn ? ' primary' : ''}`} aria-pressed={suggestOn}
                        onClick={() => {
                          const next = !suggestOn;
                          setSuggestOn(next);
                          try { localStorage.setItem('ai-council-gemini-suggest', next ? '1' : '0'); } catch { /* ignore */ }
                          say(next ? 'اقتراحات Gemini اتفعّلت.' : 'اقتراحات Gemini اتقفلت.', 'ok');
                        }}>{suggestOn ? 'مفعّلة' : 'مقفولة'}</button>
              </div>
              <p className="hint" style={{ marginTop: 4 }}>لما تفتح، بيظهر سطر صغير فوق الشاشة يقترح الواجهة الأنسب لشكل المهمة (مقارنة/شات) بضغطة واحدة.</p>
              {suggestOn && (
                <div className="sset-sug">
                  <span>اقتراح دلوقتي: <b>{viewMeta(suggestion).label}</b></span>
                  <button className="btn small" onClick={() => { switchView(suggestion); closeSettings(); }}>استخدمها</button>
                </div>
              )}
            </div>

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
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, color: 'var(--muted)', marginInlineEnd: 4 }}>المظهر</span>
              <button className="btn small" aria-pressed={theme === 'dark'} onClick={() => applyLook('dark', zoom)}>زجاجي فخم</button>
              <button className="btn small" aria-pressed={theme === 'warm'} onClick={() => applyLook('warm', zoom)}>ورقي دافئ</button>
              <span style={{ flex: 1 }} />
              <button className="btn small" aria-label="تصغير الخط" onClick={() => applyLook(theme, zoom === 'lg' ? 'md' : 'sm')}>أ−</button>
              <button className="btn small" aria-pressed={zoom === 'md'} onClick={() => applyLook(theme, 'md')}>عادي</button>
              <button className="btn small" aria-label="تكبير الخط" onClick={() => applyLook(theme, zoom === 'sm' ? 'md' : 'lg')}>أ+</button>
            </div>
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
          </div>
        )}

        {view !== 'chat' && (
          <Attachments sessionId={session.id} items={atts} onChange={() => void load(session.id)} say={say}
                       open={attOpen} onToggle={() => setAttOpen((v) => !v)} />
        )}

        {chatSheet && (
          <div className="tree-sheet" role="dialog" aria-modal="true" onClick={() => setChatSheet(false)}>
            <div className="tree-sheet-card" onClick={(e) => e.stopPropagation()}>
              <span className="tree-sheet-grab" aria-hidden />
              <div className="tree-sheet-head">
                <button className="tree-sheet-x" onClick={() => setChatSheet(false)} aria-label="إغلاق">إغلاق</button>
                <strong>الجلسة</strong>
              </div>
              <ViewSwitcher view={view} onChange={(k) => { setChatSheet(false); switchView(k); }} usage={usage} />
              <div style={{ height: 12 }} />
              <Attachments sessionId={session.id} items={atts} onChange={() => void load(session.id)} say={say}
                           open={attOpen} onToggle={() => setAttOpen((v) => !v)} />
              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <button className="btn small ghost" onClick={() => { setChatSheet(false); openSettings(); }}>إعدادات الجلسة</button>
                <button className="btn small ghost" onClick={() => { setChatSheet(false); setFinalOpen(true); setFinalText(''); setFinalMember('instinct'); }}>حسم الرئيس</button>
              </div>
            </div>
          </div>
        )}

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

      {inVault && (
        <div className="vaultbar no-print">
          <span className="chip gold">خزنة خاصة</span>
          <span className="hint" style={{ margin: 0 }}>نسخة محلية مشفّرة — لا تُرسل مهام للجسر من هنا.</span>
          <span style={{ flex: 1 }} />
          <button className="btn small ghost" onClick={() => void restoreFromVault()}>إخراج من الخزنة</button>
        </div>
      )}

      {!inVault && !sheetOpen && view !== 'chat' && (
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

      {!inVault && !sheetOpen && scrollable && !['arena', 'control', 'audio', 'chat'].includes(view) && (
        <button className={`scrollfab no-print${fabOn ? '' : ' off'}`} onClick={jump}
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

      {toast && <div className={`toast${view === 'chat' ? ' above' : ''}`}><div className={toast.k ?? ''}>{toast.m}</div></div>}
    </>
  );
}
