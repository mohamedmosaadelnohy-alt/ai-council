'use client';
import { useEffect, useRef, useState } from 'react';
import { useLock } from '@/lib/lock';

/** غطاء زجاجي مصنفر فوق الواجهة: لمسة واحدة في أي مكان تفتح بالبصمة */
export function LockScreen() {
  const { active, shield, hasBio, hasPin, busy, error, unlockBio, unlockPin, dismiss } = useLock();
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!active) { setPin(''); setShowPin(false); return; }
    setPin('');
    setShowPin(!hasBio);
  }, [active, hasBio]);

  useEffect(() => { if (showPin && active) inputRef.current?.focus(); }, [showPin, active]);

  useEffect(() => {
    if (pin.length === 4) { void unlockPin(pin).then((ok) => { if (!ok) setPin(''); }); }
  }, [pin, unlockPin]);

  if (!active) return null;

  function tapGlass(e: React.MouseEvent) {
    // لمسة في أي مكان على الزجاج = بصمة (لو مسجّلة)
    const t = e.target as HTMLElement;
    if (t.closest('button,input,.lockcard')) return;
    if (hasBio) void unlockBio();
    else setShowPin(true);
  }

  return (
    <div className="lockscreen" role="dialog" aria-modal="true" aria-label="فتح الخزنة" onClick={tapGlass}>
      <div className="lockcard">
        <span className="lockglyph" aria-hidden>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4.5" y="10.5" width="15" height="10" rx="2.6" />
            <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" />
            <circle cx="12" cy="15.4" r="1.3" />
          </svg>
        </span>
        <h2>{shield ? 'الشاشة مخفية' : 'الخزنة الخاصة'}</h2>
        <p className="locksub">
          {shield ? 'لمسة واحدة في أي مكان تفتحها بالبصمة.' : 'محتوى الخزنة محمي. المس الشاشة لفتحها بالبصمة.'}
        </p>

        {hasBio ? (
          <button className="locktap" onClick={() => void unlockBio()} disabled={busy}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <path d="M12 4.5c-3.2 0-5.6 2.4-5.6 5.6v3.2c0 2 .5 3.6 1.2 5" />
              <path d="M12 4.5c3.2 0 5.6 2.4 5.6 5.6v2.2c0 2.6-.5 4.6-1.4 6.4" />
              <path d="M12 8.4c-1.2 0-2.2 1-2.2 2.3v3.4c0 1.6.3 3 .9 4.4" />
              <path d="M14.2 10.7c0-1.3-1-2.3-2.2-2.3" />
            </svg>
            {busy ? 'جارٍ التحقق…' : 'افتح بالبصمة'}
          </button>
        ) : null}

        {showPin ? (
          <div className="pinwrap">
            <label className="pinlbl" htmlFor="pininput" dir="rtl">
              {hasPin ? <><bdi>PIN</bdi> الاحتياطي (٤ أرقام)</> : 'لا يوجد قفل مضبوط'}
            </label>
            <input
              id="pininput" ref={inputRef} className="pininput" inputMode="numeric" autoComplete="off"
              maxLength={4} value={pin} disabled={!hasPin || busy}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
            />
            <div className="pindots" aria-hidden>{[0, 1, 2, 3].map((i) => <span key={i} className={pin.length > i ? 'on' : ''} />)}</div>
          </div>
        ) : (
          <button className="linkbtn" dir="rtl" onClick={() => setShowPin(true)}>استخدم <bdi>PIN</bdi> الاحتياطي</button>
        )}

        {error && <p className="lockerr">{error}</p>}
        {!hasPin && <p className="lockerr">لا يوجد قفل مضبوط. اضبطه من أيقونة القفل في الأعلى.</p>}

        {!shield && (
          <button className="btn small ghost lockback" onClick={dismiss}>رجوع بدون فتح</button>
        )}
      </div>
    </div>
  );
}
