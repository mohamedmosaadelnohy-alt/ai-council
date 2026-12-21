'use client';
/* جرس الإشعارات في الشريط العلوي: يعرض الحالة فورًا ويفعّل/يقفل بضغطة واحدة. */
import { useCallback, useEffect, useState } from 'react';
import { pushState, enablePush, disablePush, pushSupported } from '@/lib/push';
import type { PushState } from '@/lib/push';

const TITLE: Record<PushState, string> = {
  unsupported: 'المتصفح لا يدعم الإشعارات',
  off: 'الإشعارات مقفولة — اضغط للتفعيل',
  on: 'الإشعارات شغالة — اضغط للإيقاف',
  denied: 'الإذن مرفوض من إعدادات كروم',
  error: 'تعذّر قراءة حالة الإشعارات'
};

export function PushBell() {
  const [state, setState] = useState<PushState | 'loading'>('loading');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!pushSupported()) { setState('unsupported'); return; }
    setState(await pushState());
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  // أي تغيير في الصفحة (بعد تفعيل/إيقاف من مكان تاني) يحدّث الجرس
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('ai-council-push-change', refresh as EventListener);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('ai-council-push-change', refresh as EventListener);
    };
  }, [refresh]);

  async function toggle() {
    if (busy || state === 'loading' || state === 'unsupported' || state === 'denied') return;
    setBusy(true);
    try {
      if (state === 'on') await disablePush();
      else await enablePush();
    } finally {
      await refresh();
      window.dispatchEvent(new Event('ai-council-push-change'));
      setBusy(false);
    }
  }

  if (state === 'unsupported') return null;
  const on = state === 'on';
  const denied = state === 'denied';

  return (
    <button
      type="button"
      className={`bellbtn${on ? ' on' : ''}${denied ? ' denied' : ''}`}
      aria-pressed={on}
      aria-label={state === 'loading' ? 'جارٍ التحقق من الإشعارات' : TITLE[state as PushState]}
      title={state === 'loading' ? 'جارٍ التحقق…' : TITLE[state as PushState]}
      disabled={busy || state === 'loading' || denied}
      onClick={() => void toggle()}
    >
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M6 9.5a6 6 0 0 1 12 0c0 4 1.6 5.4 1.6 5.4H4.4S6 13.5 6 9.5z" />
        <path d="M10.2 18.4a2 2 0 0 0 3.6 0" />
        {denied && <path d="M4 20L20 4" />}
      </svg>
      {on && <span className="belldot" aria-hidden />}
    </button>
  );
}
