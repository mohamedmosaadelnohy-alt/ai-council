'use client';
/* قائمة الإعدادات: درج (drawer) على أعلى طبقة عبر portal على body،
   فوق الهيدر والـhero وكل الأقسام — بيتقفل بالـbackdrop أو Esc، وبيقفل تمرير الصفحة وهو مفتوح.
   v65-11: المظاهر التلاتة (داكن / نهاري دافئ / أبيض ناصع) + قسم واحد بس للقفل: «القفل والأمان».
   اتشال قسم «الخصوصية والخزنة» وخيارات تخفّي محلي/جلسة محايدة نهائيًا. */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PushToggle } from '@/components/PushToggle';
import { localNotificationTest } from '@/lib/push';
import { SecuritySheet } from '@/components/SecuritySheet';
import { useLock } from '@/lib/lock';
import { applyTheme, readTheme, THEME_LABEL, type Theme } from '@/lib/theme';

export function AccountMenu({ email = null, onSignOut, demo }: {
  email?: string | null;
  onSignOut: () => void;
  demo?: boolean;
}) {
  const lock = useLock();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [secOpen, setSecOpen] = useState(false);
  /* v65-22: تجربة إشعار محلي */
  const [testBusy, setTestBusy] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [theme, setTheme] = useState<Theme>('dark');
  const [zoom, setZoom] = useState<'sm' | 'md' | 'lg'>('md');

  useEffect(() => {
    setMounted(true);
    setTheme(readTheme());
    const z = (localStorage.getItem('ai-council-zoom') as 'sm' | 'md' | 'lg') || 'md';
    setZoom(z);
    document.documentElement.setAttribute('data-zoom', z);
  }, []);

  // قفل تمرير الصفحة + Esc وهو مفتوح
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setConfirmOut(false); } };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => { setOpen(false); setConfirmOut(false); };

  const apply = (t: Theme, z: 'sm' | 'md' | 'lg') => {
    setTheme(t); setZoom(z);
    localStorage.setItem('ai-council-zoom', z);
    document.documentElement.setAttribute('data-zoom', z);
    applyTheme(t);
  };

  const drawer = (
    <div className="sdrawer-layer" role="dialog" aria-modal="true" aria-label="الحساب والإعدادات">
      <div className="sdrawer-backdrop" onClick={close} />
      <aside className="sdrawer">
        <div className="sdrawer-head">
          <b>الحساب والإعدادات</b>
          <button className="sdrawer-x" aria-label="إغلاق القائمة" onClick={close}>✕</button>
        </div>

        <div className="sdrawer-body">
          <div className="em">{demo ? 'وضع المعاينة بدون تسجيل دخول' : email ?? '—'}</div>

          <PushToggle />

          {/* v65-22: تجربة إشعار محلي — بتعرض نسخة الـSW الشغالة جوه الإشعار نفسه */}
          <div className="acct-row col">
            <button
              className="btn small ghost"
              disabled={testBusy}
              onClick={async () => {
                setTestBusy(true); setTestMsg(null);
                const r = await localNotificationTest();
                setTestBusy(false);
                setTestMsg(r.ok
                  ? { ok: true, text: `اتعرض إشعار محلي من SW: ${r.swVersion || 'ما ردش'}` }
                  : { ok: false, text: `فشل: ${r.error ?? 'سبب غير معروف'}` });
              }}
            >
              {testBusy ? '…' : 'تجربة إشعار محلي'}
            </button>
            {testMsg && (
              <span className="push-err" style={{ color: testMsg.ok ? undefined : '#f08a8a' }}>{testMsg.text}</span>
            )}
          </div>

          <div className="acct-row col">
            <span>المظهر</span>
            <span className="theme3">
              {(['dark', 'warm', 'white'] as Theme[]).map((t) => (
                <button key={t} className="btn small" aria-pressed={theme === t} onClick={() => apply(t, zoom)}>{THEME_LABEL[t]}</button>
              ))}
            </span>
          </div>
          <div className="acct-row">
            <span>حجم الخط</span>
            <span style={{ display: 'flex', gap: 6 }}>
              <button className="btn small" aria-pressed={zoom === 'sm'} onClick={() => apply(theme, 'sm')} aria-label="تصغير">أ−</button>
              <button className="btn small" aria-pressed={zoom === 'md'} onClick={() => apply(theme, 'md')}>عادي</button>
              <button className="btn small" aria-pressed={zoom === 'lg'} onClick={() => apply(theme, 'lg')} aria-label="تكبير">أ+</button>
            </span>
          </div>

          <hr className="sdrawer-sep" />

          {/* v65-11: قسم واحد فقط للقفل — نافذة صلبة معتمة فوق الدرج */}
          <button className="sdrawer-row" onClick={() => setSecOpen(true)} aria-haspopup="dialog">
            <span className="sdrawer-ic" aria-hidden>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <rect x="4.5" y="10.5" width="15" height="10" rx="2.6" /><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" /><circle cx="12" cy="15.3" r="1.2" />
              </svg>
            </span>
            <span className="sdrawer-tx">
              <b>القفل والأمان</b>
              <span>{lock.hasPin ? (lock.hasBio ? 'بصمة + PIN · إخفاء فوري' : 'PIN · إخفاء فوري') : 'إعداد PIN وبصمة · إخفاء فوري'}</span>
            </span>
            <span className="sdrawer-caret" aria-hidden>‹</span>
          </button>

          <hr className="sdrawer-sep" />

          {!confirmOut ? (
            <button className="signout-link" onClick={() => setConfirmOut(true)}>{demo ? 'الخروج من المعاينة' : 'تسجيل الخروج من الحساب'}</button>
          ) : (
            <div className="signout-confirm">
              <p className="signout-warn">تأكيد: تسجيل الخروج من هذا الجهاز؟</p>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn small danger" onClick={onSignOut}>نعم، خروج</button>
                <button className="btn small ghost" onClick={() => setConfirmOut(false)}>إلغاء</button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );

  return (
    <>
      <button className="acct-btn" aria-label="الحساب والإعدادات" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)}>☰</button>
      {open && mounted && createPortal(drawer, document.body)}
      {secOpen && mounted && <SecuritySheet onClose={() => setSecOpen(false)} />}
    </>
  );
}
