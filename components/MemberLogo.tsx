'use client';

/** الشعارات الرسمية للأعضاء (SVG محلي في public/logos) */
export function MemberLogo({ k, size = 18 }: { k: string; size?: number }) {
  const st = { width: size, height: size, display: 'block' } as const;
  if (k === 'gemini') return <img className="mlogo" src="/logos/gemini-color.svg" style={st} alt="" aria-hidden />;
  if (k === 'claude') return <img className="mlogo" src="/logos/claude-color.svg" style={st} alt="" aria-hidden />;
  if (k === 'deepseek') return <img className="mlogo" src="/logos/deepseek-color.svg" style={st} alt="" aria-hidden />;
  if (k === 'chatgpt') {
    // شعار OpenAI أحادي اللون: نلوّنه بأخضر الهوية عبر mask
    return <span className="mlogo mask" aria-hidden style={{ ...st, ['--logo' as any]: 'url(/logos/openai.svg)', ['--logo-c' as any]: '#10B981' }} />;
  }
  // Instinct: شرارة ذهبية حادة
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden style={{ display: 'block' }}>
      <path d="M13.4 2.5 5.8 13.4h5.1L9.9 21.5l7.9-11.1h-5.2z" fill="currentColor" />
    </svg>
  );
}
