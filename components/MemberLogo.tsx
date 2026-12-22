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
  // Instinct: الشعار الرسمي (دايرة بيضا بحواف ناعمة)
  return <img className="mlogo" src="/logos/instinct.png" style={st} alt="" aria-hidden />;
}

/** علامة صغيرة للطيور: الذهبي بدل القرص الأبيض، بدون أي دايرة أو مربع خلفها */
export function BirdMark({ k, size = 12 }: { k: string; size?: number }) {
  if (k === 'instinct') {
    return (
      <svg className="bird-mark" viewBox="0 0 24 24" width={size} height={size} fill="none"
           stroke="#F0CE84" strokeWidth={2.3} strokeLinecap="round" aria-hidden>
        <circle cx="12" cy="5" r="2.5" />
        <path d="M12 7.8V15M12 10.4 7.4 13.2M12 10.4 16.6 13.2M12 15l-3.3 5.7M12 15l3.3 5.7" />
      </svg>
    );
  }
  return <MemberLogo k={k} size={size} />;
}
