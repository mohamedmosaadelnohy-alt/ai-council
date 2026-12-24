'use client';
/* v65: شاشة الترحيب — شعارات الأعضاء الخمسة (الأصول الحقيقية) + جملة ترحيب متغيرة بلا تكرار
   v65-6: الحركة بقت دالة requestAnimationFrame واحدة بالحسابات والتوقيتات المطلوبة (دورة 10.8s)،
   مفيش CSS keyframes للشعارات، وبتشتغل دايماً (بدون إيقاف بسبب prefers-reduced-motion).
   الشعارات بتتحرك على transform/opacity بس (GPU) — حاوية ثابتة 224px عشان الجملة ما تتحركش. */
import { useEffect, useRef, useState } from 'react';
import { MEMBERS } from '@/lib/types';
import { MemberLogo } from '@/components/MemberLogo';

const GREETINGS = [
  'الكلمة لك، محمد مسعد',
  'جاهز نبدأ يا محمد؟',
  'أهلاً بك في المجلس، محمد',
  'المجلس مستنيك يا محمد مسعد',
  'بمَ نبدأ اليوم يا محمد؟',
  'إيه الموضوع اللي في دماغك النهاردة يا محمد؟',
  'المجلس في خدمتك، محمد مسعد',
  'يلا بينا يا محمد، هنشتغل على إيه؟',
  'ما الملف الذي نناقشه الآن يا محمد؟',
  'نوّرت المجلس يا محمد مسعد',
  'فكرة جديدة أم قرار حاسم يا محمد؟',
  'عندنا فكرة جديدة ولا نقاش سريع يا محمد؟',
  'أهلاً بعودتك، محمد مسعد',
  'قولّي عاوز نخلّص إيه النهاردة يا محمد',
  'الطاولة جاهزة للنقاش يا محمد',
  'الخمسة جاهزين، ابدأ إنت يا محمد مسعد',
  'اطرح فكرتك ودَع الخمسة يبدؤون يا محمد',
  'تحب نفتح أنهي ملف دلوقتي يا محمد؟',
  'لنصنع قراراً أفضل اليوم، محمد مسعد',
  'أهلاً يا محمد، إيه أول خطوة؟'
];

const LAST_KEY = 'ai-council-greeting-last';

/** ترتيب الصف من اليمين للشمال: Gemini Pro — ChatGPT — Instinct (النص) — Claude — DeepSeek */
const ROW_KEYS = ['gemini', 'chatgpt', 'instinct', 'claude', 'deepseek'];
const ROW = ROW_KEYS.map((k) => MEMBERS.find((m) => m.key === k)!).filter(Boolean);

/* ---------- حسابات الحركة (CYCLE = 10.8s) ---------- */
const CYCLE = 10.8;
const BASE_X = [112, 56, 0, -56, -112];      // من اليمين للشمال: Gemini, ChatGPT, Instinct, Claude, DeepSeek
const WAVE_STARTS = [0.25, 1.65, 3.05];      // ٣ موجات «يكتب الآن»
const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);
const easeInCubic = (x: number) => x * x * x;
const easeInOutQuad = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/* v65-7: خماسي منتظم متماثل ١٠٠٪ حول المحور الرأسي x = 0 — مفيش أي زاوية ميلان.
   الترتيب بنفس فهرس BASE_X: [Gemini, ChatGPT, Instinct, Claude, DeepSeek]. */
const PENTAGON_ANGLES = [
  -Math.PI / 10,        // 0: Gemini   — أعلى اليمين  (-18°)
  (3 * Math.PI) / 10,   // 1: ChatGPT  — أسفل اليمين  (+54°)
  -Math.PI / 2,         // 2: Instinct — القمة في المنتصف (-90°)
  (7 * Math.PI) / 10,   // 3: Claude   — أسفل الشمال  (+126°)
  (-9 * Math.PI) / 10   // 4: DeepSeek — أعلى الشمال  (-162°)
];
const R_CIRCLE = 64;                          // نصف قطر الدائرة
const R_STRETCH = 78;                         // الشدّة لبرّه قبل الاندماج
const BREATH = 1.5;                           // تنفّس شعاعي ناعم جداً ±1.5px
/* الوميض: حلقة زجاجية رفيعة من 48px إلى 74px */
const RING_FROM = 48;
const RING_TO = 74;

/* v65-8: الدوران المداري — يحرّك إحداثيات (x,y) بس، والشعار نفسه ما بيلفش حول نفسه.
   4.6→6.8s: 1.15π ناعمة، 6.8→7.45s: استمرار هادي أثناء التوسّع، 7.45→7.95s: دوامة +0.75π. */
