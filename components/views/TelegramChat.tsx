'use client';
/* شات المجلس الحي: جروب تليجرام حقيقي — سؤال محمد فوق، والأعضاء بيردّوا عليه كلام عادي.
   - مفيش فواصل جولات ولا قوالب: الرسالة بتوصل زي ما العضو كتبها.
   - الاقتباس حقيقي: كل رسالة ليها كود، والعضو بيبدأ رده بـ ↩#كود، والواجهة بتحوّله لشريط اقتباس.
   - كبسولة الاقتباس: [اسم العضو] = العضو ده لوحده يرد، أو «+ المجلس» = الكل يبني على المقتبس.
   - السحب للرد: translate3d على الـDOM بس، من غير أي setState أثناء الحركة. */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { UnifiedComposer } from '@/components/UnifiedComposer';
import { memberByKey, MEMBERS } from '@/lib/types';
import { plainText, plainLines, cut, pickQuote } from '@/lib/views';
import { msgCode, isPluralAddress } from '@/lib/prompt';
import * as store2 from '@/lib/store2';
import * as mediaLib from '@/lib/media';
import { firstLink, instantPreview, syncLinkPreview, userLinkPreview, PLATFORM_LABEL, type LinkPreview } from '@/lib/linkpreview';
import { isDemo } from '@/lib/store';
import type { MediaItem } from '@/lib/media';
import type { UCPick } from '@/components/UnifiedComposer';
import type { Job, Msg } from '@/lib/types2';

/** أفاتار محمد في الشات: صورته من public/avatar-user.webp بنفس مقاس أفاتار الأعضاء (30px)،
    ولو الصورة مش موجودة أو فشل تحميلها بيرجع لحرف «م» في دايرة زيها. */
function MeAvatar() {
  const [bad, setBad] = useState(false);
  return (
    <span className="tg-avb tg-av-me" aria-hidden>
      {bad
        ? <i className="tg-me-fb">م</i>
        : <img className="tg-me-img" src="/avatar-user.webp" alt="" onError={() => setBad(true)} />}
    </span>
  );
}

/** نص الرسالة زي ما هو، بس اللينك يبقى عنصر مستقل باتجاهه (dir="auto")
    عشان علامات الـURL ما تتقلبش وسط العربي، والكسر يفضل جوه الفقاعة. مفيش أي تغيير في النص نفسه. */
const URL_SPLIT = /(https?:\/\/[^\s]+)/g;
function Body({ text }: { text: string }) {
  const parts = text.split(URL_SPLIT);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((p, i) => (i % 2
        ? <span key={i} dir="auto" className="tg-url">{p}</span>
        : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

/** v65-17: مقارنة زمنية رقمية بالمللي/الثانية (مش مقارنة نصية) عشان الترتيب يبقى مضبوط */
const tsOf = (v?: string | null): number => {
  if (!v) return 0;
  const t = Date.parse(v);
  return Number.isNaN(t) ? 0 : t;
};

/** v65-17: نسخ نص بـclipboard مع fallback لـexecCommand على أندرويد */
async function copyText(text: string): Promise<boolean> {
  const clean = text ?? '';
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(clean);
      return true;
    }
  } catch { /* نكمل بالبديل */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = clean;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, clean.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}

function CopyBtn({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const run = async () => {
    const ok = await copyText(text);
    if (!ok) return;
    setDone(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDone(false), 1500);
  };
  return (
    <button type="button" className={`tg-copy${done ? ' done' : ''}`} aria-label="نسخ نص الرسالة"
            title="نسخ" onClick={(e) => { e.stopPropagation(); void run(); }}>
      {done
        ? <span className="tg-copy-ok">✓</span>
        : <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
               strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>}
    </button>
  );
}

const time = (iso?: string | null) => {
  if (!iso) return '';
  try { return new Intl.DateTimeFormat('ar-EG', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso)); } catch { return ''; }
};

type Live = 'typing' | 'waiting' | 'offline' | 'online' | 'unknown';

/** حالة العضو الحقيقية من آخر مهمة له — ولو مفيش بيانات خالص: «غير معروف» مش «متصل»
    v64: بنحسب بس جوبات آخر جولة جارية (round_id بتاع أحدث جولة) — قبل كده جوب قديم
    فاضل في المصفوفة كان بيلزق «يكتب الآن» على فقاعة قديمة. */
function liveOf(jobs: Job[], key: string, roundId?: string | null): Live {
  const mine = jobs
    .filter((j) => j.member_key === key && (!roundId || j.round_id === roundId))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  if (mine.length) {
    const last = mine[mine.length - 1];
    if (last.status === 'running') return 'typing';
    if (last.status === 'queued') return 'waiting';
    if (last.status === 'failed' || last.status === 'needs_human' || last.status === 'cancelled') return 'offline';
    if (last.status === 'done') return 'online';
  }
  return 'unknown';
}

const LIVE_LABEL: Record<Live, string> = {
  typing: 'يكتب الآن', waiting: 'بانتظار دوره', offline: 'غير متصل', online: 'متصل', unknown: 'غير معروف'
};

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

/* v65-18: شلنا isoAt من خانة الكتابة — كانت بتعيد كتابة الـvalue مع كل ضغطة وتلفّ @ بعلامات
   عزل غير مرئية، فـBackspace على أندرويد كان بيمسح العلامة وترجع تتحط تاني، وعلامة @ نفسها
   ما تتمسحش أبدًا. العزل بقى في العرض بس (isoMentions)، والـdir بقى على الخانة نفسها. */
const stripIso = (v: string) => v.replace(/[\u2066\u2069]/g, '');

function isoMentions(t: string): string {
  let out = t;
  for (const m of MEMBERS) out = out.split('@' + m.name).join('\u2066@' + m.name + '\u2069');
  return out;
}

/** كود الرسالة اللي العضو بيبدأ رده بيها: ↩#abc123 */
const MARK = /^[\s\u200e\u200f\u2066-\u2069]*(?:↩\ufe0f?)?\s*#\s*([0-9a-z]{3,10})\b[\s\u200e\u200f\u2066-\u2069]*/i;
function splitQuote(text: string): { code: string | null; body: string } {
  const m = MARK.exec(text || '');
  if (!m) return { code: null, body: text || '' };
  return { code: m[1].toLowerCase(), body: (text || '').slice(m[0].length) };
}

type SentMsg = { id: string; sid?: string | null; roundId: string | null; text: string; at: string; quote?: string | null; quoteId?: string | null; quoteText?: string | null; targets?: string[]; edited?: boolean; media?: MediaItem[]; pending?: boolean };

/** صف السيرفر → شكل الواجهة */
function fromRow(r: store2.ChatRow): SentMsg {
  return {
    id: r.id, sid: r.id, roundId: r.round_id, text: r.body, at: r.created_at,
    quote: r.quote_member, quoteId: r.quote_id, quoteText: r.quote_text, targets: r.targets ?? [], edited: !!r.edited_at,
    media: r.media ?? []
  };
}

/** مرجع رسالة يتقتبس: رد على عضو، على رسالتي، أو على سؤال الجلسة */
export type QuoteTarget = { id: string; name: string; member?: string; text: string; color: string };
/* selfId/selfText = رسالة محمد اللي هو بعتها دلوقتي. الرد لازم يقتبسها هي، مش الرسالة اللي هو رد عليها. */
export type ReplyPayload = { id: string; name: string; member?: string; text: string; scope: 'member' | 'council'; selfId?: string | null; selfText?: string; mediaIds?: string[] };

/** لون فقاعة العضو في الشات (v57): الذهبي لمحمد بس — فقاعة Instinct رمادي فحمي/فضلي محايد
    عشان ما تبقاش شبه فقاعة «العمدة»، والباقي بألوانهم زي ما هي. اللون الفعلي في CSS: --slate. */
const mcOf = (k?: string | null) => (k === 'instinct' ? 'var(--slate)' : (memberByKey(k ?? '')?.color ?? 'var(--gold)'));

/** هيدر فقاعة محمد (v57): الاسم + بادج «العمدة» بنفس تنسيق هيدر الأعضاء */
const ME_NAME = 'محمد مسعد';
const ME_BADGE = 'العمدة';

function MeHead() {
  return (
    <div className="tg-me-name">
      <b>{ME_NAME}</b>
      <span className="tg-mayor">{ME_BADGE}</span>
    </div>
  );
}

/** لون اسم العضو (v58): توكن نصّي منفصل عن لون الفقاعة، عشان الثيم الفاتح يقدر يغمّق
    الاسم لوحده من غير ما يلمس لون الحدود/الأفاتار. القيم في globals.css. */
const mcTextOf = (k?: string | null) => `var(--m-${k ?? 'gold'}-tx, var(--mc))`;

/** علامة حالة الرسالة (v58): SVG زي تليجرام/واتساب بدل الحروف النصية.
    - read: صحتين متداخلتين بلون واضح (الرد وصل).
    - sent: صح واحدة بلون هادي (الرسالة وصلت/في الطابور).
    - pending: ساعة رفيعة (لسه ما اتبعتتش). */
type TickState = 'read' | 'sent' | 'pending';

function Ticks({ state }: { state: TickState }) {
  if (state === 'pending') {
    return (
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2}
           strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.4V12l3.1 1.9" />
      </svg>
    );
  }
  if (state === 'sent') {
    return (
      <svg width="12" height="10" viewBox="0 0 13 10" fill="none" stroke="currentColor" strokeWidth={1.6}
           strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M.9 5.4 4.1 8.6 12 .9" />
      </svg>
    );
  }
  return (
    <svg width="17" height="10" viewBox="0 0 18 10" fill="none" stroke="currentColor" strokeWidth={1.6}
         strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M.9 5.4 4.1 8.6 12 .9" />
      <path d="M5.2 5.4 8.4 8.6 16.3 .9" />
    </svg>
  );
}

const SWIPE_MAX = 56;      // عتبة التفعيل بالبكسل
const SWIPE_DEAD = 8;      // أقل حركة قبل ما نقرر الاتجاه

/* ================= v60: ميديا الرسائل (صوت / صورة / فيديو / ملف) =================
   الملفات على bucket خاص، فالولاية بتتوقّع من مساراتها وتتعرض بـsigned URL مؤقت.
   الكاش في الذاكرة عشان ما نطلبش نفس الـURL مع كل رسم. */
const signedCache = new Map<string, { url: string; at: number }>();
const SIGN_TTL = 6 * 24 * 60 * 60 * 1000;

function useSigned(paths: string[]): Record<string, string> {
  const key = paths.filter(Boolean).join('|');
  const [map, setMap] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const p of paths) {
      const hit = signedCache.get(p);
      if (hit && Date.now() - hit.at < SIGN_TTL) out[p] = hit.url;
    }
    return out;
  });
  useEffect(() => {
    const missing = paths.filter((p) => p && !signedCache.has(p));
    if (!missing.length) return;
    let alive = true;
    (async () => {
      const got = await mediaLib.signPaths(missing);
      if (!alive) return;
      for (const [p, u] of Object.entries(got)) signedCache.set(p, { url: u, at: Date.now() });
      if (Object.keys(got).length) setMap((m) => ({ ...m, ...got }));
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return map;
}

/** أعمدة الويفورم: ارتفاع ثابت مشتق من معرّف المرفق (مش عشوائي كل رسم) */
function barsOf(id: string, n = 28): number[] {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  const out: number[] = [];
  for (let i = 0; i < n; i++) { h = Math.imul(h ^ (i + 7), 16777619); out.push(28 + (Math.abs(h >>> 8) % 72)); }
  return out;
}

function AudioBubble({ item, url }: { item: MediaItem; url?: string }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(item.duration ?? 0);
  const bars = useMemo(() => barsOf(item.id), [item.id]);
  const pct = dur ? Math.min(1, cur / dur) : 0;

  function toggle() {
    const el = ref.current;
    if (!el) return;
    if (el.paused) { void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false)); }
    else { el.pause(); setPlaying(false); }
  }

  function seek(e: React.MouseEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el || !dur) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    try { el.currentTime = x * dur; setCur(x * dur); } catch { /* ignore */ }
  }

  return (
    <div className="tg-audio" dir="ltr">
      <button type="button" className="tg-aplay" onClick={toggle} aria-label={playing ? 'إيقاف مؤقت' : 'تشغيل الملاحظة الصوتية'} disabled={!url}>
        {playing
          ? <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden><rect x="6" y="5" width="4" height="14" rx="1.2" /><rect x="14" y="5" width="4" height="14" rx="1.2" /></svg>
          : <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M8 5.5v13l11-6.5z" /></svg>}
      </button>
      <div className="tg-abars" onClick={seek} role="presentation">
        {bars.map((h, i) => (
          <i key={i} style={{ height: `${h}%` }} className={i / bars.length < pct ? 'on' : ''} />
        ))}
      </div>
      <span className="tg-atime">{mediaLib.fmtDur(playing || cur ? cur : dur)}</span>
      {url ? (
        <audio ref={ref} src={url} preload="metadata"
               onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setDur(d); }}
               onTimeUpdate={(e) => setCur(e.currentTarget.currentTime)}
               onEnded={() => { setPlaying(false); setCur(0); }} />
      ) : null}
    </div>
  );
}

