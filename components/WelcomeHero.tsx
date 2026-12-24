'use client';
/* v65: شاشة الترحيب — شعارات الأعضاء الخمسة بتوهّج + جملة ترحيب متغيرة بلا تكرار
   v65-4: ترتيب جديد (Instinct في النص) + سيناريو حركة ٤ مراحل في حاوية ثابتة الارتفاع
   عشان الجملة الترحيبية ما تتحركش بكسل واحد. transform/opacity فقط (GPU). */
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

/* هندسة الحركة: الصف pitch 58px، الدائرة نصف قطرها 46px */
const PITCH = 58;
const RADIUS = 46;
/* الإحداثيات فيزيائية (مش منطقية)، فالعنصر الأول بيقع شمال: نقلب الإشارة عشان
   Gemini يبقى أقصى اليمين وDeepSeek أقصى الشمال زي ما محمد طلب */
const ROW_X = ROW.map((_, i) => (2 - i) * PITCH);
const CIRCLE = ROW.map((_, i) => {
  const a = (-90 + i * 72) * (Math.PI / 180);
  return { x: Math.round(Math.cos(a) * RADIUS), y: Math.round(Math.sin(a) * RADIUS) };
});
/* شرارات الانفجار: ٨ نقط بزوايا متساوية ومسافات متفاوتة */
const SPARKS = Array.from({ length: 10 }, (_, i) => {
  const a = (i * 36 + 14) * (Math.PI / 180);
  const d = 52 + (i % 4) * 12;
  return { tx: Math.round(Math.cos(a) * d), ty: Math.round(Math.sin(a) * d), i };
});

/** جملة جديدة مختلفة عن آخر جملة اتقالت — والاختيار عشوائي بين الباقي */
function pickGreeting(): string {
  let last = -1;
  try { last = Number(localStorage.getItem(LAST_KEY)); } catch { last = -1; }
  const pool = GREETINGS.map((_, i) => i).filter((i) => i !== last);
  const idx = pool[Math.floor(Math.random() * pool.length)] ?? 0;
  try { localStorage.setItem(LAST_KEY, String(idx)); } catch { /* ignore */ }
  return GREETINGS[idx];
}

export function WelcomeHero() {
  const [line, setLine] = useState<string>('');
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => { setLine(pickGreeting()); }, []);

  /* v65-4 (للمعاينة/اللقطات فقط): ?wh4stop=4.4 يجمّد الدورة عند ثانية محددة */
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let stop = '';
    try { stop = new URLSearchParams(window.location.search).get('wh4stop') || ''; } catch { stop = ''; }
    const sec = Number(stop);
    if (!stop || !Number.isFinite(sec) || sec < 0) return;
    el.setAttribute('data-wh4stop', '1');
    el.style.setProperty('--wh4-stop', `-${sec}s`);
  }, []);

  return (
    <section className="wh" aria-label="ترحيب المجلس">
      <div className="wh4-stage" ref={stageRef} aria-hidden>
        {ROW.map((m, i) => (
          <span
            key={m.key}
            className="wh4-orb"
            style={{
              ['--x0' as string]: `${ROW_X[i]}px`,
              ['--cx' as string]: `${CIRCLE[i].x}px`,
              ['--cy' as string]: `${CIRCLE[i].y}px`,
              ['--i' as string]: String(i),
              ['--mc' as string]: m.color
            }}
          >
            <span className="wh4-bob">
              <span className="wh4-logo"><MemberLogo k={m.key} size={34} /></span>
            </span>
          </span>
        ))}

        {/* النواة الموحّدة لحظة الاندماج */}
        <span className="wh4-core"><MemberLogo k="instinct" size={40} /></span>

        {/* الانفجار النيوني الزجاجي: وميض + حلقتين + شرارات */}
        <span className="wh4-flash" />
        <span className="wh4-ring" />
        <span className="wh4-ring r2" />
        {SPARKS.map((s) => (
          <span
            key={s.i}
            className={`wh4-spark s${s.i % 5}`}
            style={{ ['--tx' as string]: `${s.tx}px`, ['--ty' as string]: `${s.ty}px`, ['--i' as string]: String(s.i) }}
          />
        ))}
      </div>
      <p className="wh-line">{line || GREETINGS[0]}</p>
    </section>
  );
}
