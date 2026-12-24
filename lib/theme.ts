'use client';
/* v65: المظاهر التلاتة + meta theme-color ديناميكي (شريط حالة أندرويد يبان صح) */

export type Theme = 'dark' | 'warm' | 'white';

export const THEME_KEY = 'ai-council-theme';

/** لون شريط الحالة لكل مظهر — داكن = أبيض الأيقونات، فاتح = أسود */
export const THEME_COLOR: Record<Theme, string> = {
  dark: '#0b0f17',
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
  /* v65: <meta name="theme-color"> يتحدّث مع كل تغيير مظهر (وسم واحد بس، بدون media) */
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  let meta = metas[0] as HTMLMetaElement | null;
  for (let i = 1; i < metas.length; i++) metas[i].parentNode?.removeChild(metas[i]);
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head.appendChild(meta);
  }
  meta.removeAttribute('media');
  meta.setAttribute('content', THEME_COLOR[t]);
  /* v65-3/v65-7: color-scheme يتغيّر فورًا مع الثيم (شريط الحالة/الفورمز) */
  const dark = t === 'dark';
  let cs = document.querySelector('meta[name="color-scheme"]') as HTMLMetaElement | null;
  if (!cs) {
    cs = document.createElement('meta');
    cs.setAttribute('name', 'color-scheme');
    document.head.appendChild(cs);
  }
  cs.setAttribute('content', dark ? 'dark' : 'light');
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

/** التبديل: داكن → كريمي → أبيض ناصع → داكن */
export function nextTheme(t: Theme): Theme {
  return t === 'dark' ? 'warm' : t === 'warm' ? 'white' : 'dark';
}
