'use client';
/* مساحات العمل: تقسيم ردود الأعضاء على ثلاث مساحات — أفكار / كود وخطوات / مراجعة ونقد.
   كل عضو بيظهر بنقاطه مرة واحدة: الجملة الكاملة بتشيل أجزاءها المقسومة (مفيش تكرار). */
import { useMemo } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { sentences } from '@/lib/views';
import type { Answer } from '@/lib/views';
import { digestWorkspaces } from '@/lib/digest';
import type { Digest } from '@/lib/digest';

const CODE = /(كود|code|npm|سكربت|ملف|إعداد|خطوة|خطوات|أولًا|ثانيًا|ثالثًا|ابدأ|نفّذ|نفذ|إعدادات|api|دالة|مكتبة)/;
const REVIEW = /(خطأ|مشكلة|تحذير|خطر|ضعف|عيب|خلل|لا أنصح|مراجعة|نقد|تعارض|مبالغ|غير صحيح|مش دقيق)/;

const num = (n: number) => String(n);

/** شيل التكرار: الجملة المكررة أو الجزء اللي جوه جملة تانية مش بيتعرض تاني */
function dedupe(list: string[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    const s = raw.replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (out.some((x) => x === s || x.includes(s) || s.includes(x))) continue;
    out.push(s);
  }
  return out;
}

function WsIcon({ name }: { name: 'ideas' | 'steps' | 'review' }) {
  const common = { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  if (name === 'ideas') return (
    <svg {...common}><path d="M9.2 18.2h5.6" /><path d="M10 21h4" />
      <path d="M12 3.2a6 6 0 0 0-3.5 10.9c.5.4.8 1 .8 1.6h5.4c0-.6.3-1.2.8-1.6A6 6 0 0 0 12 3.2z" /></svg>
  );
  if (name === 'steps') return (
    <svg {...common}><path d="M4 7h6M4 12h10M4 17h14" /><path d="M17 5.5l2.5 2.5L17 10.5" /></svg>
  );
  return (
    <svg {...common}><circle cx="10.5" cy="10.5" r="6.2" /><path d="M15.2 15.2 20 20" /><path d="M8.2 10.5h4.6" /></svg>
  );
}

export function WorkspacesView({ answers, digest }: { answers: Answer[]; digest?: Digest | null }) {
  const fromDigest = useMemo(() => (digest ? digestWorkspaces(digest) : null), [digest]);
  const buckets = useMemo(() => {
    if (fromDigest) return fromDigest;
    const ideas: { member: string; text: string }[] = [];
    const steps: { member: string; text: string }[] = [];
    const review: { member: string; text: string }[] = [];
    for (const a of answers) {
      const mine = dedupe(sentences(a.text)).slice(0, 6);
      for (const s of mine) {
        if (REVIEW.test(s)) review.push({ member: a.member, text: s });
        else if (CODE.test(s)) steps.push({ member: a.member, text: s });
        else ideas.push({ member: a.member, text: s });
      }
    }
    return [
      { key: 'ideas' as const, title: 'أفكار', items: ideas.slice(0, 8) },
      { key: 'steps' as const, title: 'كود وخطوات', items: steps.slice(0, 8) },
      { key: 'review' as const, title: 'مراجعة ونقد', items: review.slice(0, 8) }
    ];
  }, [answers, fromDigest]);

  if (!answers.length) return <p className="hint" style={{ marginTop: 12 }}>المساحات بتتعبأ أول ما الأعضاء يردّوا.</p>;

  return (
    <section className="ws">
      {buckets.map((b) => (
        <div key={b.key} className={`ws-panel ws-${b.key}`}>
          <div className="ws-h">
            <span className="ws-ic" aria-hidden><WsIcon name={b.key} /></span>
            <b>{b.title}</b>
            <span className="chip num" dir="ltr">{num(b.items.length)}</span>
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
