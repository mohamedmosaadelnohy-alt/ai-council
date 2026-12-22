'use client';
/* شات المجلس الحي: أقرب ما يكون لجروب تليجرام حقيقي.
   - هيدر سطر واحد في وضع الشات (بيتعمل في صفحة الجلسة) وخانة كتابة sticky آخر الشاشة.
   - فقاعة «يكتب الآن» حية أسفل الشات بدل شريط 0/5.
   - الاقتباس بيتسحب من نفس صف الرسالة الأصلية (quote_id) — مفيش تخمين بالاسم.
   - سحب للرد بـ60fps على الـDOM مباشرة بدون setState أثناء السحب.
   - Enter: على اللمس ينزّل سطر، وعلى الكمبيوتر يرسل (Shift+Enter سطر جديد). */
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

type SentMsg = { id: string; sid?: string | null; roundId: string | null; text: string; at: string; quote?: string | null; quoteId?: string | null; quoteText?: string | null; targets?: string[]; edited?: boolean };

/** صف السيرفر → شكل الواجهة */
function fromRow(r: store2.ChatRow): SentMsg {
  return {
    id: r.id, sid: r.id, roundId: r.round_id, text: r.body, at: r.created_at,
    quote: r.quote_member, quoteId: r.quote_id, quoteText: r.quote_text, targets: r.targets ?? [], edited: !!r.edited_at
  };
}

const COARSE = () => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return true; } };

