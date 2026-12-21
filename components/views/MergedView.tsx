'use client';
/* الواجهة المدمجة: طاولة دائرية بشعارات الأعضاء وهالاتهم للانتقال الفوري،
   والخلاصة المدمجة فوق، ورد العضو المختار في هيكل زجاجي خفيف (أو ورقي بضغطة). */
import { useMemo, useState } from 'react';
import { Markdown } from '@/lib/md';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { analyze } from '@/lib/views';
import { digestToAnalysis } from '@/lib/digest';
import type { Digest } from '@/lib/digest';
import type { Answer } from '@/lib/views';

const ar = (n: number) => String(n);

export function MergedView({ answers, verdict, digest }: { answers: Answer[]; verdict?: string | null; digest?: Digest | null }) {
  const [sel, setSel] = useState<string | null>(null);
  const [skin, setSkin] = useState<'glass' | 'paper'>('glass');
  const a = useMemo(() => (digest ? digestToAnalysis(digest, answers.length) : analyze(answers, verdict)), [answers, verdict, digest]);
  const active = answers.find((x) => x.member === (sel ?? answers[0]?.member)) ?? answers[0];
  const m = active ? memberByKey(active.member) : null;

  if (!answers.length) return <p className="hint" style={{ marginTop: 12 }}>لا ردود بعد — الطاولة بتتكوّن أول ما الأعضاء يردّوا.</p>;

  return (
    <section className="mg">
      <div className="mg-table" style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}>
        <svg className="mg-arc" viewBox="0 0 320 90" aria-hidden preserveAspectRatio="none">
          <path d="M8 78 C 70 8, 250 8, 312 78" fill="none" stroke="rgba(212,175,55,.28)" strokeWidth="1.4" />
          <path d="M20 82 C 78 22, 242 22, 300 82" fill="none" stroke="rgba(212,175,55,.12)" strokeWidth="8" strokeLinecap="round" />
        </svg>
        <div className="mg-seats">
          {answers.map((x) => {
            const mm = memberByKey(x.member);
            const on = (sel ?? answers[0]?.member) === x.member;
            return (
              <button key={x.member} className={`mg-seat${on ? ' on' : ''}`} aria-pressed={on}
                      style={{ ['--mc' as any]: mm?.color ?? 'var(--gold)' }}
                      onClick={() => setSel(x.member)} title={mm?.name ?? x.member}>
                <span className="mg-halo" aria-hidden />
                <span className="mg-logo"><MemberLogo k={x.member} size={22} /></span>
                <span className="mg-name">{mm?.name ?? x.member}</span>
              </button>
            );
          })}
        </div>
      </div>

      {a.agreements.length > 0 && (
        <div className="mg-digest">
          <div className="mg-digest-h"><b>الخلاصة المدمجة</b><span className="chip">{ar(a.agreements.length)} نقطة</span></div>
          <ul className="rep-list">
            {a.agreements.slice(0, 4).map((p, i) => (
              <li key={i}><span className="rep-tx">{p.text}</span></li>
            ))}
          </ul>
        </div>
      )}

      <article className={`mg-panel ${skin}`} style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}>
        <div className="mg-panel-h">
          <span className="gdot" />
          <b>{m?.name ?? active.member}</b>
          <span className="chip">{m?.tag ?? ''}</span>
          <span style={{ flex: 1 }} />
          <button className="btn small ghost" onClick={() => setSkin(skin === 'glass' ? 'paper' : 'glass')}>
            {skin === 'glass' ? 'ورقي' : 'زجاجي'}
          </button>
        </div>
        <Markdown className="reply" text={active.text} />
      </article>
    </section>
  );
}
