'use client';
/* قائمة الإعدادات: درج (drawer) على أعلى طبقة عبر portal على body،
   فوق الهيدر والـhero وكل الأقسام — بيتقفل بالـbackdrop أو Esc، وبيقفل تمرير الصفحة وهو مفتوح. */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PushToggle } from '@/components/PushToggle';
import { LockButton } from '@/components/LockButton';

export function AccountMenu({ email = null, onSignOut, demo, onOpenPrivacy, panel }: {
  email?: string | null;
  onSignOut: () => void;
  demo?: boolean;
  onOpenPrivacy?: () => void;
  /** محتوى الجلسات والمجلدات (بيتبني في الصفحة وبيتعرض جوه الدرج) */
  panel?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'warm'>('dark');
  const [zoom, setZoom] = useState<'sm' | 'md' | 'lg'>('md');

  useEffect(() => {
    setMounted(true);
    const t = (localStorage.getItem('ai-council-theme') as 'dark' | 'warm') || 'dark';
    const z = (localStorage.getItem('ai-council-zoom') as 'sm' | 'md' | 'lg') || 'md';
    setTheme(t); setZoom(z);
    document.documentElement.setAttribute('data-theme', t);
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

  const apply = (t: 'dark' | 'warm', z: 'sm' | 'md' | 'lg') => {
    setTheme(t); setZoom(z);
    localStorage.setItem('ai-council-theme', t);
    localStorage.setItem('ai-council-zoom', z);
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.setAttribute('data-zoom', z);
  };

  const drawer = (
    <div className="sdrawer-layer" role="dialog" aria-modal="true" aria-label="الحساب والإعدادات">
      <div className="sdrawer-backdrop" onClick={close} />
      <aside className="sdrawer">
        <div className="sdrawer-head">
          <b>الحساب والإعدادات</b>
          <button className="sdrawer-x" aria-label="إغلاق القائمة" onClick={close}>إغلاق</button>
        </div>

        <div className="sdrawer-body">
          <div className="em">{demo ? 'وضع المعاينة بدون تسجيل دخول' : email ?? '—'}</div>

          {panel && <div className="sdrawer-sessions">{panel}</div>}
          {panel && <hr className="sdrawer-sep" />}

          <PushToggle />

          <div className="acct-row">
            <span>المظهر</span>
            <span style={{ display: 'flex', gap: 6 }}>
              <button className="btn small" aria-pressed={theme === 'dark'} onClick={() => apply('dark', zoom)}>داكن</button>
              <button className="btn small" aria-pressed={theme === 'warm'} onClick={() => apply('warm', zoom)}>نهاري دافئ</button>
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

          <button className="sdrawer-row" onClick={() => { close(); onOpenPrivacy?.(); }}>
            <span className="sdrawer-ic" aria-hidden>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3.2l7 2.6v5.5c0 4.2-2.8 7.4-7 9.1-4.2-1.7-7-4.9-7-9.1V5.8z" />
                <path d="M9.4 12.1l1.9 1.9 3.5-3.7" />
              </svg>
            </span>
            <span className="sdrawer-tx"><b>الخصوصية والخزنة</b><span>تخفّي محلي، جلسة محايدة، والجلسات المقفولة</span></span>
            <span className="sdrawer-caret" aria-hidden>‹</span>
          </button>

          <LockButton asRow />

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
    </>
  );
}
