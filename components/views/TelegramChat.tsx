'use client';
/* شات المجلس الحي: جروب تليجرام حقيقي — سؤال محمد فوق، والأعضاء بيردّوا عليه كلام عادي.
   - مفيش فواصل جولات ولا قوالب: الرسالة بتوصل زي ما العضو كتبها.
   - الاقتباس حقيقي: كل رسالة ليها كود، والعضو بيبدأ رده بـ ↩#كود، والواجهة بتحوّله لشريط اقتباس.
   - كبسولة الاقتباس: [اسم العضو] = العضو ده لوحده يرد، أو «+ المجلس» = الكل يبني على المقتبس.
   - السحب للرد: translate3d على الـDOM بس، من غير أي setState أثناء الحركة. */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey, MEMBERS } from '@/lib/types';
import { plainText, plainLines, cut, pickQuote } from '@/lib/views';
import { msgCode, isPluralAddress } from '@/lib/prompt';
import * as store2 from '@/lib/store2';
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

/** عزل علامة @ وحدها جوه خانة الكتابة عشان مايتقلبش وسط النص العربي */
function isoAt(v: string): string {
  return v.replace(/[\u2066\u2069]/g, '').replace(/@[^\u0600-\u06FF@]*/g, (m) => {
    const core = m.replace(/\s+$/, '');
    return '\u2066' + core + '\u2069' + m.slice(core.length);
  });
}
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

type SentMsg = { id: string; sid?: string | null; roundId: string | null; text: string; at: string; quote?: string | null; quoteId?: string | null; quoteText?: string | null; targets?: string[]; edited?: boolean };

/** صف السيرفر → شكل الواجهة */
function fromRow(r: store2.ChatRow): SentMsg {
  return {
    id: r.id, sid: r.id, roundId: r.round_id, text: r.body, at: r.created_at,
    quote: r.quote_member, quoteId: r.quote_id, quoteText: r.quote_text, targets: r.targets ?? [], edited: !!r.edited_at
  };
}

/** مرجع رسالة يتقتبس: رد على عضو، على رسالتي، أو على سؤال الجلسة */
export type QuoteTarget = { id: string; name: string; member?: string; text: string; color: string };
/* selfId/selfText = رسالة محمد اللي هو بعتها دلوقتي. الرد لازم يقتبسها هي، مش الرسالة اللي هو رد عليها. */
export type ReplyPayload = { id: string; name: string; member?: string; text: string; scope: 'member' | 'council'; selfId?: string | null; selfText?: string };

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

const COARSE = () => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return true; } };

const SWIPE_MAX = 56;      // عتبة التفعيل بالبكسل
const SWIPE_DEAD = 8;      // أقل حركة قبل ما نقرر الاتجاه

