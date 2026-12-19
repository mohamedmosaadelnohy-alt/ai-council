'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Login } from '@/components/Login';
import { NewSessionSheet } from '@/components/NewSessionSheet';
import { Confirm, Sheet } from '@/components/Sheet';
import { AccountMenu } from '@/components/AccountMenu';
import { supabase, hasConfig } from '@/lib/supabase';
import * as store from '@/lib/store';
import * as store2 from '@/lib/store2';
import { deriveTitle, isDerivedTitle } from '@/lib/title';
import { MEMBERS } from '@/lib/types';
import type { Folder, Preset, SessionRow } from '@/lib/types';
import { LockButton } from '@/components/LockButton';
import { useLock } from '@/lib/lock';
import * as vault from '@/lib/vault';

type Phase = 'loading' | 'login' | 'ready';
const fmt = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  } catch { return ''; }
};

export default function Page() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [demo, setDemo] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [confirm, setConfirm] = useState<{ text: string; run: () => Promise<void> } | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind?: 'ok' | 'err' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [vaultItems, setVaultItems] = useState<vault.VaultRecord[]>([]);
  const lock = useLock();

  const say = useCallback((msg: string, kind?: 'ok' | 'err') => {
    setToast({ msg, kind });
    window.setTimeout(() => setToast(null), 3800);
  }, []);

  const reload = useCallback(async () => {
    const [f, s, p] = await Promise.all([store.listFolders(), store.listSessions(), store.listPresets()]);
    setFolders(f); setSessions(s); setPresets(p);
  }, []);

  // بدء التشغيل: وضع المعاينة المحلي أو جلسة Supabase
  useEffect(() => {
    let alive = true;
    (async () => {
      if (store.isDemo()) {
        setDemo(true);
        try { await reload(); } catch { /* ignore */ }
        if (alive) setPhase('ready');
        return;
      }
      if (!hasConfig || !supabase) { setPhase('login'); return; }
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        setEmail(data.session.user.email ?? null);
        try { await reload(); } catch (e: any) { say(e?.message ?? 'تعذر تحميل البيانات', 'err'); }
        if (alive) setPhase('ready');
      } else if (alive) {
        setPhase('login');
      }
      const { data: sub } = supabase.auth.onAuthStateChange(async (_evt, session) => {
        if (session) {
          setEmail(session.user.email ?? null);
          try { await reload(); } catch { /* ignore */ }
          setPhase('ready');
        } else {
          setPhase('login'); setEmail(null);
        }
      });
      return () => sub.subscription.unsubscribe();
    })();
    return () => { alive = false; };
  }, [reload, say]);

  // الجلسات المخفية (خزنة خاصة / تخفّي محلي) لا تظهر في القائمة العادية إطلاقًا
  useEffect(() => { setHidden(vault.hiddenIds()); }, [lock.tick, sessions]);

  useEffect(() => {
    if (!lock.unlocked) { setVaultItems([]); return; }
    void vault.list().then(setVaultItems).catch(() => setVaultItems([]));
  }, [lock.unlocked, lock.tick]);

  const shown = useMemo(() => sessions.filter((s) => !hidden.includes(s.id)), [sessions, hidden]);

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    shown.forEach((s) => { if (s.folder_id) m[s.folder_id] = (m[s.folder_id] ?? 0) + 1; });
    return m;
  }, [shown]);

  const visible = useMemo(
    () => (activeFolder ? shown.filter((s) => s.folder_id === activeFolder) : shown),
    [shown, activeFolder]
  );

  async function signOut() {
    if (demo) { window.location.href = window.location.pathname; return; }
    await supabase?.auth.signOut();
    setPhase('login');
  }

  async function addFolder() {
    try {
      const f = await store.createFolder(folderName);
      setFolderName(''); setFolderOpen(false);
      await reload(); setActiveFolder(f.id); say('أُنشئ المجلد.', 'ok');
    } catch (e: any) { say(e?.message ?? 'تعذّر إنشاء المجلد', 'err'); }
  }

  async function addSession(input: store.NewSessionInput) {
    setBusy(true);
    try {
      const row = await store2.createAndStart(input);
      setNewOpen(false);
      const suffix = store.isDemo() ? '&demo=1' : '';
      window.location.href = `/session/?id=${row.id}${suffix}`;
    } catch (e: any) {
      setBusy(false);
      say(e?.message ?? 'تعذّر إنشاء الجلسة', 'err');
      throw e;
    }
  }

  if (phase === 'loading') {
    return (
      <div className="wrap" style={{ paddingTop: 80 }}>
        <div className="skel" style={{ maxWidth: 420, margin: '0 auto 14px' }} />
        <div className="skel" style={{ maxWidth: 640, margin: '0 auto' }} />
      </div>
    );
  }
  if (phase === 'login') return <Login />;

  return (
    <>
      <header className="topbar">
        <div className="wrap topbar-in">
          <div className="brand">
            <div className="crest">م</div>
            <b>مجلس الذكاء الاصطناعي</b>
            {demo && <span className="demo-badge">معاينة محلية</span>}
          </div>
          <LockButton />
          <AccountMenu email={email} onSignOut={signOut} demo={demo} />
        </div>
      </header>

      <main className="wrap" style={{ paddingBottom: 110 }}>
        <section className="hero">
          <h2>المجلدات والجلسات</h2>
          <p>كل جلسة تبدأ بطلب منك، لا تلقائيًا. اختر مجلدًا ثم ابدأ جلسة جديدة.</p>
          <div className="hero-row">
            <button className="btn primary" onClick={() => setNewOpen(true)}>＋ جلسة جديدة</button>
            <button className="btn ghost" onClick={() => setFolderOpen(true)}>مجلد جديد</button>
            <span className="chip">{shown.length} جلسة</span>
          </div>
        </section>

        <div className="folderbar" role="tablist" aria-label="المجلدات">
          <button className="folder" role="tab" aria-current={activeFolder === null} onClick={() => setActiveFolder(null)}>
            الكل <span className="count">{shown.length}</span>
          </button>
          {folders.map((f) => (
            <button key={f.id} className="folder" role="tab" aria-current={activeFolder === f.id} onClick={() => setActiveFolder(f.id)}>
              {f.name} <span className="count">{counts[f.id] ?? 0}</span>
              <span role="button" aria-label={`حذف ${f.name}`} style={{ opacity: 0.55, paddingInlineStart: 2 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirm({
                        text: `حذف مجلد «${f.name}»؟ الجلسات بداخله تبقى لكن بلا مجلد.`,
                        run: async () => { await store.deleteFolder(f.id); await reload(); if (activeFolder === f.id) setActiveFolder(null); say('حُذف المجلد.', 'ok'); }
                      });
                    }}>✕</span>
            </button>
          ))}
          <button className="folder add" role="tab" aria-current={false} onClick={() => setFolderOpen(true)}>＋ مجلد</button>
        </div>

        <section className="vaultcard">
          <div className="vault-h">
            <span className="vlock" aria-hidden>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <rect x="4.5" y="10.5" width="15" height="10" rx="2.6" />
                {lock.unlocked ? <path d="M8 10.5V7.6a4 4 0 0 1 7.6-1.7" /> : <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" />}
                <circle cx="12" cy="15.3" r="1.2" />
              </svg>
            </span>
            <b>الخزنة الخاصة</b>
            <span className="chip">{lock.unlocked ? `${vaultItems.length} محفوظ` : 'مقفولة'}</span>
            <span style={{ flex: 1 }} />
            {lock.hasPin ? (
              lock.unlocked
                ? <button className="btn small ghost" onClick={lock.lockNow}>قفل الآن</button>
                : <button className="btn small primary" onClick={() => void lock.unlockBio().then((ok) => { if (!ok) say('تعذّر التحقق، استخدم الـPIN.', 'err'); })}>
                    {lock.hasBio ? 'فتح بالبصمة' : 'فتح بالـPIN'}
                  </button>
            ) : (
              <span className="hint" style={{ margin: 0 }}>اضبط القفل من أيقونة القفل في الأعلى</span>
            )}
          </div>
          {lock.unlocked ? (
            vaultItems.length ? (
              <ul className="vlist">
                {vaultItems.map((r) => (
                  <li key={r.id} className="vrow">
                    <span className="chip gold">{r.kind === 'local' ? 'تخفّي محلي' : 'خزنة'}</span>
                    <span className="vt">{r.title}</span>
                    <span className="hint" style={{ margin: 0 }}>{fmt(r.updated_at)}</span>
                    <span style={{ flex: 1 }} />
                    <a className="btn small" href={`/session/?id=${r.id}&vault=1`}>فتح</a>
                    <button className="btn small ghost" onClick={async () => {
                      await vault.remove(r.id); vault.showId(r.id);
                      setVaultItems(await vault.list()); setHidden(vault.hiddenIds());
                      say('أُخرجت من الخزنة.', 'ok');
                    }}>إخراج</button>
                  </li>
                ))}
              </ul>
            ) : <p className="hint" style={{ marginTop: 6 }}>لا جلسات في الخزنة بعد. افتح أي جلسة وانقلها للخزنة من أيقونة القفل.</p>
          ) : (
            <p className="hint" style={{ marginTop: 6 }}>المحتوى مشفّر ومحفوظ على جهازك فقط. افتح القفل لعرض الجلسات الخاصة.</p>
          )}
        </section>

        {visible.length === 0 ? (
          <div className="empty">
            لا توجد جلسات هنا بعد.
            <div style={{ marginTop: 12 }}>
              <button className="btn" onClick={() => setNewOpen(true)}>ابدأ أول جلسة</button>
            </div>
          </div>
        ) : (
          <div className="grid">
            {visible.map((s) => (
              <article key={s.id} className="card">
                <h3>{isDerivedTitle(s.title, s.task_text) ? deriveTitle(s.task_text) : s.title}</h3>
                {!isDerivedTitle(s.title, s.task_text) && (
                  <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: 0, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                    {s.task_text}
                  </p>
                )}
                <div className="meta">
                  <span className="chip gold">{s.rounds} {s.rounds === 1 ? 'جولة' : 'جولات'}</span>
                  <span className="chip">{s.member_keys.length} أعضاء</span>
                  <span className="chip">{s.status === 'draft' ? 'مسودة' : s.status === 'done' ? 'مكتملة' : 'جارية'}</span>
                  <span className="chip">{fmt(s.created_at)}</span>
                </div>
                <div className="meta">
                  {s.member_keys.map((k) => {
                    const m = MEMBERS.find((x) => x.key === k);
                    return m ? <span key={k} className="chip" style={{ borderColor: m.color + '55', color: m.color }}>{m.name}</span> : null;
                  })}
                </div>
                <div className="card-actions">
                  <a className="btn primary small" href={`/session/?id=${s.id}`}>فتح الجلسة</a>
                  <span className="grow" />
                  <div className="kebab">
                    <button aria-label="خيارات الجلسة" aria-expanded={menuFor === s.id} onClick={() => setMenuFor(menuFor === s.id ? null : s.id)}>⋮</button>
                    {menuFor === s.id && (
                      <div className="kebab-menu" role="menu">
                        <button role="menuitem" onClick={() => {
                          setMenuFor(null);
                          setConfirm({
                            text: `حذف جلسة «${s.title || 'بدون عنوان'}» نهائيًا؟ لا يمكن التراجع.`,
                            run: async () => { await store.deleteSession(s.id); await reload(); say('حُذفت الجلسة.', 'ok'); }
                          });
                        }}>حذف الجلسة</button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {newOpen && (
        <NewSessionSheet
          folders={folders}
          presets={presets}
          defaultFolderId={activeFolder}
          onClose={() => setNewOpen(false)}
          onCreate={addSession}
          onSavePreset={async (name, keys) => {
            try { await store.savePreset(name, keys); await reload(); say('حُفظت التشكيلة.', 'ok'); }
            catch (e: any) { say(e?.message ?? 'تعذّر حفظ التشكيلة', 'err'); }
          }}
        />
      )}

      {folderOpen && (
        <Sheet title="مجلد جديد" onClose={() => setFolderOpen(false)}>
          <label className="field">
            <span className="lbl">اسم المجلد</span>
            <input className="input" value={folderName} onChange={(e) => setFolderName(e.target.value)}
                   placeholder="مثال: قنوات يوتيوب" autoFocus />
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn primary" onClick={addFolder} disabled={!folderName.trim()}>إنشاء</button>
            <button className="btn ghost" onClick={() => setFolderOpen(false)}>إلغاء</button>
          </div>
        </Sheet>
      )}

      {confirm && (
        <Confirm text={confirm.text} onClose={() => setConfirm(null)}
                 onConfirm={async () => { const run = confirm.run; setConfirm(null); try { await run(); } catch (e: any) { say(e?.message ?? 'تعذّرت العملية', 'err'); } }} />
      )}

      {toast && <div className="toast"><div className={toast.kind ?? ''}>{toast.msg}</div></div>}
      {busy && <div className="toast"><div>جارٍ الحفظ…</div></div>}
    </>
  );
}
