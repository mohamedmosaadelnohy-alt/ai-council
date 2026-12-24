'use client';
/* v65: نافذة قفل الشات الخاص — أول مرة: تعيين PIN (+ بصمة اختيارية)، وبعدها: بصمة أولًا وبديل PIN */
import { useEffect, useState } from 'react';
import * as pc from '@/lib/privatechat';

export function PrivateLock({ onUnlocked, onClose }: { onUnlocked: () => void; onClose: () => void }) {
  const [mode, setMode] = useState<'set' | 'enter'>('enter');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [bio, setBio] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMode(pc.hasPin() ? 'enter' : 'set');
    void pc.bioAvailable().then(setBio);
  }, []);

  useEffect(() => {
    if (mode !== 'enter' || !pc.bioEnabled() || !bio) return;
    void tryBio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, bio]);

  async function tryBio() {
    setErr(null);
    const ok = await pc.verifyBio();
    if (ok) { pc.markUnlocked(); onUnlocked(); return; }
    setNote('البصمة ما اشتغلتش — اكتب كلمة المرور.');
  }

  async function submit() {
    setErr(null);
    if (mode === 'set') {
      if (pin.length < 4) { setErr('كلمة المرور ٤ أرقام على الأقل'); return; }
      if (pin !== pin2) { setErr('الكلمتين مش متطابقتين'); return; }
      setBusy(true);
      try {
        await pc.setPin(pin);
        if (bio) {
          const r = await pc.enableBio();
          setNote(r.ok ? 'تم تفعيل البصمة.' : `البصمة: ${r.reason}`);
        }
        pc.markUnlocked();
        onUnlocked();
      } finally { setBusy(false); }
      return;
    }
    setBusy(true);
    try {
      if (await pc.checkPin(pin)) { pc.markUnlocked(); onUnlocked(); }
      else { setErr('كلمة المرور غلط'); setPin(''); }
    } finally { setBusy(false); }
  }

  return (
    <div className="plk-wrap" role="dialog" aria-modal="true" aria-label="قفل الشات الخاص">
      <div className="plk">
        <div className="plk-h">
          <b>الشات الخاص</b>
          <button className="plk-x" onClick={onClose} aria-label="إغلاق">✕</button>
        </div>
        <p className="plk-sub">خزنة خاصة محفوظة بقفل: كمّل كلامك فيها في أي وقت، والأعضاء يفتكروا تفاصيلها بس وإنت جواها، ومعزولة تماماً عن الجلسات العادية وذاكرتها.</p>

        {mode === 'set' ? (
          <>
            <label className="plk-l">كلمة المرور (PIN)</label>
            <input className="plk-in" type="password" inputMode="numeric" autoComplete="new-password" value={pin}
                   onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="٤ أرقام على الأقل" />
            <label className="plk-l">تأكيد كلمة المرور</label>
            <input className="plk-in" type="password" inputMode="numeric" autoComplete="new-password" value={pin2}
                   onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="أعد كتابتها" />
            <label className="plk-bio">
              <input type="checkbox" checked={bio} onChange={(e) => setBio(e.target.checked)} disabled={!bio} />
              <span>تفعيل البصمة (WebAuthn) {!bio && '— غير متاحة على المتصفح ده'}</span>
            </label>
            <button className="btn primary plk-go" disabled={busy} onClick={submit}>{busy ? 'جارٍ…' : 'تعيين وفتح'}</button>
          </>
        ) : (
          <>
            {bio && pc.bioEnabled() && (
              <button className="btn ghost plk-bio-btn" onClick={tryBio}>افتح بالبصمة</button>
            )}
            <label className="plk-l">كلمة المرور</label>
            <input className="plk-in" type="password" inputMode="numeric" autoComplete="current-password" value={pin}
                   onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="••••"
                   onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} />
            <button className="btn primary plk-go" disabled={busy} onClick={submit}>{busy ? 'جارٍ…' : 'فتح'}</button>
          </>
        )}

        {err && <p className="plk-err">{err}</p>}
        {note && <p className="plk-note">{note}</p>}
        <p className="plk-note">كلمة المرور بتتخزن كـhash محلي على الجهاز، مش نص صريح.</p>
      </div>
    </div>
  );
}