export function TelegramChat({ msgs, taskText, memberKeys, jobs, sessionId, initialChat, onSend, onUndo, onFinal, busy, offline }: {
  msgs: Msg[];
  taskText: string;
  memberKeys: string[];
  jobs: Job[];
  sessionId: string;
  initialChat?: store2.ChatRow[] | null;
  onSend: (text: string, targets: string[] | undefined, reply: ReplyPayload | null) => Promise<void> | void;
  onUndo?: (roundId: string | null) => Promise<'ok' | 'answered' | 'none'>;
  onFinal: () => void;
  busy: boolean;
  offline: boolean;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<QuoteTarget | null>(null);
  const [scope, setScope] = useState<'member' | 'council'>('member');
  const [sent, setSent] = useState<SentMsg[]>([]);
  const storeKey = `ai-council-chat-${sessionId}`;
  const initialChatRef = useRef(initialChat);
  initialChatRef.current = initialChat;
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [note, setNote] = useState('');
  const [menu, setMenu] = useState<{ id: string; mine: boolean } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [downFab, setDownFab] = useState(false);

  // السحب: كل الحركة على الـDOM مباشرة (مفيش setState أثناء touchmove)
  const dragRef = useRef<{ id: string; el: HTMLElement | null; row: HTMLElement | null; x: number; y: number; dx: number; axis: 'h' | 'v' | null; armed: boolean; raf: number } | null>(null);
  const longRef = useRef<number | null>(null);
  const bubbleRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      const rows = await store2.listChat(sessionId);
      if (!alive) return;
      if (rows && rows.length) {
        const mapped = rows.map(fromRow);
        setSent(mapped);
        try { localStorage.setItem(storeKey, JSON.stringify(mapped.slice(-60))); } catch { /* ignore */ }
        return;
      }
      if (rows && !rows.length) { setSent([]); return; }
      // أوفلاين أو فشل طلب: النسخة المحفوظة (IndexedDB ثم الجهاز)
      const cached = initialChatRef.current;
      if (cached && cached.length) {
        setSent(cached.map(fromRow));
        try { localStorage.setItem(storeKey, JSON.stringify(cached.map(fromRow).slice(-60))); } catch { /* ignore */ }
        return;
      }
      try {
        const raw = localStorage.getItem(storeKey);
        setSent(raw ? (JSON.parse(raw) as SentMsg[]) : []);
      } catch { setSent([]); }
    })();
    return () => { alive = false; };
  }, [storeKey, sessionId]);

  useEffect(() => {
    const onScroll = () => {
      const rest = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
      setDownFab(rest > 320);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const ordered = useMemo(() => [...msgs].sort((a, b) => (a.captured_at < b.captured_at ? -1 : 1)), [msgs]);
  const live = useMemo(() => Object.fromEntries(memberKeys.map((k) => [k, liveOf(jobs, k)])) as Record<string, Live>, [jobs, memberKeys]);
  const typing = memberKeys.filter((k) => live[k] === 'typing');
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

  /** كل رسالة مقتبسة ممكنة، بالكود اللي العضو بيكتبه */
  const byCode = useMemo(() => {
    const map: Record<string, QuoteTarget & { mine: boolean }> = {};
    const q = msgCode(taskText);
    map[q] = { id: taskText, name: 'محمد', text: taskText, color: 'var(--gold)', mine: true };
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
  }, [ordered, sent, taskText]);

  const timeline = useMemo(() => {
    const items: ({ kind: 'msg'; at: string; m: Msg } | { kind: 'me'; at: string; s: SentMsg })[] = [
      ...ordered.map((m) => ({ kind: 'msg' as const, at: m.captured_at, m })),
      ...sent.map((s) => ({ kind: 'me' as const, at: s.at, s }))
    ];
    return items.sort((a, b) => (a.at < b.at ? -1 : 1));
  }, [ordered, sent]);

  /** رسالة محمد الأخيرة قبل كل رسالة عضو + الرسالة اللي محمد رد عليها (اللي جوّه اقتباسه).
      دول مرجع الاقتباس: رسالة محمد مسموحة، والرسالة اللي جوّه اقتباسه ممنوعة (وراثة). */
  const meBefore = useMemo(() => {
    const map: Record<string, { me: QuoteTarget; inner: string | null }> = {};
    let last: QuoteTarget = { id: taskText, name: 'محمد', text: taskText, color: 'var(--gold)' };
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
  }, [timeline, taskText]);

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
    try { localStorage.setItem(storeKey, JSON.stringify(next.slice(-60))); } catch { /* ignore */ }
  }

  async function send() {
    const text = stripIso(draft).trim();
    if (!text || busy || offline) return;
    const roundId = null; // الجولة الحقيقية بتيجي من السيرفر بعد الإرسال
    const ref = replyTo;
    /* خطاب جمع واضح في رسالتي (أنتوا/أنتم/كلكم/يا جماعة/يا شباب/رأيكم/مالكم) = الرسالة للمجلس كله
       حتى لو ساحب رسالة عضو معين — نفس قاعدة التوجيه في lib/prompt.ts. */
    const plural = !!ref?.member && isPluralAddress(text);
    const scopeNow: 'member' | 'council' = ref?.member ? (scope === 'council' || plural ? 'council' : 'member') : 'council';
    const to = ref && scopeNow === 'member' && ref.member ? [ref.member] : (targets.length ? targets : undefined);
    const quotedName = ref ? (ref.member ? (memberByKey(ref.member)?.name ?? ref.name) : 'محمد') : null;
    const quotedText = ref ? cut(ref.text, 90) : null;
    const entry: SentMsg = {
      id: 'me-' + Date.now(), roundId, text, at: new Date().toISOString(),
      quote: quotedName, quoteId: ref?.id ?? null, quoteText: quotedText, targets: to
    };
    setDraft(''); setReplyTo(null); setNote('');
    if (boxRef.current) { boxRef.current.style.height = 'auto'; }
    persist([...sent, entry]);
    const saved = await store2.addChat(sessionId, {
      body: stripIso(text), roundId, targets: to ?? [],
      quote: ref ? { id: ref.id, member: ref.member ?? 'user', text: quotedText ?? '' } : null
    });
    if (saved) {
      persist([...sent, { ...entry, id: saved.id, sid: saved.id, at: saved.created_at }]);
    } else {
      setNote('الرسالة محفوظة على الجهاز بس — مفيش اتصال بالسيرفر دلوقتي.');
    }
    const payload: ReplyPayload | null = ref
      ? { id: ref.id, name: quotedName ?? 'محمد', member: ref.member, text: ref.text, scope: scopeNow,
          selfId: saved?.id ?? null, selfText: text }
      : null;
    try { await onSend(text, to, payload); } catch { /* الرسالة محفوظة بالفعل */ }
  }

  async function saveEdit(id: string) {
    const clean = stripIso(editText).trim();
    if (!clean) return;
    const ok = await store2.editChat(id, clean);
    persist(sent.map((x) => (x.id === id ? { ...x, text: clean, edited: true } : x)));
    setEditing(null); setEditText(''); setMenu(null);
    if (!ok) setNote('التعديل محفوظ على الجهاز بس — السيرفر مش متاح.');
  }

  async function remove(s: SentMsg) {
    await store2.deleteChat(s.id);
    persist(sent.filter((x) => x.id !== s.id));
    setMenu(null);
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

  function grow(el: HTMLTextAreaElement) {
    el.style.height = 'auto';
    const line = 20;
    el.style.height = Math.min(el.scrollHeight, line * 5 + 14) + 'px';
    el.style.overflowY = el.scrollHeight > line * 5 + 14 ? 'auto' : 'hidden';
  }

  const menuTarget = menu ? (menu.mine ? (sent.find((x) => x.id === menu.id) ?? null) : (ordered.find((x) => x.id === menu.id) ?? null)) : null;
  const opening: QuoteTarget = { id: taskText, name: 'محمد', text: taskText, color: 'var(--gold)' };

  return (
    <div className="tg">
      <div className="tg-scroll">
        {/* سؤال محمد اللي فتح الجلسة: أول رسالة في الثريد */}
        <div className="tg-me tg-open" id={`tg-open`}>
          <MeAvatar />
          <div className="tg-me-b">
            <MeHead />
            <p className="tg-me-tx"><Body text={isoMentions(plainLines(taskText))} /></p>
          </div>
        </div>

        {timeline.map((it, i) => {
          const prev = timeline[i - 1];
          if (it.kind === 'me') {
            const s = it.s;
            const q = s.quoteId ? byCode[msgCode(s.quoteId)] : null;
            const qq = q ?? (s.quote ? { name: s.quote, text: s.quoteText ?? '', color: 'var(--gold)' } : null);
            return (
              <div key={s.id} id={`tg-${s.id}`} className={`tg-me${flash === s.id ? ' flash' : ''}`}>
                <MeAvatar />
                <div className="tg-me-b">
                  <MeHead />
                  {qq && (
                    <button type="button" className="tg-q" style={{ ['--qc' as any]: qq.color }}
                            onClick={() => s.quoteId && jumpTo(s.quoteId === taskText ? 'open' : s.quoteId)}>
                      <b>{qq.name}</b><span>{cut(qq.text, 70)}</span>
                    </button>
                  )}
                  <p className="tg-me-tx"><Body text={isoMentions(plainLines(s.text))} /></p>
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
                  <p className={`tg-tx${isOpen || !long ? ' open' : ''}`}><Body text={isoMentions(plainLines(body))} /></p>
                  <div className="tg-foot">
                    {long && (
                      <button className="tg-more" onClick={() => setOpen((o) => ({ ...o, [m.id]: !isOpen }))}>{isOpen ? 'عرض أقل' : 'عرض المزيد'}</button>
                    )}
                    <span style={{ flex: 1 }} />
                    <span className="tg-tm">{time(m.captured_at)}</span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {downFab && (
        <button className="tg-down" aria-label="نزول لآخر الشات" onClick={() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' })}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M6 13l6 6 6-6" /></svg>
        </button>
      )}

      {menu && menuTarget && (
        <div className="tg-menu-wrap" onClick={() => setMenu(null)}>
          <div className="tg-menu" onClick={(e) => e.stopPropagation()}>
            {menu.mine ? (
              <>
                <button onClick={() => { setEditing(menu.id); setEditText((menuTarget as SentMsg).text); setMenu(null); }}>تعديل</button>
                <button onClick={() => { void navigator.clipboard?.writeText((menuTarget as SentMsg).text); setMenu(null); }}>نسخ</button>
                <button className="danger" onClick={() => void remove(menuTarget as SentMsg)}>حذف</button>
                <button onClick={() => { const s = menuTarget as SentMsg; setMenu(null); void undo(s); }}>تراجع عن التوجيه</button>
              </>
            ) : (
              <>
                <button onClick={() => {
                  const mm = memberByKey((menuTarget as Msg).member_key);
                  startReply({ id: (menuTarget as Msg).id, name: mm?.name ?? '', member: (menuTarget as Msg).member_key, text: plainText((menuTarget as Msg).content), color: mcOf((menuTarget as Msg).member_key) });
                }}>رد</button>
                <button onClick={() => { void navigator.clipboard?.writeText(plainText((menuTarget as Msg).content)); setMenu(null); }}>نسخ</button>
              </>
            )}
          </div>
        </div>
      )}

      <div className="tg-composer">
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
        <div className="tg-crow">
          <textarea ref={boxRef} className="tg-input" rows={1} value={draft}
                    spellCheck={false} autoCorrect="off" autoCapitalize="off"
                    enterKeyHint="enter"
                    placeholder="إلى كل الأعضاء — اكتب @اسم..."
                    onChange={(e) => { setDraft(isoAt(e.target.value)); grow(e.target); }}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      if (COARSE()) return; // على اللمس: Enter سطر جديد دائمًا
                      if (e.shiftKey) return;
                      e.preventDefault();
                      void send();
                    }} />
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
