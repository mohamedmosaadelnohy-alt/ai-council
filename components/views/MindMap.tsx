'use client';
/* شجرة المجلس — صورة شجرة جاهزة + طبقة تفاعلية فوقها (مفيش رسم SVG للأغصان).
   صورة tree.png بتتمايل بـ«نسيم هادي» (GPU transforms، نقطة الارتكاز عند قاعدة الجذع)،
   فوقها نقاط الأعضاء الخمسة بإحداثيات نسبة مئوية، وريقات مضيئة لكل نقطة، كارت سؤال الجلسة عند القاعدة،
   وطيور المرسال بأنيميشن فريمات (up → mid → down → mid) على مسار منحني لحد الغصن، وبعدها فريم الوقوف.
   pan/zoom + إعادة توسيط + ملء الشاشة، والضغط على وريقة/طائر يفتح شيت بالنص الكامل.
   الحركة كلها CSS/rAF خفيفة ومحترمة لـprefers-reduced-motion. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { digestToAnalysis } from '@/lib/digest';
import type { Digest } from '@/lib/digest';
import { analyze, sentences, plainText } from '@/lib/views';
import type { Answer } from '@/lib/views';

type Kind = 'agree' | 'clash' | 'plain';
type Pt = { x: number; y: number };

/* نقاط أطراف الأغصان الخمسة — نسب مئوية من صندوق صورة الشجرة */
export const BRANCH_ANCHORS: Pt[] = [
  { x: 11, y: 46 }, { x: 19, y: 23 }, { x: 50, y: 9 }, { x: 80, y: 23 }, { x: 90, y: 47 }
];
const TRUNK_BASE: Pt = { x: 50, y: 93 };
const BIRD_START: Pt = { x: 50, y: 2 };
/* فريمات الطائر — كل فريم متزحزح ومتحجّم عشان العين تفضل في نفس النقطة، فالجسم ما بيقفزش
   والبسوط هي اللي بتتحرك. (tx/ty نسبة من صندوق الطائر، scale مع transform-origin: 0 0) */
const FRAMES = [
  { src: '/tree/bird_up.png', tx: 8.0, ty: -9.22, s: 1 },
  { src: '/tree/bird_mid.png', tx: 7.78, ty: -0.67, s: 1 },
  { src: '/tree/bird_down.png', tx: 9.56, ty: 14.22, s: 1 },
  { src: '/tree/bird_perched.png', tx: 4.89, ty: 32.89, s: 0.92 }
];
const FLY_MS = 2600, FLAP_MS = 110;

const KIND_COLOR: Record<Kind, string> = { agree: '#3fae72', clash: '#e2604f', plain: '#e2b567' };

