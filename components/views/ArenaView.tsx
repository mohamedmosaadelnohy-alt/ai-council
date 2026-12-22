'use client';
/* أرينا الحسم: أقوى رأيين مختلفين وجهًا لوجه، نقطة الحسم بينهم، والفائز بترجيح محلي.
   كل الحساب من نص الردود على الجهاز — صفر طلبات سيرفر. */
import { useMemo, useState } from 'react';
import { Markdown } from '@/lib/md';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { arena } from '@/lib/views';
import { digestToArena } from '@/lib/digest';
import type { Digest } from '@/lib/digest';
import type { ArenaSide, Answer } from '@/lib/views';

export function ArenaView({ answers, digest }: { answers: Answer[]; verdict?: string | null; digest?: Digest | null }) {
  const ar = useMemo(() => (digest ? (digestToArena(digest, answers) ?? arena(answers)) : arena(answers)), [answers, digest]);
  const [open, setOpen] = useState<string | null>(null);

  if (!ar) {
    return (
      <div className="card" style={{ marginTop: 12 }}>
        <h3>الأرينا بانتظار رأيين</h3>
        <p className="hint">لازم ردّين على الأقل عشان الحلبة تبدأ: طرفان بأقوى رأيين مختلفين، ونقطة الحسم بينهم.</p>
      </div>
    );
  }

  const side = (s: ArenaSide, tag: 'a' | 'b') => {
    const m = memberByKey(s.member);
    const color = m?.color ?? 'var(--gold)';
    const isWinner = ar.winner === s.member;
    return (
      <div className={`arena-side${isWinner ? ' win' : ''}`} style={{ ['--mc' as any]: color }}>
        <div className="arena-h">
          <span className="arena-logo"><MemberLogo k={s.member} size={18} /></span>
          <span className="arena-nm">
            <b>{m?.name ?? s.member}</b>
            <span className="chip">{m?.tag ?? ''}</span>
          </span>
        </div>
        {s.stance && <p className="arena-stance">{s.stance}</p>}
        {s.points.length > 0 && (
          <ul className="arena-list">
            {s.points.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
        )}
        <div className="arena-score">
          <span className="num" dir="ltr">{s.score}</span>
          <span className="arena-score-l">من 100</span>
        </div>
        <button className="arena-open" onClick={() => setOpen(open === s.member ? null : s.member)}>
          {open === s.member ? 'إخفاء الرد الكامل' : 'الرد الكامل ←'}
        </button>
        {open === s.member && <div className="arena-raw"><Markdown className="reply" text={s.text} /></div>}
        <span className="arena-tag" aria-hidden>{tag === 'a' ? 'الطرف الأول' : 'الطرف الثاني'}</span>
      </div>
    );
  };

  return (
    <section className="arena">
      <header className="arena-top">
        <h3>أرينا الحسم</h3>
        <span className="chip gold">ترجيح محلي</span>
        {ar.converged && <span className="chip">الآراء متقاربة</span>}
      </header>

      <div className="arena-sides"
           style={{ ['--top-member-color' as any]: memberByKey(ar.a.member)?.color ?? '#e2b567',
                    ['--bottom-member-color' as any]: memberByKey(ar.b.member)?.color ?? '#e2b567' }}>
        {side(ar.a, 'a')}
        <span className="arena-vs" dir="ltr" aria-hidden>VS</span>
        {side(ar.b, 'b')}
      </div>

      <div className="arena-pivot">
        <div className="arena-pivot-h"><span className="arena-pivot-ic" aria-hidden>◆</span><b>نقطة الحسم</b></div>
        <p className="arena-pivot-t">{ar.pivot}</p>
        {(ar.pivotA || ar.pivotB) && (
          <div className="arena-pivot-sides">
            {ar.pivotA && <p style={{ ['--mc' as any]: memberByKey(ar.a.member)?.color ?? 'var(--gold)' }}><b>{memberByKey(ar.a.member)?.name ?? ar.a.member}:</b> {ar.pivotA}</p>}
            {ar.pivotB && <p style={{ ['--mc' as any]: memberByKey(ar.b.member)?.color ?? 'var(--gold)' }}><b>{memberByKey(ar.b.member)?.name ?? ar.b.member}:</b> {ar.pivotB}</p>}
          </div>
        )}
      </div>

      <div className="arena-win">
        {ar.winner ? (
          <div className="arena-win-h" style={{ ['--mc' as any]: memberByKey(ar.winner)?.color ?? 'var(--gold)' }}>
            <MemberLogo k={ar.winner} size={20} />
            <b>الفائز: {memberByKey(ar.winner)?.name ?? ar.winner}</b>
            <span className="chip gold num" dir="ltr">فرق {ar.margin}</span>
          </div>
        ) : (
          <div className="arena-win-h">
            <b>تعادل قريب</b>
            <span className="chip">الفرق أقل من 4 نقاط</span>
          </div>
        )}

        {[ar.a, ar.b].map((s) => {
          const m = memberByKey(s.member);
          return (
            <div key={s.member} className="arena-bars" style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}>
              <div className="arena-bars-h">
                <MemberLogo k={s.member} size={13} />
                <b>{m?.name ?? s.member}</b>
                <span className="num" dir="ltr">{s.score}</span>
              </div>
              {s.parts.map((p) => (
                <div key={p.label} className="arena-bar">
                  <span className="arena-bar-l">{p.label}</span>
                  <span className="arena-bar-track"><i style={{ width: `${p.value}%` }} /></span>
                  <span className="arena-bar-v num" dir="ltr">{p.value}</span>
                  <span className="arena-bar-w num" dir="ltr">×{p.weight}</span>
                </div>
              ))}
            </div>
          );
        })}
        <p className="arena-note">الترجيح محسوب على الجهاز من نص الردود: دعم بقية الأعضاء 35٪، الدليل والأرقام 30٪، تغطية النقاط 20٪، البدائل العملية 15٪. مش حكم من السيرفر ولا نسبة توافق.</p>
      </div>
    </section>
  );
}
