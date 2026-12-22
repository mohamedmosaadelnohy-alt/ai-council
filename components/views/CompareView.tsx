'use client';
/* المقارنة بعمودين: اختار عضوين واقرأ ردودهم جنب بعض في كل جولة — عمود لكل عضو */
import { useMemo, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { plainLines } from '@/lib/views';
import type { Msg, Round } from '@/lib/types2';

export function CompareView({ rounds, msgs, memberKeys, initial }: {
  rounds: Round[];
  msgs: Msg[];
  memberKeys: string[];
  initial?: [string, string];
}) {
  const keys = memberKeys.length ? memberKeys : [];
  const [left, setLeft] = useState<string>(initial?.[0] ?? keys[0] ?? '');
  const [right, setRight] = useState<string>(initial?.[1] ?? keys[1] ?? keys[0] ?? '');
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const byRound = useMemo(() => {
    const map: Record<string, Record<string, Msg>> = {};
    for (const m of msgs) {
      const r = m.round_id ?? '';
      if (!map[r]) map[r] = {};
      map[r][m.member_key] = m;
    }
    return map;
  }, [msgs]);

  const label = (r: Round) => (r.kind === 'round0' ? 'الطرح الأول' : r.kind === 'final' ? 'قرار الحسم' : `الجولة ${(r.idx ?? 0) + 1}`);
  const lm = memberByKey(left), rm = memberByKey(right);

  return (
    <div className="cmp">
      <div className="cmp-head">
        <div className="cmp-h" style={{ ['--mc' as any]: lm?.color ?? 'var(--gold)' }}>
          <span className="cmp-av"><MemberLogo k={left} size={16} /></span>
          <select value={left} onChange={(e) => setLeft(e.target.value)} aria-label="العضو الأول">
            {keys.map((k) => (
              <option key={k} value={k} disabled={k === right}>{memberByKey(k)?.name ?? k}</option>
            ))}
          </select>
        </div>
        <span className="cmp-vs">ضد</span>
        <div className="cmp-h end" style={{ ['--mc' as any]: rm?.color ?? 'var(--gold)' }}>
          <select value={right} onChange={(e) => setRight(e.target.value)} aria-label="العضو التاني">
            {keys.map((k) => (
              <option key={k} value={k} disabled={k === left}>{memberByKey(k)?.name ?? k}</option>
            ))}
          </select>
          <span className="cmp-av"><MemberLogo k={right} size={16} /></span>
        </div>
      </div>

      {rounds.length === 0 && <p className="hint">لا جولات بعد.</p>}

      {rounds.map((r) => {
        const a = byRound[r.id]?.[left];
        const b = byRound[r.id]?.[right];
        return (
          <section key={r.id} className="cmp-round">
            <div className="cmp-sep"><span>{label(r)}</span></div>
            <div className="cmp-grid">
              {[{ m: a, k: left, side: 'l' }, { m: b, k: right, side: 'r' }].map(({ m, k, side }) => {
                const mm = memberByKey(k);
                const id = `${r.id}-${k}`;
                const isOpen = !!open[id];
                return (
                  <div key={k} className={`cmp-cell${side === 'r' ? ' end' : ''}`} style={{ ['--mc' as any]: mm?.color ?? 'var(--gold)' }}>
                    {m ? (
                      <button type="button" className={`cmp-b${isOpen ? ' open' : ''}`} onClick={() => setOpen((o) => ({ ...o, [id]: !isOpen }))}>
                        <b className="cmp-n">{mm?.name ?? k}</b>
                        <span className="cmp-t">{plainLines(m.content)}</span>
                        <i className="cmp-more">{isOpen ? 'أقل' : 'النص كامل'}</i>
                      </button>
                    ) : (
                      <p className="cmp-empty">ما ردّش في الجولة دي</p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
