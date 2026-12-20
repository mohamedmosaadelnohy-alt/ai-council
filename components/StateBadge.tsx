'use client';
/* شارة حالة الجلسة: نقطة ملوّنة (بنبضة لو النقاش شغال) + النص + عدّاد الردود. */
import { deriveState } from '@/lib/state';
import type { Overview } from '@/lib/state';

export function StateBadge({ overview, status, compact = false }: { overview?: Overview | null; status?: string; compact?: boolean }) {
  const s = deriveState(overview, status);
  return (
    <span className={`sbadge ${s.key}${compact ? ' compact' : ''}`} title={s.count ? `ردود الجولة: ${s.count}` : undefined}>
      <i className={`sdot${s.pulse ? ' pulse' : ''}`} aria-hidden />
      <span className="slabel">{s.label}</span>
      {s.key === 'done' && <span className="stick" aria-hidden>✓</span>}
      {s.count && <span className="scount">{s.count}</span>}
    </span>
  );
}
