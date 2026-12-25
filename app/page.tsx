'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Login } from '@/components/Login';
import { NewSessionSheet } from '@/components/NewSessionSheet';
import { UnifiedComposer } from '@/components/UnifiedComposer';
import type { UCPick } from '@/components/UnifiedComposer';
import * as media from '@/lib/media';
import type { MediaItem } from '@/lib/media';
import { Confirm, Sheet } from '@/components/Sheet';
import { AccountMenu } from '@/components/AccountMenu';
import { HomeHeader } from '@/components/HomeHeader';
import { ViewportFit } from '@/components/ViewportFit';
import { WelcomeHero } from '@/components/WelcomeHero';
import { readTheme, applyTheme } from '@/lib/theme';
import { isUnlocked as privUnlocked, lockNow as privLock } from '@/lib/privatechat';
import { type ViewKey } from '@/lib/views';
import { PushToggle } from '@/components/PushToggle';
import { PushBell } from '@/components/PushBell';
import { syncPush } from '@/lib/push';
import { StateBadge } from '@/components/StateBadge';
import * as offline from '@/lib/offline';
import { supabase, hasConfig } from '@/lib/supabase';
import * as store from '@/lib/store';
import { lastActivity } from '@/lib/store';
import * as store2 from '@/lib/store2';
import { deriveTitle, isDerivedTitle } from '@/lib/title';
import { MEMBERS } from '@/lib/types';
import type { Folder, Preset, SessionRow } from '@/lib/types';
import { useLock } from '@/lib/lock';
import * as vault from '@/lib/vault';
import { ensureAuth, describeError } from '@/lib/net';
import { peekShare, takeShare, cleanShareParams, takeSharedMedia, lastSession } from '@/lib/share';
import { mentionedKeys } from '@/lib/mentions';

type Phase = 'loading' | 'login' | 'ready';
const fmt = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  } catch { return ''; }
};

/* v65-6: تعطيل zoom نهائياً على شاشة الترحيب (التكبير بقى لنصوص الشات عبر font-size بس) */
function ZoomOff() {
  useEffect(() => {
    const h = document.documentElement;
    const b = document.body;
    h.classList.add('home-zoom-off');
    b.classList.add('home-zoom-off');
    return () => { h.classList.remove('home-zoom-off'); b.classList.remove('home-zoom-off'); };
  }, []);
  return null;
}

/* v65-16: رصد فتح الكيبورد على أندرويد عبر visualViewport.
   أندرويد كروم بيسيب window.innerHeight ثابت لما الكيبورد يفتح، فالـ@media (max-height)
   مش بتنفع — بنقيس الفرق بين innerHeight وvisualViewport.height ونحط .kb-open على
   main.home65 (الرئيسية بس)، وبنشيله أول ما الكيبورد يقفل. */
function KeyboardDock() {
  useEffect(() => {
    const vv = window.visualViewport;
    const el = document.querySelector('main.home65') as HTMLElement | null;
    if (!vv || !el) return;
    let raf = 0;
    let last: boolean | null = null;
    const apply = () => {
      const gap = Math.round(window.innerHeight - vv.height);
      const typing = document.activeElement === document.getElementById('composer-in');
      const open = gap > 120 || (gap > 60 && typing);
      if (last !== open) {
        /* الخانة بتحتفظ بارتفاع inline من قياس الكومبوزر القديم (48px) — بنمسحه
           عشان قاعدة .kb-open (min-height 36) تاخد مكانها، والكومبوزر يعيد القياس
           لوحده أول ما يكتب المستخدم. */
        const ta = document.getElementById('composer-in') as HTMLTextAreaElement | null;
        if (ta) ta.style.height = '';
        last = open;
      }
      el.classList.toggle('kb-open', open);
      document.body.classList.toggle('kb-open', open);
    };
    const onViewport = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(apply); };
    vv.addEventListener('resize', onViewport);
    vv.addEventListener('scroll', onViewport);
    window.addEventListener('resize', onViewport);
    apply();
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener('resize', onViewport);
      vv.removeEventListener('scroll', onViewport);
      window.removeEventListener('resize', onViewport);
      el.classList.remove('kb-open');
      document.body.classList.remove('kb-open');
    };
  }, []);
  return null;
}

