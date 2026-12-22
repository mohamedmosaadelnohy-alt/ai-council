'use client';
/* شاشة كلمة مرور جديدة: بتظهر لما نرجع من رابط الاستعادة (?type=recovery) */
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { MIN_PW_LABEL, pwError, setNewPassword, cameFromRecovery, clearRecoveryMark } from '@/lib/auth';

export function RecoveryGate() {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const sb = supabase;
    if (!sb) return;
    const { data } = sb.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setOpen(true);
    });
    // بعد ما Supabase يبادل الكود، بنفتح الشاشة لو إحنا راجعين من رابط استعادة
    let tries = 0;
    const iv = setInterval(async () => {
      tries += 1;
      if (cameFromRecovery()) {
        const { data: s } = await sb.auth.getSession();
        if (s.session) { setOpen(true); clearInterval(iv); }
      } else clearInterval(iv);
      if (tries > 20) clearInterval(iv);
    }, 500);
    return () => { data.subscription.unsubscribe(); clearInterval(iv); };
  }, []);

  async function save() {
    setErr(null);
    const bad = pwError(pw, pw2);
    if (bad) { setErr(bad); return; }
    setBusy(true);
    const e = await setNewPassword(pw);
    setBusy(false);
    if (e) { setErr(e); return; }
    setDone(true);
    clearRecoveryMark();
    setTimeout(() => setOpen(false), 1600);
  }

  if (!open) return null;

  return (
    <div className="rec-layer" role="dialog" aria-modal="true" aria-label="كلمة مرور جديدة">
      <div className="rec-card">
        <b className="rec-t">كلمة مرور جديدة</b>
        {done ? (
          <div className="okmsg">تم. كلمة المرور اتغيّرت — تقدر تدخل بيها من دلوقتي.</div>
        ) : (
          <>
            <p className="hint" style={{ marginTop: 2 }}>اختر كلمة مرور {MIN_PW_LABEL} حروف على الأقل.</p>
            <label className="field">
              <span className="lbl">كلمة المرور</span>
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
            {err && <div className="err">{err}</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button className="btn primary" onClick={() => void save()} disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
              <button className="btn ghost" onClick={() => { clearRecoveryMark(); setOpen(false); }}>لاحقًا</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
