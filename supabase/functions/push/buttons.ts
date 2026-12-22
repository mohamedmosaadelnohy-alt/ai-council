/* أزرار كل حالة في الإشعار + توكن موقّع لكل أمر.
   حد أقصى ٢ أزرار عشان أندرويد كروم يعرضهم دايماً. */

import { signAction, type ActionKind } from './token.ts';
import type { SummaryState } from './summary.ts';

export type Button = { action: string; title: string; token?: string };

export const TOKEN_TTL_SECONDS = 12 * 60 * 60;

export async function actionsFor(
  state: SummaryState,
  sessionId: string,
  secret: string,
  nowMs: number = Date.now(),
  appUrl: string = ''
): Promise<{ actions: Button[]; url: string }> {
  // رابط مطلق دايماً: ضغطة الإشعار لازم تفتح الجلسة من برّه التطبيق
  const origin = (appUrl || '').replace(/\/+$/, '');
  const base = origin ? `${origin}/session/?id=${sessionId}` : `/session/?id=${sessionId}`;
  const sign = (a: ActionKind) =>
    signAction({ s: sessionId, a, e: Math.floor(nowMs / 1000) + TOKEN_TTL_SECONDS }, secret);

  if (state === 'waiting') {
    return {
      url: base,
      actions: [
        { action: 'next', title: 'جولة تالية', token: await sign('next') },
        { action: 'report', title: 'التقرير النهائي', token: await sign('report') }
      ]
    };
  }
  if (state === 'blocked') {
    return { url: `${base}&guide=1`, actions: [{ action: 'guide', title: 'أضف توجيه' }] };
  }
  if (state === 'done') {
    return {
      url: `${base}#report`,
      actions: [
        { action: 'open', title: 'افتح الخلاصة' },
        { action: 'extra', title: 'جولة إضافية', token: await sign('extra') }
      ]
    };
  }
  if (state === 'running') {
    // جولة شغالة: زرّين بس (أندرويد ما يقصّهمش) — فتح الجلسة وكتم الإشعار
    return {
      url: base,
      actions: [
        { action: 'open', title: 'فتح الجلسة' },
        { action: 'mute', title: 'كتم' }
      ]
    };
  }
  return { url: base, actions: [{ action: 'open', title: 'فتح الجلسة' }] };
}
