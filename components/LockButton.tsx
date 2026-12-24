'use client';
import { useEffect, useRef, useState } from 'react';
import { useLock } from '@/lib/lock';
import { Sheet } from '@/components/Sheet';

export type LockButtonProps = {
  sessionId?: string;
  priv?: { incognito: boolean; neutral: boolean };
  inVault?: boolean;
  onToggleIncognito?: () => void;
  onToggleNeutral?: () => void;
  onMoveToVault?: () => void;
  onRestoreFromVault?: () => void;
  /** يُعرض كصف كامل جوه قائمة الإعدادات بدل زر دائري في الهيدر */
  asRow?: boolean;
};

function LockGlyph({ size = 16, open = false }: { size?: number; open?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.6" />
      {open
        ? <path d="M8 10.5V7.6a4 4 0 0 1 7.6-1.7" />
        : <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" />}
      <circle cx="12" cy="15.3" r="1.2" />
    </svg>
  );
}

/** أيقونة القفل في الهيدر + القائمة المنبثقة للخصوصية */
export function LockButton({ sessionId, priv, inVault, onToggleIncognito, onToggleNeutral, onMoveToVault, onRestoreFromVault, asRow }: LockButtonProps) {
  const lock = useLock();
  const [open, setOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [withBio, setWithBio] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingDisable, setPendingDisable] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  /* v65-10: بعد نجاح الفتح بالـPIN/البصمة نكمّل تعطيل القفل */
  useEffect(() => {
    if (!pendingDisable || !lock.unlocked) return;
    setPendingDisable(false);
    void lock.disableLock();
  }, [pendingDisable, lock.unlocked, lock]);
  const long = useRef<number>(0);
  const fired = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const anyMode = !!(priv?.incognito || priv?.neutral || inVault);

  function pressStart() {
    fired.current = false;
    long.current = window.setTimeout(() => {
      fired.current = true;
      setOpen(false);
      lock.shieldNow();   // ضغطة مطوّلة = إخفاء فوري
    }, 550);
  }
  function pressEnd() {
    if (long.current) window.clearTimeout(long.current);
  }

  async function saveSetup() {
    if (!/^\d{4}$/.test(pin)) { setMsg('الـPIN أربعة أرقام بالضبط.'); return; }
    if (pin !== pin2) { setMsg('الرقمان غير متطابقين.'); return; }
    setBusy(true); setMsg(null);
    const r = await lock.setup(pin, withBio);
    setBusy(false);
    if (!r.ok) { setMsg(r.error ?? 'تعذّر الإعداد'); return; }
    setPin(''); setPin2('');
    if (r.error) { setMsg('تم ضبط الـPIN، لكن البصمة لم تُسجّل: ' + r.error); return; }
    setSetupOpen(false);
  }

  return (
    <div className="lockwrap" ref={wrap}>
      {asRow ? (
        <button
          type="button"
          className="sdrawer-row"
          aria-label="القفل والإخفاء"
          aria-expanded={open}
          onPointerDown={pressStart}
          onPointerUp={pressEnd}
          onPointerLeave={pressEnd}
          onClick={() => { if (!fired.current) setOpen((v) => !v); }}
        >
          <span className="sdrawer-ic" aria-hidden><LockGlyph size={17} /></span>
          <span className="sdrawer-tx">
            <b>القفل والإخفاء</b>
            <span>{lock.hasPin ? (lock.hasBio ? 'بصمة + PIN · إخفاء فوري' : 'PIN · إخفاء فوري') : 'إعداد PIN وبصمة · إخفاء فوري'}</span>
          </span>
          <span className="sdrawer-caret" aria-hidden>‹</span>
        </button>
      ) : (
        <button
          type="button"
          className={`lockbtn${anyMode ? ' on' : ''}`}
          aria-label="الخصوصية والقفل"
          aria-expanded={open}
          onPointerDown={pressStart}
          onPointerUp={pressEnd}
          onPointerLeave={pressEnd}
          onClick={() => { if (!fired.current) setOpen((v) => !v); }}
        >
          <LockGlyph size={15} />
          {anyMode && <span className="lockdot" aria-hidden />}
        </button>
      )}

      {open && (
        <div className={`lockpop${sessionId ? ' under-status' : ''}`} role="menu" aria-label="الخصوصية والقفل">
          <div className="lockpop-h">
            <b>القفل والإخفاء</b>
            <span className="chip">{lock.hasPin ? (lock.hasBio ? 'بصمة + PIN' : 'PIN') : 'غير مضبوط'}</span>
          </div>

          <button className="lockrow primary" role="menuitem" onClick={() => { setOpen(false); lock.shieldNow(); }}>
            <span className="lr-i" aria-hidden>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 3l18 18" /><path d="M10.6 5.2A9.4 9.4 0 0 1 12 5c5 0 8.5 4.4 9.5 7-.4 1-1.2 2.3-2.3 3.5" />
                <path d="M6.2 7.4C4.3 8.9 3 10.9 2.5 12c1 2.6 4.5 7 9.5 7 1.6 0 3-.4 4.2-1.1" />
                <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
              </svg>
            </span>
            <span className="lr-t"><b>إخفاء الشاشة الآن</b><span>غطّاء فوري لحد ما تفكّها بالبصمة</span></span>
          </button>

          {sessionId && (
            <>
              <button className="lockrow" role="menuitemcheckbox" aria-checked={!!priv?.incognito} onClick={onToggleIncognito}>
                <span className="lr-t"><b>تخفّي محلي</b><span>الجلسة تتحفظ على جهازك فقط، والجسر ما يأرشفش ردودها</span></span>
                <span className={`sw2${priv?.incognito ? ' on' : ''}`} aria-hidden />
              </button>

              {inVault ? (
                <button className="lockrow" role="menuitem" onClick={onRestoreFromVault}>
                  <span className="lr-t"><b>إخراج من الخزنة</b><span>ترجع تظهر في القائمة الرئيسية</span></span>
                </button>
              ) : (
                <button className="lockrow" role="menuitem" onClick={onMoveToVault}>
                  <span className="lr-t"><b>نقل إلى الخزنة الخاصة</b><span>تختفي من القائمة، ولا تُفتح إلا بعد فك القفل</span></span>
                </button>
              )}

              <button className="lockrow" role="menuitemcheckbox" aria-checked={!!priv?.neutral} onClick={onToggleNeutral}>
                <span className="lr-t"><b>جلسة محايدة</b><span>الأعضاء يردّون بدون بطاقتك الشخصية أو مشاريعك السابقة</span></span>
                <span className={`sw2${priv?.neutral ? ' on' : ''}`} aria-hidden />
              </button>
            </>
          )}

          <div className="locksep" />

          {lock.hasPin ? (
            <div className="lockfoot">
              <span className="lr-t"><b>القفل مفعّل</b><span>يقفل تلقائيًا لما تخرج من التطبيق</span></span>
              <button className="btn small ghost" onClick={() => { setOpen(false); lock.lockNow(); }}>قفل الآن</button>
            </div>
          ) : (
            <button className="lockrow" role="menuitem" onClick={() => { setOpen(false); setMsg(null); setSetupOpen(true); }}>
              <span className="lr-t"><b>إعداد القفل</b><span>PIN من ٤ أرقام + بصمة الصباع أو الوجه</span></span>
            </button>
          )}
          {lock.hasPin && (
            <button className="linkbtn sm" onClick={() => { setOpen(false); setMsg(null); setSetupOpen(true); }}>
              {lock.hasBio ? 'تغيير الـPIN أو إعادة تسجيل البصمة' : 'تسجيل بصمة أو تغيير الـPIN'}
            </button>
          )}
          {lock.hasPin && (
            <button className="lockrow danger" role="menuitem" onClick={async () => {
              if (!window.confirm('إلغاء وتعطيل القفل؟ هيطلب منك الـPIN أو البصمة الأول للتأكيد.')) return;
              setOpen(false);
              /* v65-10: ممنوع تعطيل القفل من غير تحقق — نطلب الفتح الأول وبعدها نعطّل */
              if (!lock.unlocked) { setPendingDisable(true); lock.requireVault(); return; }
              await lock.disableLock();
            }}>
              <span className="lr-t"><b>إلغاء وتعطيل القفل</b><span>هيطلب PIN أو بصمة. تعطيل قفل التطبيق ما بيُخرجش الشات الخاص ولا بيكشفه للنماذج — الخاص بيفضل معزول زي ما هو.</span></span>
            </button>
          )}
        </div>
      )}

      {setupOpen && (
        <Sheet title={lock.hasPin ? 'إعدادات القفل' : 'إعداد القفل'} onClose={() => setSetupOpen(false)}>
          <p className="hint">
            الـPIN يشفّر خزنة الجهاز (AES‑GCM بمفتاح مشتق من الـPIN). البصمة تفتحها بدون كتابة الرقم.
            لو نسيت الـPIN، المحتوى المحلي لا يمكن فكّه.
          </p>
          <label className="field">
            <span className="lbl">PIN من ٤ أرقام <span className="req">*</span></span>
            <input className="input pinfield" inputMode="numeric" maxLength={4} value={pin}
                   onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="••••" />
          </label>
          <label className="field">
            <span className="lbl">تأكيد الـPIN <span className="req">*</span></span>
            <input className="input pinfield" inputMode="numeric" maxLength={4} value={pin2}
                   onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="••••" />
          </label>
          <label className="lockrow flat">
            <span className="lr-t"><b>تفعيل بصمة الجهاز</b><span>WebAuthn على الجهاز نفسه (platform + تحقق إلزامي)</span></span>
            <input type="checkbox" checked={withBio} onChange={(e) => setWithBio(e.target.checked)} />
          </label>
          {msg && <p className="lockerr">{msg}</p>}
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn primary" onClick={() => void saveSetup()} disabled={busy}>{busy ? 'جارٍ…' : 'حفظ'}</button>
            <button className="btn ghost" onClick={() => setSetupOpen(false)}>إلغاء</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
