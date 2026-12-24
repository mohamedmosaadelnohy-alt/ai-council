'use client';
/* v65: شاشة الترحيب — شعارات الأعضاء الخمسة (الأصول الحقيقية) + جملة ترحيب متغيرة بلا تكرار
   v65-5: إعادة بناء الحركة بالمللي — دورة 10.8s في ٤ مراحل، حاوية ثابتة 224px:
   ١) نطّ هادئ زي «يكتب الآن» (0–4.6s) ٣ موجات stagger .14s
   ٢) دائرة خماسية واسعة نصف قطر 70px (4.6–6.8s) + أرورا وذرات ضوء + دوران هادي
   ٣) شدّة لبرّه 88px (6.8–7.45s) ثم اندماج (7.45–7.95s) ثم وميض نيون محكم 64px (7.95–8.8s)
   ٤) عودة هادئة للصف (8.8–9.9s) وسكون لحد 10.8s
   transform/opacity فقط — 60fps، واحترام prefers-reduced-motion. */
import { useEffect, useState } from 'react';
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

/* هندسة الحركة */
const PITCH = 56;          // المسافة بين مراكز الشعارات في الصف
const R_CIRCLE = 70;       // نصف قطر الدائرة الخماسية الواسعة
const R_STRETCH = 88;      // الشدّة لبرّه قبل الاندماج

/* الإحداثيات فيزيائية (مش منطقية): العنصر الأول شمال، فنقلب الإشارة عشان Gemini يمين */
const ROW_X = ROW.map((_, i) => (2 - i) * PITCH);
const CIRCLE = ROW.map((_, i) => {
  const a = (-90 + i * 72) * (Math.PI / 180);
  return { x: Math.round(Math.cos(a) * R_CIRCLE), y: Math.round(Math.sin(a) * R_CIRCLE) };
});
const STRETCH = ROW.map((_, i) => {
  const a = (-90 + i * 72) * (Math.PI / 180);
  return { x: Math.round(Math.cos(a) * R_STRETCH), y: Math.round(Math.sin(a) * R_STRETCH) };
});

/* ذرات ضوء رقيقة (stardust) — مواضع ثابتة محسوبة، مش عشوائية كل render */
const STARDUST = Array.from({ length: 14 }, (_, i) => {
  const a = (i * 137.5) * (Math.PI / 180);
  const d = 26 + ((i * 17) % 82);
  return { x: Math.round(Math.cos(a) * d), y: Math.round(Math.sin(a) * d), s: i % 3, i };
});
/* شرارات الوميض المحكم — خطوط رفيعة قصيرة جداً حوالين النواة */
const SPARKS = Array.from({ length: 10 }, (_, i) => {
  const a = i * 36 + 9;
  const d = 22 + (i % 3) * 7;
  return { x: Math.round(Math.cos(a * Math.PI / 180) * d), y: Math.round(Math.sin(a * Math.PI / 180) * d), a, i };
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
  useEffect(() => { setLine(pickGreeting()); }, []);

  return (
    <section className="wh" aria-label="ترحيب المجلس">
      <div className="wh5-stage" aria-hidden>
        {/* أرورا زجاجية ناعمة + ذرات ضوء — بتظهر في مرحلة الدائرة بس */}
        <span className="wh5-aurora" />
        <span className="wh5-aurora a2" />
        {STARDUST.map((s) => (
          <span
            key={s.i}
            className={`wh5-dust d${s.s}`}
            style={{ ['--dx' as string]: `${s.x}px`, ['--dy' as string]: `${s.y}px`, ['--i' as string]: String(s.i) }}
          />
        ))}

        <span className="wh5-group">
          {ROW.map((m, i) => (
            <span
              key={m.key}
              className="wh5-orb"
              style={{
                ['--x0' as string]: `${ROW_X[i]}px`,
                ['--cx' as string]: `${CIRCLE[i].x}px`,
                ['--cy' as string]: `${CIRCLE[i].y}px`,
                ['--sx' as string]: `${STRETCH[i].x}px`,
                ['--sy' as string]: `${STRETCH[i].y}px`,
                ['--i' as string]: String(i),
                ['--mc' as string]: m.color
              }}
            >
              <span className="wh5-bob">
                <span className="wh5-logo"><MemberLogo k={m.key} size={34} /></span>
              </span>
            </span>
          ))}
        </span>

        {/* النواة الموحّدة + الوميض المحكم */}
        <span className="wh5-core"><MemberLogo k="instinct" size={40} /></span>
        <span className="wh5-glow" />
        <span className="wh5-crystal" />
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
