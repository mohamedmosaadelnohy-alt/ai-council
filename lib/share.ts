'use client';
/* استقبال المشاركة من أندرويد (Web Share Target) ودمج النص بدون تكرار */

const URL_RE = /https?:\/\/[^\s]+/g;
const STASH = 'ai-council-pending-share';

const norm = (s?: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();

/** دمج title/text/url في نص واحد: بلا تكرار الرابط ولا تكرار العنوان */
export function mergeShare(title?: string | null, text?: string | null, url?: string | null): string {
  const rawText = norm(text);
  const links = rawText.match(URL_RE) ?? [];
  const body = norm(rawText.replace(URL_RE, ' '));
  const t = norm(title);
  const link = norm(url) || links[0] || '';

  const parts: string[] = [];
  const push = (v: string) => {
    const s = norm(v);
    if (!s) return;
    const already = parts.some((p) => p.includes(s) || s.includes(p));
    if (!already) parts.push(s);
  };

  // لو النص فاضي والعنوان هو نفس الرابط، نعرض الرابط بس
  if (t && t !== link) push(t);
  if (body && body !== t) push(body);
  if (link && !parts.join(' ').includes(link)) parts.push(link);
  return parts.join('\n').trim();
}

/** يقرأ المشاركة من الـquery، ويرجّع النص المدموج لو موجودة */
export function readShare(): string | null {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search);
  const title = q.get('title');
  const text = q.get('text');
  const url = q.get('url');
  if (!title && !text && !url) return null;
  const merged = mergeShare(title, text, url);
  return merged || null;
}

/** ينضّف بارامترات المشاركة من العنوان، ويسيب أي بارامتر تاني (زي demo=1) */
export function cleanShareParams(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  let touched = false;
  ['title', 'text', 'url'].forEach((k) => { if (url.searchParams.has(k)) { url.searchParams.delete(k); touched = true; } });
  if (!touched) return;
  const qs = url.searchParams.toString();
  window.history.replaceState({}, '', url.pathname + (qs ? '?' + qs : '') + url.hash);
}

export function stashShare(text: string): void {
  try { sessionStorage.setItem(STASH, text); } catch { /* ignore */ }
}
export function takeStashedShare(): string | null {
  try {
    const v = sessionStorage.getItem(STASH);
    if (v) sessionStorage.removeItem(STASH);
    return v;
  } catch { return null; }
}
