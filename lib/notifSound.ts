/* صوت تنبيه الردود داخل التطبيق — مختلف عن صوت زر الضغط، بيحترم مفتاح التشغيل،
   وبيصمت لو التبويب في الخلفية، وما بيتعارضش مع مسرح الصوت (speechSynthesis). */
const KEY = 'ai-council-notif-sound';

export function soundEnabled(): boolean {
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
}

export function setSoundEnabled(on: boolean) {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* ignore */ }
}

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    if (!ctx) ctx = new C();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}

/** نغمة قصيرة (ثلاث درجات صاعدة) — مش تكّة الزرار، ومدتها ~420ms */
export function playReplyChime() {
  if (!soundEnabled()) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  try { if (window.speechSynthesis?.speaking) return; } catch { /* ignore */ }
  const ac = audio();
  if (!ac) return;
  const now = ac.currentTime;
  const notes = [784, 988, 1319]; // G5 · B5 · E6
  notes.forEach((freq, i) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const t0 = now + i * 0.085;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(0.11, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.34);
    osc.connect(gain).connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.36);
  });
}
