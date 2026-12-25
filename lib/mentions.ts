/* v65-17: استخراج الممنشنين من نص رسالة — منطق نقي بلا اعتماد على Supabase.
   الهدف: عند إرسال رسالة فيها @منشن، الجوبات تتعمل للعضو/الأعضاء المذكورين بس،
   وممنوع إنشاء أي جوب لعضو ما اتذكرش بالاسم. لو مفيش @ أصلاً، الرسالة للجروب كله
   (نفس قاعدة v65-12: كل الأعضاء يردّوا على كل رسالة، والاستثناء الوحيد المنشن). */
import { memberByKey } from './types';
import type { SessionRow } from './types';
import type { Job, Round } from './types2';
import { routeAudience, type PromptOpts } from './prompt';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** أسماء العضو اللي ينفع يتكتب بعد @ — الاسم الكامل، أول كلمة منه، المفتاح، والاسم العربي */
export function mentionAliases(key: string): string[] {
  const m = memberByKey(key);
  const out = new Set<string>();
  const push = (v?: string | null) => {
    const s = (v ?? '').trim().toLowerCase();
    if (s) out.add(s);
  };
  push(key);
  push(m?.name);
  push((m?.name ?? '').split(/\s+/)[0]);
  push(m?.ar);
  push((m?.ar ?? '').split(/\s+/)[0]);
  return [...out];
}

/** مفاتيح الأعضاء اللي اتكتب لهم @منشن فعلاً في النص (بالترتيب، بدون تكرار) */
export function mentionedKeys(text: string, memberKeys: string[]): string[] {
  const t = (text ?? '').toLowerCase();
  if (!t.includes('@')) return [];
  const hits: { key: string; at: number }[] = [];
  for (const key of memberKeys) {
    let best = -1;
    for (const alias of mentionAliases(key)) {
      const re = new RegExp('@\\s*' + esc(alias));
      const m = re.exec(t);
      if (m && (best === -1 || m.index < best)) best = m.index;
    }
    if (best >= 0) hits.push({ key, at: best });
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.key);
}

/** الجمهور الفعلي للرسالة: الشيبس المختارة يدويًا، وإلا المنشن في النص، وإلا الجروب كله */
export function resolveAudience(memberKeys: string[], text: string, chipTargets: string[] = []): string[] {
  const chips = chipTargets.filter((k) => memberKeys.includes(k));
  if (chips.length) return [...new Set(chips)];
  const fromText = mentionedKeys(text, memberKeys);
  if (fromText.length) return fromText;
  return [...memberKeys];
}

/** الجمهور اللي بيعمل له جوبات في الجولة — الدالة اللي addRound بيستخدمها بالحرف */
export function audienceFor(session: SessionRow, opts: PromptOpts = {}): string[] {
  const all = session.member_keys;
  return routeAudience(all, {
    guidance: opts.guidance,
    targets: resolveAudience(all, opts.guidance ?? '', opts.targets ?? []),
    replyTo: opts.replyTo ?? null
  });
}

/** v65-17: الجولة تتقفل لما كل جوباتها تبقى نهائية — بما فيها cancelled/skipped — مش done بس */
const FINAL_JOB_STATUS = new Set(['done', 'cancelled', 'skipped', 'error', 'failed']);
export function roundsToClose(rounds: Round[], jobs: Job[]): string[] {
  return rounds
    .filter((r) => !r.closed_at)
    .filter((r) => {
      const js = jobs.filter((j) => j.round_id === r.id);
      return js.length > 0 && js.every((j) => FINAL_JOB_STATUS.has(String(j.status)));
    })
    .map((r) => r.id);
}