function ChatMedia({ items }: { items: MediaItem[] }) {
  const paths = useMemo(() => items.map((m) => m.path), [items]);
  const urls = useSigned(paths);
  if (!items.length) return null;
  return (
    <div className="tg-media">
      {items.map((m) => (
        <div key={m.id} className={`tg-m ${m.kind}`}>
          {m.kind === 'audio' && <AudioBubble item={m} url={urls[m.path]} />}
          {m.kind === 'image' && (urls[m.path]
            ? <a href={urls[m.path]} target="_blank" rel="noreferrer" className="tg-imgw"><img className="tg-img" src={urls[m.path]} alt={m.name} /></a>
            : <div className="tg-imgw load" aria-hidden />)}
          {m.kind === 'video' && (urls[m.path]
            ? <video className="tg-vid" src={urls[m.path]} controls playsInline preload="metadata" />
            : <div className="tg-imgw load" aria-hidden />)}
          {m.kind === 'file' && (
            <a className="tg-file" href={urls[m.path] ?? '#'} target="_blank" rel="noreferrer">
              <span className="tg-fic" aria-hidden>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
              </span>
              <span className="tg-fn">{m.name}</span>
              <span className="tg-fs">{mediaLib.fmtSize(m.size)}</span>
            </a>
          )}
          {m.transcript ? <p className="tg-tr">{m.transcript}</p> : null}
        </div>
      ))}
    </div>
  );
}

/** v65-24: مشغّل ريكورد داخل الفقاعة — تشغيل/إيقاف، شريط تقديم، سرعة 1x/1.5x/2x */
function VoicePlayer({ url }: { url: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [rate, setRate] = useState(1);
  const toggle = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) { void a.play().catch(() => setPlaying(false)); }
    else a.pause();
  };
  const cycle = () => {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (ref.current) ref.current.playbackRate = next;
  };
  const fmt = (n: number) => {
    if (!isFinite(n) || n < 0) n = 0;
    const m = Math.floor(n / 60), sec = Math.floor(n % 60);
    return `${m}:${String(sec).padStart(2, '0')}`;
  };
  return (
    <div className="vp" dir="ltr">
      <audio ref={ref} src={url} preload="metadata"
             onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setCur(0); }}
             onTimeUpdate={(e) => setCur((e.target as HTMLAudioElement).currentTime)}
             onLoadedMetadata={(e) => { const a = e.target as HTMLAudioElement; setDur(a.duration || 0); a.playbackRate = rate; }} />
      <button type="button" className="vp-play" onClick={toggle} aria-label={playing ? 'إيقاف' : 'تشغيل'}>
        {playing ? (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
        ) : (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z" /></svg>
        )}
      </button>
      <input className="vp-seek" type="range" min={0} max={dur || 0} step={0.1} value={cur}
             onChange={(e) => { const v = Number(e.target.value); setCur(v); if (ref.current) ref.current.currentTime = v; }}
             aria-label="موضع التشغيل" />
      <span className="vp-time">{fmt(cur)}</span>
      <button type="button" className="vp-rate" onClick={cycle} aria-label="سرعة التشغيل">{rate}x</button>
    </div>
  );
}

