'use client';
/* المقال الورقي الدافئ: الردود في هيئة مقال مقروء على ورق — خلاصة، خلاف، خطوة، واقتباسات موثّقة. */
import { useMemo } from 'react';
import { memberByKey } from '@/lib/types';
import { analyze, plainText } from '@/lib/views';
import { digestToAnalysis } from '@/lib/digest';
import type { Digest } from '@/lib/digest';
import type { Answer } from '@/lib/views';

const ar = (n: number) => String(n);

export function PaperView({ title, taskText, answers, verdict, digest }: { title: string; taskText: string; answers: Answer[]; verdict?: string | null; digest?: Digest | null }) {
  const a = useMemo(() => (digest ? digestToAnalysis(digest, answers.length) : analyze(answers, verdict)), [answers, verdict, digest]);
  if (!answers.length) return <p className="hint" style={{ marginTop: 12 }}>الورقة بتتكتب أول ما الأعضاء يردّوا.</p>;
  const cleanTitle = (title || '').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim() || title;

  return (
    <article className="paper">
      <header className="paper-h">
        <span className="paper-kicker">مجلس الذكاء الاصطناعي</span>
        <h3>{cleanTitle}</h3>
        <details className="paper-q">
          <summary>عرض السؤال</summary>
          <p className="paper-task">{plainText(taskText)}</p>
        </details>
        <div className="paper-meta">{ar(answers.length)} أعضاء · {ar(a.agreements.length)} نقطة اتفاق · {ar(a.clashes.length)} خلاف</div>
      </header>

      <section className="paper-sec">
        <h4>ما اتفق عليه المجلس</h4>
        {a.agreements.length ? (
          <ul>{a.agreements.map((p, i) => <li key={i}>{p.text}</li>)}</ul>
        ) : <p>لم تظهر نقاط اتفاق صريحة في هذه الجولة.</p>}
      </section>

      {a.clashes.length > 0 && (
        <section className="paper-sec">
          <h4>أين اختلفوا</h4>
          {a.clashes.map((c, i) => (
            <div key={i} className="paper-clash">
              <p className="paper-topic">{c.topic}</p>
              {c.sides.map((s) => (
                <p key={s.member} className="paper-side">
                  <b>{memberByKey(s.member)?.name ?? s.member}</b> — {s.text}
                </p>
              ))}
            </div>
          ))}
        </section>
      )}

      {a.warnings.length > 0 && (
        <section className="paper-sec">
          <h4>تحذيرات تستحق الوقوف</h4>
          <ul>{a.warnings.map((w, i) => <li key={i}><b>{memberByKey(w.member)?.name ?? w.member}</b>: {w.text}</li>)}</ul>
        </section>
      )}

      <section className="paper-sec paper-step">
        <h4>الخطوة الجاهزة</h4>
        <p>{a.nextStep || 'لسه محتاج قرار واضح.'}</p>
      </section>

      <section className="paper-sec">
        <h4>اقتباسات</h4>
        {answers.slice(0, 5).map((x) => (
          <blockquote key={x.member}>
            <p>{plainText(x.text).slice(0, 180)}…</p>
            <cite>— {memberByKey(x.member)?.name ?? x.member}</cite>
          </blockquote>
        ))}
      </section>
    </article>
  );
}
