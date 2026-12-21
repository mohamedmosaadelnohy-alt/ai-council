'use client';
/* المحادثة التفريعية كخريطة ذهنية: سؤال محمد جذر، ومنه فروع الأعضاء،
   وكل فرع بيتفتح على نقاطه — مع تمييز الاتفاق (أخضر) والخلاف (أحمر). */
import { useMemo, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { digestToAnalysis } from '@/lib/digest';
import type { Digest } from '@/lib/digest';
import { analyze, sentences, plainText } from '@/lib/views';
import type { Answer } from '@/lib/views';

type Leaf = { text: string; kind: 'agree' | 'clash' | 'plain' };

export function MindMap({ taskText, answers, verdict , digest }: { taskText: string; answers: Answer[]; verdict?: string | null ; digest?: Digest | null }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const a = useMemo(() => (digest ? digestToAnalysis(digest, answers.length) : analyze(answers, verdict)), [answers, verdict, digest]);

  const leaves = useMemo(() => {
    const map: Record<string, Leaf[]> = {};
    const agreeTexts = a.agreements.map((p) => p.text);
    const clashTexts = a.clashes.flatMap((c) => c.sides.map((s) => s.text));
    for (const ans of answers) {
      const list = sentences(ans.text).slice(0, 4).map<Leaf>((s) => {
        const isAgree = agreeTexts.some((t) => t === s || (t.length > 20 && s.includes(t.slice(0, 24))));
        const isClash = clashTexts.some((t) => t === s);
        return { text: s, kind: isClash ? 'clash' : isAgree ? 'agree' : 'plain' };
      });
      map[ans.member] = list;
    }
    return map;
  }, [answers, a]);

  if (!answers.length) return <p className="hint" style={{ marginTop: 12 }}>الخريطة بتترسم أول ما الأعضاء يردّوا.</p>;

  const anyOpen = Object.values(open).some(Boolean);

  return (
    <div className="mm">
      <div className="mm-rootwrap">
        <button className="mm-root" onClick={() => setOpen(anyOpen ? {} : Object.fromEntries(answers.map((x) => [x.member, true])))}>
          <span className="mm-root-l">سؤال محمد</span>
          <b>{plainText(taskText).slice(0, 120)}</b>
          <span className="mm-root-hint">{anyOpen ? 'اطوِ الكل' : 'افتح الكل'}</span>
        </button>
      </div>

      <ul className="mm-tree">
        {answers.map((ans, i) => {
          const m = memberByKey(ans.member);
          const on = !!open[ans.member];
          const ls = leaves[ans.member] ?? [];
          const agree = ls.filter((l) => l.kind === 'agree').length;
          const clash = ls.filter((l) => l.kind === 'clash').length;
          return (
            <li key={ans.member} className={`mm-node${on ? ' on' : ''}${i === answers.length - 1 ? ' last' : ''}`} style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}>
              {i < answers.length - 1 ? <span className="mm-spine" aria-hidden /> : null}
              <button className="mm-head" aria-expanded={on} onClick={() => setOpen((o) => ({ ...o, [ans.member]: !o[ans.member] }))}>
                <span className="mm-logo"><MemberLogo k={ans.member} size={16} /></span>
                <b>{m?.name ?? ans.member}</b>
                <span className="mm-badges">
                  {agree > 0 && <span className="mm-b agree" title="نقاط اتفاق">{agree}</span>}
                  {clash > 0 && <span className="mm-b clash" title="نقاط خلاف">{clash}</span>}
                </span>
                <span className="mm-chev" aria-hidden>{on ? '−' : '+'}</span>
              </button>
              {on && (
                <ul className="mm-leaves">
                  {ls.map((l, i) => (
                    <li key={i} className={`mm-leaf ${l.kind}`}>
                      <span className="mm-leaf-dot" aria-hidden />
                      <span>{l.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mm-legend">
        <span><i className="mm-d agree" /> اتفاق</span>
        <span><i className="mm-d clash" /> خلاف</span>
        <span><i className="mm-d plain" /> نقطة عادية</span>
      </div>
    </div>
  );
}