export function TelegramChat({ msgs, taskText, memberKeys, jobs, sessionId, initialChat, onSend, onUndo, onFinal, onSettings, onMediaSaved, seed, onLinkSession, onUnlinkSession, linkedLabel, busy, offline, privateChat, autoShare, onAutoShared, roundNotes, openingAt, openingRoundId }: {
  msgs: Msg[];
  taskText: string;
  memberKeys: string[];
  jobs: Job[];
  sessionId: string;
  initialChat?: store2.ChatRow[] | null;
  onSend: (text: string, targets: string[] | undefined, reply: ReplyPayload | null) => Promise<void> | void;
  onUndo?: (roundId: string | null) => Promise<'ok' | 'answered' | 'none'>;
  onFinal: () => void;
  /** v59: يفتح شيت إعدادات الجلسة من قائمة ☰ في الشريط الموحّد */
  onSettings?: () => void;
  /** v62: بعد ما مرفقات الرسالة تتسجّل في session_attachments — عشان عدّاد الشيت يتحدّث */
  onMediaSaved?: () => void;
  /** v62: ملفات مشاركة أندرويد تتضاف لمعاينة الشريط */
  seed?: { name: string; size: number; blob: Blob; mime?: string }[];
  /** v63: ربط جلسة سابقة */
  onLinkSession?: () => void;
  onUnlinkSession?: () => void;
  linkedLabel?: string | null;
  busy: boolean;
  offline: boolean;
  /** v65-9: شات خاص — ممنوع أي كتابة نص صريح في localStorage */
  privateChat?: boolean;
  /** v65-20: مشاركة أندرويد — الرسالة بتتبعت لوحدها من غير أي ضغطة */
  autoShare?: { text: string; at: number } | null;
  onAutoShared?: () => void;
  /** v65-21: نصوص رسايل محمد اللي بدأت جولات (rounds.user_text) — تتدمج في الخط الزمني
     لو مفيش صف chat_messages مطابق، عشان رسالة ضايعة ما تختفيش من الشات. */
  roundNotes?: { id: string; text: string; at: string }[];
  /** v65-23: وقت إنشاء الجلسة — بيتعرض على الرسالة الافتتاحية الأولى */
  openingAt?: string | null;
  /** v65-24: معرّف الجولة 0 — تعديل سؤال الافتتاح بيكتب في rounds.user_text */
  openingRoundId?: string | null;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<QuoteTarget | null>(null);
  const [scope, setScope] = useState<'member' | 'council'>('member');
  const [sent, setSent] = useState<SentMsg[]>([]);
  const storeKey = `ai-council-chat-${sessionId}`;
  /* v65-20: المسوّدة بتتحفظ على الجهاز — لو بدّل تطبيق والاتصال قطع قبل ما يدوس إرسال، كلامه لسه موجود */
  const draftKey = `ai-council-draft-${sessionId}`;
  const roundNotesKey = (roundNotes ?? []).map((n) => `${n.id}:${(n.text || '').length}`).join('|');
  useEffect(() => {
    if (privateChat) return;
    try { const d = localStorage.getItem(draftKey); if (d) setDraft((cur) => cur || d); } catch { /* ignore */ }
  }, [draftKey, privateChat]);
  useEffect(() => {
    if (privateChat) return;
    try { if (draft) localStorage.setItem(draftKey, draft); else localStorage.removeItem(draftKey); } catch { /* ignore */ }
  }, [draft, draftKey, privateChat]);
  const initialChatRef = useRef(initialChat);
  initialChatRef.current = initialChat;
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [note, setNote] = useState('');
  const [menu, setMenu] = useState<{ id: string; mine: boolean } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  /* v64.2: حالة واحدة للزر (hidden/down/up) — setState بس لما الحالة الفعلية تتغير */
  const [fab, setFab] = useState<'hidden' | 'down' | 'up'>('hidden');
  const fabState = useRef<'hidden' | 'down' | 'up'>('hidden');
  const fabLock = useRef(0);          // قفل تحديثات السكرول بعد الضغط (ms)
  const upAccum = useRef(0);          // مسافة السحب لفوق المتواصلة
  const [newCount, setNewCount] = useState(0);

  // السحب: كل الحركة على الـDOM مباشرة (مفيش setState أثناء touchmove)
  const dragRef = useRef<{ id: string; el: HTMLElement | null; row: HTMLElement | null; x: number; y: number; dx: number; axis: 'h' | 'v' | null; armed: boolean; raf: number } | null>(null);
  const longRef = useRef<number | null>(null);
  const bubbleRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      const rows = await store2.listChat(sessionId);
      if (!alive) return;
      if (rows) {
        const mapped = rows.map(fromRow);
        /* v65-17: ممنوع مسح رسايله المحلية لما السيرفر يرجع أقل (كان بيحصل: صفوف السيرفر
           صفر ⇒ setSent([]) ⇒ رسايله تختفي وتفضل ردود الأعضاء بس ككتلة).
           الحل: ندمج السيرفر مع النسخة المحلية ونرتّبهم زمنيًا. */
        let local: SentMsg[] = [];
        if (!privateChat) {
          try { const raw = localStorage.getItem(storeKey); local = raw ? (JSON.parse(raw) as SentMsg[]) : []; } catch { local = []; }
        }
        const byId = new Map<string, SentMsg>();
        for (const m of local) byId.set(m.id, m);
        for (const m of mapped) byId.set(m.id, m);
        /* v65-18: أي رسالة محلية لسه معاهاش صف على السيرفر (id بيبدأ بـme- ومفيش صف بنفس النص
           في نفس الثانية) بتتحوّل pending وتترفع لوحدها في الطابور. */
        const serverKeys = new Set(mapped.map((r) => `${r.text.trim()}|${Math.round(tsOf(r.at) / 10000)}`));
        const mergedBase = [...byId.values()]
          .map((m) => {
            if (!m.pending && String(m.id).startsWith('me-') && !privateChat) {
              const k = `${(m.text || '').trim()}|${Math.round(tsOf(m.at) / 10000)}`;
              if (!serverKeys.has(k)) return { ...m, pending: true };
            }
            return m;
          })
          .sort((a, b) => tsOf(a.at) - tsOf(b.at));
        /* v65-21: نص رسالة محمد اللي بدأت الجولة (rounds.user_text) بيتضاف في الخط الزمني
           بتوقيت الجولة لو مفيش صف شات مطابق — قبل رد العضو اللي جاي بعدها. */
        const key = (t: string, at: string) => `${(t || '').trim()}|${Math.round(tsOf(at) / 10000)}`;
        const have = new Set(mergedBase.map((m) => key(m.text, m.at)));
        const notes: SentMsg[] = (roundNotes ?? [])
          .filter((n) => (n.text || '').trim() && !have.has(key(n.text, n.at)))
          .map((n) => ({ id: `rn-${n.id}`, sid: null, roundId: n.id, text: n.text, at: n.at,
                         quote: null, quoteId: null, quoteText: null, targets: [], media: [] }));
        const hiddenNow = (() => { try { return JSON.parse(localStorage.getItem(`ai-council-hidden-${sessionId}`) || '[]') as string[]; } catch { return []; } })();
        const merged = [...mergedBase, ...notes]
          .filter((m) => !hiddenNow.includes(m.id))
          .sort((a, b) => tsOf(a.at) - tsOf(b.at));
        setSent(merged);
        if (!privateChat) { try { localStorage.setItem(storeKey, JSON.stringify(merged.slice(-60))); } catch { /* ignore */ } }
        return;
      }
      // أوفلاين أو فشل طلب: النسخة المحفوظة (IndexedDB ثم الجهاز)
      const cached = initialChatRef.current;
      if (cached && cached.length) {
        setSent(cached.map(fromRow));
        if (!privateChat) { try { localStorage.setItem(storeKey, JSON.stringify(cached.map(fromRow).slice(-60))); } catch { /* ignore */ } }
        return;
      }
      if (privateChat) { setSent([]); return; }
      try {
        const raw = localStorage.getItem(storeKey);
        setSent(raw ? (JSON.parse(raw) as SentMsg[]) : []);
      } catch { setSent([]); }
    })();
    return () => { alive = false; };
  }, [storeKey, sessionId, roundNotesKey]);

  /* ---------- v65-18: طابور رفع تلقائي لرسايل محمد اللي اتحفظت محليًا بس ==========
     أي رسالة فشل حفظها على السيرفر بتتحفظ بـpending:true، وهنا بنحاول نرفعها تاني
     لوحدنا (عند الفتح وبعد أي إرسال جديد) — من غير أي ضغطة من محمد. */
  const flushing = useRef(false);
  const [flushTick, setFlushTick] = useState(0);
  /* ---------- v65-24: ريكوردات يدوية (بالطلب فقط) ---------- */
  const [tts, setTts] = useState<Record<string, { state: string; url?: string; err?: string }>>({});
  /* v65-28: كارت معاينة اللينك لكل رسالة */
  const [lps, setLps] = useState<Record<string, LinkPreview | null>>({});
  /* v65-29: معاينة لينكات رسايل محمد نفسه (الافتتاحية والمتابعة) */
  const [ulp, setUlp] = useState<Record<string, LinkPreview | null>>({});
  /* v65-24: تعديل سؤال الافتتاح — يكتب في rounds.user_text و sessions.task_text */
  const [openEditing, setOpenEditing] = useState(false);
  const [openText, setOpenText] = useState('');
  const [openingEdited, setOpeningEdited] = useState(false);
  useEffect(() => {
    if (!openingRoundId) { setOpeningEdited(false); return; }
    let alive = true;
    void (async () => {
      try {
        const st = await store2.openingEditedState(sessionId, openingRoundId);
        if (alive) setOpeningEdited(st);
      } catch { /* ignore */ }
    })();
    return () => { alive = false; };
  }, [sessionId, openingRoundId]);
  async function saveOpening() {
    const clean = openText.trim();
    if (!clean) return;
    const ok = await store2.editOpeningText(sessionId, openingRoundId, clean);
    setOpenEditing(false);
    if (ok) { setOpeningEdited(true); try { onMediaSaved?.(); } catch { /* ignore */ } }
  }

  const ttsPoll = useRef<number | null>(null);
  const ttsKeyOf = (m: { round_id?: string | null; member_key: string }) => `${m.round_id ?? ''}|${m.member_key}`;

  const refreshTts = async () => {
    if (privateChat) return;
    try {
      for (const m of msgs) {
        try {
          const jobKey = ttsKeyOf(m);
          if (tts[jobKey]?.url) continue;
          const up = await store2.takeTtsResult(sessionId, { id: m.id, member_key: m.member_key, round_id: m.round_id });
          if (up.url) setTts((cur) => ({ ...cur, [jobKey]: { state: 'done', url: up.url! } }));
          else if (up.error) setTts((cur) => ({ ...cur, [jobKey]: { state: 'error', err: up.error! } }));
        } catch { /* ignore */ }
      }
      const st = await store2.ttsState(sessionId);
      /* v65-24: دفاعي — أي جوب «done» من غير ملف صوت ولا audio_url = فشل،
         مش نجاح فاضي. وده كمان بيفتح الباب لجوب جديد لنفس الرسالة. */
      setTts((cur) => {
        const next = { ...cur };
        for (const m of msgs) {
          const k = ttsKeyOf(m);
          const url = st.audio[m.id] || st.audio[k];
          if (url) { next[k] = { state: 'done', url }; continue; }
          const js = st.jobs[k];
          if (!js) continue;
          if (next[k]?.url) continue;
          if (js === 'failed' || js === 'error') { next[k] = { state: 'error' }; continue; }
          if (js === 'done') { next[k] = { state: 'error' }; continue; }
          next[k] = { state: js };
        }
        return next;
      });
    } catch { /* ignore */ }
  };

  useEffect(() => {
    if (privateChat) return;
    void refreshTts();
    ttsPoll.current = window.setInterval(() => { void refreshTts(); }, 5000);
    /* v65-24: الرفع بيحصل في أي لحظة — أول فتح، وأول ما الشاشة ترجع، وأول ما النت يرجع */
    const kick = () => { void refreshTts(); };
    document.addEventListener('visibilitychange', kick);
    window.addEventListener('focus', kick);
    window.addEventListener('online', kick);
    return () => {
      if (ttsPoll.current) window.clearInterval(ttsPoll.current);
      document.removeEventListener('visibilitychange', kick);
      window.removeEventListener('focus', kick);
      window.removeEventListener('online', kick);
    };
  }, [sessionId, privateChat, msgs.length]);

  /* v65-28: معاينة روابط اللينكات — يوتيوب فوري، والباقي عبر جوب link_preview.
     الشات الخاص معزول: مفيش أي جلب سيرفري ولا رفع صور منه. */
  const refreshLps = async () => {
    if (privateChat) return;
    for (const m of msgs) {
      try {
        const cur = lps[m.id] ?? (m.link_preview as LinkPreview | null) ?? null;
        if (cur && cur.title) continue;
        if (!firstLink(m.content || '')) continue;
        const lp = await syncLinkPreview(sessionId, {
          id: m.id, member_key: m.member_key, round_id: m.round_id,
          content: m.content || '', link_preview: (m.link_preview as LinkPreview | null) ?? null
        });
        if (lp) setLps((prev) => ({ ...prev, [m.id]: lp }));
      } catch { /* ignore */ }
    }
  };

  const sentRef = useRef(sent);
  sentRef.current = sent;
  const taskTextRef = useRef(taskText);
  taskTextRef.current = taskText;

  const refreshUserLps = async () => {
    if (privateChat) return;
    const targets: { key: string; roundId: string | null; text: string }[] = [];
    const tt = taskTextRef.current;
    if (hasTopic && tt) targets.push({ key: 'open:' + (openingRoundId ?? ''), roundId: openingRoundId ?? null, text: tt });
    for (const sm of sentRef.current) if (sm.text) targets.push({ key: 's:' + sm.id, roundId: openingRoundId ?? null, text: sm.text });
    for (const t of targets) {
      if (!firstLink(t.text)) continue;
      const have = ulp[t.key];
      if (have && have.title) continue;
      try {
        const lp = await userLinkPreview(sessionId, t.roundId, t.text);
        if (lp) setUlp((prev) => ({ ...prev, [t.key]: lp }));
      } catch { /* ignore */ }
    }
  };

  useEffect(() => {
    if (privateChat) return;
    void refreshLps();
    void refreshUserLps();
    const t = window.setInterval(() => { void refreshLps(); void refreshUserLps(); }, 8000);
    const kick = () => { void refreshLps(); void refreshUserLps(); };
    document.addEventListener('visibilitychange', kick);
    window.addEventListener('focus', kick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', kick);
      window.removeEventListener('focus', kick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, privateChat, msgs.length, sent.length, taskText]);

  async function startTts(m: Msg) {
    if (privateChat) return;
    const k = ttsKeyOf(m);
    /* v65-24: أي محاولة جديدة = جوب جديد فعلًا (مفيش منع بسبب جوب قديم done فاضي) */
    setTts((cur) => ({ ...cur, [k]: { state: 'queued' } }));
    const res = await store2.requestTts(sessionId, { id: m.id, member_key: m.member_key, round_id: m.round_id, content: plainText(m.content) });
    if (res.error) setTts((cur) => ({ ...cur, [k]: { state: 'error', err: res.error! } }));
    else window.setTimeout(() => { void refreshTts(); }, 2500);
  }

  /* v65-20: الطابور بيحاول لوحده — أول ما النت يرجع (online)، وأول ما التطبيق يرجع للشاشة،
     وكل ٢٠ ثانية كضمانة لو الحدث ما وصلش. مفيش أي ضغطة من محمد. */
  useEffect(() => {
    if (privateChat) return;
    const kick = () => setFlushTick((t) => t + 1);
    window.addEventListener('online', kick);
    document.addEventListener('visibilitychange', kick);
    const iv = window.setInterval(kick, 20000);
    return () => {
      window.removeEventListener('online', kick);
      document.removeEventListener('visibilitychange', kick);
      window.clearInterval(iv);
    };
  }, [privateChat]);
  useEffect(() => {
    if (privateChat) return;                      /* الخاص بيفضل معزول — مفيش رفع تلقائي */
    const pend = sent.filter((x) => x.pending);
    if (!pend.length || flushing.current) return;
    flushing.current = true;
    let cancelled = false;
    (async () => {
      let list = [...sent];
      /* v65-20: قبل الرفع بنقرا صفوف السيرفر — أي رسالة وصلت فعلًا (نفس النص في نفس العشر ثواني)
         بتتبدّل بصف السيرفر بدل ما تترفع تاني، فمفيش تكرار حتى لو الرد ضاع في النص. */
      let serverRows: store2.ChatRow[] | null = null;
      try { serverRows = await store2.listChat(sessionId); } catch { serverRows = null; }
      if (cancelled) { flushing.current = false; return; }
      const keyOf = (t: string, at: string) => `${(t || '').trim()}|${Math.round(tsOf(at) / 10000)}`;
      const seen = new Map<string, store2.ChatRow>();
      for (const r of serverRows ?? []) seen.set(keyOf(r.body, r.created_at), r);
      for (const m of pend) {
        const hit = seen.get(keyOf(m.text, m.at));
        if (hit) { list = list.map((x) => (x.id === m.id ? fromRow(hit) : x)); continue; }
        let res: store2.AddChatResult;
        try {
          res = await store2.addChat(sessionId, {
            body: stripIso(m.text), targets: m.targets ?? [],
            quote: m.quoteId ? { id: m.quoteId, member: m.quote ?? 'user', text: m.quoteText ?? '' } : null,
            media: m.media
          });
        } catch { break; }
        if (cancelled) break;
        if (res.row) {
          const row = res.row;
          seen.set(keyOf(row.body, row.created_at), row);
          list = list.map((x) => (x.id === m.id ? { ...x, id: row.id, sid: row.id, at: row.created_at, pending: false } : x));
        } else break;                            /* لسه فيه مشكلة — نجرب المرة الجاية */
      }
      persist(list);
      flushing.current = false;
    })();
    return () => { cancelled = true; flushing.current = false; };
  }, [sent.length, sessionId, privateChat, flushTick]);

  /* v65-20: مشاركة أندرويد (Zero-Click) — أول ما الشات يجهز، الرسالة بتتبعت لوحدها
     بنفس مسار الضغط بالظبط (حفظ محلي → addChat → جولة للأعضاء)، وبعدها بنبلّغ الصفحة تقفل. */
  const autoFired = useRef(0);
  useEffect(() => {
    if (!autoShare || autoShare.at === autoFired.current) return;
    autoFired.current = autoShare.at;
    let alive = true;
    void (async () => {
      for (let i = 0; i < 3 && alive; i++) {
        if (!busy) { try { await send([], autoShare.text); } catch { /* ignore */ } break; }
        await new Promise((r) => setTimeout(r, 700));
      }
      if (!alive) return;
      try { onAutoShared?.(); } catch { /* ignore */ }
    })();
    return () => { alive = false; };
  }, [autoShare]);

  /* ---------- v62: زر زجاجي ذكي (نزول بعدّاد / طلوع يختفي بعد سكون) + حفظ مكان الوقوف ---------- */
  const posKey = `ai-council-scroll-${sessionId}`;
  const lastY = useRef(0);
  const upTimer = useRef(0);
  const restored = useRef(false);
  const seenLen = useRef(0);

  /* ---------- v64.2: زر السهم — rAF + hysteresis 300px + قفل 400ms بعد الضغط ---------- */
  const setFabIfChanged = (next: 'hidden' | 'down' | 'up') => {
    if (fabState.current === next) return;
    fabState.current = next;
    setFab(next);
  };
  useEffect(() => {
    const savePos = () => { try { localStorage.setItem(posKey, String(Math.round(window.scrollY))); } catch { /* ignore */ } };
    let raf = 0;
    const NEAR = 300;      // مسافة الظهور
    const LOCK = 400;      // قفل بعد الضغط
    const UP_NEED = 120;   // (محفوظ للقياس فقط — الزر بقى نزول بس)
    const compute = () => {
      raf = 0;
      const y = window.scrollY;
      const rest = document.documentElement.scrollHeight - window.innerHeight - y;
      savePos();
      if (Date.now() < fabLock.current) { lastY.current = y; return; }
      const dy = y - lastY.current;
      lastY.current = y;
      if (dy < -2) upAccum.current += -dy;
      else if (dy > 2) upAccum.current = 0;
      if (rest <= 24) { setFabIfChanged('hidden'); setNewCount(0); upAccum.current = 0; return; }
      if (rest > NEAR) { setFabIfChanged('down'); return; }
      // بين ٢٤ و٣٠٠px: الحالة تفضل زي ما هي (hysteresis)
    };
    const onScroll = () => { if (!raf) raf = window.requestAnimationFrame(compute); };
    lastY.current = window.scrollY;
    compute();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) window.cancelAnimationFrame(raf); };
  }, [posKey]);

  /* v64.2: ضغطة الزر = يختفي فورًا + قفل ٤٠٠ms + قفزة فورية لو المسافة كبيرة */
  function fabJump() {
    const doc = document.documentElement;
    const target = doc.scrollHeight;
    const dist = Math.abs(target - window.scrollY);
    fabLock.current = Date.now() + 400;
    setFabIfChanged('hidden');
    try { window.scrollTo({ top: target, behavior: dist > 1500 ? ('instant' as ScrollBehavior) : 'smooth' }); }
    catch { window.scrollTo(0, target); }
  }

  /* عدّاد الرسايل الجديدة: بيتزوّد بس لو المستخدم طالع فوق */
  useEffect(() => {
    const prev = seenLen.current;
    seenLen.current = sent.length;
    if (!prev || sent.length <= prev) return;
    const rest = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
    if (rest > 250) setNewCount((n) => n + (sent.length - prev));
  }, [sent.length]);

  /* فتح الشات على آخر رسالة تحت (أو مكان الوقوف) — بعد تحميل رسايل Supabase فعليًا */
  useEffect(() => {
    if (restored.current || !sent.length) return;
    restored.current = true;
    let saved = 0;
    try { saved = Number(localStorage.getItem(posKey) || '0'); } catch { saved = 0; }
    const top = saved > 40 ? saved : document.documentElement.scrollHeight;
    requestAnimationFrame(() => {
      try { window.scrollTo({ top, behavior: 'auto' }); } catch { window.scrollTo(0, top); }
      lastY.current = window.scrollY;
    });
  }, [sent.length, posKey]);

  const ordered = useMemo(() => [...msgs]
    .filter((m) => !store2.isSkipText(m.content))
    .sort((a, b) => tsOf(a.captured_at) - tsOf(b.captured_at)), [msgs]);
  /* v64: «يكتب الآن» لآخر جولة جارية بس */
  const currentRoundId = useMemo(() => {
    const withJobs = jobs.filter((j) => j.round_id);
    if (!withJobs.length) return null;
    return withJobs.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[withJobs.length - 1].round_id;
  }, [jobs]);
  const live = useMemo(() => Object.fromEntries(memberKeys.map((k) => [k, liveOf(jobs, k, currentRoundId)])) as Record<string, Live>, [jobs, memberKeys, currentRoundId]);
  const typing = memberKeys.filter((k) => live[k] === 'typing');
  /* v59: المستهدف بيتحدد بطريقتين — @اسم في النص، أو اختيار صريح من قائمة ☰.
     الاتنين بيتجمّعوا في نفس المصفوفة `targets` اللي كانت موجودة، فمنطق التوجيه ما اتغيّرش. */
  const [picked, setPicked] = useState<string[]>([]);
  const mentioned = useMemo(() => mentionedKeys(draft, memberKeys), [draft, memberKeys]);
  const targets = useMemo(() => {
    const out = [...mentioned];
    for (const k of picked) if (!out.includes(k)) out.push(k);
    return out;
  }, [mentioned, picked]);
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

  /* v65-10: في الخاص مفيش فقاعة موضوع خالص (طلب محمد: الفقاعة الوهمية بدون نص وبدون وقت) */
  const hasTopic = !privateChat && taskText.trim().length > 0;

  /** كل رسالة مقتبسة ممكنة، بالكود اللي العضو بيكتبه */
  const byCode = useMemo(() => {
    const map: Record<string, QuoteTarget & { mine: boolean }> = {};
    if (hasTopic) {
      const q = msgCode(taskText);
      map[q] = { id: taskText, name: 'محمد', text: taskText, color: 'var(--gold)', mine: true };
    }
    for (const m of ordered) {
      map[msgCode(m.id)] = {
        id: m.id, name: memberByKey(m.member_key)?.name ?? m.member_key, member: m.member_key,
        // النص من غير كود الاقتباس: الاقتباس بيترسم شريط، ما يتكررش جوه الكلام
        text: plainText(splitQuote(m.content).body), color: mcOf(m.member_key), mine: false
      };
    }
    for (const s of sent) {
      map[msgCode(s.id)] = { id: s.id, name: 'محمد', text: s.text, color: 'var(--gold)', mine: true };
    }
    return map;
  }, [ordered, sent, taskText, hasTopic]);

  const timeline = useMemo(() => {
    const items: ({ kind: 'msg'; at: string; m: Msg } | { kind: 'me'; at: string; s: SentMsg })[] = [
      ...ordered.map((m) => ({ kind: 'msg' as const, at: m.captured_at, m })),
      ...sent.map((s) => ({ kind: 'me' as const, at: s.at, s }))
    ];
    return items.sort((a, b) => tsOf(a.at) - tsOf(b.at));
  }, [ordered, sent]);

  /** رسالة محمد الأخيرة قبل كل رسالة عضو + الرسالة اللي محمد رد عليها (اللي جوّه اقتباسه).
      دول مرجع الاقتباس: رسالة محمد مسموحة، والرسالة اللي جوّه اقتباسه ممنوعة (وراثة). */
  const meBefore = useMemo(() => {
    const map: Record<string, { me: QuoteTarget | null; inner: string | null }> = {};
    let last: QuoteTarget | null = hasTopic ? { id: taskText, name: 'محمد', text: taskText, color: 'var(--gold)' } : null;
    let inner: string | null = null;
    for (const it of timeline) {
      if (it.kind === 'me') {
        last = { id: it.s.id, name: 'محمد', text: it.s.text, color: 'var(--gold)' };
        inner = it.s.quoteId ?? null;
        continue;
      }
      map[it.m.id] = { me: last, inner };
    }
    return map;
  }, [timeline, taskText, hasTopic]);

  /** علامات القراءة: وصلها رد بعد وقتها؟ فيه مهمة شغالة عليها؟
      (v58: نفس الشرطين بالحرف — اللي اتغير إن الناتج حالة للـSVG مش حروف) */
  const ticksOf = (s: SentMsg): TickState => {
    const answered = ordered.some((m) => (s.roundId ? m.round_id === s.roundId : m.captured_at >= s.at));
    if (answered) return 'read';
    const working = jobs.some((j) => (s.roundId ? j.round_id === s.roundId : true) && (j.status === 'queued' || j.status === 'running'));
    return working ? 'sent' : 'pending';
  };

  function cancelLong() {
    if (longRef.current) { window.clearTimeout(longRef.current); longRef.current = null; }
  }

  function haptic(ms = 8) {
    try { if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(ms); } catch { /* ignore */ }
  }

  function jumpTo(id: string) {
    const el = document.getElementById(`tg-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlash(id);
    window.setTimeout(() => setFlash((f) => (f === id ? null : f)), 1400);
  }

  function startReply(t: QuoteTarget) {
    setReplyTo(t);
    setScope(t.member ? 'member' : 'council');
    setMenu(null);
    haptic();
    boxRef.current?.focus();
  }

  /* ---------- السحب للرد: pointer + rAF + translate3d ---------- */
  function onDown(e: React.PointerEvent, t: QuoteTarget) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = bubbleRefs.current[t.id];
    const row = el?.closest('.tg-msg') as HTMLElement | null;
    try { row?.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    dragRef.current = { id: t.id, el: el ?? null, row, x: e.clientX, y: e.clientY, dx: 0, axis: null, armed: false, raf: 0 };
    if (longRef.current) window.clearTimeout(longRef.current);
    longRef.current = window.setTimeout(() => {
      longRef.current = null;
      const d = dragRef.current;
      if (d && d.axis === 'h') return;          // سحب جارٍ: مفيش قائمة
      dragRef.current = null;
      setMenu({ id: t.id, mine: t.name === 'محمد' });
      haptic(14);
    }, 520);
  }

  function rubber(dx: number) {
    const t = Math.abs(dx);
    const pull = t <= SWIPE_MAX ? t * 0.92 : SWIPE_MAX * 0.92 + (1 - Math.exp(-(t - SWIPE_MAX) / 110)) * 24;
    return Math.sign(dx) * pull;
  }

  function paint() {
    const d = dragRef.current;
    if (!d) return;
    d.raf = 0;
    if (!d.el) return;
    d.el.style.transform = `translate3d(${rubber(d.dx).toFixed(2)}px,0,0)`;
    d.row?.style.setProperty('--swipe', Math.min(1, Math.abs(d.dx) / SWIPE_MAX).toFixed(3));
  }

  function onMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.axis) {
      if (Math.abs(dx) < SWIPE_DEAD && Math.abs(dy) < SWIPE_DEAD) return;
      d.axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? 'h' : 'v';
      if (d.axis === 'v') {
        // سكرول عادي: نسيب الحركة للمتصفح من غير أي تدخل
        if (longRef.current) { window.clearTimeout(longRef.current); longRef.current = null; }
        dragRef.current = null;
        return;
      }
      if (longRef.current) { window.clearTimeout(longRef.current); longRef.current = null; }
      if (d.row) d.row.classList.add('dragging');
      if (d.el) d.el.style.willChange = 'transform';
    }
    if (d.axis !== 'h') return;
    d.dx = dx;
    if (!d.raf) d.raf = window.requestAnimationFrame(paint);
    const nowArmed = Math.abs(dx) >= SWIPE_MAX;
    if (nowArmed !== d.armed) {
      d.armed = nowArmed;
      d.row?.classList.toggle('armed', nowArmed);
      if (nowArmed) haptic(12);
    }
  }

  function settle(d: { el: HTMLElement | null; row: HTMLElement | null }) {
    if (d.el) {
      d.el.style.transition = 'transform 220ms cubic-bezier(0.22,1,0.36,1)';
      d.el.style.transform = 'translate3d(0,0,0)';
      window.setTimeout(() => { if (d.el) { d.el.style.transition = ''; d.el.style.willChange = ''; } }, 240);
    }
    d.row?.classList.remove('dragging', 'armed');
    d.row?.style.setProperty('--swipe', '0');
  }

  /* v65-23: إلغاء السحب/الضغط المطوّل (مكالمة جاية أو سكرول) */
  function onCancel() {
    if (longRef.current) { window.clearTimeout(longRef.current); longRef.current = null; }
    const d = dragRef.current;
    if (d && d.raf) { try { window.cancelAnimationFrame(d.raf); } catch { /* ignore */ } }
    dragRef.current = null;
  }

  function onUp(e: React.PointerEvent, t: QuoteTarget) {
    const d = dragRef.current;
    dragRef.current = null;
    if (longRef.current) { window.clearTimeout(longRef.current); longRef.current = null; }
    if (!d) return;
    if (d.raf) { window.cancelAnimationFrame(d.raf); d.raf = 0; paint(); }
    settle(d);
    if (d.axis === 'h' && d.armed) startReply(t);
    void e;
  }

  function persist(next: SentMsg[]) {
    setSent(next);
    /* v65-9: الشات الخاص ما بيتكتبش صريح في localStorage — نسخته المشفّرة في الخزنة */
    if (privateChat) return;
    try { localStorage.setItem(storeKey, JSON.stringify(next.slice(-60))); } catch { /* ignore */ }
  }

  async function send(files: UCPick[] = [], textOverride?: string) {
    const text = stripIso(textOverride ?? draft).trim();
    if ((!text && !files.length) || busy) return;
    const roundId = null; // الجولة الحقيقية بتيجي من السيرفر بعد الإرسال
    const ref = replyTo;
    /* خطاب جمع واضح في رسالتي (أنتوا/أنتم/كلكم/يا جماعة/يا شباب/رأيكم/مالكم) = الرسالة للمجلس كله
       حتى لو ساحب رسالة عضو معين — نفس قاعدة التوجيه في lib/prompt.ts. */
    const plural = !!ref?.member && isPluralAddress(text);
    const scopeNow: 'member' | 'council' = ref?.member ? (scope === 'council' || plural ? 'council' : 'member') : 'council';
    const to = ref && scopeNow === 'member' && ref.member ? [ref.member] : (targets.length ? targets : undefined);
    const quotedName = ref ? (ref.member ? (memberByKey(ref.member)?.name ?? ref.name) : 'محمد') : null;
    const quotedText = ref ? cut(ref.text, 90) : null;

    /* v65-20: أوفلاين مش معناه إن الرسالة تضيع. بتتحفظ على الجهاز في نفس اللحظة
       (قبل أي طلب شبكة) بـpending، والطابور بيرفعها لوحده أول ما النت يرجع. */
    if (offline) {
      if (!text) { setNote('أوفلاين — المرفقات محتاجة نت، فمفيش حاجة اتحفظت.'); return; }
      const offEntry: SentMsg = {
        id: 'me-' + Date.now(), roundId, text, at: new Date().toISOString(),
        quote: quotedName, quoteId: ref?.id ?? null, quoteText: quotedText, targets: to,
        media: [], pending: true
      };
      setDraft(''); setReplyTo(null); setPicked([]);
      if (boxRef.current) { boxRef.current.style.height = 'auto'; }
      persist([...sent, offEntry]);
      setNote(files.length
        ? 'مفيش نت دلوقتي — الرسالة اتحفظت على الجهاز (من غير المرفقات) وهتترفع لوحدها أول ما النت يرجع.'
        : 'مفيش نت دلوقتي — الرسالة اتحفظت على الجهاز وهتترفع لوحدها أول ما النت يرجع.');
      return;
    }

    /* v60: رفع حقيقي للمرفقات على Storage + تفريغ صوتي عربي قبل ما الرسالة تتحفظ،
       عشان التفريغ يدخل في سياق الأعضاء من أول لحظة (addRound بيقرأ من القاعدة). */
    const uploaded: MediaItem[] = [];
    if (files.length) {
      setNote('جارٍ رفع المرفقات…');
      for (const f of files) {
        if (!f.blob) continue;
        try {
          let item = await mediaLib.uploadMedia(sessionId, f.blob, {
            name: f.name, mime: f.mime || f.blob.type || 'application/octet-stream',
            kind: f.kind === 'audio' ? 'audio' : undefined, duration: f.duration
          });
          /* v62: في وضع المعاينة مفيش Storage — بنسجّل عنصر محلي عشان مسار المرفقات يبان كامل */
          if (!item && isDemo()) {
            const mime = f.mime || f.blob.type || 'application/octet-stream';
            item = { id: `demo-${Date.now()}-${uploaded.length}`, kind: mediaLib.kindOf(mime, f.name), path: `demo/${f.name}`,
                     mime, size: f.blob.size, name: f.name, duration: f.duration } as MediaItem;
          }
          if (!item) continue;
          if (item.kind === 'audio' && !item.transcript) {
            setNote('جارٍ تفريغ الملاحظة الصوتية…');
            const tr = await mediaLib.transcribe(f.blob);
            if (tr.ok && tr.text) item.transcript = tr.text;
            else setNote(`الصوت اترفع، لكن التفريغ فشل — ${tr.error ?? 'جرّب تاني'}`);
          }
          uploaded.push(item);
        } catch (e) {
          setNote(`فشل رفع ${f.name} — ${(e as Error).message}`);
        }
      }
      if (!uploaded.length && !text) { setNote('مفيش أي مرفق اترفع — الرسالة ما اتبعتتش.'); return; }
    }

    const entry: SentMsg = {
      id: 'me-' + Date.now(), roundId, text, at: new Date().toISOString(),
      quote: quotedName, quoteId: ref?.id ?? null, quoteText: quotedText, targets: to,
      media: uploaded
    };
    setDraft(''); setReplyTo(null); setPicked([]);
    if (boxRef.current) { boxRef.current.style.height = 'auto'; }
    persist([...sent, entry]);
    /* v65-20: أي استثناء شبكة يتحوّل لصف pending بدل ما الرسالة تضيع */
    let savedRes: store2.AddChatResult;
    try {
      savedRes = await store2.addChat(sessionId, {
        body: stripIso(text), roundId, targets: to ?? [],
        quote: ref ? { id: ref.id, member: ref.member ?? 'user', text: quotedText ?? '' } : null,
        media: uploaded
      });
    } catch (e) {
      savedRes = { row: null, error: (e as Error).message || 'فشل الاتصال بالسيرفر' };
    }
    const saved = savedRes.row;
    /* v62: نفس المرفقات بتتسجّل في session_attachments كمان، فتظهر في «المرفقات والمراجعة المزدوجة» */
    let mediaIds: string[] = [];
    if (uploaded.length) {
      try { mediaIds = await store2.registerChatMedia(sessionId, uploaded); onMediaSaved?.(); }
      catch (e) { /* v64: الفشل ما يفضلش صامت — قبل كده كان بيرمي في السكوت والعدّاد يفضل ٠ */
        setNote(`المرفق محفوظ في الشات، لكن تسجيله في «المرفقات» فشل — ${(e as Error).message}`);
      }
    }
    if (saved) {
      persist([...sent, { ...entry, id: saved.id, sid: saved.id, at: saved.created_at }]);
      setNote('');
    } else {
      /* v65-18: بنسجّل الرسالة في طابور محلي (pending) وبنحاول ترفعها لوحدها بعدين،
         وبنطلّع سبب الفشل الحقيقي بدل «مفيش اتصال» العام. */
      persist([...sent, { ...entry, pending: true }]);
      setNote(`الرسالة اتحفظت على الجهاز — ${savedRes.error ?? 'فشل الحفظ على السيرفر'} · هتترفع لوحدها أول ما السيرفر يستجيب.`);
    }
    const payload: ReplyPayload | null = (ref || mediaIds.length)
      ? { id: ref?.id ?? (saved?.id ?? ''), name: quotedName ?? 'محمد', member: ref?.member, text: ref?.text ?? '',
          scope: scopeNow, selfId: saved?.id ?? null, selfText: text, mediaIds }
      : null;
    try { await onSend(text, to, payload); } catch { /* الرسالة محفوظة بالفعل */ }
  }

  async function saveEdit(id: string) {
    const clean = stripIso(editText).trim();
    if (!clean) return;
    const ok = await store2.editChat(id, clean);
    /* v65-23: لو الرسالة مرتبطة بجولة، النص الجديد يتكتب في rounds.user_text كمان */
    const target = sent.find((x) => x.id === id);
    if (target?.roundId) await store2.editRoundUserText(target.roundId, clean);
    persist(sent.map((x) => (x.id === id ? { ...x, text: clean, edited: true } : x)));
    setEditing(null); setEditText(''); setMenu(null);
    if (!ok) setNote('التعديل محفوظ على الجهاز بس — السيرفر مش متاح.');
  }

  /* v65-23: «حذف من عندي» = إخفاء محلي بس — صفر مساس بقاعدة البيانات */
  const hiddenKey = `ai-council-hidden-${sessionId}`;
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  useEffect(() => {
    try { const raw = localStorage.getItem(hiddenKey); setHiddenIds(raw ? JSON.parse(raw) : []); } catch { setHiddenIds([]); }
  }, [hiddenKey]);
  function hideLocal(s: SentMsg) {
    const next = [...new Set([...hiddenIds, s.id])];
    setHiddenIds(next);
    try { localStorage.setItem(hiddenKey, JSON.stringify(next.slice(-200))); } catch { /* ignore */ }
    persist(sent.filter((x) => x.id !== s.id));
    setMenu(null);
  }

  /* v65-23: «حذف من عند الجميع» = حذف نهائي من القاعدة + إلغاء الجوبات اللي لسه queued بس */
  async function removeEverywhere(s: SentMsg) {
    setMenu(null);
    try {
      if (s.roundId) await store2.cancelQueuedJobs(s.roundId);
      await store2.deleteChat(s.id);
      await store2.editRoundUserText(s.roundId, '');
    } catch { /* ignore */ }
    persist(sent.filter((x) => x.id !== s.id));
  }

  async function remove(s: SentMsg) {
    await removeEverywhere(s);
  }

  async function undo(s: SentMsg) {
    const res = onUndo ? await onUndo(s.roundId) : 'none';
    if (res === 'answered') { setNote('مش هينفع تراجع — وصلت ردود على التوجيه ده.'); return; }
    await remove(s);
    setNote(res === 'ok' ? 'اتلغى التوجيه.' : '');
  }

  function pick(m: { name: string }) {
    setDraft((d) => stripIso(d).replace(/@([^@]*)$/, '\u2066@' + m.name + '\u2069 '));
    boxRef.current?.focus();
  }

  const menuTarget = menu ? (menu.mine ? (sent.find((x) => x.id === menu.id) ?? null) : (ordered.find((x) => x.id === menu.id) ?? null)) : null;
  /* v65-29: كارت المعاينة — صورة عريضة فوق، وتحتها العنوان وشارة المنصة (زي واتساب) */
  const LpCard = ({ lp }: { lp: LinkPreview | null | undefined }) => {
    if (!lp || privateChat) return null;
    const label = PLATFORM_LABEL[lp.platform] || 'Web';
    const title = (lp.title || '').trim();
    return (
      <a className="tg-lp" href={lp.url} target="_blank" rel="noopener noreferrer">
        {lp.image_url ? (
          <img className="tg-lp-img" src={lp.image_url} alt="" loading="lazy"
               onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
        ) : null}
        <span className="tg-lp-txt">
          {title ? <b>{cut(title, 90)}</b> : null}
          <i><span className="tg-lp-badge">{label}</span>{lp.account ? ` · ${lp.account}` : (lp.site ? ` · ${lp.site}` : '')}</i>
        </span>
      </a>
    );
  };

  /* v65-29: نفس الكارت لنفس الفقاعة، ومن غير تكرار الرابط الخام لما الكارت ناجح */
  const lpForMember = (m: Msg): LinkPreview | null =>
    lps[m.id] ?? (m.link_preview as LinkPreview | null) ?? instantPreview(firstLink(m.content || ''));
  const lpForUser = (key: string, text: string): LinkPreview | null =>
    ulp[key] ?? instantPreview(firstLink(text || ''));
  const cardOk = (lp: LinkPreview | null) => !!lp && (!!lp.image_url || !!lp.title);
  const withCard = (text: string, lp: LinkPreview | null) => {
    if (!cardOk(lp)) return text;
    const u = firstLink(text || '');
    if (!u) return text;
    return (text || '').split(u).join(' ').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  };

  const opening: QuoteTarget = { id: taskText, name: 'محمد', text: taskText, color: 'var(--gold)' };

  return (
    <div className="tg">
      <div className="tg-scroll">
        {/* سؤال محمد اللي فتح الجلسة: أول رسالة في الثريد — مفيش فقاعة خالص في الخاص */}
        {hasTopic && (
          <div className="tg-me tg-open" id={`tg-open`}
               onPointerDown={(e) => onDown(e, opening)}
               onPointerUp={(e) => onUp(e, opening)}
               onPointerCancel={onCancel}
               onContextMenu={(e) => { e.preventDefault(); setMenu({ id: taskText, mine: true }); }}>
            <MeAvatar />
            <div className="tg-me-b">
              <MeHead />
              {openEditing ? (
                <div className="tg-edit">
                  <textarea rows={3} value={openText} onChange={(e) => setOpenText(e.target.value)} />
                  <div className="tg-edit-b">
                    <button type="button" onClick={() => void saveOpening()}>حفظ</button>
                    <button type="button" className="ghost" onClick={() => setOpenEditing(false)}>إلغاء</button>
                  </div>
                </div>
              ) : (
                <>
                  <LpCard lp={lpForUser('open:' + (openingRoundId ?? ''), taskText)} />
                  <p className="tg-me-tx"><Body text={isoMentions(plainLines(withCard(taskText, lpForUser('open:' + (openingRoundId ?? ''), taskText))))} /></p>
                </>
              )}
              <div className="tg-me-f">
                {openingEdited ? <span className="tg-ed">معدّلة</span> : null}
                {openingAt ? <span className="tg-tm">{time(openingAt)}</span> : null}
                <CopyBtn text={taskText} />
              </div>
            </div>
          </div>
        )}

        {timeline.map((it, i) => {
          const prev = timeline[i - 1];
          if (it.kind === 'me') {
            const s = it.s;
            const q = s.quoteId ? byCode[msgCode(s.quoteId)] : null;
            const qq = q ?? (s.quote ? { name: s.quote, text: s.quoteText ?? '', color: 'var(--gold)' } : null);
            return (
              <div key={s.id} id={`tg-${s.id}`} className={`tg-me${flash === s.id ? ' flash' : ''}`}
                   onPointerDown={(e) => onDown(e, { id: s.id, name: 'محمد', text: s.text, color: 'var(--gold)' })}
                   onPointerUp={(e) => onUp(e, { id: s.id, name: 'محمد', text: s.text, color: 'var(--gold)' })}
                   onPointerCancel={onCancel}
                   onContextMenu={(e) => { e.preventDefault(); setMenu({ id: s.id, mine: true }); }}>
                <MeAvatar />
                <div className="tg-me-b">
                  <MeHead />
                  {qq && (
                    <button type="button" className="tg-q" style={{ ['--qc' as any]: qq.color }}
                            onClick={() => s.quoteId && jumpTo(s.quoteId === taskText ? 'open' : s.quoteId)}>
                      <b>{qq.name}</b><span>{cut(qq.text, 70)}</span>
                    </button>
                  )}
                  <LpCard lp={lpForUser('s:' + s.id, s.text)} />
                  <p className="tg-me-tx"><Body text={isoMentions(plainLines(withCard(s.text, lpForUser('s:' + s.id, s.text))))} /></p>
                  {s.media?.length ? <ChatMedia items={s.media} /> : null}
                  {editing === s.id ? (
                    <div className="tg-edit">
                      <textarea rows={2} value={editText} onChange={(e) => setEditText(e.target.value)} />
                      <div className="tg-edit-b">
                        <button type="button" onClick={() => void saveEdit(s.id)}>حفظ</button>
                        <button type="button" className="ghost" onClick={() => { setEditing(null); setEditText(''); }}>إلغاء</button>
                      </div>
                    </div>
                  ) : null}
                  <div className="tg-me-f">
                    {s.targets?.length ? <span className="tg-to">{s.targets.map((k) => memberByKey(k)?.name ?? k).join(' · ')}</span> : null}
                    {s.edited ? <span className="tg-ed">معدّلة</span> : null}
                    <CopyBtn text={s.text} />
                    <span className="tg-stampwrap">
                      <span className="tg-stamp">
                        <span className="tg-tm">{time(s.at)}</span>
                        <span className={`tg-ticks ${ticksOf(s)}`} aria-label="حالة الرسالة"><Ticks state={ticksOf(s)} /></span>
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            );
          }
          const m = it.m;
          const mm = memberByKey(m.member_key);
          const newRun = !prev || prev.kind !== 'msg' || prev.m.member_key !== m.member_key;
          const isOpen = !!open[m.id];
          const l = live[m.member_key] ?? 'online';
          const parsed = splitQuote(m.content);
          /* قاعدة الاقتباس (v56): اقتباس محمد أو زميل يظهر زي ما هو، والاقتباس الذاتي
             ووراثة الاقتباس اللي جوّه رسالة محمد بيتحوّلوا لرسالة محمد اللي قبله. */
          const raw = parsed.code ? byCode[parsed.code] : null;
          const around = meBefore[m.id];
          const quoted = parsed.code ? pickQuote(raw, m.member_key, around?.me ?? null, around?.inner ?? null) : null;
          const body = parsed.code ? parsed.body : m.content;
          const lines = plainLines(body).split('\n').length;
          const long = lines > 15 || plainText(body).length > 900;
          const target: QuoteTarget = { id: m.id, name: mm?.name ?? m.member_key, member: m.member_key, text: plainText(body), color: mcOf(m.member_key) };
          return (
            <div key={m.id} id={`tg-${m.id}`} className={flash === m.id ? 'tg-flash' : undefined}>
              <div className={`tg-msg${newRun ? ' run' : ''}`}
                   style={{ ['--mc' as any]: mcOf(m.member_key), ['--mctx' as any]: mcTextOf(m.member_key) }}
                   onPointerDown={(e) => onDown(e, target)}
                   onPointerMove={onMove}
                   onPointerUp={(e) => onUp(e, target)}
                   onPointerCancel={() => {
                     const d = dragRef.current; dragRef.current = null; cancelLong();
                     if (d) settle(d);
                   }}
                   onDoubleClick={() => startReply(target)}
                   onContextMenu={(e) => { e.preventDefault(); setMenu({ id: m.id, mine: false }); }}>
                <span className="tg-swipe-ico" aria-hidden>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
                       strokeLinecap="round" strokeLinejoin="round"><path d="M9 7L4 12l5 5" /><path d="M4 12h9a6 6 0 0 1 6 6v1" /></svg>
                </span>
                <div className="tg-av">
                  {newRun ? <span className="tg-avb"><MemberLogo k={m.member_key} size={18} /><i className={`tg-cdot ${l}`} aria-hidden /></span> : null}
                </div>
                <div className="tg-bubble" ref={(el) => { bubbleRefs.current[m.id] = el; }}>
                  {newRun && (
                    <div className="tg-name">
                      <b>{mm?.name ?? m.member_key}</b>
                      <span className="tg-tag">{mm?.tag}</span>
                      {l === 'typing' || l === 'offline' ? <span className={`tg-conn ${l}`}>{LIVE_LABEL[l]}</span> : null}
                    </div>
                  )}
                  {quoted && (
                    <button type="button" className="tg-q" style={{ ['--qc' as any]: quoted.color }}
                            onClick={() => jumpTo(quoted.id === taskText ? 'open' : quoted.id)}>
                      <b>{quoted.name}</b><span>{cut(quoted.text, 64)}</span>
                    </button>
                  )}
                  <LpCard lp={lpForMember(m)} />
                  <p className={`tg-tx${isOpen || !long ? ' open' : ''}`}><Body text={isoMentions(plainLines(withCard(body, lpForMember(m))))} /></p>
                  <div className="tg-foot">
                    {long && (
                      <button className="tg-more" onClick={() => setOpen((o) => ({ ...o, [m.id]: !isOpen }))}>{isOpen ? 'عرض أقل' : 'عرض المزيد'}</button>
                    )}
                    <span style={{ flex: 1 }} />
                    <CopyBtn text={plainText(body)} />
                    {!privateChat && tts[ttsKeyOf(m)]?.url ? null : (!privateChat ? (
                      <button type="button" className={`tg-tts${tts[ttsKeyOf(m)]?.state === 'queued' || tts[ttsKeyOf(m)]?.state === 'generating' ? ' busy' : ''}`}
                              aria-label="تحويل الرد لريكورد صوتي"
                              onClick={() => { void startTts(m); }}>
                        {tts[ttsKeyOf(m)]?.state === 'queued' || tts[ttsKeyOf(m)]?.state === 'generating' ? (
                          <span className="tg-tts-spin" aria-hidden />
                        ) : (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                            <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
                          </svg>
                        )}
                      </button>
                    ) : null)}
                    {!privateChat && (tts[ttsKeyOf(m)]?.state === 'queued' || tts[ttsKeyOf(m)]?.state === 'generating') ? (
                      <span className="tg-tts-note">جاري التوليد…</span>
                    ) : null}
                    {!privateChat && tts[ttsKeyOf(m)]?.state === 'error' ? (
                      <button type="button" className="tg-tts-note err" title={tts[ttsKeyOf(m)]?.err || ''}
                              onClick={() => { setTts((cur) => ({ ...cur, [ttsKeyOf(m)]: { state: 'queued' } })); void startTts(m); }}>
                        مقدرتش أولّد الصوت — إعادة محاولة
                      </button>
                    ) : null}
                    <span className="tg-tm">{time(m.captured_at)}</span>
                  </div>
                  {!privateChat && tts[ttsKeyOf(m)]?.url ? <VoicePlayer url={tts[ttsKeyOf(m)]!.url!} /> : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {(
        <button className={`tg-fab${fab === 'hidden' ? '' : ' on'}`} aria-hidden={fab === 'hidden'}
                aria-label="نزول لآخر الشات"
                onClick={fabJump}>
          {(true) ? (
            <>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M6 13l6 6 6-6" /></svg>
              {newCount > 0 && <span className="n" dir="ltr">{newCount > 99 ? '99+' : newCount}</span>}
            </>
          ) : (
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5" /><path d="M6 11l6-6 6 6" /></svg>
          )}
        </button>
      )}

      {menu && (menuTarget || menu.id === taskText) && (
        <div className="tg-menu-wrap" onClick={() => setMenu(null)}>
          <div className="tg-menu" onClick={(e) => e.stopPropagation()}>
            {menu.id === taskText ? (
              <>
                <button onClick={() => { setOpenEditing(true); setOpenText(taskText); setMenu(null); }}>تعديل</button>
                <button onClick={() => { void navigator.clipboard?.writeText(taskText); setMenu(null); }}>نسخ نص السؤال</button>
              </>
            ) : menu.mine ? (
              <>
                <button onClick={() => { setEditing(menu.id); setEditText((menuTarget as SentMsg).text); setMenu(null); }}>تعديل</button>
                <button onClick={() => { void navigator.clipboard?.writeText((menuTarget as SentMsg).text); setMenu(null); }}>نسخ النص</button>
                <button className="danger" onClick={() => hideLocal(menuTarget as SentMsg)}>حذف من عندي</button>
                <button className="danger" onClick={() => void removeEverywhere(menuTarget as SentMsg)}>حذف من عند الجميع</button>
                <button onClick={() => { const s = menuTarget as SentMsg; setMenu(null); void undo(s); }}>تراجع عن التوجيه</button>
              </>
            ) : (
              <>
                <button onClick={() => {
                  const mm = memberByKey((menuTarget as Msg).member_key);
                  startReply({ id: (menuTarget as Msg).id, name: mm?.name ?? '', member: (menuTarget as Msg).member_key, text: plainText((menuTarget as Msg).content), color: mcOf((menuTarget as Msg).member_key) });
                }}>رد</button>
                <button onClick={() => { void navigator.clipboard?.writeText(plainText((menuTarget as Msg).content)); setMenu(null); }}>نسخ</button>
                {!privateChat ? (
                  <button onClick={() => { const mm2 = menuTarget as Msg; setMenu(null); void startTts(mm2); }}>تحويل لريكورد صوتي</button>
                ) : null}
              </>
            )}
          </div>
        </div>
      )}

      <div className="tg-composer">
        <UnifiedComposer
          variant="chat"
          textDir="auto"
          value={draft}
          onChange={(v) => setDraft(v)}
          onSubmit={(_text, _targets, files) => send(files)}
          onVoice={async (blob, secs) => {
            await send([{ id: `v-${Date.now()}`, name: `ملاحظة-صوتية-${Date.now().toString().slice(-5)}.webm`, size: blob.size, kind: 'audio', blob, mime: blob.type, duration: secs }]);
          }}
          placeholder="إلى كل الأعضاء — اكتب @اسم..."
          busy={busy}
          offline={false}
          sendOnEnter
          inputRef={boxRef}
          members={memberKeys.map((k) => {
            const m = memberByKey(k);
            return { key: k, name: m?.name ?? k, ar: m?.ar, color: m?.color };
          })}
          targets={picked}
          onTargets={setPicked}
          onFinal={onFinal}
          onSettings={onSettings}
          settingsLabel="شيت إعدادات الجلسة"
          seed={seed}
          onLinkSession={onLinkSession}
          onUnlinkSession={onUnlinkSession}
          linkedLabel={linkedLabel}
          top={<>
        {replyTo && (
          <div className="tg-qbar">
            <div className="tg-qbar-t">
              <span>«{cut(replyTo.text, 46)}»</span>
            </div>
            {/* كبسولة التبديل: العضو لوحده ↔ + المجلس */}
            <button type="button" className={`tg-cap${scope === 'member' ? ' one' : ' all'}`}
                    aria-pressed={scope === 'council'}
                    aria-label={scope === 'member' ? 'الرد للعضو ده لوحده — اضغط عشان المجلس كله' : 'المجلس كله بيرد — اضغط عشان العضو لوحده'}
                    onClick={() => { setScope((s) => (s === 'member' ? 'council' : 'member')); haptic(6); }}>
              {scope === 'member' ? <>{replyTo.member ? (memberByKey(replyTo.member)?.name ?? replyTo.name) : 'محمد'}</> : <>+ المجلس</>}
            </button>
            <button className="tg-qx" aria-label="إلغاء الاقتباس" onClick={() => setReplyTo(null)}>✕</button>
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
        {targets.length ? (
          <div className="tg-route">
            <span>يوجَّه إلى</span>
            {targets.map((k) => (
              <b key={k} style={{ ['--mc' as any]: memberByKey(k)?.color ?? 'var(--gold)' }}>{memberByKey(k)?.name ?? k}</b>
            ))}
            <span className="tg-route-n">الباقي مش هيرد</span>
          </div>
        ) : null}
        {note ? <div className="tg-note">{note}</div> : null}
        {/* مؤشر «يكتب الآن» (v56): سطر واحد ثابت فوق خانة الكتابة —
            أفاتارز أفقية بتداخل بسيط وحد رفيع بلون الخلفية، و٣ نقط متحركة جوه كبسولة هادية. */}
        {typing.length > 0 && (
          <div className="tg-typing" aria-live="polite">
            <span className="tg-typing-av">
              {typing.slice(0, 3).map((k, i) => (
                <i key={k} style={{ zIndex: 3 - i }}><MemberLogo k={k} size={14} /></i>
              ))}
            </span>
            <span className="tg-typing-t">
              {typing.length === 1
                ? `${memberByKey(typing[0])?.name ?? typing[0]} يكتب الآن`
                : `${typing.slice(0, 2).map((k) => memberByKey(k)?.name ?? k).join(' و ')}${typing.length > 2 ? ` و${typing.length - 2} آخرين` : ''} يكتبان الآن`}
            </span>
            <span className="tg-typing-b" aria-hidden><i /><i /><i /></span>
          </div>
        )}
        </>} />
      </div>
    </div>
  );
}
