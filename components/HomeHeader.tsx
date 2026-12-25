'use client';
/* v65-11: هيدر الشاشة الرئيسية — (يمين) = يفتح الدرج، (منتصف) عنوان ثابت «شات تليجرام» بدون قائمة،
   (شمال) تبديل المظهر + الشات الخاص. أوضاع العرض القديمة اتشالت خلاص. */
import { useEffect, useState } from 'react';
import { applyTheme, nextTheme, readTheme, THEME_LABEL, type Theme } from '@/lib/theme';

export function HomeHeader({ onDrawer, onPrivate, offline }: {
  onDrawer: () => void;
  onPrivate: () => void;
  offline?: boolean;
}) {
  const [theme, setTheme] = useState<Theme>('dark');

  useEffect(() => { setTheme(readTheme()); }, []);

  return (
    <header className="hh" role="banner">
      <div className="hh-in">
        <button className="hh-ic hh-menu" onClick={onDrawer} aria-label="القائمة: الجلسات والإعدادات" title="الجلسات والإعدادات">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M4 6.5h16M4 12h16M4 17.5h16" /></svg>
        </button>

        {/* v65-11: عنوان ثابت بدون سهم ولا منسدلة — شات تليجرام هو الواجهة الوحيدة */}
        <div className="hh-mid">
          <span className="hh-title">شات تليجرام</span>
        </div>

        <span className="hh-spacer" aria-hidden />

        <div className="hh-left">
          {offline && (
            <span className="hh-off" title="أوفلاين — قراءة فقط. الإرسال محتاج نت.">
              <span className="hh-off-dot" aria-hidden />
              أوفلاين
            </span>
          )}
          <button className="hh-ic" aria-label={`المظهر: ${THEME_LABEL[theme]} — اضغط للتبديل`} title={`المظهر: ${THEME_LABEL[theme]}`}
                  onClick={() => { const t = nextTheme(theme); applyTheme(t); setTheme(t); }}>
            {theme === 'dark' ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
            ) : theme === 'warm' ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19" /></svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="4.2" /><path d="M12 3v1.6M12 19.4V21M3 12h1.6M19.4 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M18.4 5.6l-1.1 1.1M6.7 17.3l-1.1 1.1" /></svg>
            )}
          </button>
          <button className="hh-ic" onClick={onPrivate} aria-label="الشات الخاص — جلسة محمية" title="الشات الخاص">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20.5 11.4c0 3.9-3.8 7-8.5 7-1 0-2-.1-2.9-.4L4.5 20l1.1-3.2A6.6 6.6 0 0 1 3.5 11.4c0-3.9 3.8-7 8.5-7s8.5 3.1 8.5 7z" strokeDasharray="3.2 2.6" />
              <path d="M14.6 7.6l3.2 3.2-4.6 4.6-2 .4.4-2z" />
            </svg>
          </button>
        </div>
      </div>
    </header>
  );
}
