'use client';
/* تعيين/تغيير كلمة المرور من الإعدادات — الدخول بالرابط يفضل شغال كخطة بديلة */
import { useState } from 'react';
import { MIN_PW_LABEL, pwError, setNewPassword } from '@/lib/auth';

export function PasswordBox() {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function save() {
    setErr(null); setOk(null);
    const bad = pwError(pw, pw2);
    if (bad) { setErr(bad); return; }
    setBusy(true);
    const e = await setNewPassword(pw);
    setBusy(false);
    if (e) { setErr(e); return; }
    setPw(''); setPw2(''); setOpen(false);
    setOk('اتغيّرت كلمة المرور. الدخول بالبريد وكلمة المرور شغال دلوقتي.');
  }

  return (
    <div className="pw-box">
      <div className="pw-h">
        <b>كلمة المرور</b>
        <span className="hint">الدخول برابط البريد فاضل شغال دايمًا كخطة بديلة.</span>
      </div>
      {ok && <div className="okmsg" style={{ marginTop: 8 }}>{ok}</div>}
      {err && <div className="err" style={{ marginTop: 8 }}>{err}</div>}
      {open ? (
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <label className="field">
            <span className="lbl">كلمة المرور الجديدة</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="input" type={show ? 'text' : 'password'} dir="ltr" value={pw} autoComplete="new-password"
                     onChange={(e) => setPw(e.target.value)} placeholder={`${MIN_PW_LABEL} حروف على الأقل`} />
              <button className="btn small ghost" type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'إخفاء' : 'إظهار'}>
                {show ? 'إخفاء' : 'إظهار'}
              </button>
            </div>
          </label>
          <label className="field">
            <span className="lbl">تأكيد كلمة المرور</span>
            <input className="input" type={show ? 'text' : 'password'} dir="ltr" value={pw2} autoComplete="new-password"
                   onChange={(e) => setPw2(e.target.value)} placeholder="اكتبها تاني"
                   onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} />
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn small primary" onClick={() => void save()} disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ كلمة المرور'}</button>
            <button className="btn small ghost" onClick={() => { setOpen(false); setPw(''); setPw2(''); setErr(null); }}>إلغاء</button>
          </div>
        </div>
      ) : (
        <button className="btn small ghost" style={{ marginTop: 8 }} onClick={() => { setOpen(true); setOk(null); }}>
          تعيين/تغيير كلمة مرور
        </button>
      )}
    </div>
  );
}
