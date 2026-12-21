'use client';
/* تقرير التوافق: الخلاصة أولًا — متفَق عليه، خلاف وتحذيرات، والخطوة الجاهزة.
   الردود الخام على بعد ضغطة واحدة، مش مفروضة على الشاشة. */
import { useMemo, useState } from 'react';
import { Markdown } from '@/lib/md';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { analyze, reportToText, plainText } from '@/lib/views';
import { digestToAnalysis } from '@/lib/digest';
import type { Digest } from '@/lib/digest';
import type { Answer } from '@/lib/views';

const ar = (n: number) => String(n);

export function CompatReport({ title, answers, verdict, digest }: { title: string; answers: Answer[]; verdict?: string | null; digest?: Digest | null }) {
  const [rawMember, setRawMember] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const names = useMemo(() => Object.fromEntries(answers.map((a) => [a.member, memberByKey(a.member)?.name ?? a.member])), [answers]);
  const a = useMemo(() => (digest ? digestToAnalysis(digest, answers.length) : analyze(answers, verdict)), [answers, verdict, digest]);
  const raw = answers.find((x) => x.member === rawMember);

  async function copy() {
    const text = reportToText(title, a, names);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  }

  if (!answers.length) {
    return (
      <div className="card" style={{ marginTop: 12 }}>
        <h3>مفيش ردود لسه</h3>
        <p className="hint">أول ما الأعضاء يردّوا، التقرير يتجمّع لوحده هنا: المتفق عليه، نقاط الخلاف، والخطوة الجاهزة.</p>
      </div>
    );
  }

  return (
    <section className="rep">
      <header className="rep-head">
        <h3>تقرير التوافق والحسم</h3>
        <div className="rep-chips">
          <span className="chip gold">{ar(a.agreements.length)} متفق عليه</span>
          <span className="chip">{ar(a.clashes.length)} خلاف</span>
          {a.warnings.length > 0 && <span className="chip">{ar(a.warnings.length)} تحذير</span>}
          <span className="chip">{ar(a.answered)} عضو ردّ</span>
        </div>
      </header>

      {/* ١) المتفق عليه */}
      <div className="rep-block">
        <div className="rep-h"><span className="rep-n">١</span><b>المتفق عليه</b></div>
        {a.agreements.length ? (
          <ul className="rep-list">
            {a.agreements.map((p, i) => (
              <li key={i}>
                <span className="rep-tx">{p.text}</span>
                <span className="rep-who">
                  {p.members.map((m) => (
                    <button key={m} className="rep-mini" title={names[m] ?? m} onClick={() => setRawMember(m)}>
                      <MemberLogo k={m} size={13} />
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="hint">الردود لسه متقاطعتش على نقاط واضحة.</p>}
      </div>

      {/* ٢) الخلاف والتحذيرات */}
      <div className="rep-block">
        <div className="rep-h"><span className="rep-n">٢</span><b>نقاط الخلاف والتحذيرات</b></div>
        {a.clashes.length === 0 && a.warnings.length === 0 && <p className="hint">مفيش خلاف صريح ولا تحذير في الردود الحالية.</p>}
        {a.clashes.map((c, i) => (
          <div key={i} className="rep-clash">
            <p className="rep-topic">{c.topic}</p>
            {c.sides.map((s) => {
              const m = memberByKey(s.member);
              return (
                <div key={s.member} className="rep-side" style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}>
                  <div className="rep-side-h">
                    <span className="gdot" />
                    <b>{m?.name ?? s.member}</b>
                    <span style={{ flex: 1 }} />
                    <button className="rep-open" onClick={() => setRawMember(s.member)}>ردّه ←</button>
                  </div>
                  <p className="rep-side-tx">{s.text}</p>
                </div>
              );
            })}
          </div>
        ))}
        {a.warnings.map((w, i) => {
          const m = memberByKey(w.member);
          return (
            <div key={i} className="rep-warn" style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}>
              <div className="rep-warn-h">
                <span className="rep-warn-ic" aria-hidden>!</span>
                <b>{m?.name ?? w.member}</b>
                <span style={{ flex: 1 }} />
                <button className="rep-open" onClick={() => setRawMember(w.member)}>ردّه ←</button>
              </div>
              <p className="rep-warn-tx">{w.text}</p>
            </div>
          );
        })}
      </div>

      {/* ٣) الخطوة الجاهزة */}
      <div className="rep-block">
        <div className="rep-h">
          <span className="rep-n">٣</span><b>الخطوة الجاهزة</b>
          <span style={{ flex: 1 }} />
          <button className="btn small" onClick={() => void copy()}>{copied ? 'اتنسخ ✓' : 'نسخ'}</button>
        </div>
        <p className="rep-step">{a.nextStep || 'لسه محتاج قرار واضح — افتح الردود الخام تحت وحدّد الاتجاه.'}</p>
      </div>

      {/* الردود الخام */}
      <div className="rep-raw">
        <span className="hint" style={{ margin: 0 }}>الردود الخام:</span>
        {answers.map((x) => {
          const m = memberByKey(x.member);
          const on = rawMember === x.member;
          return (
            <button key={x.member} className={`rep-chip${on ? ' on' : ''}`} aria-pressed={on}
                    style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}
                    onClick={() => setRawMember(on ? null : x.member)}>
              <MemberLogo k={x.member} size={13} />{m?.name ?? x.member}
            </button>
          );
        })}
      </div>

      {raw && (
        <article className="rep-rawbox" style={{ ['--mc' as any]: memberByKey(raw.member)?.color ?? 'var(--gold)' }}>
          <div className="rep-rawbox-h">
            <MemberLogo k={raw.member} size={16} />
            <b>{memberByKey(raw.member)?.name ?? raw.member}</b>
            <span className="chip">{plainText(raw.text).split(/\s+/).length} كلمة</span>
            <span style={{ flex: 1 }} />
            <button className="btn small ghost" onClick={() => setRawMember(null)}>إغلاق ✕</button>
          </div>
          <Markdown className="reply" text={raw.text} />
        </article>
      )}
    </section>
  );
}
