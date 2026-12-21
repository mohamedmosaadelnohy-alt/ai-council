'use client';
/* رأس الجلسة المدمج: دوائر الأعضاء + اكتمال الجولة + مراحل النقاش في سطر واحد خفيف.
   بيفضل مطوي لوحده أول ما الجولة توصل ١٠٠٪، وبيرجع يفتح بضغطة.
   في «الواجهة المدمجة» الدوائر بتختفي لأن الطاولة نفسها بتعرضهم (مفيش تكرار). */
import { useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import type { Job, Msg } from '@/lib/types2';
import { sinceLabel } from '@/lib/time';

const PHASES = ['الطرح', 'المناظرة', 'التعديل', 'القرار'];
type Tone = 'ok' | 'wait' | 'bad';

export function SessionStrip({ memberKeys, roundMsgs, jobs, roundId, answered, total, phase, done, since, nowMs, showAvatars }: {
  memberKeys: string[];
  roundMsgs: Msg[];
  jobs: Job[];
  roundId: string | null;
  answered: number;
  total: number;
  phase: number;
  done: boolean;
  since?: string | null;
  nowMs: number;
  showAvatars: boolean;
}) {
  const full = total > 0 && answered >= total;
  const [expanded, setExpanded] = useState(false);
  const collapsed = full && !expanded;

  const pct = total ? Math.round((answered / total) * 100) : 0;
  const elapsed = since ? sinceLabel(since, nowMs) : '';

  const toneOf = (k: string): Tone => {
    if (roundMsgs.some((m) => m.member_key === k)) return 'ok';
    const j = jobs.find((x) => x.member_key === k && (!roundId || x.round_id === roundId));
    if (j && (j.status === 'failed' || j.status === 'needs_human' || j.status === 'cancelled')) return 'bad';
    return 'wait';
  };

  const label = PHASES[Math.min(3, Math.max(0, phase - 1))];

  return (
    <section className={`sstrip${collapsed ? ' slim' : ''}`}>
      <div className="sstrip-row">
        {showAvatars && !collapsed && (
          <div className="sstrip-avs" role="list" aria-label="حالة الأعضاء">
            {memberKeys.map((k) => {
              const m = memberByKey(k);
              if (!m) return null;
              const t = toneOf(k);
              return (
                <span key={k} className={`sav ${t}`} role="listitem"
                      title={`${m.name} — ${t === 'ok' ? 'ردّ' : t === 'bad' ? 'تعطّل' : 'لسه'}`}
                      style={{ ['--mc' as any]: m.color }}>
                  <MemberLogo k={k} size={15} />
                  <i className="sav-d" aria-hidden />
                </span>
              );
            })}
          </div>
        )}
        <div className="sstrip-n">
          <span className="num" dir="ltr">{answered} / {total} · {pct}%</span>
        </div>
        <span className="sstrip-ph">
          {collapsed ? 'الجولة مكتملة' : label}
          {elapsed && !collapsed ? <em> · منذ {elapsed}</em> : null}
        </span>
        {full && (
          <button className="sstrip-t" onClick={() => setExpanded((v) => !v)}
                  aria-expanded={!collapsed} aria-label={collapsed ? 'توسيع رأس الجلسة' : 'طي رأس الجلسة'}>
            {collapsed ? '▾' : '▴'}
          </button>
        )}
      </div>
      {!collapsed && (
        <div className="sstrip-seg" aria-hidden>
          {PHASES.map((p, i) => (
            <i key={p} className={i + 1 < phase || done ? 'done' : i + 1 === phase ? 'now' : ''} title={p} />
          ))}
        </div>
      )}
    </section>
  );
}
