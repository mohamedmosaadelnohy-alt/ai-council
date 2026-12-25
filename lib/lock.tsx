'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as vault from './vault';

type LockCtx = {
  ready: boolean;
  locked: boolean;          // مطلوب فتح الخزنة (بس)
  shield: boolean;          // «إخفاء الشاشة الآن»
  active: boolean;          // locked || shield
  hasPin: boolean;
  hasBio: boolean;
  unlocked: boolean;        // مفتاح الخزنة موجود في الذاكرة
  busy: boolean;
  error: string | null;
  tick: number;
  unlockPin: (pin: string) => Promise<boolean>;
  unlockBio: () => Promise<boolean>;
  lockNow: () => void;
  shieldNow: () => void;
  requireVault: () => void;       // يطلب فتح الخزنة قبل عرض محتواها
  dismiss: () => void;            // إغلاق الطلب بدون فتح
  disableLock: () => Promise<void>;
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
  }, []);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void (async () => {
      // لو القفل معطّل: المفتاح محفوظ مفتوحًا ونفتح الخزنة بدون سؤال
      await vault.loadOpenKey();
      // لو التاب لسه مفتوح وفيه مفتاح محفوظ للجلسة: نرجّعه بدون سؤال
      await vault.restoreSessionKey();
      const m = await vault.vaultMeta();
      setHasPin(m.hasPin);
      setHasBio(m.hasBio);
      setUnlocked(vault.isUnlocked());
      // مفيش قفل تلقائي عند الدخول: الجلسات العادية تفتح عادي
      setLocked(false);
      setReady(true);
    })();
  }, []);

  const lockNow = useCallback(() => {
    vault.lockVault();
    vault.clearSessionKey();
    setUnlocked(false);
    setShield(false);
    setLocked(false);
    setError(null);
    setTick((t) => t + 1);
  }, []);

  /* v65-11: قفل التطبيق تلقائيًا عند الخروج — خيار من «القفل والأمان» (ai-council-autolock=1) */
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== 'hidden') return;
      try {
        if (localStorage.getItem('ai-council-autolock') !== '1') return;
        if (!vault.isUnlocked()) return;
        lockNow();
      } catch { /* ignore */ }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [lockNow]);

  const shieldNow = useCallback(() => {
    vault.lockVault();
    vault.clearSessionKey();
    setUnlocked(false);
    setShield(true);
    setLocked(false);
    setError(null);
    setTick((t) => t + 1);
  }, []);

  const requireVault = useCallback(() => {
    if (vault.isUnlocked()) return;
    setShield(false);
    setError(null);
    setLocked(true);
  }, []);

  const dismiss = useCallback(() => { setLocked(false); setShield(false); setError(null); }, []);

  const finish = useCallback(() => {
    void vault.persistSessionKey();
    setLocked(false); setShield(false); setUnlocked(true);
    setTick((t) => t + 1);
  }, []);

  const unlockPin = useCallback(async (pin: string) => {
    setBusy(true); setError(null);
    try {
      const ok = await vault.unlockWithPin(pin);
      if (ok) finish(); else setError('الـPIN غير صحيح');
      return ok;
    } finally { setBusy(false); }
  }, [finish]);

  const unlockBio = useCallback(async () => {
    setBusy(true); setError(null);
    try {
      const r = await vault.unlockWithBio();
      if (r.ok) finish(); else setError(r.error ?? 'تعذّر التحقق');
      return r.ok;
    } finally { setBusy(false); }
  }, [finish]);

  const disableLock = useCallback(async () => {
    setBusy(true); setError(null);
    try {
      if (!vault.isUnlocked()) { setLocked(true); setBusy(false); return; }
      await vault.disableLock();
      setHasPin(false); setHasBio(false); setLocked(false); setShield(false);
      setTick((t) => t + 1);
    } finally { setBusy(false); }
  }, []);

  const setup = useCallback(async (pin: string, withBio: boolean) => {
    setBusy(true); setError(null);
    try {
      await vault.setupPin(pin);
      setHasPin(true); setUnlocked(true);
      void vault.persistSessionKey();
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
    unlockPin, unlockBio, lockNow, shieldNow, requireVault, dismiss, disableLock, setup, refresh
  }), [ready, locked, shield, hasPin, hasBio, unlocked, busy, error, tick, unlockPin, unlockBio, lockNow, shieldNow, requireVault, dismiss, disableLock, setup, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLock(): LockCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLock outside LockProvider');
  return v;
}
