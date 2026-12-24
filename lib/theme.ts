'use client';
/* v65: المظاهر التلاتة + meta theme-color ديناميكي (شريط حالة أندرويد يبان صح) */

export type Theme = 'dark' | 'warm' | 'white';

export const THEME_KEY = 'ai-council-theme';

/** لون شريط الحالة لكل مظهر — داكن = أبيض الأيقونات، فاتح = أسود */
export const THEME_COLOR: Record<Theme, string> = {
  dark: '#0C0F14',
  warm: '#F6F1E7',
  white: '#FFFFFF'
};

export const THEME_LABEL: Record<Theme, string> = {
  dark: 'داكن',
  warm: 'فاتح كريمي',
  white: 'أبيض ناصع'
};

export function readTheme(): Theme {
  if (typeof window === 'undefined') return 'dark';
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'dark' || t === 'warm' || t === 'white') return t;
  } catch { /* ignore */ }
  return 'dark';
}

export function applyTheme(t: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem(THEME_KEY, t); } catch { /* ignore */ }
  /* v65: <meta name="theme-color"> يتحدّث مع كل تغيير مظهر */
  let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', THEME_COLOR[t]);
}

/** التبديل: داكن → كريمي → أبيض ناصع → داكن */
export function nextTheme(t: Theme): Theme {
  return t === 'dark' ? 'warm' : t === 'warm' ? 'white' : 'dark';
}
