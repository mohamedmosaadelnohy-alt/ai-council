'use client';
/* مساحات العمل: تقسيم ردود الأعضاء على ثلاث مساحات — أفكار / كود وخطوات / مراجعة ونقد. */
import { useMemo } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { sentences } from '@/lib/views';
import type { Answer } from '@/lib/views';

const CODE = /(كود|code|npm|سكربت|ملف|إعداد|خطوة|خطوات|أولًا|ثانيًا|ثالثًا|ابدأ|نفّذ|نفذ|إعدادات|api|دالة|مكتبة)/;
const REVIEW = /(خطأ|مشكلة|تحذير|خطر|ضعف|عيب|خلل|لا أنصح|مراجعة|نقد|تعارض|مبالغ|غير صحيح|مش دقيق)/;

const ar = (n: number) => String(n);

export function WorkspacesView({ answers }: { answers: Answer[] }) {
  const buckets = useMemo(() => {
    const ideas: { member: string; text: string }[] = [];
    const steps: { member: string; text: string }[] = [];
    const review: { member: string; text: string }[] = [];
    for (const a of answers) {
      for (const s of sentences(a.text).slice(0, 5)) {
        if (REVIEW.test(s)) review.push({ member: a.member, text: s });
        else if (CODE.test(s)) steps.push({ member: a.member, text: s });
        else ideas.push({ member: a.member, text: s });
      }
    }
    return [
      { key: 'ideas', title: 'أفكار', icon: '💡', items: ideas.slice(0, 8) },
      { key: 'steps', title: 'كود وخطوات', icon: '⚙️', items: steps.slice(0, 8) },
      { key: 'review', title: 'مراجعة ونقد', icon: '🔍', items: review.slice(0, 8) }
    ];
  }, [answers]);

  if (!answers.length) return <p className="hint" style={{ marginTop: 12 }}>المساحات بتتعبأ أول ما الأعضاء يردّوا.</p>;

  return (
    <section className="ws">
      {buckets.map((b) => (
        <div key={b.key} className={`ws-panel ws-${b.key}`}>
          <div className="ws-h">
            <span className="ws-ic" aria-hidden>{b.icon}</span>
            <b>{b.title}</b>
            <span className="chip">{ar(b.items.length)}</span>
          </div>
          {b.items.length === 0 ? (
            <p className="hint" style={{ margin: '4px 0 0' }}>مفيش عناصر هنا في الردود الحالية.</p>
          ) : (
            <ul className="ws-list">
              {b.items.map((it, i) => {
                const m = memberByKey(it.member);
                return (
                  <li key={i} style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}>
                    <span className="ws-who"><MemberLogo k={it.member} size={12} /><b>{m?.name ?? it.member}</b></span>
                    <span>{it.text}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}
