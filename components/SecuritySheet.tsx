'use client';
/* v65-11: «القفل والأمان» — المكان الوحيد لكل ما يخص قفل التطبيق.
   نافذة معتمة وصلبة 100% (مفيش أي شفافية ولا backdrop شفاف) فوق درج الإعدادات،
   عشان ما يبانش وراها إيقاف/مظهر/تسجيل خروج زي ما حصل في v65-10. */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLock } from '@/lib/lock';

export const AUTOLOCK_KEY = 'ai-council-autolock';

export function SecuritySheet({ onClose }: { onClose: () => void }) {
  const lock = useLock();
  const [mounted, setMounted] = useState(false);
  const [auto, setAuto] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [withBio, setWithBio] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  /* تعطيل القفل: يطلب PIN/بصمة الأول — لو الخزنة مقفولة نفتحها وبعدها نكمّل */
  const [pendingDisable, setPendingDisable] = useState(false);

  useEffect(() => {
    setMounted(true);
    try { setAuto(localStorage.getItem(AUTOLOCK_KEY) === '1'); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!pendingDisable || !lock.unlocked) return;
    setPendingDisable(false);
    void lock.disableLock();
    setOkMsg('اتعطّل قفل التطبيق. الشات الخاص لسه معزول ومقفول زي ما هو.');
  }, [pendingDisable, lock.unlocked, lock]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  function toggleAuto() {
    const next = !auto;
    setAuto(next);
    try { localStorage.setItem(AUTOLOCK_KEY, next ? '1' : '0'); } catch { /* ignore */ }
    setOkMsg(next ? 'هيتقفل التطبيق تلقائيًا أول ما تخرج منه.' : 'أُلغي القفل التلقائي عند الخروج.');
  }

  async function savePin() {
    setMsg(null); setOkMsg(null);
    if (!/^\d{4}$/.test(pin)) { setMsg('رمز PIN أربعة أرقام بالضبط.'); return; }
    if (pin !== pin2) { setMsg('الرقمان غير متطابقين.'); return; }
    setBusy(true);
    const r = await lock.setup(pin, withBio);
    setBusy(false);
    setPin(''); setPin2('');
    if (!r.ok) { setMsg(r.error ?? 'تعذّر ضبط الرمز.'); return; }
    setChangeOpen(false);
    setOkMsg(r.error ? 'اتضبط رمز PIN، لكن البصمة ما تسجلتش: ' + r.error : 'اتضبط رمز PIN' + (withBio ? ' والبصمة' : '') + ' بنجاح.');
  }

  const body = (
    <div className="sec-layer" role="dialog" aria-modal="true" aria-label="القفل والأمان">
      <div className="sec-sheet">
        <div className="sec-head">
          <b>القفل والأمان</b>
          <span style={{ flex: 1 }} />
          <button className="sec-x" onClick={onClose} aria-label="إغلاق">✕</button>
        </div>

        <div className="sec-body">
          <div className="sec-card">
            <div className="sec-t"><b>إخفاء الشاشة الآن</b><span>غطاء فوري يخفي كل حاجة لحد ما تفكّه بالبصمة أو رمز PIN.</span></div>
            <button className="btn small" onClick={() => { onClose(); lock.shieldNow(); }}>إخفاء الآن</button>
          </div>

          <div className="sec-card">
            <div className="sec-t"><b>قفل التطبيق تلقائيًا عند الخروج</b><span>أول ما تسيب التطبيق، يتقفل لوحده.</span></div>
            <button className={`sec-sw${auto ? ' on' : ''}`} role="switch" aria-checked={auto} aria-label="قفل تلقائي عند الخروج" onClick={toggleAuto}>
              <span aria-hidden />
            </button>
          </div>

          <div className="sec-card">
            <div className="sec-t"><b>قفل الآن</b><span>يقفل التطبيق فورًا من غير ما تسيبه.</span></div>
            <button className="btn small" onClick={() => { onClose(); lock.lockNow(); }}>قفل الآن</button>
          </div>

          <hr className="sec-sep" />

          <div className="sec-card col">
            <div className="sec-t">
              <b>{lock.hasPin ? 'تغيير رمز PIN أو إعادة تسجيل البصمة' : 'ضبط رمز PIN والبصمة'}</b>
              <span>{lock.hasPin ? 'الرمز الحالي يفضل شغّال لحد ما تحفظ الجديد.' : 'الرمز بيشفّر خزنة جهازك، والبصمة تفتحها بدون كتابة الرمز.'}</span>
            </div>
            {!changeOpen ? (
              <button className="btn small primary" onClick={() => { setChangeOpen(true); setMsg(null); setOkMsg(null); }}>
                {lock.hasPin ? 'تغيير الرمز / البصمة' : 'ضبط الآن'}
              </button>
            ) : (
              <div className="sec-form">
                <label className="lbl" htmlFor="sec-pin">رمز PIN من ٤ أرقام</label>
                <input id="sec-pin" className="input" inputMode="numeric" autoComplete="off" maxLength={4}
                       value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="••••" />
                <label className="lbl" htmlFor="sec-pin2">تأكيد الرمز</label>
                <input id="sec-pin2" className="input" inputMode="numeric" autoComplete="off" maxLength={4}
                       value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="••••" />
                <label className="sec-check">
                  <input type="checkbox" checked={withBio} onChange={(e) => setWithBio(e.target.checked)} />
                  <span>تسجيل البصمة كمان (اختياري)</span>
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn small primary" onClick={() => void savePin()} disabled={busy}>{busy ? 'جارٍ…' : 'حفظ'}</button>
                  <button className="btn small ghost" onClick={() => { setChangeOpen(false); setPin(''); setPin2(''); setMsg(null); }}>إلغاء</button>
                </div>
              </div>
            )}
          </div>

          <div className="sec-card col">
            <div className="sec-t">
              <b>إلغاء وتعطيل قفل التطبيق</b>
              <span>يعطّل قفل التطبيق العام فقط — الشات الخاص يفضل معزول ومقفول زي ما هو.</span>
            </div>
            {!lock.hasPin ? (
              <p className="hint" style={{ margin: 0 }}>مفيش قفل مضبوط أصلًا.</p>
            ) : (
              <button className="btn small danger" disabled={busy} onClick={() => {
                setMsg(null); setOkMsg(null);
                if (!lock.unlocked) { setPendingDisable(true); lock.requireVault(); onClose(); return; }
                void lock.disableLock();
                setOkMsg('اتعطّل قفل التطبيق. الشات الخاص لسه معزول ومقفول زي ما هو.');
              }}>تعطيل القفل</button>
            )}
          </div>

          {msg && <p className="sec-msg err">{msg}</p>}
          {okMsg && <p className="sec-msg ok">{okMsg}</p>}
        </div>
      </div>
    </div>
  );

  return mounted ? createPortal(body, document.body) : null;
}
