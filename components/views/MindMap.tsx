'use client';
/* شجرة المجلس: شجرة حقيقية مرسومة بـSVG — جذور وجذع منحني عضوي، خمسة أغصان بتضيق تدريجيًا،
   وريقات بأعنوان خاطفة (٢–٣ كلمات) على ارتفاعات مختلفة، وطيور مرسال واقفة على الأغصان لأهم نقاط «حسم».
   pan/zoom + إعادة توسيط + ملء الشاشة، والضغط على وريقة/طائر يفتح شيت بالنص الكامل.
   الحركة خفيفة (CSS transforms) ومحترمة لـprefers-reduced-motion. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { digestToAnalysis } from '@/lib/digest';
import type { Digest } from '@/lib/digest';
import { analyze, sentences, plainText, cut } from '@/lib/views';
import type { Answer } from '@/lib/views';

type Kind = 'agree' | 'clash' | 'plain';
type Leaf = { text: string; short: string; kind: Kind; x: number; y: number; rot: number };

const W = 360, H = 566;
const GROUND = 470, TRUNK_TOP = 296, TRUNK_CX = 182;

const LEAF_FILL: Record<Kind, string> = { agree: 'url(#leafGreen)', clash: 'url(#leafRed)', plain: 'url(#leafGold)' };
const KIND_DOT: Record<Kind, string> = { agree: '#3fae7f', clash: '#c25a4e', plain: '#c9a227' };

function shortOf(s: string, n = 3): string {
  const words = plainText(s).replace(/[«»"']/g, '').split(/\s+/).filter(Boolean);
  return words.slice(0, n).join(' ');
}
function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }

/** نقطة على منحنى تكعيبي */
function cubic(p0: number, p1: number, p2: number, p3: number, t: number) {
  const mt = 1 - t;
  return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3;
}

