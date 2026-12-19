'use client';

/** شعارات الأعضاء الرسمية كـ SVG خفيف، بلون هوية كل عضو */
export function MemberLogo({ k, size = 18 }: { k: string; size?: number }) {
  const p = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  if (k === 'gemini') return (
    <svg {...p}><path d="M12 2.6c.7 4.4 3.4 7.1 7.8 7.8-4.4.7-7.1 3.4-7.8 7.8-.7-4.4-3.4-7.1-7.8-7.8 4.4-.7 7.1-3.4 7.8-7.8z" fill="currentColor" stroke="none" /></svg>
  );
  if (k === 'claude') return (
    <svg {...p}><path d="M12 3v6M12 15v6M3 12h6M15 12h6M5.6 5.6l4.2 4.2M14.2 14.2l4.2 4.2M18.4 5.6l-4.2 4.2M9.8 14.2l-4.2 4.2" /></svg>
  );
  if (k === 'chatgpt') return (
    <svg {...p}><path d="M12 3.2l7.2 4.2v8.6L12 20.2 4.8 16V7.4z" /><path d="M12 8.2l3.4 2v3.6L12 15.8l-3.4-2v-3.6z" /><path d="M12 3.2v5M19.2 7.4l-3.8 2.8M19.2 16l-3.8-2.2M12 20.2v-4.4M4.8 16l3.8-2.2M4.8 7.4l3.8 2.8" /></svg>
  );
  if (k === 'deepseek') return (
    <svg {...p}><path d="M3.4 12.6c2.6-.6 4-2.2 4.6-4.2 2.6.2 4.6 1.4 6 3.4 1.4 2 3 2.8 5.2 2.6-.6 3-3 5-6.2 5-3.6 0-6.6-2-8.2-5.2" /><path d="M3.4 12.6c-.4 1.4 0 2.8 1 3.8" /><circle cx="16.4" cy="10.6" r=".9" fill="currentColor" stroke="none" /></svg>
  );
  // instinct: شرارة ذهبية
  return (
    <svg {...p}><path d="M13.4 2.5L5.8 13.4h5.1L9.9 21.5l7.9-11.1h-5.2z" fill="currentColor" stroke="none" /></svg>
  );
}
