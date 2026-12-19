'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as vault from './vault';

type LockCtx = {
  ready: boolean;
  locked: boolean;          // الشاشة مقفولة (قفل تلقائي أو يدوي)
  shield: boolean;          // إخفاء فوري للشاشة
  active: boolean;          // locked || shield
  hasPin: boolean;
  hasBio: boolean;
  unlocked: boolean;        // مفتاح الخزنة موجود في الذاكرة
  busy: boolean;
  error: string | null;
  tick: number;             // يتغيّر بعد كل فتح/قفل حتى تعيد الصفحات القراءة
  unlockPin: (pin: string) => Promise<boolean>;
  unlockBio: () => Promise<boolean>;
  lockNow: () => void;
  shieldNow: () => void;
  setup: (pin: string, withBio: boolean) => Promise<{ ok: boolean; error?: string }>;
  refresh: () => Promise<void>;
};

const Ctx = createContext<LockCtx | null>(null);

export function LockProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [locked, setLocked] = useState(false);
  const [shield, setShield] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const [hasBio, setHasBio] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const booted = useRef(false);

  const refresh = useCallback(async () => {
    const m = await vault.vaultMeta();
    setHasPin(m.hasPin);
    setHasBio(m.hasBio);
    setUnlocked(vault.isUnlocked());
    return;
  }, []);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void (async () => {
      const m = await vault.vaultMeta();
      setHasPin(m.hasPin);
      setHasBio(m.hasBio);
      // بعد أي تحديث للصفحة يضيع المفتاح من الذاكرة: القفل يُعاد تلقائيًا
      setLocked(m.hasPin);
      setUnlocked(false);
      setReady(true);
    })();
  }, []);

  const lockNow = useCallback(() => {
    vault.lockVault();
    setUnlocked(false);
    setShield(false);
    setLocked(true);
    setError(null);
    setTick((t) => t + 1);
  }, []);

  const shieldNow = useCallback(() => {
    vault.lockVault();
    setUnlocked(false);
    setShield(true);
    setLocked(true);
    setError(null);
    setTick((t) => t + 1);
  }, []);

  // قفل تلقائي عند الخروج من التطبيق أو قفل الشاشة
  useEffect(() => {
    if (!hasPin) return;
    const onVis = () => { if (document.visibilityState === 'hidden') lockNow(); };
    const onPageHide = () => lockNow();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [hasPin, lockNow]);

  const unlockPin = useCallback(async (pin: string) => {
    setBusy(true); setError(null);
    try {
      const ok = await vault.unlockWithPin(pin);
      if (ok) { setLocked(false); setShield(false); setUnlocked(true); setTick((t) => t + 1); }
      else setError('الـPIN غير صحيح');
      return ok;
    } finally { setBusy(false); }
  }, []);

  const unlockBio = useCallback(async () => {
    setBusy(true); setError(null);
    try {
      const r = await vault.unlockWithBio();
      if (r.ok) { setLocked(false); setShield(false); setUnlocked(true); setTick((t) => t + 1); }
      else setError(r.error ?? 'تعذّر التحقق');
      return r.ok;
    } finally { setBusy(false); }
  }, []);

  const setup = useCallback(async (pin: string, withBio: boolean) => {
    setBusy(true); setError(null);
    try {
      await vault.setupPin(pin);
      setHasPin(true); setUnlocked(true);
      let bioError: string | undefined;
      if (withBio) {
        const r = await vault.registerBio();
        setHasBio(r.ok);
        if (!r.ok) bioError = r.error;
      }
      setLocked(false); setShield(false); setTick((t) => t + 1);
      return { ok: true, error: bioError };
    } catch (e: any) {
      const msg = e?.message ?? 'تعذّر إعداد القفل';
      setError(msg);
      return { ok: false, error: msg };
    } finally { setBusy(false); }
  }, []);

  const value = useMemo<LockCtx>(() => ({
    ready, locked, shield, active: locked || shield, hasPin, hasBio, unlocked, busy, error, tick,
    unlockPin, unlockBio, lockNow, shieldNow, setup, refresh
  }), [ready, locked, shield, hasPin, hasBio, unlocked, busy, error, tick, unlockPin, unlockBio, lockNow, shieldNow, setup, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLock(): LockCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLock outside LockProvider');
  return v;
}
