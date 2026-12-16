'use client';
import { useState } from 'react';
import { supabase, ALLOWED_EMAIL, hasConfig } from '@/lib/supabase';

export function Login() {
  const [email, setEmail] = useState(ALLOWED_EMAIL);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setError(null);
    if (!hasConfig || !supabase) { setError('إعدادات المشروع غير مكتملة: لم تُضبط متغيرات Supabase.'); return; }
    const clean = email.trim().toLowerCase();
    if (clean !== ALLOWED_EMAIL) { setError('هذا البريد غير مصرّح له بالدخول إلى هذا المجلس.'); return; }
    setState('sending');
    const { error: err } = await supabase.auth.signInWithOtp({
      email: clean,
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin + '/' }
    });
    if (err) { setState('idle'); setError(err.message.includes('Signups not allowed') ? 'هذا البريد غير مسجّل، والتسجيل مقفول. أنشئ المستخدم من لوحة Supabase أولًا.' : err.message); return; }
    setState('sent');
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
            <button className="btn wide ghost" style={{ marginTop: 8 }} onClick={() => setState('idle')}>تغيير البريد</button>
          </>
        ) : (
          <>
            <label className="field">
              <span className="lbl">البريد المعتمد</span>
              <input className="input" type="email" inputMode="email" dir="ltr" value={email}
                     onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </label>
            {error && <div className="err">{error}</div>}
            <button className="btn primary wide" onClick={send} disabled={state === 'sending'}>
              {state === 'sending' ? 'جارٍ الإرسال…' : 'أرسل رابط الدخول'}
            </button>
            <p className="hint">بلا كلمة مرور. يُرسل رابط لمرة واحدة إلى بريدك، وتُحفظ جلستك على هذا الجهاز.</p>
          </>
        )}
      </div>
    </div>
  );
}
