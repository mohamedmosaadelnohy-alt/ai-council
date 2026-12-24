'use client';
/* v65: شاشة الترحيب — شعارات الأعضاء الخمسة بتوهّج وتموّج (CSS/GPU فقط) + جملة ترحيب متغيرة بلا تكرار */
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
      <div className="wh-logos" aria-hidden>
        {MEMBERS.map((m, i) => (
          <span key={m.key} className="wh-logo" style={{ ['--i' as string]: String(i), ['--mc' as string]: m.color }}>
            <MemberLogo k={m.key} size={34} />
          </span>
        ))}
      </div>
      <p className="wh-line">{line || GREETINGS[0]}</p>
    </section>
  );
}
