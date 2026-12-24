'use client';
/* شارة حالة الجلسة: نقطة ملوّنة (بنبضة لو النقاش شغال) + النص. من غير عدّاد (v65-10). */
import { deriveState } from '@/lib/state';
import type { Overview } from '@/lib/state';

export function StateBadge({ overview, status, compact = false, stale = false }: { overview?: Overview | null; status?: string; compact?: boolean; stale?: boolean }) {
  const s = deriveState(overview, status, stale);
  return (
    <span className={`sbadge ${s.key}${compact ? ' compact' : ''}`}>
      <i className={`sdot${s.pulse ? ' pulse' : ''}`} aria-hidden />
      <span className="slabel">{s.label}</span>
      {s.key === 'done' && <span className="stick" aria-hidden>✓</span>}
    </span>
  );
}