const ROT_MAIN = 1.15 * Math.PI;
const ROT_STRETCH = 0.06 * Math.PI;
const ROT_VORTEX = 0.75 * Math.PI;
function rotationAt(t: number): number {
  if (t < 4.6) return 0;
  if (t < 6.8) {
    const u = clamp01((t - 4.6) / 2.2);
    return ROT_MAIN * (u * u * (3 - 2 * u));      // smoothstep: ناعم في البداية والنهاية
  }
  if (t < 7.45) {
    const u = clamp01((t - 6.8) / 0.65);
    return ROT_MAIN + ROT_STRETCH * (1 - Math.pow(1 - u, 2));
  }
  if (t < 7.95) {
    const u = clamp01((t - 7.45) / 0.5);
    return ROT_MAIN + ROT_STRETCH + ROT_VORTEX * easeInCubic(u);
  }
  return 0;
}

/** نصف قطر المدار في أي لحظة — بيغذّي الشعارات والحلقة المدارية بنفس الرقم بالمللي */
function radiusAt(t: number): number {
  if (t < 4.6) return 0;
  if (t < 6.8) return R_CIRCLE + BREATH * Math.sin((t - 4.6) * 1.9);
  if (t < 7.45) {
    const p = easeInOutQuad((t - 6.8) / 0.65);
    return R_CIRCLE + (R_STRETCH - R_CIRCLE) * p + BREATH * Math.sin((t - 4.6) * 1.9) * (1 - p);
  }
  if (t < 7.95) return R_STRETCH * (1 - easeInCubic((t - 7.45) / 0.5));
  return 0;
}

/* ذرات ضوء رقيقة (مواضع ثابتة محسوبة) + شرارات الوميض المحكم */
const STARDUST = Array.from({ length: 14 }, (_, i) => {
  const a = i * 137.5 * (Math.PI / 180);
  const d = 26 + ((i * 17) % 82);
  return { x: Math.round(Math.cos(a) * d), y: Math.round(Math.sin(a) * d), s: i % 3, i };
});
const SPARKS = Array.from({ length: 10 }, (_, i) => {
  const a = i * 36;
  const d = 14 + (i % 3) * 4;
  return { x: Math.round(Math.cos(a * Math.PI / 180) * d), y: Math.round(Math.sin(a * Math.PI / 180) * d), a, i };
});

/* v65-9: غبار زجاجي كريستالي بعد الاندماج — ٢٢ ذرة، مقاس ١.٥–٣.٥px، بتخرج من ٣٤px لـ٨٤px */
const easeOutQuart = (x: number) => 1 - Math.pow(1 - x, 4);
const CRYSTALS = Array.from({ length: 22 }, (_, i) => {
  const a = (i * 137.508 + 11) * (Math.PI / 180);   // توزيع ذهبي منضبط
  return {
    x: Math.cos(a),
    y: Math.sin(a),
    t0: (i % 5) * 0.05,
    size: 1.5 + ((i * 7) % 5) * 0.5,                  // ١.٥ / ٢ / ٢.٥ / ٣ / ٣.٥
    shape: i % 3 === 0 ? 'd' : i % 3 === 1 ? 'p' : 'g',
    color: i % 7,
    i
  };
});
const DUST_FROM = 34;
const DUST_TO = 84;
const DUST_START = 7.95;
const DUST_END = 8.85;

/** جملة جديدة مختلفة عن آخر جملة اتقالت */
function pickGreeting(): string {
  let last = -1;
  try { last = Number(localStorage.getItem(LAST_KEY)); } catch { last = -1; }
  const pool = GREETINGS.map((_, i) => i).filter((i) => i !== last);
  const idx = pool[Math.floor(Math.random() * pool.length)] ?? 0;
  try { localStorage.setItem(LAST_KEY, String(idx)); } catch { /* ignore */ }
  return GREETINGS[idx];
}

