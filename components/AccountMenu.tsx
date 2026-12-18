'use client';
import { useEffect, useRef, useState } from 'react';

export function AccountMenu({ email = null, onSignOut, demo }: { email?: string | null; onSignOut: () => void; demo?: boolean }) {
  const [open, setOpen] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'warm'>('dark');
  const [zoom, setZoom] = useState<'sm' | 'md' | 'lg'>('md');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = (localStorage.getItem('ai-council-theme') as 'dark' | 'warm') || 'dark';
    const z = (localStorage.getItem('ai-council-zoom') as 'sm' | 'md' | 'lg') || 'md';
    setTheme(t); setZoom(z);
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.setAttribute('data-zoom', z);
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const apply = (t: 'dark' | 'warm', z: 'sm' | 'md' | 'lg') => {
    setTheme(t); setZoom(z);
    localStorage.setItem('ai-council-theme', t);
    localStorage.setItem('ai-council-zoom', z);
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.setAttribute('data-zoom', z);
  };

  return (
    <div className="acct" ref={ref}>
      <button className="acct-btn" aria-label="الحساب والإعدادات" aria-expanded={open} onClick={() => setOpen((v) => !v)}>☰</button>
      {open && (
        <div className="acct-menu" role="menu">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>الحساب والإعدادات</span>
            <button className="btn small ghost" style={{ marginInlineStart: 'auto', padding: '2px 8px' }} aria-label="إغلاق القائمة"
                    onClick={() => { setOpen(false); setConfirmOut(false); }}>✕</button>
          </div>
          <div className="em">{demo ? 'وضع المعاينة بدون تسجيل دخول' : email ?? '—'}</div>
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
          <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '8px 0' }} />
          {!confirmOut ? (
            <button className="btn small wide danger" onClick={() => setConfirmOut(true)}>{demo ? 'الخروج من المعاينة' : 'تسجيل الخروج من الحساب'}</button>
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
      )}
    </div>
  );
}