function shortOf(s: string, n = 2): string {
  const words = plainText(s).replace(/[«»"']/g, '').split(/\s+/).filter(Boolean);
  return words.slice(0, n).join(' ').replace(/[:\u060C،.؛!?»]+$/g, '').trim();
}
function kindOf(t: string): Kind {
  if (/أرفض|لا أتفق|مش موافق|مستحيل|غير صحيح|خطأ|لكن/.test(t)) return 'clash';
  if (/أتفق|اتفق|معك|أؤيد|صحيح تمامًا|بالظبط/.test(t)) return 'agree';
  return 'plain';
}
function cutWords(t: string, max: number): string {
  const s = plainText(t).trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const i = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\u00a0'));
  return (i > 0 ? cut.slice(0, i) : cut).trim();
}
function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }
function easeOut(t: number) { return 1 - Math.pow(1 - t, 3); }
function quad(p0: Pt, c: Pt, p1: Pt, t: number): Pt {
  const u = 1 - t;
  return { x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y };
}

type Bird = { title: string; body: string; note: string; branch: number };

export function MindMap({ taskText, answers, verdict, digest }: {
  taskText: string; answers: Answer[]; verdict?: string | null; digest?: Digest | null;
}) {
  const [open, setOpen] = useState<{ title: string; body: string; note?: string; member?: string } | null>(null);
  const [reduce, setReduce] = useState(false);
  const [tf, setTf] = useState({ x: 0, y: 0, k: 1 });
  const [full, setFull] = useState(false);
  const [callId, setCallId] = useState(0);
  const [now, setNow] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduce(mq.matches);
    const fn = () => setReduce(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  const a = useMemo(() => (digest ? digestToAnalysis(digest, answers.length) : analyze(answers, verdict)), [answers, digest, verdict]);

  /* خطّاف اختبار مؤقت: ?boundary-demo يرمي خطأ عمدًا للتأكد إن حاجز الأخطاء بيشتغل */
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('boundary-demo')) {
    throw new Error('boundary demo');
  }

  /* الأعضاء + وريقتهم */
  const members = useMemo(() => {
    const used = new Set<string>();
    return (Array.isArray(answers) ? answers : []).slice(0, 5).map((ans, i) => {
      const m = memberByKey(ans.member);
      const sn = sentences(ans.text)[0] ?? '';
      const agreeTexts = a.agreements.map((p) => p.text);
      const clashTexts = a.clashes.flatMap((c) => c.sides.map((s) => s.text));
      const kind: Kind = clashTexts.some((g) => g === sn) ? 'clash'
        : agreeTexts.some((g) => g === sn || (g.length > 20 && sn.includes(g.slice(0, 24)))) ? 'agree' : 'plain';
      let sh = shortOf(sn, 2);
      if (used.has(sh)) sh = shortOf(sn, 3);
      used.add(sh);
      /* نقاط العضو: لحد ٣ جمل من ردّه نفسه، كل واحدة بتصنيفها */
      const pts = sentences(String(ans.text ?? '')).filter((x) => x.length > 28).slice(0, 3)
        .map((x) => ({ text: x, kind: kindOf(x) }));
      if (!pts.length) pts.push({ text: sn || plainText(String(ans.text ?? taskText ?? '')), kind });
      return { key: ans.member, name: m?.name ?? ans.member, color: m?.color ?? '#e2b567', text: sn, short: sh, kind, at: BRANCH_ANCHORS[i % 5], points: pts };
    });
  }, [answers, a]);

  const birds = useMemo<Bird[]>(() => {
    if (!members.length) return [];
    const pts = (digest?.consensus_points ?? []).slice(0, 1).map((p) => ({
      title: shortOf(p.text, 3), body: p.text + '\n\n' + (p.members ?? []).map((m) => memberByKey(m)?.name ?? m).join(' · '), note: 'نقطة اتفاق من «حسم»', branch: 2
    }));
    const dis = (digest?.disagreements ?? []).slice(0, 2).map((d, i) => ({
      title: shortOf(d.topic, 3), body: d.topic + '\n\n' + d.sides.map((s) => `${memberByKey(s.member)?.name ?? s.member}: ${s.stance}`).join('\n'), note: 'من تحليل «حسم»', branch: i === 0 ? 0 : 4
    }));
    const list = [...pts, ...dis].slice(0, members.length >= 3 ? 3 : 1);
    if (list.length) return list;
    return members.slice(0, 1).map((m, i) => ({ title: m.short || m.name, body: m.text || plainText(taskText), note: `من ${m.name}`, branch: i * 2 }));
  }, [digest, members, taskText]);

  /* ساعة الطيران */
  useEffect(() => {
    if (reduce) return;
    let raf = 0; let stop = 0;
    const tick = () => {
      setNow(performance.now());
      if (performance.now() - stop > 60) stop = performance.now();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduce]);

  const startRef = useRef(0);
  useEffect(() => { startRef.current = performance.now(); }, [callId]);

  const birdState = (i: number) => {
    const t0 = startRef.current + i * 700;
    const el = now - t0;
    const p = reduce ? 1 : clamp(el / FLY_MS, 0, 1);
    const start = { x: 30 + i * 20, y: 4 + i * 3 };
    const a = BRANCH_ANCHORS[birds[i]?.branch ?? 2];
    const target = { x: a.x + (50 - a.x) * 0.66, y: a.y + (58 - a.y) * 0.66 - 3 };
    const c = { x: (start.x + target.x) / 2, y: Math.max(2, Math.min(start.y, target.y) - 10) };
    const pos = quad(start, c, target, easeOut(p));
    const arrived = p >= 1;
    const frame = arrived ? 3 : [0, 1, 2, 1][Math.floor(el / FLAP_MS) % 4];
    const dir = target.x < start.x ? -1 : 1;
    return { pos, arrived, frame, dir, progress: p };
  };

  /* pan + zoom */
  const onDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, ox: tf.x, oy: tf.y };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    setTf((s) => ({ ...s, x: drag.current!.ox + (e.clientX - drag.current!.x), y: drag.current!.oy + (e.clientY - drag.current!.y) }));
  };
  const onUp = () => { drag.current = null; };
  const zoom = useCallback((d: number) => setTf((s) => ({ ...s, k: clamp(+(s.k + d).toFixed(2), 1, 2.6) })), []);
  const reset = useCallback(() => setTf({ x: 0, y: 0, k: 1 }), []);

  const toggleFull = async () => {
    const el = stageRef.current?.parentElement as HTMLElement | null;
    try {
      if (!document.fullscreenElement && el?.requestFullscreen) { await el.requestFullscreen(); setFull(true); }
      else if (document.fullscreenElement) { await document.exitFullscreen(); setFull(false); }
    } catch { setFull((f) => !f); }
  };

  return (
    <div className={`tree-wrap${full ? ' is-full' : ''}`}>
      <div className="tree-head">
        <strong className="tree-title">شجرة المجلس</strong>
        <span className="tree-legend"><i className="dot g" />اتفاق<i className="dot r" />خلاف<i className="dot y" />خطوة</span>
      </div>
      <div className="tree-tools">
        <button onClick={() => zoom(0.25)} aria-label="تكبير">+</button>
        <button onClick={() => zoom(-0.25)} aria-label="تصغير">−</button>
        <button onClick={reset}>إعادة توسيط</button>
        <button onClick={() => setCallId((c) => c + 1)}>استدعاء الطيور</button>
        <button onClick={toggleFull} aria-label="ملء الشاشة">⛶</button>
      </div>

      <div className="tree-stage" ref={stageRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <div className="tree-canvas" style={{ transform: `translate3d(${tf.x}px,${tf.y}px,0) scale(${tf.k})` }}>
          <div className="tree-imgwrap">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="tree-img base" src="/tree/tree.png" alt="" draggable={false} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={`tree-img sway${reduce ? ' still' : ''}`} src="/tree/tree.png" alt="شجرة المجلس" draggable={false} />

            {/* ذرات ضوء */}
            <div className="tree-dust" aria-hidden>
              {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} style={{ left: `${12 + i * 14}%`, animationDelay: `${i * 1.3}s`, animationDuration: `${9 + i}s` }} />)}
            </div>

            {/* الأعضاء: شارة مضغوطة على طرف الغصن + وريقات مضيئة على الغصن */}
            {members.map((m, i) => {
              const tip = m.at;
              return (
                <div key={m.key} className={`tree-branch${reduce ? ' still' : ''}`} style={{ animationDelay: `${i * 0.6}s` }}>
                  {m.points.map((pt, j) => {
                    const t = 0.14 + j * 0.19;
                    const x = tip.x + (50 - tip.x) * t;
                    const y = tip.y + (58 - tip.y) * t;
                    return (
                      <button key={j} type="button"
                              className={`tree-dot ${pt.kind}`}
                              style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${(i * 0.5 + j * 0.35).toFixed(2)}s` }}
                              aria-label={`${m.name}: ${pt.kind === 'agree' ? 'اتفاق' : pt.kind === 'clash' ? 'خلاف' : 'خطوة'}`}
                              onClick={() => setOpen({ title: m.name, body: pt.text, note: pt.kind === 'agree' ? 'اتفاق' : pt.kind === 'clash' ? 'خلاف' : 'خطوة', member: m.key })} />
                    );
                  })}
                  <button type="button" className="tree-badge"
                          style={{ left: `${tip.x}%`, top: `${tip.y}%`, ['--mc' as any]: m.color,
                                   transform: `translate(calc(-50% + ${tip.x < 22 ? 28 : tip.x > 78 ? -28 : 0}px), -140%)` }}
                          onClick={() => setOpen({ title: m.name, body: m.points.map((pt) => `• ${pt.text}`).join('\n\n'), note: 'ملخص نقاطه', member: m.key })}>
                    <span className="tree-badge-av"><MemberLogo k={m.key} size={14} /></span>
                    <span className="tree-badge-n">{m.name}</span>
                  </button>
                </div>
              );
            })}

            {/* الطيور */}
            {birds.map((b, i) => {
              const st = birdState(i);
              return (
                <button key={b.title + i} className="tree-bird2" aria-label={`رسالة مهمة: ${b.title}`}
                        style={{ left: `${st.pos.x}%`, top: `${st.pos.y}%`, transform: `translate(-50%,-50%) scaleX(${st.dir < 0 ? -1 : 1})` }}
                        onClick={() => setOpen({ title: 'رسالة مهمة', member: members[i % members.length]?.key, body: b.body, note: `من ${members[i % members.length]?.name ?? 'عضو'}` })}>
                  {st.arrived && <span className="tree-bird-av" style={{ transform: `scaleX(${st.dir < 0 ? -1 : 1})` }}><MemberLogo k={members[i % members.length]?.key ?? 'instinct'} size={12} /></span>}
                  {FRAMES.map((fr, f) => (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img key={fr.src} src={fr.src} alt="" draggable={false} className="tree-frame"
                         style={{ opacity: st.frame === f ? 1 : 0, transform: `translate(${fr.tx}%,${fr.ty}%) scale(${fr.s})` }} />
                  ))}
                </button>
              );
            })}

            {/* كارت سؤال الجلسة */}
            <button className="tree-question" onClick={() => setOpen({ title: 'سؤال الجلسة', body: plainText(taskText) })}>
              <span>سؤال الجلسة</span>
              <b>{cutWords(taskText, 58)}{plainText(taskText).length > 58 ? '…' : ''}</b>
            </button>
          </div>
        </div>
      </div>
      <p className="tree-hint">اضغط ورقة أو طائر المرسال تقرا النص كامل · اسحب للتنقل · الحركة خفيفة وبتتوقف لو الجهاز طالب تقليل الحركة.</p>

      {open && (
        <div className="tree-sheet" role="dialog" aria-modal="true" onClick={() => setOpen(null)}>
          <div className="tree-sheet-card" onClick={(e) => e.stopPropagation()}>
            <span className="tree-sheet-grab" aria-hidden />
            <div className="tree-sheet-head">
              {open.member && <MemberLogo k={open.member} size={18} />}
              <strong>{open.title}</strong>
              {open.note && <em>{open.note}</em>}
              <button className="tree-sheet-x" onClick={() => setOpen(null)} aria-label="إغلاق">×</button>
            </div>
            <p className="tree-sheet-body">{open.body}</p>
          </div>
        </div>
      )}
    </div>
  );
}
