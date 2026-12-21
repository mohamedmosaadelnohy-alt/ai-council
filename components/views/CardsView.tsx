'use client';
/* البطاقات الزجاجية الملونة: كروت أفقية بلون كل عضو، سحب بالإصبع + سابق/تالي. */
import { useRef, useState } from 'react';
import { Markdown, cardParts } from '@/lib/md';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import type { Answer } from '@/lib/views';

const HEAD_LINE = /^\s*(#{1,6}\s|[-*•]\s|\d+[.)]\s)/;

export function CardsView({ answers }: { answers: Answer[] }) {
  const [i, setI] = useState(0);
  const [full, setFull] = useState<Record<string, boolean>>({});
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
        <span className="gcards-count num" dir="ltr">{idx + 1} / {answers.length}</span>
        <button className="gcards-nav" aria-label="التالي" onClick={() => go(idx + 1)} disabled={idx === answers.length - 1}>‹</button>
      </div>

      <div className="gcards-track" ref={track} onScroll={onScroll}>
        {answers.map((x) => {
          const m = memberByKey(x.member);
          // عنوان بس لو الرد فيه عنوان/بند حقيقي — ممنوع نكرر أول جملة مقصوصة فوق الفقرة
          const parts = HEAD_LINE.test(x.text || '') ? cardParts(x.text) : null;
          return (
            <article key={x.member} className="gcard" style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}>
              <header className="gcard-h">
                <span className="gcard-logo"><MemberLogo k={x.member} size={20} /></span>
                <b>{m?.name ?? x.member}</b>
                <span className="chip">{m?.tag}</span>
              </header>
              {parts?.title ? <p className="gcard-head">{parts.title}</p> : null}
              <div className={`gcard-body${full[x.member] ? ' full' : ''}`}><Markdown className="reply" text={parts?.body || x.text} /></div>
              {(parts?.body || x.text || '').length > 420 && (
                <button className="gcard-full" onClick={() => setFull((f) => ({ ...f, [x.member]: !f[x.member] }))}>
                  {full[x.member] ? 'عرض أقل ▴' : 'عرض كامل ▾'}
                </button>
              )}
            </article>
          );
        })}
      </div>
      <p className="swipe-hint">← اسحب للبطاقة اللي بعدها →</p>
    </section>
  );
}
