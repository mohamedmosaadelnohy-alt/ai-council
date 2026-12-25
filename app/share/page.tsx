'use client';
/* /share — صفحة المشاركة من أندرويد (Web Share Target).
   خفيفة: تستقبل title/text/url، تجهّز النص (قالب حسب نوع الرابط أو كلام محمد كما هو)،
   وتدّي خيارين بس: جلسة جديدة بضغطة، أو جلسة جارية من قائمة سريعة.
   بعد الحفظ: «تم ✓» وتقفل نفسها تلقائيًا. الـquery يتنضّف فور الاستقبال. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { routeShare, shareParamsFromSearch, stashShare, cleanShareParams, recentSession, lastSession, KIND_LABEL, composePrompt, resolveKind, CHOICES, TEMPLATE_BY_KIND, peekSharedMedia, clearSharedMedia } from '@/lib/share';
import type { SharedPreview } from '@/lib/share';
import type { ShareRoute, KindChoice } from '@/lib/share';
import { MEMBERS } from '@/lib/types';
import type { SessionRow } from '@/lib/types';
import { useLock } from '@/lib/lock';
import * as vault from '@/lib/vault';
import { StateBadge } from '@/components/StateBadge';
import * as offline from '@/lib/offline';
import type { OverviewRow } from '@/lib/store';

type Stage = 'pick' | 'list' | 'busy' | 'done';

const DEFAULT_ROUNDS = 2;
const fmt = (iso?: string | null) => {
  try { return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso ?? '')); }
  catch { return ''; }
};
const shortLink = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 46);

export default function SharePage() {
  const [route, setRoute] = useState<ShareRoute | null>(null);
  const [demo, setDemo] = useState(false);
  const [stage, setStage] = useState<Stage>('pick');
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [overview, setOverview] = useState<Record<string, OverviewRow>>({});
  const [recentId, setRecentId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [choice, setChoice] = useState<KindChoice>('auto');
  const [custom, setCustom] = useState('');
  /* v64.1: شيت وجهة المشاركة للملفات */
  const [filesMode, setFilesMode] = useState(false);
  const [media, setMedia] = useState<SharedPreview[]>([]);
  const [q, setQ] = useState('');
  const lock = useLock();
  const routeRef = useRef<ShareRoute | null>(null);

  /* ---------- v65-20: مشاركة لينك/نص = صفر ضغطات ----------
     آخر جلسة عادية مفتوحة (ممنوع الخاص نهائيًا) ← حفظ محلي فورًا ← تسليم الإرسال للجلسة نفسها
     (نفس مسار الضغط بالظبط: رسالة في الشات + جولة للأعضاء) ← الصفحة تقفل لوحدها. */
  /* ---------- v65-23: بطاقة الإرسال السريعة ---------- */
  const [quickOpen, setQuickOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [dest, setDest] = useState<'last' | 'new'>('last');
  const [sending, setSending] = useState(false);
  const [quickErr, setQuickErr] = useState<string | null>(null);
  const [destName, setDestName] = useState<string>('آخر جلسة');
  /* v65-29: بعد الإرسال ممنوع تحويل تلقائي — تأكيد + فتح اختياري */
  const [openTarget, setOpenTarget] = useState<string | null>(null);

  useEffect(() => {
    try {
      const hidden = vault.hiddenIds();
      const last = lastSession();
      if (last && !hidden.includes(last.id)) {
        setDest('last');
        const rows = JSON.parse(localStorage.getItem('ai-council-demo-v1') || '{}').sessions || [];
        const row = rows.find((x: { id: string }) => x.id === last.id);
        setDestName(row?.title ? String(row.title).slice(0, 28) : 'آخر جلسة');
      } else {
        setDest('new');
        setDestName('جلسة جديدة');
      }
    } catch { /* ignore */ }
  }, []);

  const quickSend = useCallback(async () => {
    const r = routeRef.current;
    if (!r || sending) return;
    setSending(true); setQuickErr(null);
    const link = (r.link || '').trim();
    const text = comment.trim() ? `${comment.trim()}\n${link}` : link;
    if (!text) { setQuickErr('مفيش لينك ولا نص في المشاركة'); setSending(false); return; }
    const isDemo = new URLSearchParams(window.location.search).get('demo') === '1';
    try {
      const vaultMod = await import('@/lib/vault');
      const hidden = vaultMod.hiddenIds();
      const last = lastSession();
      const target = dest === 'last' && last && !hidden.includes(last.id) ? last.id : null;
      if (!target) {
        const store2 = await import('@/lib/store2');
        const member_keys = MEMBERS.map((m) => m.key);
        const row = await store2.createSessionOnly({ folder_id: null, title: '', task_text: text, rounds: DEFAULT_ROUNDS, member_keys });
        try { await store2.startEngine({ ...row, member_keys }); } catch { /* ignore */ }
        stashShare({ text, mode: 'session', sessionId: row.id });
        setOpenTarget(row.id);
        setNote('تم الإرسال ✓ — الجلسة اتحفظت وبدأت.');
        setSending(false);
        setStage('done');
        return;
      }
      /* (١) الطابور المحلي أول */
      try {
        const key = `ai-council-chat-${target}`;
        const raw = localStorage.getItem(key);
        const list = raw ? JSON.parse(raw) : [];
        list.push({ id: 'me-' + Date.now(), roundId: null, text, at: new Date().toISOString(),
                    quote: null, quoteId: null, quoteText: null, targets: [], media: [], pending: true });
        localStorage.setItem(key, JSON.stringify(list.slice(-60)));
      } catch { /* ignore */ }
      /* (٢) تسليم الإرسال للجلسة (رسالة + جولة) وبعدها تقفل نفسها بهدوء */
      stashShare({ text, mode: 'session', sessionId: target });
      setOpenTarget(target);
      setNote('تم الإرسال ✓');
      setSending(false);
      setStage('done');
    } catch (e) {
      setQuickErr((e as Error).message || 'فشل الإرسال');
      setSending(false);
    }
  }, [comment, dest, sending]);

  /* v65-29: تحميل قائمة الجلسات بهدوء لاختيار الوجهة من بطاقة المشاركة السريعة */
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const store = await import('@/lib/store');
        const rows = await store.listSessions();
        if (alive) setSessions(rows as SessionRow[]);
      } catch { /* ignore */ }
    })();
    return () => { alive = false; };
  }, []);

  const autoSent = useRef(false);
  const autoSend = useCallback(async (r: ShareRoute, demo: boolean) => {
    if (autoSent.current) return;
    autoSent.current = true;
    const text = composePrompt(r, { choice: r.mode === 'user' ? 'none' : 'auto', target: 'session' });
    try {
      const vaultMod = await import('@/lib/vault');
      const hidden = vaultMod.hiddenIds();
      const last = lastSession();
      const target = last && !hidden.includes(last.id) ? last.id : null;
      if (!target) {
        /* مفيش جلسة عادية سابقة: نعمل واحدة عادية تلقائيًا ونبدأها بنفس النص */
        const store2 = await import('@/lib/store2');
        const member_keys = MEMBERS.map((m) => m.key);
        const row = await store2.createSessionOnly({ folder_id: null, title: '', task_text: text, rounds: DEFAULT_ROUNDS, member_keys });
        try { await store2.startEngine({ ...row, member_keys }); } catch { /* ignore */ }
        window.location.replace(`/session/?id=${encodeURIComponent(row.id)}${demo ? '&demo=1' : ''}`);
        return;
      }
      /* (١) الطابور المحلي أول — قبل أي طلب شبكة */
      try {
        const key = `ai-council-chat-${target}`;
        const raw = localStorage.getItem(key);
        const list = raw ? JSON.parse(raw) : [];
        list.push({ id: 'me-' + Date.now(), roundId: null, text, at: new Date().toISOString(),
                    quote: null, quoteId: null, quoteText: null, targets: [], media: [], pending: true });
        localStorage.setItem(key, JSON.stringify(list.slice(-60)));
      } catch { /* ignore */ }
      /* (٢) تسليم الإرسال للجلسة (رسالة + جولة) — وبعدها الجلسة تقفل نفسها */
      stashShare({ text, mode: 'session', sessionId: target });
      window.location.replace(`/session/?id=${encodeURIComponent(target)}&autosend=1&share=1${demo ? '&demo=1' : ''}`);
    } catch {
      /* أي فشل: رجوع هادي للرئيسية، بلا أي رسالة */
      window.location.replace('/' + (demo ? '?demo=1' : ''));
    }
  }, []);

  /* ---------- الاستقبال: نص جاهز + تنظيف الـquery ---------- */
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const wantsFiles = q.get('files') === '1';
    const input = shareParamsFromSearch(window.location.search);
    const r = input ? routeShare(input) : null;
    cleanShareParams();
    if (wantsFiles || !r) {
      /* v64.1: مشاركة ملفات → شيت اختيار الوجهة، مش تحويل إجباري على آخر جلسة */
      setDemo(q.get('demo') === '1');
      setRecentId(recentSession()?.id ?? null);
      void (async () => {
        const files = await peekSharedMedia();
        if (!files.length) { window.location.replace('/' + (q.get('demo') === '1' ? '?demo=1' : '')); return; }
        setMedia(files);
        setFilesMode(true);
        try {
          const store = await import('@/lib/store');
          const [rows, ov] = await Promise.all([
            store.listSessions(),
            store.listOverview().catch(() => [] as OverviewRow[])
          ]);
          const map = Object.fromEntries(ov.map((r) => [r.id, r]));
          setOverview(map);
          const recent = recentSession()?.id ?? null;
          const rank = (x: SessionRow) => (x.id === recent ? 0 : (x.status === 'done' || !!(map[x.id] as any)?.decided) ? 2 : 1);
          setSessions([...rows].sort((a, b) => rank(a) - rank(b)));
        } catch { setSessions([]); }
      })();
      return;
    }
    routeRef.current = r;
    setRoute(r);
    setDemo(q.get('demo') === '1');
    setRecentId(recentSession()?.id ?? null);
    // كلام محمد مع الرابط = مفيش قالب افتراضيًا (قاعدته الثابتة)، ويقدر يختار قالب بنفسه
    setChoice(r.mode === 'user' ? 'none' : 'auto');
    /* v65-23: مفيش إرسال تلقائي — بطاقة إرسال سريعة (معاينة + تعليق اختياري + وجهة + زر واحد) */
    setQuickOpen(true);
  }, []);

  // معرّفات جلسات الخزنة: تتقرأ من الجهاز، والعنوان ما يظهرش غير بعد فتح القفل
  useEffect(() => { setHidden(vault.hiddenIds()); }, [lock.tick, lock.unlocked, stage]);

  const goHome = useCallback((text?: string) => {
    const r = routeRef.current;
    if (r) stashShare({ text: text ?? composePrompt(r, { choice, custom, target: 'new' }), mode: 'new' });
    window.location.replace('/?share=1' + (new URLSearchParams(window.location.search).get('demo') === '1' ? '&demo=1' : ''));
  }, []);

  /* ---------- الخيار أ: جلسة جديدة بضغطة ---------- */
  async function startNew() {
    const r = routeRef.current;
    if (!r) return;
    setErr(null); setStage('busy');
    try {
      const store = await import('@/lib/store');
      const store2 = await import('@/lib/store2');
      if (!store.isDemo()) {
        const net = await import('@/lib/net');
        const auth = await net.ensureAuth();
        if (!auth.ok) { goHome(); return; }   // مش مسجّل: النص يتحفظ ونكمّله بعد الدخول
      }
      const member_keys = MEMBERS.map((m) => m.key);
      const row = await store2.createSessionOnly({ folder_id: null, title: '', task_text: composePrompt(r, { choice, custom, target: 'new' }), rounds: DEFAULT_ROUNDS, member_keys });
      // أعلام الخصوصية الافتراضية (زي الرئيسية)
      try {
        const raw = localStorage.getItem('ai-council-priv-default');
        if (raw) vault.setPriv(row.id, { incognito: false, neutral: false, ...JSON.parse(raw) });
      } catch { /* ignore */ }
      try {
        await store2.startEngine({ ...row, member_keys });
      } catch {
        setNote('حُفظت كمسودة، وتقدر تبدأها من الرئيسية.');
      }
      setStage('done');
    } catch (e: any) {
      setErr(e?.message ?? 'تعذّر حفظ الجلسة');
      setStage('pick');
    }
  }

  /* ---------- الخيار ب: قائمة الجلسات الجارية ---------- */
  async function openList() {
    setErr(null); setStage('busy');
    try {
      const store = await import('@/lib/store');
      let rows: SessionRow[] = [];
      let ov: OverviewRow[] = [];
      try {
        [rows, ov] = await Promise.all([
          store.listSessions(),
          store.listOverview().catch(() => [] as OverviewRow[])
        ]);
      } catch {
        // أوفلاين: القائمة من النسخة المحفوظة على الجهاز
        const saved = await offline.readList();
        if (!saved) { goHome(); return; }
        rows = (saved.sessions ?? []) as SessionRow[];
        ov = Object.values(saved.overview ?? {}) as OverviewRow[];
      }
      const map = Object.fromEntries(ov.map((r) => [r.id, r]));
      setOverview(map);
      // الترتيب: آخر جلسة على الجهاز الأول، وبعدها المفتوحة، والمنتهية في الآخر
      const finished = (x: SessionRow) => x.status === 'done' || !!(map[x.id] as any)?.decided;
      const rank = (x: SessionRow) => (x.id === recentId ? 0 : finished(x) ? 2 : 1);
      setSessions([...rows].sort((a, b) => rank(a) - rank(b)).slice(0, 12));
      setHidden(vault.hiddenIds());
      setStage('list');
    } catch {
      goHome();
    }
  }

  function pick(s: SessionRow) {
    const r = routeRef.current;
    if (!r) return;
    const locked = hidden.includes(s.id) && !lock.unlocked;
    if (locked) { lock.requireVault(); return; }
    stashShare({ text: composePrompt(r, { choice, custom, target: 'session' }), mode: 'session', sessionId: s.id });
    window.location.replace(`/session/?id=${encodeURIComponent(s.id)}&share=1${demo ? '&demo=1' : ''}`);
  }

  /* ---------- «تم ✓» + قفل تلقائي ---------- */
  useEffect(() => {
    if (stage !== 'done') return;
    const t = window.setTimeout(() => { try { window.close(); } catch { /* ignore */ } }, 1800);
    return () => window.clearTimeout(t);
  }, [stage]);
  const backOut = () => {
    if (window.history.length > 1) window.history.back();
    else window.location.replace('/');
  };

  const fmtSize = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' م.ب' : Math.max(1, Math.round(n / 1024)) + ' ك.ب');
  const goWith = (dest: string) => {
    const d = new URLSearchParams(window.location.search).get('demo') === '1';
    const tail = d ? (dest.includes('?') ? '&demo=1' : '?demo=1') : '';
    window.location.replace(dest + tail);
  };
  const cancelShare = async () => {
    await clearSharedMedia();          // v64.1: الإلغاء يمسح الملف المؤقت فورًا
    goWith('/');
  };

  /* v65-23: بطاقة الإرسال السريعة — معاينة الرابط + تعليق اختياري + الوجهة + زر واحد */
  if (quickOpen && route && !filesMode) {
    const link = (route.link || '').trim();
    let host = '';
    try { host = new URL(link).hostname.replace(/^www\./, ''); } catch { host = ''; }
    return (
      <div className="sharewrap">
        <div className="sharecard qshare">
          <div className="share-h">
            <span className="chip gold">مشاركة سريعة</span>
            <button className="share-x" onClick={() => goWith('/')} aria-label="إلغاء">✕</button>
          </div>
          <div className="qshare-link">
            {host ? <img src={`https://www.google.com/s2/favicons?domain=${host}&sz=64`} alt="" width={26} height={26} /> : <span className="qshare-globe">🔗</span>}
            <span className="qshare-tx">
              <b>{host || 'رابط'}</b>
              <span>{shortLink(link)}</span>
            </span>
          </div>
          <textarea className="qshare-in" rows={2} value={comment} onChange={(e) => setComment(e.target.value)}
                    placeholder="تعليقك (اختياري) — لو سيبته فاضي هيتبعت اللينك لوحده" />
          <div className="qshare-dest">
            <button className={`btn small ${dest === 'last' ? 'primary' : 'ghost'}`} onClick={() => setDest('last')}>
              آخر جلسة{dest === 'last' && destName && destName !== 'آخر جلسة' ? `: ${destName}` : ''}
            </button>
            <button className={`btn small ${dest === 'new' ? 'primary' : 'ghost'}`} onClick={() => setDest('new')}>جلسة جديدة</button>
          </div>
          {sessions.filter((x) => !hidden.includes(x.id)).length ? (
            <select className="qshare-pick" defaultValue="" onChange={(e) => {
              const id = e.target.value;
              if (!id) return;
              const r = routeRef.current;
              if (!r) return;
              const link = (r.link || '').trim();
              const text = comment.trim() ? `${comment.trim()}\n${link}` : link;
              try {
                const key = `ai-council-chat-${id}`;
                const raw = localStorage.getItem(key);
                const list = raw ? JSON.parse(raw) : [];
                list.push({ id: 'me-' + Date.now(), roundId: null, text, at: new Date().toISOString(),
                            quote: null, quoteId: null, quoteText: null, targets: [], media: [], pending: true });
                localStorage.setItem(key, JSON.stringify(list.slice(-60)));
              } catch { /* ignore */ }
              stashShare({ text, mode: 'session', sessionId: id });
              setOpenTarget(id); setNote('تم الإرسال ✓'); setStage('done');
            }}>
              <option value="">أو اختار جلسة تانية…</option>
              {sessions.filter((x) => !hidden.includes(x.id)).map((x) => (
                <option key={x.id} value={x.id}>{x.title || 'بدون عنوان'}</option>
              ))}
            </select>
          ) : null}
          {quickErr ? <p className="share-err">{quickErr}</p> : null}
          <button className="btn primary qshare-send" disabled={sending} onClick={() => void quickSend()}>
            {sending ? '…' : 'إرسال'}
          </button>
        </div>
      </div>
    );
  }

  if (filesMode) {
    const needle = q.trim().toLowerCase();
    const list = sessions.filter((x) => !needle || (x.title ?? '').toLowerCase().includes(needle));
    return (
      <div className="sharewrap">
        <div className="sharecard">
          <div className="share-h">
            <span className="chip gold">{media.length > 1 ? media.length + ' مرفقات' : 'مرفق مشارَك'}</span>
            <button className="share-x" onClick={cancelShare} aria-label="إلغاء">✕</button>
          </div>
          <div className="share-files">
            {media.map((m, i) => (
              <div key={i} className="share-file">
                {m.type.startsWith('image/') && m.url
                  ? <img src={m.url} alt={m.name} />
                  : <span className="share-fic">{m.type.startsWith('video/') ? '🎬' : m.type.startsWith('audio/') ? '🎙️' : '📎'}</span>}
                <div className="share-fmeta"><b>{m.name}</b><span>{fmtSize(m.size)}</span></div>
              </div>
            ))}
          </div>
          <button className="btn primary share-btn" onClick={() => goWith('/')}>+ إرسال في جلسة جديدة</button>
          <p className="share-prev" style={{ margin: '12px 0 6px' }}>أو اختار جلسة جارية/سابقة:</p>
          <input className="share-input" placeholder="ابحث في الجلسات..." value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="share-list">
            {list.length === 0 && <p className="share-prev" style={{ margin: 0 }}>لا توجد جلسات.</p>}
            {list.slice(0, 20).map((x) => (
              <button key={x.id} className="share-row" onClick={() => goWith('/session/?id=' + encodeURIComponent(x.id))}>
                <b>{x.title || 'بدون عنوان'}</b>
                <span className="share-meta"><span>{x.rounds} جولات · {fmt(x.updated_at ?? x.created_at)}</span></span>
                {x.id === recentId && <span className="chip gold" style={{ alignSelf: 'flex-start', marginTop: 4 }}>آخر جلسة</span>}
              </button>
            ))}
          </div>
          <button className="btn ghost share-btn" onClick={cancelShare}>إلغاء</button>
        </div>
      </div>
    );
  }

  if (!route) {
    return (
      <div className="sharewrap">
        <div className="sharecard"><p className="share-prev">جارٍ تجهيز المشاركة…</p></div>
      </div>
    );
  }

  const effectiveKind = resolveKind(choice, route.link);
  // سطر المعاينة: القالب اللي هيتطبق (مش كلامه، عشان ما يتكررش في الخانة)
  const firstLine = effectiveKind
    ? TEMPLATE_BY_KIND[effectiveKind].split('\n')[0]
    : route.mode === 'user'
      ? route.prompt.split('\n')[0]
      : 'الرابط لوحده، من غير قالب.';

  return (
    <div className="sharewrap">
      <div className="sharecard">
        <div className="share-h">
          <span className="chip gold">{route.mode === 'user' ? 'كلامك كما هو' : KIND_LABEL[route.kind ?? 'article']}</span>
          {route.link && <span className="share-link" dir="ltr">{shortLink(route.link)}</span>}
        </div>

        {stage === 'done' ? (
          <div className="share-done">
            <span className="tick" aria-hidden>✓</span>
            <b>تم</b>
            <p className="share-prev" style={{ margin: 0, textAlign: 'center' }}>
              {note ?? 'تم الإرسال ✓'}
            </p>
            {openTarget ? (
              <button className="btn ghost share-btn" onClick={() => {
                const d = new URLSearchParams(window.location.search).get('demo') === '1';
                window.location.replace(`/session/?id=${encodeURIComponent(openTarget)}&autosend=1&share=1${d ? '&demo=1' : ''}`);
              }}>فتح الجلسة</button>
            ) : null}
            <button className="btn ghost share-btn" onClick={backOut}>رجوع للتطبيق</button>
          </div>
        ) : stage === 'list' ? (
          <>
            <p className="share-prev">اختار الجلسة اللي الرابط يروح لها:</p>
            <div className="share-list">
              {sessions.length === 0 && <p className="share-prev" style={{ margin: 0 }}>لا توجد جلسات بعد.</p>}
              {sessions.map((s) => {
                const locked = hidden.includes(s.id) && !lock.unlocked;
                const ovRow: any = overview[s.id];
                const isDone = s.status === 'done' || !!ovRow?.decided;
                return (
                  <button key={s.id} className={`share-row${locked ? ' locked' : ''}${isDone ? ' done' : ''}`} onClick={() => pick(s)}>
                    <b>{locked ? '🔒 جلسة خاصة' : (s.title || 'بدون عنوان')}</b>
                    {locked ? (
                      <span>افتح بالبصمة أو PIN لعرض العنوان</span>
                    ) : (
                      <span className="share-meta">
                        <StateBadge overview={overview[s.id]} status={s.status} compact />
                        <span>{s.rounds} جولات · {s.member_keys.length} أعضاء · {fmt(s.updated_at ?? s.created_at)}</span>
                      </span>
                    )}
                    {!locked && s.id === recentId && <span className="chip gold" style={{ alignSelf: 'flex-start', marginTop: 4 }}>آخر جلسة</span>}
                  </button>
                );
              })}
            </div>
            <button className="btn ghost share-btn" onClick={() => setStage('pick')}>رجوع</button>
          </>
        ) : (
          <>
            <p className="share-prev">{firstLine}</p>

            <div className="share-chips" role="radiogroup" aria-label="اقتراح سريع">
              {CHOICES.map((c) => {
                const on = choice === c.key;
                return (
                  <button key={c.key} type="button" role="radio" aria-checked={on}
                          className={`share-chip${on ? ' on' : ''}`}
                          onClick={() => setChoice(on && c.key !== 'none' ? 'none' : c.key)}>
                    {c.label}
                  </button>
                );
              })}
            </div>

            <textarea
              className="share-input"
              rows={1}
              value={custom}
              placeholder="سؤال أو توجيه مخصص (اختياري)..."
              onChange={(e) => {
                setCustom(e.target.value);
                const el = e.currentTarget;
                el.style.height = 'auto';
                el.style.height = Math.min(96, el.scrollHeight) + 'px';
              }}
            />

            <button className="btn primary share-btn" disabled={stage === 'busy'} onClick={startNew}>
              {stage === 'busy' ? 'جارٍ الحفظ…' : 'مشاركة في جلسة جديدة'}
            </button>
            <button className="btn ghost share-btn" disabled={stage === 'busy'} onClick={openList}>
              مشاركة في جلسة جارية
            </button>
            {err && <p className="share-prev" style={{ marginTop: 10, color: 'var(--err, #e06a6a)' }}>{err}</p>}
          </>
        )}
      </div>
    </div>
  );
}
