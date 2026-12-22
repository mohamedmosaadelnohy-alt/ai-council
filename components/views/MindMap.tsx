'use client';
/* الخريطة الذهنية = شجرة حقيقية: جذور وجذع عضوي في القاعدة، كارت سؤال الجلسة عليه،
   خمسة أغصان عضوية طالعة لفوق لكل عضو، وكل غصن عليه وريقات صغيرة (عنوان خاطف بس)
   ملوّنة بحسب النوع: أخضر اتفاق / أحمر خلاف / ذهبي خطوة.
   طيور المرسال بتقف على أهم ١–٣ نقاط من تحليل «حسم» (ولو مفيش تحليل: أقوى تحذير محلي مع توضيح المصدر).
   الحركة خفيفة جدًا (CSS transforms) ومحترمة لـprefers-reduced-motion. الضغط على وريقة أو طائر يفتح شيت بالنص الكامل. */
import { useEffect, useMemo, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { digestToAnalysis } from '@/lib/digest';
import type { Digest } from '@/lib/digest';
import { analyze, sentences, plainText, cut } from '@/lib/views';
import type { Answer } from '@/lib/views';

type Kind = 'agree' | 'clash' | 'plain';
type Leaf = { text: string; short: string; kind: Kind };
type Spot = { x: number; y: number; rot: number };

const W = 360, H = 560;
const BASE_Y = 452, TRUNK_TOP = 300;

/** كلمتين تلاتة بس — العنوان الخاطف على الورقة */
function shortOf(s: string, n = 3): string {
  const words = plainText(s).replace(/[«»"']/g, '').split(/\s+/).filter(Boolean);
  return words.slice(0, n).join(' ');
}

const KIND_COLOR: Record<Kind, string> = { agree: '#3fae7f', clash: '#c25a4e', plain: '#b9924e' };

export function MindMap({ taskText, answers, verdict, digest }: {
  taskText: string; answers: Answer[]; verdict?: string | null; digest?: Digest | null;
}) {
  const [open, setOpen] = useState<{ title: string; body: string; note?: string; member?: string } | null>(null);
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    try { setReduce(window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { /* ignore */ }
  }, []);

  const a = useMemo(() => (digest ? digestToAnalysis(digest, answers.length) : analyze(answers, verdict)), [answers, verdict, digest]);

  const leaves = useMemo(() => {
    const agreeTexts = a.agreements.map((p) => p.text);
    const clashTexts = a.clashes.flatMap((c) => c.sides.map((s) => s.text));
    const map: Record<string, Leaf[]> = {};
    for (const ans of answers) {
      map[ans.member] = sentences(ans.text).slice(0, 3).map((s) => {
        const isAgree = agreeTexts.some((t) => t === s || (t.length > 20 && s.includes(t.slice(0, 24))));
        const isClash = clashTexts.some((t) => t === s);
        return { text: s, short: shortOf(s), kind: isClash ? 'clash' : isAgree ? 'agree' : 'plain' } as Leaf;
      });
    }
    return map;
  }, [answers, a]);

  /** طيور المرسال: أهم نقاط «حسم» — ولو مفيش تحليل بنستخدم أقوى تحذير محلي ونقول مصدره */
  const birds = useMemo(() => {
    const fromDigest = (digest?.disagreements ?? []).slice(0, 2).map((d) => ({ title: shortOf(d.topic, 3), body: `${d.topic}\n\n` + d.sides.map((s) => `${memberByKey(s.member)?.name ?? s.member}: ${s.stance}`).join('\n'), note: 'من تحليل «حسم»' }));
    const points = (digest?.consensus_points ?? []).slice(0, 1).map((p) => ({ title: shortOf(p.text, 3), body: `${p.text}\n\n` + (p.members ?? []).map((m) => memberByKey(m)?.name ?? m).join(' · '), note: 'نقطة اتفاق من «حسم»' }));
    const list = [...points, ...fromDigest].slice(0, 3);
    if (list.length) return list;
    const warn = (digest?.warnings ?? [])[0];
    if (warn) return [{ title: shortOf(warn.text, 3), body: warn.text, note: `تحذير من ${memberByKey(warn.member)?.name ?? warn.member}` }];
    // مفيش «حسم» بعد: بنستخدم أقوى خلاف من التحليل المحلي ونقول مصدره صريح
    const local = a.clashes[0];
    if (local) {
      return [{
        title: shortOf(local.topic, 3),
        body: local.topic + '\n\n' + local.sides.map((x) => `${memberByKey(x.member)?.name ?? x.member}: ${x.text}`).join('\n'),
        note: 'من التحليل المحلي — مفيش تحليل «حسم» لسه'
      }];
    }
    return [];
  }, [digest, a]);

  if (!answers.length) return <p className="hint" style={{ marginTop: 12 }}>الشجرة بتنمو أول ما الأعضاء يردّوا.</p>;

  const n = answers.length;
  const spread = 300;                       // عرض الأغصان
  const step = spread / Math.max(1, n - 1);
  const branches = answers.map((ans, i) => {
    const m = memberByKey(ans.member);
    const tx = 180 - spread / 2 + step * i;
    const ty = 120 + (i % 2 === 0 ? 0 : 26) + Math.abs(i - (n - 1) / 2) * 8;
    const cx1 = 180 + (tx - 180) * 0.25;
    const cy1 = TRUNK_TOP - 40;
    const cx2 = 180 + (tx - 180) * 0.75;
    const cy2 = ty + 60;
    const d = `M 180 ${TRUNK_TOP} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${tx} ${ty}`;
    const ls = (leaves[ans.member] ?? []).map((lf, j): Leaf & Spot => {
      const t = 0.46 + j * 0.2;
      const bx = (1 - t) ** 3 * 180 + 3 * (1 - t) ** 2 * t * cx1 + 3 * (1 - t) * t ** 2 * cx2 + t ** 3 * tx;
      const by = (1 - t) ** 3 * TRUNK_TOP + 3 * (1 - t) ** 2 * t * cy1 + 3 * (1 - t) * t ** 2 * cy2 + t ** 3 * ty;
      // اتجاه الغصن، والعمودي عليه: عشان الوريقات تتباعد ومتتراكبش
      const dx = tx - bx, dy = ty - by;
      const len = Math.hypot(dx, dy) || 1;
      const px = -dy / len, py = dx / len;
      const side = (j % 2 === 0 ? 1 : -1) * (tx >= 180 ? 1 : -1);
      const off = 30 + (j >= 2 ? 16 : 0);
      return { ...lf, x: bx + px * side * off, y: by + py * side * off, rot: side * 16 };
    });
    return { key: ans.member, name: m?.name ?? ans.member, color: m?.color ?? 'var(--gold)', tx, ty, d, leaves: ls };
  });

  return (
    <div className="tree-wrap">
      <div className="tree-head">
        <h3>شجرة المجلس</h3>
        <span className="tree-legend">
          <i style={{ background: KIND_COLOR.agree }} /> اتفاق
          <i style={{ background: KIND_COLOR.clash }} /> خلاف
          <i style={{ background: KIND_COLOR.plain }} /> خطوة
        </span>
      </div>

      <div className={`tree-stage${reduce ? ' still' : ''}`}>
        <svg viewBox={`0 0 ${W} ${H}`} className="tree-svg" role="img" aria-label="شجرة المجلس">
          <defs>
            <linearGradient id="bark" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#2a2113" />
              <stop offset="45%" stopColor="#5a451f" />
              <stop offset="55%" stopColor="#c9a227" />
              <stop offset="70%" stopColor="#3a2d16" />
              <stop offset="100%" stopColor="#1b160c" />
            </linearGradient>
            <radialGradient id="glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#e2b567" stopOpacity=".33" />
              <stop offset="100%" stopColor="#e2b567" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1a1509" />
              <stop offset="100%" stopColor="#0d0b06" />
            </linearGradient>
          </defs>

          <ellipse cx="180" cy={BASE_Y + 18} rx="150" ry="46" fill="url(#glow)" />
          <path d={`M 0 ${BASE_Y + 34} Q 180 ${BASE_Y - 4} 360 ${BASE_Y + 34} L 360 ${H} L 0 ${H} Z`} fill="url(#ground)" />

          {/* الجذور */}
          {[-1, 1].map((s) => (
            <g key={s} stroke="#8a6a2c" strokeWidth="3" fill="none" opacity=".85" strokeLinecap="round">
              <path d={`M 180 ${BASE_Y - 6} C ${180 + s * 26} ${BASE_Y + 6}, ${180 + s * 44} ${BASE_Y + 18}, ${180 + s * 74} ${BASE_Y + 26}`} />
              <path d={`M 180 ${BASE_Y - 2} C ${180 + s * 18} ${BASE_Y + 14}, ${180 + s * 30} ${BASE_Y + 26}, ${180 + s * 52} ${BASE_Y + 34}`} strokeWidth="2" opacity=".7" />
            </g>
          ))}

          {/* الجذع */}
          <path d={`M 150 ${BASE_Y} C 158 ${BASE_Y - 60}, 164 ${TRUNK_TOP + 30}, 168 ${TRUNK_TOP}
                    L 192 ${TRUNK_TOP} C 196 ${TRUNK_TOP + 30}, 202 ${BASE_Y - 60}, 210 ${BASE_Y} Z`} fill="url(#bark)" />
          <path d={`M 168 ${TRUNK_TOP} L 192 ${TRUNK_TOP}`} stroke="#e2b567" strokeWidth="2" opacity=".7" strokeLinecap="round" />

          {/* الأغصان */}
          {branches.map((b) => (
            <path key={b.key} d={b.d} fill="none" stroke="url(#bark)" strokeWidth="7" strokeLinecap="round" opacity=".95" />
          ))}
          {branches.map((b) => (
            <path key={`${b.key}-l`} d={b.d} fill="none" stroke="#e2b567" strokeWidth="1.1" strokeLinecap="round" opacity=".5" />
          ))}

          {/* اسم العضو على طرف الغصن */}
          {branches.map((b) => (
            <g key={`${b.key}-n`}>
              <circle cx={b.tx} cy={b.ty} r="4" fill={b.color} />
              <text x={b.tx} y={b.ty - 9} textAnchor="middle" fontSize="10.5" fill={b.color} fontWeight="700">{b.name}</text>
            </g>
          ))}

          {/* الوريقات: عنوان خاطف بس */}
          {branches.flatMap((b) => b.leaves.map((lf, j) => (
            <g key={`${b.key}-${j}`} className="tree-leaf" style={{ transformOrigin: `${lf.x}px ${lf.y}px`, animationDelay: `${(j * 0.7 + 1).toFixed(1)}s` }}
               onClick={() => setOpen({ title: b.name, body: lf.text, member: b.key, note: lf.kind === 'agree' ? 'اتفاق' : lf.kind === 'clash' ? 'خلاف' : 'خطوة' })}>
              <path d={`M ${lf.x} ${lf.y} q 11 -8 22 0 q -11 9 -22 0 Z`} fill={KIND_COLOR[lf.kind]} opacity=".92"
                    transform={`rotate(${lf.rot} ${lf.x} ${lf.y})`} />
              {(() => {
                const cw = Math.min(58, Math.max(26, lf.short.length * 4.2));
                const cx = Math.max(4, Math.min(W - 4 - cw, lf.x + 11 - cw / 2));
                return (
                  <>
                    <rect x={cx} y={lf.y + 6} width={cw} height="12.5" rx="6"
                          fill="rgba(10,8,5,.92)" stroke={KIND_COLOR[lf.kind]} strokeOpacity=".6" />
                    <text x={cx + cw / 2} y={lf.y + 15.4} textAnchor="middle" fontSize="7.2" fill="#e8dfca">{lf.short}</text>
                  </>
                );
              })()}
            </g>
          )))}

          {/* طيور المرسال */}
          {birds.slice(0, 3).map((bird, i) => {
            const perch = branches[Math.min(branches.length - 1, i * 2)] ?? branches[0];
            const bx = perch.tx + (i % 2 === 0 ? -10 : 10), by = perch.ty - 16;
            return (
              <g key={bird.title} className="tree-bird" style={{ animationDelay: `${i * 0.9}s` }}
                 onClick={() => setOpen({ title: bird.title, body: bird.body, note: bird.note })}>
                <path d="M 0 0 q 7 -9 14 0 q -7 5 -14 0 Z" transform={`translate(${bx} ${by})`} fill="#e2b567" opacity=".95" />
                <path d="M 6 -1 q 1 -7 5 -9" transform={`translate(${bx} ${by})`} stroke="#e2b567" strokeWidth="1" fill="none" />
                <circle cx={bx + 12} cy={by - 4} r="1.6" fill="#e2b567" />
              </g>
            );
          })}

          {/* كارت سؤال الجلسة على الجذع */}
          <g onClick={() => setOpen({ title: 'سؤال الجلسة', body: plainText(taskText) })}>
            <rect x="46" y={BASE_Y + 40} width="268" height="58" rx="14" fill="rgba(226,181,103,.09)" stroke="rgba(226,181,103,.5)" />
            <text x="180" y={BASE_Y + 62} textAnchor="middle" fontSize="9.5" fill="#e2b567">سؤال الجلسة</text>
            <text x="180" y={BASE_Y + 80} textAnchor="middle" fontSize="9" fill="#d9cdb4">{cut(plainText(taskText), 54)}</text>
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
      <p className="tree-cap">
        كل وريقة عنوان خاطف — اضغط عليها أو على طائر المرسال تقرا النص كامل. الحركة خفيفة وبتتوقف لو الجهاز طالب تقليل الحركة.
      </p>
    </div>
  );
}
