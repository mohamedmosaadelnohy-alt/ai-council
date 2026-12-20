/* اختيار أيقونة الإشعار: من الأعضاء اللي ردّوا فعلًا في الجولة،
   وبلا تكرار نفس العضو مرتين ورا بعض (بنستثني آخر واحد ظهر). */

export function pickIconMember(candidates: string[], last: string | null, rand: () => number = Math.random): string {
  const uniq = [...new Set((candidates ?? []).filter(Boolean))];
  if (!uniq.length) return '';
  const pool = uniq.length > 1 && last ? uniq.filter((k) => k !== last) : uniq;
  const list = pool.length ? pool : uniq;
  const i = Math.floor(rand() * list.length) % list.length;
  return list[i];
}
