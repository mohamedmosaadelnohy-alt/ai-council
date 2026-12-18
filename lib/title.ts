/** عنوان مشتق من المهمة: يُقطع عند حدّ كلمة ويُنهى بثلاث نقاط. */
export function deriveTitle(text: string, max = 60): string {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  const base = sp > 20 ? cut.slice(0, sp) : cut;
  return base.trim().replace(/[،,.;:]+$/, '') + '…';
}

/** هل العنوان مشتق من المهمة نفسها؟ عندها لا نعرض السطر الثاني المكرر. */
export function isDerivedTitle(title: string | null | undefined, task: string): boolean {
  const t = String(title || '').replace(/…$/, '').trim();
  const body = String(task || '').replace(/\s+/g, ' ').trim();
  if (!t) return true;
  if (body === t) return true;
  if (body.startsWith(t)) return true;
  const head = t.slice(0, Math.min(t.length, 40));
  return head.length >= 20 && body.startsWith(head);
}
