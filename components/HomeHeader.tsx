'use client';
/* v65: هيدر الشاشة الرئيسية — (يمين) = يفتح الدرج، (منتصف) منسدلة الواجهات، (شمال) تبديل المظهر + الشات الخاص */
import { useEffect, useRef, useState } from 'react';
import { VIEW_META, type ViewKey, viewMeta } from '@/lib/views';
import { applyTheme, nextTheme, readTheme, THEME_LABEL, type Theme } from '@/lib/theme';

export function HomeHeader({ onDrawer, view, onView, onPrivate, offline }: {
  onDrawer: () => void;
  view: ViewKey;
  onView: (v: ViewKey) => void;
  onPrivate: () => void;
  offline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>('dark');
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => { setTheme(readTheme()); }, []);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    if (open) document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const meta = viewMeta(view);

  return (
    <header className="hh" role="banner">
      <div className="hh-in">
        <button className="hh-ic hh-menu" onClick={onDrawer} aria-label="القائمة: الجلسات والإعدادات" title="الجلسات والإعدادات">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M4 6.5h16M4 12h16M4 17.5h16" /></svg>
        </button>

        {/* v65-4: زر الواجهات بقى جنب ≡ على اليمين، والمنتصف فاضي */}
        <div className="hh-mid" ref={boxRef}>
          <button className={`hh-view${open ? ' on' : ''}`} onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open}>
            <span>{meta.label}</span>
            <span className="hh-caret" aria-hidden>▾</span>
          </button>
          {open && (
            <div className="hh-list" role="listbox" aria-label="الواجهات">
              {VIEW_META.map((v) => (
                <button key={v.key} role="option" aria-selected={v.key === view}
                        className={`hh-item${v.key === view ? ' on' : ''}`}
                        onClick={() => { onView(v.key); setOpen(false); }}>
                  {/* v65.2: اسم واحد بس في الصف — اللافتة القصيرة كانت نسخة مكررة من الاسم */}
                  <b>{v.label}</b>
                  {v.key === view && <span className="hh-tick" aria-hidden>✓</span>}
                </button>
              ))}
            </div>
          )}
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