/** إطار واحد من الدورة: بيرجّع موضع/حجم/شفافية كل شعار + متغيرات الطبقات المزخرفة */
export function frameAt(t: number) {
  const logos: { x: number; y: number; s: number; o: number; z: number }[] = [];
  for (let i = 0; i < 5; i++) {
    let x = BASE_X[i], y = 0, s = 1, o = 1, z = 1;
    if (t < 4.6) {
      /* المرحلة ١: «يكتب الآن» — ٣ موجات متتابعة يمين → شمال */
      for (const w of WAVE_STARTS) {
        const t0 = w + i * 0.14;
        if (t >= t0 && t <= t0 + 0.62) {
          const u = (t - t0) / 0.62;
          const hop = Math.sin(u * Math.PI);
          y = -18 * Math.pow(hop, 0.85);
          s = 1 + 0.10 * hop;
        }
      }
    } else if (t < 6.8) {
      /* المرحلة ٢: خروج لدائرة نصف قطرها 64px بتنفّس شعاعي ±1.5px + دوران مداري */
      const angle = PENTAGON_ANGLES[i] + rotationAt(t);
      const r = radiusAt(t);
      const cx = Math.cos(angle) * r;
      const cy = Math.sin(angle) * r;
      if (t < 5.55) {
        const p = easeOutCubic((t - 4.6) / 0.95);   // توقيت موحّد للخمسة
        x = BASE_X[i] + (cx - BASE_X[i]) * p;
        y = cy * p;
      } else { x = cx; y = cy; }
    } else if (t < 7.45) {
      /* المرحلة ٣أ: شدّة لبرّه 64 → 78px مع استمرار الدوران */
      const angle = PENTAGON_ANGLES[i] + rotationAt(t);
      const r = radiusAt(t);
      x = Math.cos(angle) * r;
      y = Math.sin(angle) * r;
    } else if (t < 7.95) {
      /* المرحلة ٣ب: دوامة تتسارع + انكماش لنصف القطر لحد (0,0) */
      const p = easeInCubic((t - 7.45) / 0.5);
      const angle = PENTAGON_ANGLES[i] + rotationAt(t);
      const r = radiusAt(t);
      x = Math.cos(angle) * r;
      y = Math.sin(angle) * r;
      if (i !== 2) { s = 1 - 0.55 * p; o = p > 0.92 ? 0 : 1; }
      else { s = 1 + 0.16 * p; z = 10; }
    } else if (t < 8.8) {
      /* المرحلة ٣ج: الشعار الموحّد في النص + وميض نيون محكم */
      if (i === 2) { x = 0; y = 0; s = 1.16 - 0.10 * ((t - 7.95) / 0.85); z = 10; }
      else { x = 0; y = 0; s = 0.45; o = 0; }
    } else if (t < 9.85) {
      /* المرحلة ٤أ: عودة هادئة للصف */
      const p = easeOutCubic((t - 8.8) / 1.05);
      x = BASE_X[i] * p;
      y = 0;
      const from = i === 2 ? 1.06 : 0.45;
      s = from + (1 - from) * p;
      o = clamp01(p * 1.6);
      z = 1;
    } else {
      /* المرحلة ٤ب: سكون في الصف */
      x = BASE_X[i]; y = 0; s = 1; o = 1; z = 1;
    }
    logos.push({ x, y, s, o, z });
  }

  /* v65-8: صفر ضباب — ذرات الضوء بس + حلقة مدارية رفيعة قطرها 2r بالمللي */
  let dust = 0;
  if (t >= 4.6 && t < 8.6) {
    if (t < 5.4) { const k = (t - 4.6) / 0.8; dust = 0.42 * k; }
    else if (t < 7.6) { dust = 0.42; }
    else { const k = (t - 7.6) / 1.0; dust = 0.42 * (1 - k); }
  }
  let orbit = 0, orbitO = 0;
  if (t >= 4.6 && t < 7.95) {
    orbit = 2 * radiusAt(t);
    if (t < 5.35) orbitO = (t - 4.6) / 0.75;
    else if (t < 7.45) orbitO = 1;
    else orbitO = 1 - easeInCubic((t - 7.45) / 0.5);
  }
  /* الوميض: حلقة زجاجية حادة تتمدد 48 → 74px وتتلاشى، متمركزة 0px على الشعار الموحّد */
  let flash = 0, flashScale = 1;
  if (t >= 7.95 && t < 8.8) {
    const k = (t - 7.95) / 0.85;
    flash = k < 0.18 ? k / 0.18 : Math.max(0, 1 - (k - 0.18) / 0.82);
    flashScale = 1 + (RING_TO / RING_FROM - 1) * easeOutCubic(k);
  }
  /* v65-9: الغبار الزجاجي بعد الاندماج — transform/opacity بس، بدون أي ضباب */
  const crystals = CRYSTALS.map((c) => {
    if (t < DUST_START || t >= DUST_END) return { x: 0, y: 0, s: 1, o: 0 };
    const p = clamp01((t - DUST_START) / (DUST_END - DUST_START));
    const u = clamp01((p - c.t0) / (1 - c.t0));
    const dist = DUST_FROM + (DUST_TO - DUST_FROM) * easeOutQuart(u);
    const twinkle = 0.7 + 0.3 * Math.sin((t * 6.2 + c.i * 1.7) * Math.PI);
    const fade = p < 0.1 ? p / 0.1 : p > 0.62 ? clamp01((1 - p) / 0.38) : 1;
    /* المقاس ثابت ١.٥–٣.٥px والوميض بيبقى في الشفافية بس (transform للحركة، opacity للوميض) */
    return { x: c.x * dist, y: c.y * dist, s: 1, o: u > 0 ? clamp01(fade * twinkle) : 0 };
  });
  return { logos, dust, flash, flashScale, orbit, orbitO, crystals, rot: rotationAt(t) };
}