export default function Page() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [demo, setDemo] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [overview, setOverview] = useState<Record<string, store.OverviewRow>>({});
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [confirm, setConfirm] = useState<{ text: string; run: () => Promise<void> } | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind?: 'ok' | 'err' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [drawer, setDrawer] = useState(false);
  const [task, setTask] = useState('');
  /* v62: ملفات مشاركة أندرويد لما مفيش جلسة أخيرة */
  const [seedMedia, setSeedMedia] = useState<{ name: string; size: number; blob: Blob; mime?: string }[]>([]);
  /* v59: المستهدف اللي هيتبني عليه الجلسة — فاضي = المجلس كله */
  const [memberKeys, setMemberKeys] = useState<string[]>([]);
  /* v65-10: معرّفات الجلسات الخاصة — عشان ما يظهرش ليها «إخراج» */
  const [privIds, setPrivIds] = useState<string[]>([]);
  const [q, setQ] = useState('');
  /* v65: الواجهة المختارة من الهيدر + قفل الشات الخاص */
  const [view, setView] = useState<ViewKey>('chat');
  const [privBusy, setPrivBusy] = useState(false);
  const [netOffline, setNetOffline] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const offlineMode = netOffline || fromCache;
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const lock = useLock();

  /* ---------- v65: المظهر المحفوظ + الواجهة المختارة + علامة الدخول ---------- */
  useEffect(() => {
    applyTheme(readTheme());
    try {
      const v = localStorage.getItem('ai-council-home-view') as ViewKey | null;
      if (v) setView(v);
    } catch { /* ignore */ }
  }, []);

  /* v65-5: ممنوع أي تحويل تلقائي من / لأي جلسة قديمة.
     الدخول الجديد (Cold Start) أو فتح / أو Refresh عليها = شاشة الترحيب دايماً،
     مهما كان محفوظ في localStorage أو sessionStorage.
     الرجوع من الخلفية (Warm Resume) مش محتاج كود: الصفحة لسه في الذاكرة فتفضل مكانها.
     الاستثناء الوحيد المسموح: الوصول من مشاركة أندرويد (/share-target و?share/?media/…). */
  useEffect(() => {
    /* ننضّف أي مؤشر قديم للجلسة النشطة عشان ما يفضلش أي أثر من نسخة أقدم */
    try {
      sessionStorage.removeItem('council_active_session');
      sessionStorage.removeItem('council_skip_resume');
    } catch { /* ignore */ }
  }, []);

  /* ---------- استقبال المشاركة من أندرويد (Web Share Target) ---------- */
  useEffect(() => {
    /* v65-28: Cold Start — بارامترات المشاركة اتلقطت في sessionStorage قبل أي auth/redirect.
       لو الـquery ضاع في الطريق، من الرزمة المحفوظة نكمّل للموجّه. */
    try {
      const raw = sessionStorage.getItem('council_share_pending');
      if (raw) {
        sessionStorage.removeItem('council_share_pending');
        const p = JSON.parse(raw) as { title?: string | null; text?: string | null; url?: string | null; share?: string | null; media?: string | null; at?: number };
        const fresh = !p.at || (Date.now() - p.at) < 15 * 60 * 1000;
        const here = new URLSearchParams(window.location.search);
        const already = here.has('title') || here.has('text') || here.has('url') || here.get('share') === '1' || here.get('media') === '1';
        if (fresh && !already) {
          const nq = new URLSearchParams();
          if (p.title) nq.set('title', p.title);
          if (p.text) nq.set('text', p.text);
          if (p.url) nq.set('url', p.url);
          if (p.media === '1') nq.set('media', '1');
          if (p.share === '1') nq.set('share', '1');
          if ([...nq.keys()].length) { window.location.replace('/share/?' + nq.toString()); return; }
        }
      }
    } catch { /* ignore */ }
    const q = new URLSearchParams(window.location.search);

    // مشاركة مباشرة على الجذر (أو رابط قديم): نحوّلها للموجّه /share ليختار القالب الصح
    if (q.has('title') || q.has('text') || q.has('url')) {
      window.location.replace('/share/?' + q.toString());
      return;
    }

    // وصول من الموجّه بعد مشاركة: النص متخزّن، نعمّر المربع ونجهّزه لضغطة «ابدأ الجلسة»
    if (q.get('share') === '1') {
      const st = peekShare();
      if (st) setTask((cur) => (cur.trim() ? cur : st.text));
      cleanShareParams();
      window.setTimeout(() => document.getElementById('composer-in')?.focus(), 250);
      return;
    }

    /* v62: ملفات مشاركة أندرويد — نروح لآخر جلسة مفتوحة ونحضّر الملفات في شريطها */
    if (q.get('media') === '1') {
      const last = lastSession();
      if (last?.id) {
        window.location.replace(`/session/?id=${encodeURIComponent(last.id)}&media=1${last.demo ? '&demo=1' : ''}`);
        return;
      }
      void (async () => {
        const p = await takeSharedMedia();
        if (!p) return;
        if (p.files.length) setSeedMedia(p.files.map((f) => ({ name: f.name, size: f.size, blob: f as Blob, mime: f.type })));
        if (p.text) setTask((cur) => (cur.trim() ? cur : p.text));
        q.delete('media');
        const qs = q.toString();
        window.history.replaceState({}, '', window.location.pathname + (qs ? '?' + qs : ''));
      })();
      return;
    }

    // اختصار «جلسة جديدة» من أيقونة التطبيق
    if (q.get('new') === '1') {
      setNewOpen(true);
      q.delete('new');
      const qs = q.toString();
      window.history.replaceState({}, '', window.location.pathname + (qs ? '?' + qs : ''));
    }
  }, []);

  // لو المستخدم كان مش مسجل دخول: نكمّل النص المستلم بعد الدخول بدل ما يضيع
  useEffect(() => {
    if (phase !== 'ready') return;
    const st = takeShare();
    if (st) setTask((cur) => (cur.trim() ? cur : st.text));
  }, [phase]);

  // الأوضاع الافتراضية للخصوصية: تُطبَّق على أي جلسة جديدة
  const say = useCallback((msg: string, kind?: 'ok' | 'err') => {
    setToast({ msg, kind });
    window.setTimeout(() => setToast(null), 3800);
  }, []);

  const reload = useCallback(async () => {
    const [f, s, p, o] = await Promise.all([
      store.listFolders(),
      store.listSessions(),
      store.listPresets(),
      // لو الـview لسه مش متنفذ على الداتابيز، الصفحة تكمل عادي بحالة من status
      store.listOverview().catch(() => [] as store.OverviewRow[])
    ]);
    setFolders(f); setSessions(s); setPresets(p);
    setOverview(Object.fromEntries(o.map((r) => [r.id, r])));
    setFromCache(false);
    // نسخة محلية للقراءة أوفلاين
    void offline.saveList({ sessions: s, folders: f, overview: Object.fromEntries(o.map((r) => [r.id, r])) });
    setSavedAt(new Date().toISOString());
  }, []);

  /** فشل الشبكة: القائمة من النسخة المحلية + وضع القراءة */
  const loadFromCache = useCallback(async () => {
    const saved = await offline.readList();
    if (!saved) return false;
    setSessions(saved.sessions ?? []);
    setFolders(saved.folders ?? []);
    setOverview(saved.overview ?? {});
    setFromCache(true);
    setSavedAt(saved.saved_at);
    return true;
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
        try { await reload(); }
        catch (e: any) {
          // أوفلاين: نعرض النسخة المحفوظة في وضع القراءة بدل رسالة خطأ
          const cached = await loadFromCache();
          if (!cached) say(e?.message ?? 'تعذر تحميل البيانات', 'err');
        }
        if (alive) setPhase('ready');
      } else if (alive) {
        setPhase('login');
      }
      // مهم: ممنوع await لأي نداء Supabase جوه هذا الـcallback — بيقفل الـauth lock ويعلّق كل الطلبات.
      const { data: sub } = supabase.auth.onAuthStateChange((_evt, session) => {
        if (session) {
          setEmail(session.user.email ?? null);
          setPhase('ready');
          window.setTimeout(() => { void reload().catch(() => { /* ignore */ }); }, 0);
        } else {
          /* v65-9: أوفلاين ممنوع يطرد المستخدم لشاشة الدخول — نفضل على النسخة المحفوظة */
          if (offline.offlineNow()) { setPhase('ready'); return; }
          setPhase('login'); setEmail(null);
        }
      });
      return () => sub.subscription.unsubscribe();
    })();
    return () => { alive = false; };
  }, [reload, say]);

  // مزامنة الإشعارات بعد الدخول أو فتح التطبيق: لو الاشتراك ناقص أو قديم يتجدّد ويترفع لوحده
  useEffect(() => {
    if (phase !== 'ready' || demo) return;
    void syncPush();
  }, [phase, demo]);

  // أوفلاين/أونلاين: وضع القراءة + مزامنة أول ما النت يرجع
  useEffect(() => {
    const goOffline = () => setNetOffline(true);
    const goOnline = () => { setNetOffline(false); void reload().catch(() => { /* لسه مفيش نت */ }); };
    if (offline.offlineNow()) setNetOffline(true);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => { window.removeEventListener('offline', goOffline); window.removeEventListener('online', goOnline); };
  }, [reload]);

  // v65-10: نبلّغ الـSW بمعرّفات الجلسات الخاصة عشان أي إشعار عليها يتموّه
  useEffect(() => {
    if (phase !== 'ready') return;
    void (async () => {
      try {
        const priv = await store.listPrivateSessions();
        const ids = priv.map((r) => r.id);
        setPrivIds(ids);
        const reg = await navigator.serviceWorker?.getRegistration();
        const target = navigator.serviceWorker?.controller || reg?.active;
        target?.postMessage({ type: 'private-ids', ids });
      } catch { /* ignore */ }
    })();
  }, [phase, demo]);

  // v65-9: مزامنة خفيفة في الخلفية لرسائل آخر الجلسات — عشان تفتح أوفلاين حتى لو ما فتحتهاش النهاردة
  useEffect(() => {
    if (phase !== 'ready' || demo || offlineMode || !sessions.length) return;
    const KEY = 'ai-council-offline-sync';
    try {
      const last = Number(localStorage.getItem(KEY) || 0);
      if (Date.now() - last < 10 * 60 * 1000) return;
      localStorage.setItem(KEY, String(Date.now()));
    } catch { /* ignore */ }
    let alive = true;
    void (async () => {
      for (const s of sessions.slice(0, 6)) {
        if (!alive) return;
        if (s.is_private) continue;
        try {
          const [r, m, a, rep, j] = await Promise.all([
            store2.getRounds(s.id), store2.getMessages(s.id), store2.getAttachments(s.id),
            store2.getReport(s.id), store2.getJobs(s.id)
          ]);
          await offline.saveBundle(s.id, { session: s, rounds: r, messages: m, attachments: a, report: rep, jobs: j });
        } catch { /* جلسة فشلت: نكمل الباقي */ }
      }
    })();
    return () => { alive = false; };
  }, [phase, demo, offlineMode, sessions]);

  // الجلسات المخفية (خزنة خاصة / تخفّي محلي) لا تظهر في القائمة العادية إطلاقًا  useEffect(() => { setHidden(vault.hiddenIds()); }, [lock.tick, sessions]);

  useEffect(() => {
  }, [lock.unlocked, lock.tick]);

  const shown = useMemo(() => sessions.filter((s) => !hidden.includes(s.id) && !s.is_private), [sessions, hidden]);
  /* ---------- v65-23: قائمة الجلسات زي تليجرام ---------- */
  const [lastAct, setLastAct] = useState<Record<string, string>>({});
  const [lastRead, setLastRead] = useState<Record<string, string>>({});
  const [pinned, setPinned] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const map = await store.lastActivity();
        if (alive) setLastAct(map);
      } catch { /* ignore */ }
      try {
        const raw = localStorage.getItem('ai-council-pinned');
        if (alive && raw) setPinned((JSON.parse(raw) as string[]).slice(0, 5));
      } catch { /* ignore */ }
      try {
        const reads: Record<string, string> = {};
        for (const s of sessions) {
          const v = localStorage.getItem(`ai-council-lastread-${s.id}`);
          if (v) reads[s.id] = v;
        }
        if (alive) setLastRead(reads);
      } catch { /* ignore */ }
    })();
    return () => { alive = false; };
  }, [sessions.length, sessions]);

  const togglePin = (id: string) => {
    setPinned((cur) => {
      const has = cur.includes(id);
      let next: string[];
      if (has) next = cur.filter((x) => x !== id);
      else if (cur.length >= 5) { say('الحد الأقصى ٥ جلسات مثبتة — الغِ تثبيت واحدة الأول.', 'err'); return cur; }
      else next = [...cur, id];
      try { localStorage.setItem('ai-council-pinned', JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };
  const actOf = (s: { id: string; created_at: string; updated_at?: string }) => lastAct[s.id] || s.updated_at || s.created_at;
  const unreadOf = (s: { id: string }) => {
    const a = lastAct[s.id];
    if (!a) return 0;
    const r = lastRead[s.id];
    return !r || a > r ? 1 : 0;
  };

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    shown.forEach((s) => { if (s.folder_id) m[s.folder_id] = (m[s.folder_id] ?? 0) + 1; });
    return m;
  }, [shown]);

  const visible = useMemo(() => {
    const inFolder = activeFolder ? shown.filter((s) => s.folder_id === activeFolder) : shown;
    const term = q.trim().toLowerCase();
    const sorted = [...inFolder].sort((a, b) => {
      const pa = pinned.indexOf(a.id), pb = pinned.indexOf(b.id);
      if (pa !== -1 || pb !== -1) {
        if (pa === -1) return 1;
        if (pb === -1) return -1;
        return pa - pb;
      }
      return new Date(actOf(b)).getTime() - new Date(actOf(a)).getTime();
    });
    if (!term) return sorted;
    // بحث في العنوان وفي نص السؤال — بيشتغل على البيانات المحفوظة أوفلاين برضه
    return sorted.filter((s) => {
      const title = isDerivedTitle(s.title, s.task_text) ? deriveTitle(s.task_text) : s.title;
      return String(title || '').toLowerCase().includes(term) || String(s.task_text || '').toLowerCase().includes(term);
    });
  }, [shown, activeFolder, q, lastAct, lastRead, pinned]);

  async function startQuick(explicit?: string, files: UCPick[] = []) {
    const text = (explicit ?? task).trim();
    if (!text) {
      document.getElementById('composer-in')?.focus();
      say('اكتب طلبك الأول.', 'err');
      return;
    }
    if (busy) return;
    setTask('');
    /* v65-17: لو مفيش شيبس مختارة والرسالة فيها @منشن، الجلسة تبدأ بالممنشنين بس —
       ممنوع جوبات لأعضاء ما اتذكرناش. لو مفيش منشن، الجلسة للخمسة زي العادة. */
    const allKeys = MEMBERS.map((m) => m.key);
    const fromText = memberKeys.length ? [] : mentionedKeys(text, allKeys);
    await addSession({
      folder_id: activeFolder, title: '', task_text: text, rounds: 2,
      member_keys: memberKeys.length ? memberKeys : (fromText.length ? fromText : allKeys)
    }, files);
  }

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

  async function addSession(input: store.NewSessionInput, files: UCPick[] = []) {
    if (busy) return;
    setBusy(true);
    let createdId: string | null = null;
    try {
      // ١) تأكيد صلاحية الدخول أولًا (بمهلة، بدون تعليق) — نتخطاه في وضع المعاينة
      if (!store.isDemo()) {
        const auth = await ensureAuth();
        if (!auth.ok) throw new Error(auth.error ?? 'جلسة الدخول غير صالحة');
      }

      // ٢) إنشاء الجلسة (فيه مهلة + محاولة واحدة + قراءة تأكيد جوه createSession)
      const row = await store2.createSessionOnly(input);
      createdId = row.id;

      /* ٢.٥) v60: مرفقات شاشة البدء تترفع فعليًا وتتحفظ كأول رسالة في الشات،
         قبل بدء التشغيل، عشان تبقى موجودة في سياق الأعضاء من أول جولة بعدها. */
      if (files.length) {
        try {
          const uploaded: MediaItem[] = [];
          for (const f of files) {
            if (!f.blob) continue;
            const item = await media.uploadMedia(row.id, f.blob, {
              name: f.name, mime: f.mime || f.blob.type || 'application/octet-stream',
              kind: f.kind === 'audio' ? 'audio' : undefined, duration: f.duration
            });
            if (!item) continue;
            if (item.kind === 'audio' && !item.transcript) {
              const tr = await media.transcribe(f.blob);
              if (tr.ok && tr.text) item.transcript = tr.text;
            }
            uploaded.push(item);
          }
          if (uploaded.length) { await store2.addChat(row.id, { body: '', targets: [], media: uploaded }); }
        } catch (e: any) {
          say(`الجلسة اتفتحت، لكن رفع المرفقات فشل — ${(e as Error).message}`, 'err');
        }
      }

      // ٣) بدء التشغيل — لو فشل، الجلسة تفضل مسودة في القائمة بزر «أكمل التشغيل»
      try {
        await store2.startEngine({ ...row, member_keys: input.member_keys });
      } catch (e: any) {
        setNewOpen(false);
        await reload().catch(() => { /* ignore */ });
        say(`حُفظت الجلسة كمسودة، لكن بدء التشغيل فشل — ${describeError(e)}. اضغط «أكمل التشغيل» في الكارت.`, 'err');
        return;
      }

      setNewOpen(false);
      const suffix = store.isDemo() ? '&demo=1' : '';
      const vq = view !== 'chat' ? `&view=${view}` : '';
      window.location.href = `/session/?id=${row.id}${suffix}${vq}`;
    } catch (e: any) {
      const msg = describeError(e);
      say(createdId ? `حُفظت الجلسة (${createdId.slice(0, 8)}…) لكن التشغيل لم يبدأ — ${msg}` : `تعذّر إنشاء الجلسة — ${msg}`, 'err');
      if (createdId) await reload().catch(() => { /* ignore */ });
      throw e;
    } finally {
      // ٤) الزر لا يعلّق أبدًا مهما حدث
      setBusy(false);
    }
  }

  async function resume(s: SessionRow) {
    if (busy) return;
    setBusy(true);
    try {
      if (!store.isDemo()) {
        const auth = await ensureAuth();
        if (!auth.ok) throw new Error(auth.error ?? 'جلسة الدخول غير صالحة');
      }
      await store2.resumeSession(s);
      await reload();
      say('اكتمل تشغيل الجلسة.', 'ok');
      window.location.href = `/session/?id=${s.id}${demo ? '&demo=1' : ''}`;
    } catch (e: any) {
      say(`تعذّر إكمال التشغيل — ${describeError(e)}`, 'err');
    } finally {
      setBusy(false);
    }
  }

  /* ---------- v65: الشات الخاص (قفل + جلسة معزولة) ---------- */
  function openPrivate() {
    /* v65-11: مفيش شاشة خزنة قديمة — نروح على الشات الخاص مباشرة،
       وصفحة الشات هي اللي بتطلب PIN لو الخزنة مقفولة */
    void openLastPrivate();
  }

  /* v65-8: بعد فتح القفل نفتح آخر شات خاص شغال عليه، ولو مفيش نعمل واحد جديد */
  async function openLastPrivate() {
    if (privBusy) return;
    setPrivBusy(true);
    try {
      if (!store.isDemo()) {
        const auth = await ensureAuth();
        if (!auth.ok) throw new Error(auth.error ?? 'جلسة الدخول غير صالحة');
      }
      const list = await store.listPrivateSessions().catch(() => []);
      const last = list[0];
      if (last) {
        const suffix = store.isDemo() ? '&demo=1' : '';
        window.location.href = '/session/?id=' + last.id + '&private=1' + suffix;
        return;
      }
      await openPrivateSession();
    } catch (e: unknown) {
      say('تعذّر فتح الشات الخاص — ' + describeError(e), 'err');
    } finally { setPrivBusy(false); }
  }

  async function openPrivateSession() {
    if (privBusy) return;
    setPrivBusy(true);
    try {
      if (!store.isDemo()) {
        const auth = await ensureAuth();
        if (!auth.ok) throw new Error(auth.error ?? 'جلسة الدخول غير صالحة');
      }
      const row = await store2.createSessionOnly({
        folder_id: null, title: 'شات خاص', task_text: 'شات خاص', rounds: 2,
        member_keys: MEMBERS.map((m) => m.key), is_private: true
      } as Parameters<typeof store2.createSessionOnly>[0]);
      const suffix = store.isDemo() ? '&demo=1' : '';
      window.location.href = '/session/?id=' + row.id + '&private=1' + suffix;
    } catch (e: unknown) {
      say('تعذّر فتح الشات الخاص — ' + describeError(e), 'err');
    } finally { setPrivBusy(false); }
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
      {/* v65-4: شاشة الترحيب مقفولة على 100dvh — الهيدر والوسط والشريط في عمود واحد بلا سكرول */}
      <div className="home65-shell">
      <ZoomOff />
      <ViewportFit />
      <HomeHeader onDrawer={() => setDrawer(true)} onPrivate={openPrivate} offline={offlineMode} />

      {/* v65-13: مربع الكتابة ملتصق بأسفل الشاشة — مفيش فراغ سفلي */}
      <main className="wrap home65 home-glass-dock">
        <KeyboardDock />
        {/* v65-9: شارة الأوفلاين بقت في الهيدر (ما بتدفعش الصفحة ولا تكسر 100dvh) */}
        <section className="newchat">
          <WelcomeHero />
          <div className="composer">
            <UnifiedComposer
              variant="home"
              inputId="composer-in"
              value={task}
              onChange={setTask}
              onSubmit={(text, _targets, files) => startQuick(text, files)}
              placeholder="اكتب طلبك هنا…"
              busy={busy}
              offline={offlineMode}
              sendLabel="ابدأ الجلسة"
              autoMention
              members={MEMBERS.map((m) => ({ key: m.key, name: m.name, ar: m.ar, color: m.color }))}
              targets={memberKeys}
              onTargets={setMemberKeys}
              minTargets={2}
              onSettings={() => setNewOpen(true)}
              settingsLabel="شيت إعدادات الجلسة"
              seed={seedMedia}
            />
            {/* v65-15: إضاءة خفيفة وبطيئة جوه اللوح الزجاجي بس (زخرفية، مش بتلمس أي حاجة) */}
            <span className="dock-light" aria-hidden />
          </div>
        </section>

      </main>
      </div>

      {drawer && (
        <div className="drawer" role="dialog" aria-label="الجلسات والمجلدات">
          <div className="wrap drawer-h">
            <b>الجلسات والإعدادات</b>
            <span style={{ flex: 1 }} />
            <PushBell />
            <AccountMenu email={email} onSignOut={signOut} demo={demo} />
            <button className="btn small ghost" onClick={() => setDrawer(false)}>إغلاق</button>
          </div>
          <div className="wrap">
            <div style={{ marginBottom: 10 }}><PushToggle compact hideWhenOn /></div>
            <div className="searchbar">
              <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)}
                     placeholder="ابحث في العناوين والأسئلة…" aria-label="بحث في الجلسات" />
              {q && <button className="btn small ghost" type="button" onClick={() => setQ('')}>مسح</button>}
            </div>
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

            <div className="drawer-actions">
              <button className="btn small primary" onClick={() => { setDrawer(false); setNewOpen(true); }}>＋ جلسة جديدة</button>
              <button className="btn small ghost" onClick={() => {
                const now = new Date().toISOString();
                const reads: Record<string, string> = {};
                for (const s of sessions) { try { localStorage.setItem(`ai-council-lastread-${s.id}`, now); reads[s.id] = now; } catch { /* ignore */ } }
                setLastRead((cur) => ({ ...cur, ...reads }));
                say('اتعلّم الكل كمقروء.', 'ok');
              }}>تحديد الكل كمقروء</button>
              {/* v65-10: زر المجلد المكرر اتشال — فيه ＋ مجلد فوق */}

            </div>

            {visible.length === 0 ? (
              <div className="empty">
                {q.trim() ? `مفيش نتائج لـ«${q.trim()}».` : 'لا توجد جلسات هنا بعد.'}
                {!q.trim() && (
                  <div style={{ marginTop: 12 }}>
                    <button className="btn" onClick={() => { setDrawer(false); setNewOpen(true); }}>ابدأ أول جلسة</button>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid">
                {visible.map((s) => (
                  <article key={s.id} className="card">
                    <h3>
                      {pinned.includes(s.id) ? (
                        <span className="pin-ic" aria-label="مثبتة" title="مثبتة">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                            <path d="M14.5 3.2a1 1 0 0 1 1.4 0l4.9 4.9a1 1 0 0 1-.5 1.7l-2.1.5-3.6 3.6.3 3.1a1 1 0 0 1-1.7.8l-2.6-2.6-5.4 5.4a1 1 0 1 1-1.4-1.4l5.4-5.4-2.6-2.6a1 1 0 0 1 .8-1.7l3.1.3 3.6-3.6.5-2.1a1 1 0 0 1 .5-.7z"/>
                          </svg>
                        </span>
                      ) : null}
                      {unreadOf(s) ? <span className="unread-dot" aria-label="ردود جديدة" /> : null}
                      {isDerivedTitle(s.title, s.task_text) ? deriveTitle(s.task_text) : s.title}
                    </h3>
                    {!isDerivedTitle(s.title, s.task_text) && (
                      <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: 0, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {s.task_text}
                      </p>
                    )}
                    <div className="meta">
                      <span className="chip">{s.member_keys.length} أعضاء</span>
                      {/* v65-10: عرض فقط — جلسة شغالة من غير نشاط أكتر من 20 دقيقة حالتها تبقى «متوقفة» */}
                      <StateBadge overview={overview[s.id]} status={s.status}
                                  stale={s.status === 'running' && (Date.now() - new Date(s.updated_at).getTime() > 20 * 60 * 1000)} />
                      <span className="chip">{fmt(actOf(s))}</span>
                    </div>
                    <div className="meta mchips">
                      {s.member_keys.map((k) => {
                        const m = MEMBERS.find((x) => x.key === k);
                        return m ? <span key={k} className="chip" style={{ borderColor: m.color + '55', color: m.color }}>{m.name}</span> : null;
                      })}
                    </div>
                    <div className="card-actions">
                      {s.status === 'draft' ? (
                        <button className="btn primary small" onClick={() => void resume(s)}>أكمل التشغيل</button>
                      ) : (
                        <a className="btn primary small" href={`/session/?id=${s.id}${demo ? '&demo=1' : ''}`}>فتح الجلسة</a>
                      )}
                      <span className="grow" />
                      <div className="kebab">
                        <button aria-label="خيارات الجلسة" aria-expanded={menuFor === s.id} onClick={() => setMenuFor(menuFor === s.id ? null : s.id)}>⋮</button>
                        {menuFor === s.id && (
                          <div className="kebab-menu" role="menu">
                            <button role="menuitem" onClick={() => { setMenuFor(null); togglePin(s.id); }}>
                              {pinned.includes(s.id) ? 'إلغاء التثبيت' : 'تثبيت'}
                            </button>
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
          </div>
        </div>
      )}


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
