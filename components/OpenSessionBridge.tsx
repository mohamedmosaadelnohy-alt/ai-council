'use client';
import { useEffect } from 'react';

/**
 * جسر فتح الجلسة من الإشعار:
 * الـservice worker بيبعت {type:'open-session', sessionId, url} لما نافذة التطبيق تكون مفتوحة
 * وما ينفعش يتوجّه مباشرة (WebAPK على أندرويد). هنا نحوّج النافذة للجلسة نفسها.
 */
export function OpenSessionBridge() {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const go = (sessionId?: string, url?: string) => {
      let target = url || '';
      if (!target && sessionId) target = `/session/?id=${sessionId}`;
      if (!target) return;
      let abs: URL;
      try { abs = new URL(target, window.location.origin); } catch { return; }
      if (abs.origin !== window.location.origin) return;      // ما نخرجش برّه التطبيق
      if (window.location.href === abs.href) return;          // إحنا بالفعل هناك
      window.location.assign(abs.href);
    };

    const onMessage = (event: MessageEvent) => {
      const d: any = event.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'open-session' || d.type === 'open_session' || d.type === 'OPEN_SESSION') {
        go(d.sessionId || d.session_id, d.url);
      }
    };

    const sw = navigator.serviceWorker;
    sw?.addEventListener?.('message', onMessage as any);
    window.addEventListener('message', onMessage);
    return () => {
      sw?.removeEventListener?.('message', onMessage as any);
      window.removeEventListener('message', onMessage);
    };
  }, []);

  return null;
}
