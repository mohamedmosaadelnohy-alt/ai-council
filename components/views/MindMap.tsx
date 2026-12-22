'use client';
/* الخريطة الذهنية: شجرة حقيقية بمنحنيات SVG — سؤال محمد في القمة، فروع ملونة للخمسة،
   ومن كل عضو نقاطه (أخضر اتفاق / أحمر خلاف / رمادي خطوات).
   pan & zoom باللمس والماوس + زر إعادة توسيط + كارت عائم للنص الكامل عند الضغط على أي عقدة. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { digestToAnalysis } from '@/lib/digest';
import type { Digest } from '@/lib/digest';
import { analyze, sentences, plainText, cut } from '@/lib/views';
import type { Answer } from '@/lib/views';

type Leaf = { text: string; kind: 'agree' | 'clash' | 'plain' };
type Node = { id: string; kind: 'root' | 'member' | 'leaf'; x: number; y: number; w: number; h: number; label: string; sub?: string; color: string; full: string; member?: string };

const NODE_W = 168;
const LEAF_W = 196;
const ROW_H = 78;
const LEAF_STEP = 76;
const TOP = 24;
const MEMBER_Y = 168;

export function MindMap({ taskText, answers, verdict, digest }: { taskText: string; answers: Answer[]; verdict?: string | null; digest?: Digest | null }) {
  const [sel, setSel] = useState<Node | null>(null);
  const [tf, setTf] = useState({ x: 0, y: 0, k: 1 });
  const [viewH, setViewH] = useState(380);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);

  const a = useMemo(() => (digest ? digestToAnalysis(digest, answers.length) : analyze(answers, verdict)), [answers, verdict, digest]);

  const leaves = useMemo(() => {
    const map: Record<string, Leaf[]> = {};
    const agreeTexts = a.agreements.map((p) => p.text);
    const clashTexts = a.clashes.flatMap((c) => c.sides.map((s) => s.text));
    for (const ans of answers) {
      map[ans.member] = sentences(ans.text).slice(0, 4).map<Leaf>((s) => {
        const isAgree = agreeTexts.some((t) => t === s || (t.length > 20 && s.includes(t.slice(0, 24))));
        const isClash = clashTexts.some((t) => t === s);
        return { text: s, kind: isClash ? 'clash' : isAgree ? 'agree' : 'plain' };
      });
    }
    return map;
  }, [answers, a]);

  const { nodes, links, W, H } = useMemo(() => {
    const per = Math.max(1, answers.length);
    const maxLeaves = Math.max(1, ...answers.map((x) => leaves[x.member]?.length ?? 0));
    const W = Math.max(660, per * 210);
    const H = MEMBER_Y + 110 + maxLeaves * LEAF_STEP + 24;
    const list: Node[] = [];
    const root: Node = {
      id: 'root', kind: 'root', x: W / 2 - 150, y: TOP, w: 300, h: 92,
      label: 'سؤال محمد', sub: cut(plainText(taskText), 90), color: 'var(--gold)', full: plainText(taskText)
    };
    list.push(root);
    const step = W / (per + 1);
    answers.forEach((ans, i) => {
      const m = memberByKey(ans.member);
      const cx = step * (i + 1);
      const memberNode: Node = {
        id: ans.member, kind: 'member', x: cx - NODE_W / 2, y: MEMBER_Y, w: NODE_W, h: 56,
        label: m?.name ?? ans.member, sub: `${(leaves[ans.member] ?? []).length} نقطة`, color: m?.color ?? 'var(--gold)',
        full: plainText(ans.text), member: ans.member
      };
      list.push(memberNode);
      (leaves[ans.member] ?? []).forEach((lf, j) => {
        list.push({
          id: `${ans.member}-${j}`, kind: 'leaf', x: cx - LEAF_W / 2, y: MEMBER_Y + 110 + j * LEAF_STEP,
          w: LEAF_W, h: 58, label: cut(lf.text, 46), color: lf.kind === 'agree' ? 'var(--ok,#4ecb8d)' : lf.kind === 'clash' ? '#f2695f' : 'var(--line2)',
          full: lf.text, member: ans.member
        });
      });
    });
    const byId = Object.fromEntries(list.map((n) => [n.id, n]));
    const paths: { d: string; color: string; w: number }[] = [];
    const curve = (x1: number, y1: number, x2: number, y2: number) => {
      const my = (y1 + y2) / 2;
      return `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`;
    };
    for (const ans of answers) {
      const m = byId[ans.member];
      if (!m) continue;
      paths.push({ d: curve(root.x + root.w / 2, root.y + root.h, m.x + m.w / 2, m.y), color: m.color, w: 2 });
      (leaves[ans.member] ?? []).forEach((lf, j) => {
        const leaf = byId[`${ans.member}-${j}`];
        if (!leaf) return;
        paths.push({
          d: curve(m.x + m.w / 2, m.y + m.h, leaf.x + leaf.w / 2, leaf.y),
          color: lf.kind === 'agree' ? 'rgba(78,203,141,.75)' : lf.kind === 'clash' ? 'rgba(242,105,95,.75)' : 'var(--line2)', w: 1.4
        });
      });
    }
    return { nodes: list, links: paths, W, H };
  }, [answers, leaves, taskText]);

  const viewRef = useRef<HTMLDivElement>(null);
  /** توسيط تلقائي: المقياس بيتظبط على عرض الشاشة والعقدة الجذرية تبقى في النص */
  const fit = useCallback(() => {
    const vw = viewRef.current?.clientWidth ?? 340;
    const vh = viewRef.current?.clientHeight ?? 420;
    // fit-to-view: الشجرة كلها تدخل في العرض، والكانفس ياخد ارتفاع الشجرة بعد التصغير
    const k = Math.min(1, (vw - 14) / W);
    setTf({ x: (vw - W * k) / 2, y: 8, k: +k.toFixed(3) });
    setViewH(Math.max(220, Math.min(460, Math.round(H * k + 16))));
  }, [W, H]);
  useEffect(() => { fit(); }, [fit]);
  const reset = fit;

  function onDown(e: React.PointerEvent) {
    dragRef.current = { x: e.clientX, y: e.clientY, tx: tf.x, ty: tf.y, moved: false };
  }
  function onMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    setTf((t) => ({ ...t, x: d.tx + dx, y: d.ty + dy }));
  }
  function onUp() { dragRef.current = null; }
  function zoom(f: number) { setTf((t) => ({ ...t, k: Math.max(0.5, Math.min(2, +(t.k * f).toFixed(2))) })); }

  if (!answers.length) return <p className="hint" style={{ marginTop: 12 }}>الخريطة بتترسم أول ما الأعضاء يردّوا.</p>;

  return (
    <div className="mmx">
      <div className="mmx-bar">
        <button type="button" onClick={() => zoom(1.2)} aria-label="تكبير">+</button>
        <button type="button" onClick={() => zoom(0.8)} aria-label="تصغير">−</button>
        <button type="button" className="mmx-reset" onClick={reset}>إعادة توسيط</button>
        <span className="mmx-hint">اسحب للتنقل · اضغط عقدة تقرأ النص كامل</span>
      </div>

      <div className="mmx-view" ref={viewRef} style={{ height: viewH }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <div className="mmx-stage" ref={stageRef} style={{ width: W, height: H, transform: `translate(${tf.x}px, ${tf.y}px) scale(${tf.k})` }}>
          <svg className="mmx-links" width={W} height={H} aria-hidden>
            {links.map((l, i) => (
              <path key={i} d={l.d} fill="none" stroke={l.color} strokeWidth={l.w} strokeLinecap="round" />
            ))}
          </svg>
          {nodes.map((n) => (
            <button key={n.id} type="button"
                    className={`mmx-node ${n.kind}`}
                    style={{ left: n.x, top: n.y, width: n.w, minHeight: n.h, ['--mc' as any]: n.color }}
                    onPointerUp={(e) => { if (!dragRef.current?.moved) { e.stopPropagation(); setSel(n); } }}
                    onClick={(e) => { if (!dragRef.current?.moved) { e.stopPropagation(); setSel(n); } }}>
              {n.kind === 'member' && n.member ? <MemberLogo k={n.member} size={15} /> : null}
              <span className="mmx-tx">
                <b>{n.label}</b>
                {n.sub ? <em>{n.sub}</em> : null}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="mmx-legend">
        <span><i style={{ background: 'var(--ok,#4ecb8d)' }} /> اتفاق</span>
        <span><i style={{ background: '#f2695f' }} /> خلاف</span>
        <span><i style={{ background: 'var(--line2)' }} /> خطوة</span>
      </div>

      {sel && (
        <div className="mmx-card" role="dialog" aria-modal="false">
          <div className="mmx-card-top">
            <span className="mmx-card-dot" style={{ background: sel.color }} />
            <b>{sel.kind === 'root' ? 'سؤال محمد' : sel.kind === 'member' ? memberByKey(sel.member ?? '')?.name ?? sel.label : memberByKey(sel.member ?? '')?.name ?? 'نقطة'}</b>
            <button type="button" onClick={() => setSel(null)} aria-label="إغلاق">✕</button>
          </div>
          <p>{sel.full || sel.label}</p>
        </div>
      )}
    </div>
  );
}