export function MindMap({ taskText, answers, verdict, digest }: {
  taskText: string; answers: Answer[]; verdict?: string | null; digest?: Digest | null;
}) {
  const [open, setOpen] = useState<{ title: string; body: string; note?: string; member?: string } | null>(null);
  const [reduce, setReduce] = useState(false);
  const [tf, setTf] = useState({ x: 0, y: 0, k: 1 });
  const stageRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ x: number; y: number; tx: number; ty: number; d?: number; k?: number } | null>(null);
  const ptsRef = useRef<Map<number, { x: number; y: number }>>(new Map());

  useEffect(() => {
    try { setReduce(window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { /* ignore */ }
  }, []);

  const a = useMemo(() => (digest ? digestToAnalysis(digest, answers.length) : analyze(answers, verdict)), [answers, verdict, digest]);

  const branches = useMemo(() => {
    const n = Math.max(1, answers.length);
    const tips = answers.map((_, i) => {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const x = 46 + t * 268;
      const y = 150 - Math.sin(t * Math.PI) * 54;
      return { x, y };
    });
    return answers.map((ans, i) => {
      const m = memberByKey(ans.member);
      const tip = tips[i];
      const c1 = { x: TRUNK_CX + (tip.x - TRUNK_CX) * 0.22, y: TRUNK_TOP - 46 };
      const c2 = { x: TRUNK_CX + (tip.x - TRUNK_CX) * 0.72, y: tip.y + 74 };
      // غصن متضيّق: بنحسب نقاط على المنحنى ونزيحها عموديًا بنصف عرض متناقص
      const pts: { x: number; y: number; w: number }[] = [];
      for (let s = 0; s <= 10; s++) {
        const t = s / 10;
        const x = cubic(TRUNK_CX, c1.x, c2.x, tip.x, t);
        const y = cubic(TRUNK_TOP, c1.y, c2.y, tip.y, t);
        pts.push({ x, y, w: 6.4 * (1 - t) ** 0.85 + 1.1 });
      }
      const left = pts.map((p, s) => {
        const q = pts[Math.min(pts.length - 1, s + 1)];
        const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
        return `${p.x + (-dy / len) * p.w} ${p.y + (dx / len) * p.w}`;
      });
      const right = [...pts].reverse().map((p, s, arr) => {
        const q = arr[Math.min(arr.length - 1, s + 1)];
        const dx = p.x - q.x, dy = p.y - q.y, len = Math.hypot(dx, dy) || 1;
        return `${p.x + (-dy / len) * p.w} ${p.y + (dx / len) * p.w}`;
      });
      const d = `M ${left[0]} L ${left.slice(1).join(' L ')} L ${right.join(' L ')} Z`;
      const leaves: Leaf[] = sentences(ans.text).slice(0, 1).map((sn, j) => {
        const t = 0.6 + (i % 2) * 0.06;
        const x = cubic(TRUNK_CX, c1.x, c2.x, tip.x, t);
        const y = cubic(TRUNK_TOP, c1.y, c2.y, tip.y, t);
        const side = (j % 2 === 0 ? 1 : -1) * (tip.x >= TRUNK_CX ? 1 : -1);
        const agreeTexts = a.agreements.map((p) => p.text);
        const clashTexts = a.clashes.flatMap((c) => c.sides.map((s) => s.text));
        const isAgree = agreeTexts.some((g) => g === sn || (g.length > 20 && sn.includes(g.slice(0, 24))));
        const isClash = clashTexts.some((g) => g === sn);
        return {
          text: sn, short: shortOf(sn, 3), kind: isClash ? 'clash' : isAgree ? 'agree' : 'plain',
          x: clamp(x + side * 40, 30, W - 30),
          y: clamp(y + (i % 2 === 0 ? -8 : 10), 52, GROUND - 96), rot: side * 12
        };
      });
      return { key: ans.member, name: m?.name ?? ans.member, color: m?.color ?? '#e2b567', tip, d, leaves };
    });
  }, [answers, a]);

  const birds = useMemo(() => {
    const pts = (digest?.consensus_points ?? []).slice(0, 1).map((p) => ({
      title: shortOf(p.text, 3), body: p.text + '\n\n' + (p.members ?? []).map((m) => memberByKey(m)?.name ?? m).join(' · '), note: 'نقطة اتفاق من «حسم»'
    }));
    const dis = (digest?.disagreements ?? []).slice(0, 2).map((d) => ({
      title: shortOf(d.topic, 3), body: d.topic + '\n\n' + d.sides.map((s) => `${memberByKey(s.member)?.name ?? s.member}: ${s.stance}`).join('\n'), note: 'من تحليل «حسم»'
    }));
    const list = [...pts, ...dis].slice(0, 3);
    if (list.length) return list;
    const local = a.clashes[0];
    if (local) return [{
      title: shortOf(local.topic, 3),
      body: local.topic + '\n\n' + local.sides.map((x) => `${memberByKey(x.member)?.name ?? x.member}: ${x.text}`).join('\n'),
      note: 'من التحليل المحلي — مفيش تحليل «حسم» لسه'
    }];
    return [];
  }, [digest, a]);

  const reset = useCallback(() => setTf({ x: 0, y: 0, k: 1 }), []);

  function onDown(e: React.PointerEvent) {
    ptsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptsRef.current.size === 1) panRef.current = { x: e.clientX, y: e.clientY, tx: tf.x, ty: tf.y };
    if (ptsRef.current.size === 2) {
      const [p1, p2] = [...ptsRef.current.values()];
      panRef.current = { x: 0, y: 0, tx: tf.x, ty: tf.y, d: Math.hypot(p1.x - p2.x, p1.y - p2.y), k: tf.k };
    }
  }
  function onMove(e: React.PointerEvent) {
    if (!ptsRef.current.has(e.pointerId)) return;
    ptsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const st = panRef.current;
    if (!st) return;
    if (ptsRef.current.size >= 2 && st.d) {
      const [p1, p2] = [...ptsRef.current.values()];
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      setTf((t) => ({ ...t, k: clamp((st.k ?? 1) * (d / st.d!), 0.6, 3) }));
      return;
    }
    setTf((t) => ({ ...t, x: st.tx + (e.clientX - st.x), y: st.ty + (e.clientY - st.y) }));
  }
  function onUp(e: React.PointerEvent) {
    ptsRef.current.delete(e.pointerId);
    if (ptsRef.current.size === 0) panRef.current = null;
  }
  function zoom(f: number) { setTf((t) => ({ ...t, k: clamp(+(t.k * f).toFixed(2), 0.6, 3) })); }
  function fullscreen() {
    const el = stageRef.current;
    if (!el) return;
    try { if (document.fullscreenElement) void document.exitFullscreen(); else void el.requestFullscreen(); } catch { /* ignore */ }
  }

  if (!answers.length) return <p className="hint" style={{ marginTop: 12 }}>الشجرة بتنمو أول ما الأعضاء يردّوا.</p>;

  return (
    <div className="tree-wrap">
      <div className="tree-head">
        <h3>شجرة المجلس</h3>
        <span className="tree-legend">
          <i style={{ background: KIND_DOT.agree }} /> اتفاق
          <i style={{ background: KIND_DOT.clash }} /> خلاف
          <i style={{ background: KIND_DOT.plain }} /> خطوة
        </span>
      </div>

      <div className="tree-tools">
        <button type="button" onClick={() => zoom(1.25)} aria-label="تكبير">+</button>
        <button type="button" onClick={() => zoom(0.8)} aria-label="تصغير">−</button>
        <button type="button" className="wide" onClick={reset}>إعادة توسيط</button>
        <button type="button" onClick={fullscreen} aria-label="ملء الشاشة">⛶</button>
      </div>

      <div className={`tree-stage${reduce ? ' still' : ''}`} ref={stageRef}
           onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <svg viewBox={`0 0 ${W} ${H}`} className="tree-svg"
             style={{ transform: `translate(${tf.x}px, ${tf.y}px) scale(${tf.k})` }}>
          <defs>
            <linearGradient id="bark" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#241c10" />
              <stop offset="42%" stopColor="#4a3a1e" />
              <stop offset="72%" stopColor="#5d4823" />
              <stop offset="100%" stopColor="#2a2113" />
            </linearGradient>
            <linearGradient id="barkBranch" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#4e3d1f" />
              <stop offset="100%" stopColor="#6b5327" />
            </linearGradient>
            <linearGradient id="leafGreen" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#3fbf87" />
              <stop offset="100%" stopColor="#1d6b4b" />
            </linearGradient>
            <linearGradient id="leafRed" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#d97162" />
              <stop offset="100%" stopColor="#8e3a33" />
            </linearGradient>
            <linearGradient id="leafGold" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#e6c87f" />
              <stop offset="100%" stopColor="#a8853a" />
            </linearGradient>
            <linearGradient id="birdGold" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f2d69a" />
              <stop offset="100%" stopColor="#b98f34" />
            </linearGradient>
            <radialGradient id="glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#e2b567" stopOpacity=".26" />
              <stop offset="100%" stopColor="#e2b567" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#171208" />
              <stop offset="100%" stopColor="#0a0805" />
            </linearGradient>
            <filter id="soft" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="1.6" />
            </filter>
          </defs>

          <ellipse cx={TRUNK_CX} cy={GROUND + 14} rx="150" ry="44" fill="url(#glow)" />
          <path d={`M 0 ${GROUND + 30} Q 180 ${GROUND - 10} 360 ${GROUND + 30} L 360 ${H} L 0 ${H} Z`} fill="url(#ground)" />

          {/* الجذور */}
          {[-1, 1].map((s) => (
            <g key={s} fill="none" stroke="#6b5327" strokeLinecap="round" opacity=".9">
              <path d={`M ${TRUNK_CX} ${GROUND - 4} C ${TRUNK_CX + s * 22} ${GROUND + 8}, ${TRUNK_CX + s * 40} ${GROUND + 16}, ${TRUNK_CX + s * 76} ${GROUND + 26}`} strokeWidth="4" />
              <path d={`M ${TRUNK_CX} ${GROUND} C ${TRUNK_CX + s * 16} ${GROUND + 14}, ${TRUNK_CX + s * 28} ${GROUND + 24}, ${TRUNK_CX + s * 50} ${GROUND + 34}`} strokeWidth="2.4" opacity=".75" />
              <path d={`M ${TRUNK_CX + s * 6} ${GROUND + 2} C ${TRUNK_CX + s * 24} ${GROUND + 20}, ${TRUNK_CX + s * 34} ${GROUND + 34}, ${TRUNK_CX + s * 44} ${GROUND + 44}`} strokeWidth="1.4" opacity=".5" />
            </g>
          ))}

          {/* الجذع: حواف غير منتظمة، أضيق عند القمة، وتدرّج + إضاءة ذهبية على حرف واحد */}
          <path d={`M ${TRUNK_CX - 18} ${GROUND}
                    C ${TRUNK_CX - 26} ${GROUND - 40}, ${TRUNK_CX - 20} ${GROUND - 112}, ${TRUNK_CX - 9} ${TRUNK_TOP}
                    C ${TRUNK_CX - 4} ${TRUNK_TOP - 8}, ${TRUNK_CX + 4} ${TRUNK_TOP - 6}, ${TRUNK_CX + 8} ${TRUNK_TOP + 2}
                    C ${TRUNK_CX + 17} ${GROUND - 104}, ${TRUNK_CX + 22} ${GROUND - 38}, ${TRUNK_CX + 15} ${GROUND}
                    C ${TRUNK_CX + 4} ${GROUND - 9}, ${TRUNK_CX - 9} ${GROUND - 7}, ${TRUNK_CX - 18} ${GROUND} Z`}
                fill="url(#bark)" />
          <path d={`M ${TRUNK_CX + 8} ${TRUNK_TOP + 4} C ${TRUNK_CX + 14} ${TRUNK_TOP + 76}, ${TRUNK_CX + 20} ${GROUND - 56}, ${TRUNK_CX + 17} ${GROUND - 2}`}
                fill="none" stroke="#e2b567" strokeWidth="1.6" opacity=".55" strokeLinecap="round" />
          <g stroke="#171208" strokeWidth="1" opacity=".35" fill="none">
            <path d={`M ${TRUNK_CX - 12} ${GROUND - 12} C ${TRUNK_CX - 16} ${GROUND - 90}, ${TRUNK_CX - 10} ${TRUNK_TOP + 60}, ${TRUNK_CX - 4} ${TRUNK_TOP + 14}`} />
            <path d={`M ${TRUNK_CX + 2} ${GROUND - 6} C ${TRUNK_CX + 6} ${GROUND - 110}, ${TRUNK_CX + 2} ${TRUNK_TOP + 70}, ${TRUNK_CX + 4} ${TRUNK_TOP + 10}`} />
          </g>

          {/* الأغصان المتضيّقة */}
          {branches.map((b) => (
            <path key={b.key} d={b.d} fill="url(#barkBranch)" stroke="#2a2113" strokeWidth=".6" opacity=".98" />
          ))}
          {branches.map((b) => (
            <path key={`${b.key}-rim`} d={b.d} fill="none" stroke="#e2b567" strokeWidth=".7" opacity=".35" filter="url(#soft)" />
          ))}

          {/* اسم العضو عند طرف الغصن */}
          {branches.map((b) => (
            <g key={`${b.key}-n`}>
              <circle cx={b.tip.x} cy={b.tip.y} r="3.6" fill={b.color} stroke="#0d0b06" strokeWidth="1.2" />
              <text x={b.tip.x} y={b.tip.y - 9} textAnchor="middle" fontSize="10.5" fontWeight="700" fill={b.color}>{b.name}</text>
            </g>
          ))}

          {/* الوريقات */}
          {branches.flatMap((b) => b.leaves.map((lf, j) => {
            const labelW = Math.min(96, lf.short.length * 3.9);
            const lx = clamp(lf.x + 14 - labelW / 2, 6, W - 6 - labelW);
            return (
              <g key={`${b.key}-${j}`} className="tree-leaf" style={{ transformOrigin: `${lf.x}px ${lf.y}px`, animationDelay: `${(j * 0.8 + i0(b.key)).toFixed(1)}s` }}
                 onClick={() => setOpen({ title: b.name, body: lf.text, member: b.key, note: lf.kind === 'agree' ? 'اتفاق' : lf.kind === 'clash' ? 'خلاف' : 'خطوة' })}>
                <path d="M 0 0 C 7 -7 19 -7 26 0 C 19 7 7 7 0 0 Z" fill={LEAF_FILL[lf.kind]}
                      transform={`translate(${lf.x - 13} ${lf.y}) rotate(${lf.rot})`} stroke="#0d0b06" strokeWidth=".5" />
                <path d="M 0 0 C 9 -1 18 -1 25 0" fill="none" stroke="#0d0b06" strokeOpacity=".35" strokeWidth=".6"
                      transform={`translate(${lf.x - 13} ${lf.y}) rotate(${lf.rot})`} />
                <text x={lx + labelW / 2} y={lf.y + 17} textAnchor="middle" fontSize="7.8" fill="#e8dfca">{lf.short}</text>
              </g>
            );
          }))}

          {/* طائر المرسال */}
          {birds.slice(0, 3).map((bird, i) => {
            const perch = branches[Math.min(branches.length - 1, i * 2)] ?? branches[0];
            const bx = clamp(perch.tip.x + (perch.tip.x >= TRUNK_CX ? 30 : -30), 26, W - 26);
            const by = perch.tip.y + 16;
            return (
              <g key={bird.title} className="tree-bird" style={{ animationDelay: `${i * 1.1}s` }}
                 onClick={() => setOpen({ title: bird.title, body: bird.body, note: bird.note })}>
                <ellipse cx={bx} cy={by} rx="11" ry="6.4" fill="url(#birdGold)" />
                <circle cx={bx + 10} cy={by - 4.6} r="4.4" fill="url(#birdGold)" /><path d={`M ${bx + 14.2} ${by - 4} l 5.2 1.6 -5 2`} fill="#c99a45" /><path d={`M ${bx - 10.4} ${by + 1} l -8 -4.4 3.4 6.2 z`} fill="#b98c3c" />
                <path d={`M ${bx + 14} ${by - 5} l 5 1.8 l -5 1.8 Z`} fill="#e2b567" />
                <path d={`M ${bx - 11} ${by - 1} l -8 -4 l 3 6 Z`} fill="#b98f34" />
                <path d={`M ${bx - 2} ${by - 1} q 5 -6 10 -1 q -6 4 -10 1 Z`} fill="#f2d69a" opacity=".9" />
                <circle cx={bx + 11.4} cy={by - 5.4} r=".9" fill="#151009" />
                <path d={`M ${bx - 3} ${by + 6} l 0 4 M ${bx + 3} ${by + 6} l 0 4`} stroke="#b98f34" strokeWidth="1" />
              </g>
            );
          })}

          {/* كارت سؤال الجلسة */}
          <g onClick={() => setOpen({ title: 'سؤال الجلسة', body: plainText(taskText) })}>
            <rect x="42" y={GROUND + 44} width="276" height="58" rx="15" fill="rgba(226,181,103,.08)" stroke="rgba(226,181,103,.45)" />
            <text x="180" y={GROUND + 66} textAnchor="middle" fontSize="9.5" fill="#e2b567">سؤال الجلسة</text>
            <text x="180" y={GROUND + 84} textAnchor="middle" fontSize="9" fill="#ded2b8">{cut(plainText(taskText), 52)}</text>
          </g>
        </svg>

        {open && (
          <div className="tree-sheet" role="dialog" aria-modal="false">
            <div className="tree-sheet-top">
              {open.member ? <MemberLogo k={open.member} size={16} /> : <span className="tree-bird-ic" aria-hidden>◆</span>}
              <b>{open.title}</b>
              {open.note ? <span className="tree-sheet-note">{open.note}</span> : null}
              <button type="button" onClick={() => setOpen(null)} aria-label="إغلاق">✕</button>
            </div>
            <p>{open.body}</p>
          </div>
        )}
      </div>
      <p className="tree-cap">اضغط وريقة أو طائر المرسال تقرا النص كامل · اسحب للتنقل · الحركة خفيفة وبتتوقف لو الجهاز طالب تقليل الحركة.</p>
    </div>
  );
}

/** تأخير ثابت لكل غصن عشان التمايل ميبقاش متزامن */
function i0(key: string) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 7;
  return h / 7;
}