export function WelcomeHero() {
  const [line, setLine] = useState<string>('');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const orbRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const crystalEls = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => { setLine(pickGreeting()); }, []);

  useEffect(() => {
    const stage = stageRef.current;
    const els = orbRefs.current.slice(0, 5);
    if (!stage || els.some((e) => !e)) return;
    let start = 0;
    let raf = 0;
    let alive = true;
    const paint = (t: number) => {
      const f = frameAt(t);
      for (let i = 0; i < 5; i++) {
        const el = els[i]!;
        const l = f.logos[i];
        el.style.transform = `translate3d(${l.x.toFixed(2)}px, ${l.y.toFixed(2)}px, 0) scale(${l.s.toFixed(3)})`;
        el.style.opacity = l.o.toFixed(3);
        el.style.zIndex = String(l.z);
      }
      stage.style.setProperty('--dust', f.dust.toFixed(3));
      stage.style.setProperty('--flash', f.flash.toFixed(3));
      stage.style.setProperty('--fs', f.flashScale.toFixed(3));
      stage.style.setProperty('--orb', f.orbit.toFixed(1) + 'px');
      stage.style.setProperty('--orbo', f.orbitO.toFixed(3));
      stage.dataset.rot = (f.rot * 180 / Math.PI).toFixed(2);
      const cel = crystalEls.current;
      for (let i = 0; i < cel.length; i++) {
        const el = cel[i];
        const c = f.crystals[i];
        if (!el || !c) continue;
        el.style.transform = `translate3d(${c.x.toFixed(2)}px, ${c.y.toFixed(2)}px, 0) scale(${c.s.toFixed(3)})`;
        el.style.opacity = c.o.toFixed(3);
      }
    };
    const frame = (ts: number) => {
      if (!alive) return;
      if (!start) start = ts;
      paint((((ts - start) / 1000) % CYCLE + CYCLE) % CYCLE);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, []);

  return (
    <section className="wh" aria-label="ترحيب المجلس">
      <div className="wh5-stage" ref={stageRef} aria-hidden>
        <span className="wh5-orbit" />
        {STARDUST.map((s) => (
          <span
            key={s.i}
            className={`wh5-dust d${s.s}`}
            style={{ ['--dx' as string]: `${s.x}px`, ['--dy' as string]: `${s.y}px`, ['--i' as string]: String(s.i) }}
          />
        ))}

        {CRYSTALS.map((c) => (
          <span
            key={'c' + c.i}
            ref={(el) => { crystalEls.current[c.i] = el; }}
            className={`wh5-cdust ${c.shape} c${c.color}`}
            style={{ width: `${c.size}px`, height: `${c.size}px`, ['--sz' as string]: `${c.size}px` }}
          />
        ))}

        {ROW.map((m, i) => (
          <span
            key={m.key}
            className="wh5-orb"
            data-k={m.key}
            ref={(el) => { orbRefs.current[i] = el; }}
            style={{ ['--mc' as string]: m.color }}
          >
            <span className="wh5-logo"><MemberLogo k={m.key} size={34} /></span>
          </span>
        ))}

        <span className="wh5-glow" />
        <span className="wh5-ring" />
        <span className="wh5-spec" />
        {SPARKS.map((s) => (
          <span
            key={s.i}
            className={`wh5-spark s${s.i % 5}`}
            style={{ ['--tx' as string]: `${s.x}px`, ['--ty' as string]: `${s.y}px`, ['--a' as string]: `${s.a}deg`, ['--i' as string]: String(s.i) }}
          />
        ))}
      </div>
      <p className="wh-line">{line || GREETINGS[0]}</p>
    </section>
  );
}
