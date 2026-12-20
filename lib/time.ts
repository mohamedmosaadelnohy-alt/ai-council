/* صياغة زمنية قصيرة للعرض: «٤٥ ث» / «٣ د» / «١ س ٥ د» — بأرقام عربية. */

const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
export const arNum = (n: number): string => String(n).split('').map((d) => AR[Number(d)] ?? d).join('');

/** المدة من لحظة معيّنة لحد الآن */
export function sinceLabel(fromIso: string | null | undefined, nowMs: number = Date.now()): string {
  if (!fromIso) return '';
  const t = new Date(fromIso).getTime();
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (s < 60) return `${arNum(s)} ث`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${arNum(m)} د`;
  const h = Math.floor(m / 60);
  return `${arNum(h)} س ${arNum(m % 60)} د`;
}
