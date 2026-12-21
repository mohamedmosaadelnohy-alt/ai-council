'use client';
import { useEffect } from 'react';
import { syncPush } from '@/lib/push';

/** تسجيل الـservice worker (شرط تثبيت PWA على أندرويد) — مع تحديث فوري بلا كاش */
export function Pwa() {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const boot = async () => {
      try {
        // updateViaCache:'none' = المتصفح ما يستخدمش نسخة مخزّنة من sw.js وقت فحص التحديث
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
        // فحص فوري للتحديث عند كل فتح (المتصفح بيعمل الفحص مرة كل ٢٤ ساعة من نفسه)
        reg.update().catch(() => { /* تجاهل */ });
        // لو فيه نسخة جديدة مستنية، خلّيها تاخد مكان القديمة على طول
        reg.addEventListener('updatefound', () => {
          const sw = reg.installing;
          if (!sw) return;
          sw.addEventListener('statechange', () => {
            if (sw.state === 'installed' && navigator.serviceWorker.controller) sw.postMessage({ type: 'skip-waiting' });
          });
        });
      } catch (e) { /* تجاهل */ }
    };

    const bootAndSync = async () => { await boot(); await syncPush(); };

    if (document.readyState === 'complete') void bootAndSync();
    else window.addEventListener('load', () => void bootAndSync(), { once: true });

    // فحص تحديث كمان لما المستخدم يرجّع التطبيق للمقدمة (مرة في الدقيقة على الأكثر)
    let last = 0;
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - last < 60000) return;
      last = now;
      navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => { /* تجاهل */ });
      // مزامنة الاشتراك كل ما يرجع التطبيق للمقدمة: لو الاشتراك اتغيّر أو بقى ميت نجدّده ونرفعه
      void syncPush();
    };
    document.addEventListener('visibilitychange', onVis);

    // أول ما النسخة الجديدة تتحكم في الصفحة: إعادة تحميل واحدة عشان الكود الجديد يشتغل
    let reloaded = false;
    const onCtrl = () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onCtrl);

    return () => {
      document.removeEventListener('visibilitychange', onVis);
      navigator.serviceWorker.removeEventListener('controllerchange', onCtrl);
    };
  }, []);
  return null;
}
