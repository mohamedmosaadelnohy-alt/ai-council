'use client';
/* البطاقات الزجاجية الملونة: كروت أفقية بلون كل عضو، سحب بالإصبع + سابق/تالي. */
import { useRef, useState } from 'react';
import { Markdown } from '@/lib/md';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { plainText } from '@/lib/views';
import type { Answer } from '@/lib/views';

const ar = (n: number) => String(n);

export function CardsView({ answers }: { answers: Answer[] }) {
  const [i, setI] = useState(0);
  const track = useRef<HTMLDivElement>(null);

  if (!answers.length) return <p className="hint" style={{ marginTop: 12 }}>لا ردود بعد.</p>;
  const idx = Math.min(i, answers.length - 1);

  const go = (n: number) => {
    const next = Math.max(0, Math.min(answers.length - 1, n));
    setI(next);
    const el = track.current;
    if (el) el.scrollTo({ left: (next) * el.clientWidth * (document.documentElement.dir === 'rtl' ? -1 : 1), behavior: 'smooth' });
  };

  const onScroll = () => {
    const el = track.current;
    if (!el) return;
    const w = el.clientWidth || 1;
    const n = Math.round(Math.abs(el.scrollLeft) / w);
    if (n !== idx) setI(n);
  };

  return (
    <section className="gcards">
      <div className="gcards-top">
        <button className="gcards-nav" aria-label="السابق" onClick={() => go(idx - 1)} disabled={idx === 0}>›</button>
        <span className="gcards-count">{ar(idx + 1)} / {ar(answers.length)}</span>
        <button className="gcards-nav" aria-label="التالي" onClick={() => go(idx + 1)} disabled={idx === answers.length - 1}>‹</button>
      </div>

      <div className="gcards-track" ref={track} onScroll={onScroll}>
        {answers.map((x) => {
          const m = memberByKey(x.member);
          return (
            <article key={x.member} className="gcard" style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}>
              <header className="gcard-h">
                <span className="gcard-logo"><MemberLogo k={x.member} size={20} /></span>
                <b>{m?.name ?? x.member}</b>
                <span className="chip">{m?.tag}</span>
              </header>
              <p className="gcard-head">{plainText(x.text).slice(0, 96)}</p>
              <div className="gcard-body"><Markdown className="reply" text={x.text} /></div>
            </article>
          );
        })}
      </div>
      <p className="swipe-hint">← اسحب للبطاقة اللي بعدها →</p>
    </section>
  );
}
