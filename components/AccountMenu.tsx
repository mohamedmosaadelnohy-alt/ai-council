'use client';
import { useEffect, useRef, useState } from 'react';

export function AccountMenu({ email, onSignOut, demo }: { email: string | null; onSignOut: () => void; demo?: boolean }) {
  const [open, setOpen] = useState(false);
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
              <button className="btn small" onClick={() => apply(theme, 'sm')} aria-label="تصغير">أ−</button>
              <button className="btn small" onClick={() => apply(theme, 'md')}>عادي</button>
              <button className="btn small" onClick={() => apply(theme, 'lg')} aria-label="تكبير">أ+</button>
            </span>
          </div>
          <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '8px 0' }} />
          <button className="btn small wide ghost" onClick={onSignOut}>{demo ? 'خروج من المعاينة' : 'خروج'}</button>
        </div>
      )}
    </div>
  );
}