export function TelegramChat({ rounds, msgs, taskText, title, memberKeys, jobs, sessionId, onSend, onUndo, onFinal, busy, offline }: {
  rounds: Round[];
  msgs: Msg[];
  taskText: string;
  title?: string;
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
  const [editText, setEditText] = useState('');
  const [note, setNote] = useState('');
  const [menu, setMenu] = useState<{ id: string; mine: boolean; y: number } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [downFab, setDownFab] = useState(false);

  // السحب: كل الحركة على الـDOM مباشرة (مفيش setState أثناء touchmove)
  const dragRef = useRef<{ id: string; x: number; y: number; moved: boolean; el: HTMLElement | null; row: HTMLElement | null; armed: boolean } | null>(null);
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
        try { localStorage.setItem(storeKey, JSON.stringify(mapped.slice(-40))); } catch { /* ignore */ }
        return;
      }
      if (rows && !rows.length) { setSent([]); return; }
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

  const timeline = useMemo(() => {
    const items: ({ kind: 'msg'; at: string; m: Msg } | { kind: 'me'; at: string; s: SentMsg })[] = [
      ...ordered.map((m) => ({ kind: 'msg' as const, at: m.captured_at, m })),
      ...sent.map((s) => ({ kind: 'me' as const, at: s.at, s }))
    ];
    return items.sort((a, b) => (a.at < b.at ? -1 : 1));
  }, [ordered, sent]);

  /** فهرس الرسائل بالـid — مصدر واحد لاسم ونص أي اقتباس */
  const byId = useMemo(() => {
    const map: Record<string, { name: string; text: string; color: string; mine: boolean }> = {};
    for (const m of ordered) {
      map[m.id] = { name: memberByKey(m.member_key)?.name ?? m.member_key, text: plainText(m.content), color: memberByKey(m.member_key)?.color ?? 'var(--gold)', mine: false };
    }
    for (const s of sent) map[s.id] = { name: 'أنا', text: s.text, color: 'var(--gold)', mine: true };
    return map;
  }, [ordered, sent]);

  const roundOf = (id: string | null) => rounds.find((r) => r.id === id) ?? null;
  const roundLabel = (r: Round | null) => (r?.kind === 'round0' ? 'الطرح الأول' : r?.kind === 'final' ? 'قرار الحسم' : `الجولة ${(r?.idx ?? 0) + 1}`);

  const ticksOf = (s: SentMsg) => {
    if (!s.roundId) return '🕒';
    const answered = ordered.some((m) => m.round_id === s.roundId);
    if (answered) return '✓✓';
    const hasJob = jobs.some((j) => j.round_id === s.roundId);
    return hasJob ? '✓' : '🕒';
  };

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

  function startReply(m: Msg) {
    setReplyTo(m);
    setMenu(null);
    haptic();
    boxRef.current?.focus();
  }

  /** السحب للرد — الحركة على الـDOM مباشرة، والزنبرك 220ms */
  function onDown(e: React.PointerEvent, m: Msg) {
    const el = bubbleRefs.current[m.id];
    dragRef.current = { id: m.id, x: e.clientX, y: e.clientY, moved: false, el, row: el?.parentElement ?? null, armed: false };
    if (longRef.current) window.clearTimeout(longRef.current);
    longRef.current = window.setTimeout(() => {
      dragRef.current = null;
      setMenu({ id: m.id, mine: false, y: 0 });
      haptic(14);
    }, 520);
  }

  function onMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved) {
      if (Math.abs(dy) > Math.abs(dx) * 1.5 && Math.abs(dy) > 10) { dragRef.current = null; cancelLong(); return; }
      if (Math.abs(dx) < 10 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
      d.moved = true;
      if (longRef.current) { window.clearTimeout(longRef.current); longRef.current = null; }
      if (d.el) { d.el.style.transition = 'none'; d.row?.classList.add('dragging'); }
    }
    const pull = Math.sign(dx) * Math.min(68, Math.pow(Math.abs(dx), 0.92));
    if (d.el) {
      d.el.style.transform = `translate3d(${pull}px,0,0)`;
      d.row?.style.setProperty('--swipe', String(Math.min(1, Math.abs(pull) / 54)));
    }
    if (!d.armed && Math.abs(pull) >= 54) { d.armed = true; haptic(12); }
  }

  function onUp(e: React.PointerEvent, m: Msg) {
    const d = dragRef.current;
    dragRef.current = null;
    if (longRef.current) { window.clearTimeout(longRef.current); longRef.current = null; }
    if (!d) return;
    const el = d.el;
    if (el) {
      el.style.transition = 'transform 220ms cubic-bezier(0.22,1,0.36,1)';
      el.style.transform = 'translate3d(0,0,0)';
      el.parentElement?.classList.remove('dragging');
      el.parentElement?.style.setProperty('--swipe', '0');
      window.setTimeout(() => { el.style.transition = ''; }, 240);
    }
    const dx = e.clientX - d.x;
    if (d.moved && Math.abs(dx) >= 54) startReply(m);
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
    const quotedName = replyTo ? (memberByKey(replyTo.member_key)?.name ?? replyTo.member_key) : null;
    const quotedText = replyTo ? cut(plainText(replyTo.content), 90) : null;
    const payload = replyTo ? `ردًا على ${quotedName}: «${quotedText}»\n${text}` : text;
    const entry: SentMsg = {
      id: 'me-' + Date.now(), roundId, text, at: new Date().toISOString(),
      quote: quotedName, quoteId: replyTo?.id ?? null, quoteText: quotedText, targets: to
    };
    setDraft(''); setReplyTo(null); setNote('');
    if (boxRef.current) { boxRef.current.style.height = 'auto'; }
    persist([...sent, entry]);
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

  if (!ordered.length && !sent.length) return <p className="hint" style={{ marginTop: 12 }}>لا ردود بعد — اكتب أول رسالة أو ابدأ الجولة.</p>;

  const menuMsg = menu ? (menu.mine ? sent.find((x) => x.id === menu.id) ?? null : ordered.find((x) => x.id === menu.id) ?? null) : null;

  return (
    <div className="tg">
      <div className="tg-scroll">
        {timeline.map((it, i) => {
          const prev = timeline[i - 1];
          if (it.kind === 'me') {
            const s = it.s;
            const q = s.quoteId && byId[s.quoteId] ? byId[s.quoteId] : (s.quote ? { name: s.quote, text: s.quoteText ?? '', color: 'var(--gold)', mine: false } : null);
            return (
              <div key={s.id} id={`tg-${s.id}`} className={`tg-me${flash === s.id ? ' flash' : ''}`}>
                <div className="tg-me-b">
                  {q && (
                    <button type="button" className="tg-q" style={{ ['--qc' as any]: q.color }}
                            onClick={() => s.quoteId && jumpTo(s.quoteId)}>
                      <b>{q.name}</b><span>{cut(q.text, 70)}</span>
                    </button>
                  )}
                  <p className="tg-me-tx">{isoMentions(plainLines(s.text))}</p>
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
                    <span className="tg-tm">{time(s.at)}</span><span className="tg-ticks" aria-label="حالة الرسالة">{ticksOf(s)}</span>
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
          const isOpen = !!open[m.id];
          const l = live[m.member_key] ?? 'online';
          const lines = plainLines(m.content).split('\n').length;
          const long = lines > 15 || plainText(m.content).length > 900;
          return (
            <div key={m.id} id={`tg-${m.id}`} className={flash === m.id ? 'tg-flash' : undefined}>
              {newRound && <div className="tg-sep"><span>{roundLabel(r)}</span></div>}
              <div className={`tg-msg${newRun ? ' run' : ''}`}
                   style={{ ['--mc' as any]: mm?.color ?? 'var(--gold)' }}
                   onPointerDown={(e) => onDown(e, m)}
                   onPointerMove={onMove}
                   onPointerUp={(e) => onUp(e, m)}
                   onPointerCancel={() => {
                     const d = dragRef.current; dragRef.current = null; cancelLong();
                     if (d?.el) { d.el.style.transition = 'transform 220ms cubic-bezier(0.22,1,0.36,1)'; d.el.style.transform = 'translate3d(0,0,0)'; d.el.parentElement?.classList.remove('dragging'); }
                   }}
                   onDoubleClick={() => startReply(m)}
                   onContextMenu={(e) => { e.preventDefault(); setMenu({ id: m.id, mine: false, y: 0 }); }}>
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
                  <p className={`tg-tx${isOpen || !long ? ' open' : ''}`}>{isoMentions(plainLines(m.content))}</p>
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

        {typing.length > 0 && (
          <div className="tg-typing" aria-live="polite">
            <span className="tg-typing-av">
              {typing.slice(0, 3).map((k, i) => (
                <i key={k} style={{ zIndex: 3 - i }}><MemberLogo k={k} size={16} /></i>
              ))}
            </span>
            <span className="tg-typing-b"><i /><i /><i /></span>
            <span className="tg-typing-t">
              {typing.length === 1
                ? `${memberByKey(typing[0])?.name ?? typing[0]} يكتب الآن...`
                : `${typing.slice(0, 2).map((k) => memberByKey(k)?.name ?? k).join(' و ')}${typing.length > 2 ? ` و${typing.length - 2} آخرين` : ''} يكتبان الآن...`}
            </span>
          </div>
        )}
      </div>

      {downFab && (
        <button className="tg-down" aria-label="نزول لآخر الشات" onClick={() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' })}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M6 13l6 6 6-6" /></svg>
        </button>
      )}

      {menu && menuMsg && (
        <div className="tg-menu-wrap" onClick={() => setMenu(null)}>
          <div className="tg-menu" onClick={(e) => e.stopPropagation()}>
            {menu.mine ? (
              <>
                <button onClick={() => { setEditing(menu.id); setEditText((menuMsg as SentMsg).text); setMenu(null); }}>تعديل</button>
                <button onClick={() => { void navigator.clipboard?.writeText((menuMsg as SentMsg).text); setMenu(null); }}>نسخ</button>
                <button className="danger" onClick={() => void remove(menuMsg as SentMsg)}>حذف</button>
                <button onClick={() => { const s = menuMsg as SentMsg; setMenu(null); void undo(s); }}>تراجع عن التوجيه</button>
              </>
            ) : (
              <>
                <button onClick={() => startReply(menuMsg as Msg)}>رد</button>
                <button onClick={() => { void navigator.clipboard?.writeText(plainText((menuMsg as Msg).content)); setMenu(null); }}>نسخ</button>
              </>
            )}
          </div>
        </div>
      )}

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
