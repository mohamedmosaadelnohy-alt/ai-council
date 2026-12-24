'use client';
/* صف «إشعارات الموبايل»: إذن المستخدم ثم تسجيل الاشتراك، وحالة واضحة لكل خطوة. */
import { useCallback, useEffect, useState } from 'react';
import { pushState, enablePush, disablePush, pushSupported } from '@/lib/push';
import type { PushState } from '@/lib/push';

const LABEL: Record<PushState, string> = {
  unsupported: 'المتصفح ده مايدعمش الإشعارات.',
  off: 'توصلك رسالة على الموبايل لما يوصلك رد جديد أو الجلسة تنتهي.',
  on: 'مفعّلة على الجهاز ده.',
  denied: 'الإذن مقفول من إعدادات الموقع في كروم.',
  error: 'تعذّر قراءة حالة الاشتراك.'
};

export function PushToggle({ compact = false, hideWhenOn = false }: { compact?: boolean; hideWhenOn?: boolean }) {
  const [state, setState] = useState<PushState | 'loading'>('loading');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!pushSupported()) { setState('unsupported'); return; }
    setState(await pushState());
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function toggle() {
    if (busy) return;
    setBusy(true); setNote(null);
    const res = state === 'on' ? await disablePush() : await enablePush();
    if (!res.ok && res.error) setNote(res.error);
    await refresh();
    window.dispatchEvent(new Event('ai-council-push-change'));
    setBusy(false);
  }

  if (state === 'unsupported') return null;
  // في الرئيسية: الصف يختفي خالص لما الإشعارات تكون مفعّلة (مش محتاج انتباه)
  if (hideWhenOn && (state === 'on' || state === 'loading')) return null;
  const on = state === 'on';
  const disabled = busy || state === 'loading' || state === 'denied';

  return (
    <div className={`pushrow${compact ? ' compact' : ''}`}>
      <span className="push-ic" aria-hidden>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9.5a6 6 0 0 1 12 0c0 4 1.6 5.4 1.6 5.4H4.4S6 13.5 6 9.5z" />
          <path d="M10.2 18.4a2 2 0 0 0 3.6 0" />
        </svg>
      </span>
      <span className="push-tx">
        <b>إشعارات الموبايل</b>
        <span>{state === 'loading' ? 'جارٍ التحقق…' : LABEL[state as PushState]}</span>
        {note && <span className="push-err">{note}</span>}
      </span>
      <span style={{ flex: 1 }} />
      <button className={`btn small ${on ? 'ghost' : 'primary'}`} onClick={() => void toggle()} disabled={disabled}>
        {busy ? '…' : on ? 'إيقاف' : 'تشغيل'}
      </button>
    </div>
  );
}
