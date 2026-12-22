'use client';
import { useState } from 'react';
import { supabase, ALLOWED_EMAIL, hasConfig } from '@/lib/supabase';
import { MIN_PW_LABEL, pwError, sendResetLink, signInWithPassword } from '@/lib/auth';

export function Login() {
  const [email, setEmail] = useState(ALLOWED_EMAIL);
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'checking' | 'reset'>('idle');
  const [error, setError] = useState<string | null>(null);

  const clean = () => email.trim().toLowerCase();

  function guard(): string | null {
    if (!hasConfig || !supabase) return 'إعدادات المشروع غير مكتملة: لم تُضبط متغيرات Supabase.';
    if (clean() !== ALLOWED_EMAIL) return 'هذا البريد غير مصرّح له بالدخول إلى هذا المجلس.';
    return null;
  }

  async function withPassword() {
    setError(null);
    const g = guard(); if (g) { setError(g); return; }
    const bad = pwError(pw); if (bad) { setError(bad); return; }
    setState('checking');
    const err = await signInWithPassword(clean(), pw);
    if (err) { setState('idle'); setError(err); return; }
    // الجلسة بتحل محلها Supabase، والصفحة بتفتح لوحدها
  }

  async function withLink() {
    setError(null);
    const g = guard(); if (g) { setError(g); return; }
    setState('sending');
    const { error: err } = await supabase!.auth.signInWithOtp({
      email: clean(),
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin + '/' }
    });
    if (err) {
      setState('idle');
      setError(err.message.includes('Signups not allowed') ? 'هذا البريد غير مسجّل، والتسجيل مقفول. أنشئ المستخدم من لوحة Supabase أولًا.' : err.message);
      return;
    }
    setState('sent');
  }

  async function forgot() {
    setError(null);
    const g = guard(); if (g) { setError(g); return; }
    setState('sending');
    const err = await sendResetLink(clean());
    if (err) { setState('idle'); setError(err); return; }
    setState('reset');
  }

  return (
    <div className="login">
      <div className="login-card">
        <div className="crest">م</div>
        <h1>مجلس الذكاء الاصطناعي</h1>
        <p className="sub">غرفة خاصة. الدخول مسموح لبريد واحد فقط، والتسجيل الجديد مقفول.</p>

        {state === 'sent' ? (
          <>
            <div className="okmsg">أرسلنا رابط الدخول إلى {email}. افتح الرسالة واضغط الرابط، وسيعود بك إلى المجلس مباشرة.</div>
            <p className="hint">لم يصل؟ تحقق من مجلد الرسائل غير المرغوبة، أو أعد الإرسال بعد دقيقة.</p>
            <button className="btn wide ghost" style={{ marginTop: 8 }} onClick={() => setState('idle')}>رجوع</button>
          </>
        ) : state === 'reset' ? (
          <>
            <div className="okmsg">أرسلنا رابط استعادة إلى {email}. افتح الرابط، وهتلاقي شاشة تكتب فيها كلمة مرور جديدة.</div>
            <p className="hint">لو ما وصلش: الإيميلات على السيرفر الافتراضي محدودة (رسالتين في الساعة)، وساعتها ادخل برابط الدخول العادي وغيّر كلمة المرور من الإعدادات.</p>
            <button className="btn wide ghost" style={{ marginTop: 8 }} onClick={() => setState('idle')}>رجوع</button>
          </>
        ) : (
          <>
            <label className="field">
              <span className="lbl">البريد المعتمد</span>
              <input className="input" type="email" inputMode="email" dir="ltr" value={email}
                     onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </label>

            <label className="field">
              <span className="lbl">كلمة المرور</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="input" type={show ? 'text' : 'password'} dir="ltr" value={pw} autoComplete="current-password"
                       onChange={(e) => setPw(e.target.value)} placeholder={`${MIN_PW_LABEL} حروف على الأقل`}
                       onKeyDown={(e) => { if (e.key === 'Enter') void withPassword(); }} />
                <button className="btn small ghost" type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}>
                  {show ? 'إخفاء' : 'إظهار'}
                </button>
              </div>
            </label>

            {error && <div className="err">{error}</div>}

            <button className="btn primary wide" onClick={() => void withPassword()} disabled={state === 'checking' || state === 'sending'}>
              {state === 'checking' ? 'جارٍ الدخول…' : 'دخول'}
            </button>

            <div className="or-line"><span>أو</span></div>

            <button className="btn wide ghost" onClick={() => void withLink()} disabled={state === 'sending'}>
              {state === 'sending' ? 'جارٍ الإرسال…' : 'أرسل رابط الدخول للبريد'}
            </button>
            <p className="hint">بلا كلمة مرور. يُرسل رابط لمرة واحدة إلى بريدك، وتُحفظ جلستك على هذا الجهاز.</p>

            <button className="linkbtn" type="button" onClick={() => void forgot()} disabled={state === 'sending'}>نسيت كلمة المرور؟</button>
          </>
        )}
      </div>
    </div>
  );
}
