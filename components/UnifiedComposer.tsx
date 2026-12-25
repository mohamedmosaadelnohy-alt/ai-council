'use client';
/* ================= v60: شريط الإدخال الموحّد (UnifiedComposer) =================
   مكوّن واحد للشاشتين: بدء جلسة جديدة (app/page.tsx) وشات تليجرام (TelegramChat.tsx).

   الترتيب من اليمين للشمال (RTL):
     [ الزر الدائري: ➤ إرسال / 🎙️ مايك / 🎥 كاميرا ] [ كبسولة: 📎 إرفاق + خانة نص + @اسم ] [ ☰ أدوات المجلس ]

   v60:
   - الزر الدائري: فاضي (مفيش نص ومفيش مرفق) = مايك أو كاميرا.
     ضغطة قصيرة تبدّل بينهم زي تليجرام، وضغطة مطوّلة (٣٠٠ms) تسجّل صوت أو تفتح الكاميرا.
     أول حرف أو أول مرفق يحوّله فورًا لزر إرسال ➤.
   - تسجيل صوتي حقيقي (MediaRecorder) بمؤقت حي + إلغاء/إرسال.
   - كاميرا حقيقية (getUserMedia): صورة أو فيديو قصير (١٥ ث) بمعاينة حية.
   - 📎: الملفات المختارة بترجع للشاشة بـblob عشان تترفع فعليًا (مش معاينة بس).
   - القوائم (📎/☰) بتقلب اتجاهها تلقائيًا لو المساحة فوق أقل من ارتفاعها، وخلفيتها شبه مصمتة.
   - صفر لمس في التوجيه: نفس `targets` ونفس onSubmit زي v59 بالحرف.
   ================================================================================ */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MemberLogo } from '@/components/MemberLogo';
import { fmtDur, transcribe } from '@/lib/media';

export type UCMember = { key: string; name: string; ar?: string; color?: string };
export type UCPick = {
  id: string; name: string; size: number; kind: 'image' | 'video' | 'file' | 'audio';
  url?: string; blob?: Blob; mime?: string; duration?: number;
};

const MAX_LINES = 4;
const MAX_FILES = 6;
/* v64: المشغّل بيرفع لحد ٥ صور للجولة — فبنمنع أكتر من ٥ صور في الرسالة الواحدة */
const MAX_IMAGES = 5;
const LONG_PRESS = 300;      // ms: أقل من كده = تبديل، أكتر = تسجيل/كاميرا
const CAM_MAX_SEC = 15;

/* v61: كاميرا خلفية افتراضيًا، وآخر اختيار بيتحفظ على الجهاز */
type CamFacing = 'environment' | 'user';
const FACING_KEY = 'ai-council-cam-facing';
function savedFacing(): CamFacing {
  try { return localStorage.getItem(FACING_KEY) === 'user' ? 'user' : 'environment'; }
  catch { return 'environment'; }
}
function saveFacing(f: CamFacing) {
  try { localStorage.setItem(FACING_KEY, f); } catch { /* ignore */ }
}

function bytes(n: number): string {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function audioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const m of list) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch { /* ignore */ }
  }
  return '';
}

export function UnifiedComposer({
  value, onChange, onSubmit, placeholder, busy, offline, sendDisabled,
  members = [], targets = [], onTargets, onFinal, onSettings, settingsLabel,
  top, sendOnEnter = false, autoMention = false, variant = 'home', textDir = 'rtl' as 'rtl' | 'auto',
  sendLabel = 'إرسال', inputId, inputRef, autoFocus, minTargets = 0,
  onVoice, seed, onLinkSession, onUnlinkSession, linkedLabel
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (text: string, targets: string[], files: UCPick[]) => Promise<void> | void;
  placeholder?: string;
  busy?: boolean;
  offline?: boolean;
  sendDisabled?: boolean;
  members?: UCMember[];
  targets?: string[];
  onTargets?: (keys: string[]) => void;
  onFinal?: () => void;
  onSettings?: () => void;
  settingsLabel?: string;
  top?: React.ReactNode;
  sendOnEnter?: boolean;
  autoMention?: boolean;
  variant?: 'chat' | 'home';
  /** v65-18: اتجاه نص الخانة — 'auto' في الشات عشان المؤشر ما يعلقش على @ */
  textDir?: 'rtl' | 'auto';
  sendLabel?: string;
  inputId?: string;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
  autoFocus?: boolean;
  /** أقل عدد مستهدفين مسموح بيهم (شاشة البدء: الجلسة محتاجة عضويّن على الأقل) */
  minTargets?: number;
  /** v60: لو موجودة، الملاحظة الصوتية تتسلّم للشاشة (رفع + تفريغ + إرسال).
      لو مش موجودة (شاشة البدء)، بنفرّغها هنا ونحط النص في الخانة. */
  onVoice?: (blob: Blob, secs: number) => Promise<void> | void;
  /** v62: ملفات جاهزة (مثل مشاركة أندرويد) تتضاف لمعاينة المرفقات أول ما الشريط يفتح */
  seed?: { name: string; size: number; blob: Blob; mime?: string }[];
  /** v63: «ربط جلسة سابقة» من قائمة ☰ */
  onLinkSession?: () => void;
  /** v63: إلغاء الربط من نفس القائمة */
  onUnlinkSession?: () => void;
  /** v63: اسم الجلسة المربوطة دلوقتي (بيبان جنب البند) */
  linkedLabel?: string | null;
}) {
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const imgRef = useRef<HTMLInputElement | null>(null);
  const vidRef = useRef<HTMLInputElement | null>(null);
  const docRef = useRef<HTMLInputElement | null>(null);
  const urlsRef = useRef<string[]>([]);
  const [files, setFiles] = useState<UCPick[]>([]);
  const [menu, setMenu] = useState<'none' | 'attach' | 'tools'>('none');
  const [hint, setHint] = useState<string | null>(null);

  /* ---------- v60: الزر الدائري (مايك/كاميرا/إرسال) ---------- */
  const [mode, setMode] = useState<'mic' | 'cam'>('mic');
  const [rec, setRec] = useState<'idle' | 'rec' | 'work'>('idle');
  const [secs, setSecs] = useState(0);
  const [recErr, setRecErr] = useState<string | null>(null);
  const recRef = useRef<{ mr: MediaRecorder | null; chunks: Blob[]; stream: MediaStream | null; timer: number; started: number }>({ mr: null, chunks: [], stream: null, timer: 0, started: 0 });
  const pressRef = useRef<{ long: boolean; timer: number }>({ long: false, timer: 0 });

  /* ---------- v60: الكاميرا ---------- */
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const camRecRef = useRef<{ mr: MediaRecorder | null; chunks: Blob[]; timer: number; started: number }>({ mr: null, chunks: [], timer: 0, started: 0 });
  const [cam, setCam] = useState<{ open: boolean; kind: 'photo' | 'video'; err: string | null; rec: boolean; secs: number; ready: boolean; facing: CamFacing }>({ open: false, kind: 'photo', err: null, rec: false, secs: 0, ready: false, facing: 'environment' });
  /* v64: زوم الكاميرا — حقيقي بـapplyConstraints لو الجهاز يدعمه، وإلا زوم رقمي وقت الالتقاط */
  const [camZoom, setCamZoom] = useState(1);
  /* v64.1: الكاميرا بتترسم في portal على body — عشان تطلع فوق هيدر الشات (stacking context) */
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const camNativeRef = useRef(false);

  /* ---------- v60: اتجاه القائمة (فوق/تحت) ---------- */
  const popRef = useRef<HTMLDivElement | null>(null);
  const [popDown, setPopDown] = useState(variant === 'home');

  useEffect(() => {
    try {
      const m = localStorage.getItem('ai-council-uc-mode');
      if (m === 'cam' || m === 'mic') setMode(m);
    } catch { /* ignore */ }
  }, []);

  function setModeAndSave(m: 'mic' | 'cam') {
    setMode(m);
    try { localStorage.setItem('ai-council-uc-mode', m); } catch { /* ignore */ }
  }

  /* الخانة تتمدد لحد ٤ سطور، وبعدها سكرول داخلي (نفس أسلوب تليجرام) */
  const grow = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    const cs = window.getComputedStyle(el);
    const lh = parseFloat(cs.lineHeight) || 20;
    const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const max = Math.round(lh * MAX_LINES + pad);
    el.style.height = 'auto';
    const h = Math.min(el.scrollHeight, max);
    el.style.height = `${h}px`;
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  }, []);

  useEffect(() => { grow(taRef.current); }, [value, grow]);

  useEffect(() => {
    if (!autoFocus) return;
    const t = window.setTimeout(() => taRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [autoFocus]);

  // تنظيف روابط المعاينة والمايك/الكاميرا عند الخروج
  useEffect(() => () => {
    urlsRef.current.forEach((u) => { try { URL.revokeObjectURL(u); } catch { /* ignore */ } });
    stopStream(recRef.current.stream);
    stopStream(camStreamRef.current);
    if (recRef.current.timer) window.clearInterval(recRef.current.timer);
    if (camRecRef.current.timer) window.clearInterval(camRecRef.current.timer);
  }, []);

  /* v64.1: نخفي هيدر الشات والشريط السفلي وقت فتح الكاميرا عشان تبقى ملء الشاشة */
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.body.classList.toggle('cam-open', cam.open);
    return () => { document.body.classList.remove('cam-open'); };
  }, [cam.open]);

  /* v64: منع الخروج المفاجئ — زر الرجوع والكاميرا مفتوحة يقفل الكاميرا بدل ما يخرج من الصفحة */
  useEffect(() => {
    if (!cam.open) return;
    let pushed = false;
    try { window.history.pushState({ ucCam: 1 }, ''); pushed = true; } catch { /* ignore */ }
    const onPop = () => { closeCam(); };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (pushed) { try { if ((window.history.state as { ucCam?: number } | null)?.ucCam) window.history.back(); } catch { /* ignore */ } }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cam.open]);

  /* ---------- الملفات ---------- */
  function addFiles(list: FileList | null) {
    if (!list || !list.length) return;
    const next: UCPick[] = [];
    Array.from(list).slice(0, MAX_FILES).forEach((f, i) => {
      const kind: UCPick['kind'] = f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'file';
      let url: string | undefined;
      try { url = URL.createObjectURL(f); urlsRef.current.push(url); } catch { url = undefined; }
      next.push({ id: `f-${Date.now()}-${i}`, name: f.name, size: f.size, kind, url, blob: f, mime: f.type });
    });
    /* v64: سقف ٥ صور في الرسالة الواحدة (حد المشغّل)، والباقي على MAX_FILES */
    const merged = [...files, ...next];
    const images = merged.filter((x) => x.kind === 'image').slice(0, MAX_IMAGES);
    const keep: UCPick[] = [];
    let imgLeft = images.length;
    for (const it of merged) {
      if (it.kind === 'image') { if (imgLeft > 0) { keep.push(it); imgLeft -= 1; } }
      else if (keep.length < MAX_FILES) keep.push(it);
    }
    if (images.length < merged.filter((x) => x.kind === 'image').length) {
      setHint(`أقصى ٥ صور في الرسالة الواحدة — الباقي ما اتحمّلش.`);
    }
    setFiles(keep.slice(0, MAX_FILES));
    setMenu('none');
    if (imgRef.current) imgRef.current.value = '';
    if (vidRef.current) vidRef.current.value = '';
    if (docRef.current) docRef.current.value = '';
  }

  function addPick(p: Omit<UCPick, 'id'>) {
    const item: UCPick = { ...p, id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` };
    setFiles((cur) => {
      const merged = [...cur, item];
      if (merged.filter((x) => x.kind === 'image').length > MAX_IMAGES) {
        setHint(`أقصى ٥ صور في الرسالة الواحدة.`);
        return cur;
      }
      return merged.slice(0, MAX_FILES);
    });
  }

  /* v62: ملفات مشاركة أندرويد تتحول لعناصر معاينة مرة واحدة بس */
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !seed?.length) return;
    seeded.current = true;
    seed.forEach((f) => {
      const mime = f.mime || f.blob.type || '';
      const kind: UCPick['kind'] = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'file';
      let url: string | undefined;
      try { url = URL.createObjectURL(f.blob); urlsRef.current.push(url); } catch { url = undefined; }
      addPick({ name: f.name, size: f.size, kind, url, blob: f.blob, mime });
    });
    setHint(null);
  }, [seed]);

  function dropFile(id: string) {
    setFiles((cur) => {
      const f = cur.find((x) => x.id === id);
      if (f?.url) {
        try { URL.revokeObjectURL(f.url); } catch { /* ignore */ }
        urlsRef.current = urlsRef.current.filter((u) => u !== f.url);
      }
      return cur.filter((x) => x.id !== id);
    });
  }

  /* ---------- تسجيل صوتي ---------- */
  function stopStream(s: MediaStream | null) {
    try { s?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
  }

  async function startRec() {
    if (rec !== 'idle' || busy || offline) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setHint('المتصفح ده مش بيدعم التسجيل — جرّب كروم أو افتح الموقع على https.');
      return;
    }
    setRecErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = audioMime();
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      mr.start(250);
      const started = Date.now();
      const timer = window.setInterval(() => setSecs(Math.round((Date.now() - started) / 1000)), 250);
      recRef.current = { mr, chunks, stream, timer, started };
      setSecs(0);
      setRec('rec');
      try { navigator.vibrate?.(12); } catch { /* ignore */ }
    } catch (e) {
      const name = (e as { name?: string })?.name ?? '';
      setHint(name === 'NotAllowedError' ? 'المايك مقفول — اسمح للميكروفون من إعدادات المتصفح.' : 'مش قادر أفتح المايك على الجهاز ده.');
      setRec('idle');
    }
  }

  function cancelRec() {
    const r = recRef.current;
    if (r.timer) window.clearInterval(r.timer);
    try { r.mr?.state !== 'inactive' && r.mr?.stop(); } catch { /* ignore */ }
    stopStream(r.stream);
    recRef.current = { mr: null, chunks: [], stream: null, timer: 0, started: 0 };
    setRec('idle'); setSecs(0);
  }

  async function sendRec() {
    const r = recRef.current;
    if (!r.mr) return;
    if (r.timer) window.clearInterval(r.timer);
    const total = Math.max(1, Math.round((Date.now() - r.started) / 1000));
    const blob = await new Promise<Blob>((resolve) => {
      const mr = r.mr!;
      mr.onstop = () => resolve(new Blob(r.chunks, { type: mr.mimeType || 'audio/webm' }));
      try { if (mr.state !== 'inactive') mr.stop(); else resolve(new Blob(r.chunks, { type: mr.mimeType || 'audio/webm' })); }
      catch { resolve(new Blob(r.chunks, { type: 'audio/webm' })); }
    });
    stopStream(r.stream);
    recRef.current = { mr: null, chunks: [], stream: null, timer: 0, started: 0 };
    if (!blob.size) { setRec('idle'); setSecs(0); setHint('التسجيل فاضي — جرّب تاني.'); return; }
    setRec('work');
    setHint(null);
    try {
      if (onVoice) {
        await onVoice(blob, total);
      } else {
        /* شاشة البدء: بنفرّغ الصوت ونحط النص في الخانة، والمستخدم يبعت الجلسة بنفسه */
        const t = await transcribe(blob);
        if (t.ok && t.text) onChange((value ? value.trim() + ' ' : '') + t.text);
        else setHint(`تعذّر التفريغ — ${t.error ?? 'جرّب تاني'}`);
      }
    } catch (e) {
      setHint((e as Error).message || 'تعذّر إرسال الملاحظة الصوتية');
    } finally {
      setRec('idle'); setSecs(0);
    }
  }

  /* ---------- الكاميرا (v61: خلفية افتراضيًا + قلب + سيلفي غير معكوس) ---------- */
  async function startStream(kind: 'photo' | 'video', facing: CamFacing): Promise<boolean> {
    stopStream(camStreamRef.current);
    camStreamRef.current = null;
    const want = { video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: kind === 'video' };
    try {
      const stream = await navigator.mediaDevices.getUserMedia(want);
      camStreamRef.current = stream;
      setCam((c) => ({ ...c, ready: true, err: null }));
      window.setTimeout(() => {
        if (camVideoRef.current) { camVideoRef.current.srcObject = stream; void camVideoRef.current.play().catch(() => { /* ignore */ }); }
      }, 30);
      return true;
    } catch (e) {
      const name = (e as { name?: string })?.name ?? '';
      /* لو الجهاز ما عندهوش الكاميرا المطلوبة، نجرب التانية مرة واحدة قبل ما نستسلم */
      const other: CamFacing = facing === 'environment' ? 'user' : 'environment';
      if (name !== 'NotAllowedError' && name !== 'SecurityError') {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: other }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: kind === 'video' });
          camStreamRef.current = stream;
          saveFacing(other);
          setCam((c) => ({ ...c, facing: other, ready: true, err: null }));
          window.setTimeout(() => {
            if (camVideoRef.current) { camVideoRef.current.srcObject = stream; void camVideoRef.current.play().catch(() => { /* ignore */ }); }
          }, 30);
          return true;
        } catch { /* ignore */ }
      }
      setCam((c) => ({ ...c, err: name === 'NotAllowedError' ? 'الكاميرا مقفولة — اسمح للمتصفح بالكاميرا.' : 'مفيش كاميرا متاحة على الجهاز ده.' }));
      return false;
    }
  }

  async function openCam(kind: 'photo' | 'video', facing?: CamFacing) {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setHint('المتصفح ده مش بيدعم الكاميرا — افتح الموقع على https من الموبايل.');
      return;
    }
    const face = facing ?? savedFacing();
    setCamZoom(1); camNativeRef.current = false;
    setCam({ open: true, kind, err: null, rec: false, secs: 0, ready: false, facing: face });
    await startStream(kind, face);
  }

  /* v64: زوم — بنجرب زوم الكاميرا الحقيقي الأول، ولو مش مدعوم بنزوّم الصورة وقت الالتقاط */
  async function applyCamZoom(z: number) {
    const v = Math.max(1, Math.min(4, Number(z) || 1));
    let native = false;
    const track = camStreamRef.current?.getVideoTracks?.()[0];
    if (track) {
      const caps = (track.getCapabilities?.() ?? {}) as { zoom?: { min?: number; max?: number } };
      if (caps.zoom && typeof caps.zoom.max === 'number') {
        const target = Math.min(caps.zoom.max, Math.max(caps.zoom.min ?? 1, v));
        try {
          await track.applyConstraints({ advanced: [{ zoom: target }] } as unknown as MediaTrackConstraints);
          native = true;
        } catch { native = false; }
      }
    }
    camNativeRef.current = native;
    setCamZoom(v);
  }

  /* قلب الكاميرا: بيحفظ الاختيار وبيعيد فتح الستريم بالوش التاني */
  async function flipCam() {
    if (cam.rec) return;
    const next: CamFacing = cam.facing === 'environment' ? 'user' : 'environment';
    saveFacing(next);
    setCamZoom(1); camNativeRef.current = false;
    setCam((c) => ({ ...c, facing: next, ready: false, err: null }));
    await startStream(cam.kind, next);
  }

  function closeCam() {
    const r = camRecRef.current;
    if (r.timer) window.clearInterval(r.timer);
    try { if (r.mr && r.mr.state !== 'inactive') r.mr.stop(); } catch { /* ignore */ }
    camRecRef.current = { mr: null, chunks: [], timer: 0, started: 0 };
    stopStream(camStreamRef.current);
    camStreamRef.current = null;
    camNativeRef.current = false;
    setCamZoom(1);
    setCam({ open: false, kind: 'photo', err: null, rec: false, secs: 0, ready: false, facing: 'environment' });
  }

  async function shoot() {
    const v = camVideoRef.current;
    if (!v) return;
    const w = v.videoWidth || 720;
    const h = v.videoHeight || 720;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    /* السيلفي بيتحفظ زي ما المستخدم شايفه بالظبط (المعاينة الأمامية معكوسة مرآة) */
    if (cam.facing === 'user') { ctx.translate(w, 0); ctx.scale(-1, 1); }
    /* v64: لو الكاميرا ما بتدعمش الزوم الحقيقي، بنقصّ الجزء المزوّم وقت الالتقاط */
    const z = camNativeRef.current ? 1 : camZoom;
    const sw = w / z; const sh = h / z;
    ctx.drawImage(v, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) => cv.toBlob((b) => res(b), 'image/jpeg', 0.9));
    if (!blob) { setCam((c) => ({ ...c, err: 'تعذّر التقاط الصورة' })); return; }
    addPick({ name: `صورة-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.jpg`, size: blob.size, kind: 'image', blob, mime: 'image/jpeg' });
    closeCam();
  }

  function startCamRec() {
    const stream = camStreamRef.current;
    if (!stream) return;
    const mime = typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
    let mr: MediaRecorder;
    try { mr = new MediaRecorder(stream, { mimeType: mime }); }
    catch { try { mr = new MediaRecorder(stream); } catch { setCam((c) => ({ ...c, err: 'التسجيل مش مدعوم على المتصفح ده' })); return; } }
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    mr.start(250);
    const started = Date.now();
    const timer = window.setInterval(() => {
      const s = Math.round((Date.now() - started) / 1000);
      setCam((c) => ({ ...c, secs: s }));
      if (s >= CAM_MAX_SEC) void stopCamRec();
    }, 250);
    camRecRef.current = { mr, chunks, timer, started };
    setCam((c) => ({ ...c, rec: true, secs: 0 }));
  }

  async function stopCamRec() {
    const r = camRecRef.current;
    if (!r.mr) return;
    if (r.timer) window.clearInterval(r.timer);
    const secs = Math.max(1, Math.round((Date.now() - r.started) / 1000));
    const blob = await new Promise<Blob>((resolve) => {
      const mr = r.mr!;
      mr.onstop = () => resolve(new Blob(r.chunks, { type: mr.mimeType || 'video/webm' }));
      try { if (mr.state !== 'inactive') mr.stop(); else resolve(new Blob(r.chunks, { type: 'video/webm' })); }
      catch { resolve(new Blob(r.chunks, { type: 'video/webm' })); }
    });
    camRecRef.current = { mr: null, chunks: [], timer: 0, started: 0 };
    if (blob.size) addPick({ name: `فيديو-${Date.now().toString().slice(-6)}.webm`, size: blob.size, kind: 'video', blob, mime: 'video/webm', duration: secs || undefined });
    closeCam();
  }

  /* ---------- الإرسال ---------- */
  /* v65-10: صور من المعرض لازم تفتح معرض الصور مباشرة (image/* بس) */
  const pickFile = (ref: { current: HTMLInputElement | null }) => {
    const el = ref.current;
    if (!el) return;
    try {
      const anyEl = el as unknown as { showPicker?: () => void };
      if (typeof anyEl.showPicker === 'function') { anyEl.showPicker(); return; }
    } catch { /* fallback */ }
    el.click();
  };
  const canSend = !busy && !offline && !sendDisabled && !(targets.length > 0 && targets.length < minTargets);
  const hasContent = !!value.trim() || files.length > 0;

  async function submit() {
    if (!canSend || !hasContent) return;
    const text = value.trim();
    const sending = files;
    setHint(null);
    /* المعاينة تتنضف فورًا زي تليجرام، وترجع لو الإرسال نفسه فشل */
    setFiles([]);
    urlsRef.current = [];
    try {
      await onSubmit(text, targets, sending);
    } catch (e) {
      console.warn('[v60] send failed:', (e as Error)?.message || e);
      setFiles(sending);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Enter') return;
    const coarse = (() => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return true; } })();
    const mod = e.metaKey || e.ctrlKey;
    if (mod) { e.preventDefault(); void submit(); return; }
    if (!sendOnEnter || e.shiftKey || coarse) return;   // سطر جديد
    e.preventDefault();
    void submit();
  }

  /* ---------- ضغطة قصيرة = تبديل، مطوّلة = تسجيل/كاميرا ---------- */
  function modeDown(e: React.PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pressRef.current.long = false;
    if (pressRef.current.timer) window.clearTimeout(pressRef.current.timer);
    pressRef.current.timer = window.setTimeout(() => {
      pressRef.current.long = true;
      if (mode === 'mic') void startRec();
      else void openCam('photo');
    }, LONG_PRESS);
  }

  function modeUp() {
    if (pressRef.current.timer) window.clearTimeout(pressRef.current.timer);
    pressRef.current.timer = 0;
    if (pressRef.current.long) { pressRef.current.long = false; return; }  // التسجيل/الكاميرا بدأت بالفعل
    setModeAndSave(mode === 'mic' ? 'cam' : 'mic');
    setHint(null);
    try { navigator.vibrate?.(6); } catch { /* ignore */ }
  }

  function modeCancel() {
    if (pressRef.current.timer) window.clearTimeout(pressRef.current.timer);
    pressRef.current.timer = 0;
    pressRef.current.long = false;
  }

  /* @اسم — في الشات عند الشات نفسه (بنفس منطق العزل الحالي)، وهنا لشاشة البدء */
  const acMatch = autoMention ? /@([^@]*)$/.exec(value) : null;
  const acList = (() => {
    if (!acMatch) return [];
    const q = acMatch[1].trim().toLowerCase();
    return members
      .filter((m) => !q || m.name.toLowerCase().startsWith(q) || (m.ar ?? '').startsWith(q) || m.name.toLowerCase().includes(q))
      .slice(0, 5);
  })();

  function pickMention(m: UCMember) {
    onChange(value.replace(/@([^@]*)$/, '@' + m.name + ' '));
    window.setTimeout(() => taRef.current?.focus(), 0);
  }

  const allTargets = members.length > 0 && targets.length === 0;
  function toggleTarget(k: string) {
    const has = targets.includes(k);
    const next = has ? targets.filter((x) => x !== k) : [...targets, k];
    // الإضافة مسموحة دائمًا؛ اللي ممنوع هو النزول تحت الحد الأدنى (شاشة البدء: عضوان)
    if (has && next.length < minTargets) { setHint(`الحد الأدنى ${minTargets} أعضاء في الجلسة.`); return; }
    setHint(null);
    onTargets?.(next);
  }

  const belowMin = targets.length > 0 && targets.length < minTargets;

  const close = () => setMenu('none');

  /* القائمة بتفتح لفوق افتراضيًا، وبس لو المساحة فوق أقل من ارتفاعها بتقلب لتحت.
     في شاشة البدء (الشريط قريب من نص الشاشة) بنفضّل تحت أصلًا. */
  useLayoutEffect(() => {
    if (menu === 'none') return;
    const el = popRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const h = r.height || 220;
    const above = r.top;
    const below = window.innerHeight - r.bottom;
    const want = variant === 'home' ? (below >= h || below >= above) : (above < h + 8 && below > above);
    setPopDown(want);
  }, [menu, variant, members.length]);

  const recLine = rec !== 'idle';

  return (
    <div className={`uc uc-${variant}`} dir="rtl">
      {top}

      {files.length > 0 && (
        <div className="uc-prev" aria-label="معاينة المرفقات">
          {files.map((f) => (
            <div key={f.id} className={`uc-thumb ${f.kind}`} title={f.name}>
              {f.kind === 'image' && f.url
                ? <img src={f.url} alt={f.name} />
                : f.kind === 'video' && f.url
                  ? <video src={f.url} muted playsInline />
                  : f.kind === 'audio'
                    ? <span className="uc-fic" aria-hidden>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12" /><circle cx="12" cy="18" r="3" /><path d="M12 3a4 4 0 0 1 4 4v2" /></svg>
                      </span>
                    : <span className="uc-fic" aria-hidden>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}
                             strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
                      </span>}
              <span className="uc-fname">{f.name}</span>
              {f.kind !== 'image' && f.size ? <span className="uc-fsize">{bytes(f.size)}</span> : null}
              <button type="button" className="uc-x" aria-label={`حذف ${f.name}`} onClick={() => dropFile(f.id)}>×</button>
            </div>
          ))}
        </div>
      )}

      {belowMin && <div className="uc-hint">الحد الأدنى {minTargets} أعضاء في الجلسة.</div>}
      {hint && <div className="uc-hint">{hint}</div>}
      {recErr && <div className="uc-hint">{recErr}</div>}

      {acList.length > 0 && (
        <div className="uc-ac">
          {acList.map((m) => (
            <button key={m.key} type="button" onClick={() => pickMention(m)}>
              <MemberLogo k={m.key} size={13} /><span>{m.name}</span>
            </button>
          ))}
        </div>
      )}

      {recLine ? (
        /* شريط التسجيل: نقطة حمراء + مؤقت حي + إلغاء/إرسال */
        <div className="uc-rec" role="group" aria-label="تسجيل صوتي">
          <span className={`uc-recdot${rec === 'rec' ? ' on' : ''}`} aria-hidden />
          <span className="uc-rect" dir="ltr">{fmtDur(secs)}</span>
          {rec === 'rec' ? (
            <span className="uc-wav" aria-hidden>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <i key={i} style={{ animationDelay: `${i * 90}ms` }} />)}
            </span>
          ) : (
            <span className="uc-recw">جارٍ رفع الملاحظة وتفريغها…</span>
          )}
          <span style={{ flex: 1 }} />
          {rec === 'rec' ? (
            <>
              <button type="button" className="uc-recb" onClick={cancelRec}>إلغاء</button>
              <button type="button" className="uc-recs" onClick={() => void sendRec()} aria-label="إرسال الملاحظة الصوتية">
                <span className="uc-plane" aria-hidden>➤</span>
              </button>
            </>
          ) : <span className="spin" />}
        </div>
      ) : (
        <div className="uc-row">
          {hasContent ? (
            <button type="button" className="uc-send" aria-label={sendLabel} title={sendLabel}
                    disabled={!canSend} onClick={() => void submit()}>
              {busy ? <span className="spin" /> : <span className="uc-plane" aria-hidden>➤</span>}
            </button>
          ) : (
            <button type="button" className={`uc-send uc-mode ${mode}`} aria-label={mode === 'mic' ? 'مايك — ضغطة مطوّلة تسجّل، وضغطة قصيرة تحوّل للكاميرا' : 'كاميرا — ضغطة مطوّلة تفتح الكاميرا، وضغطة قصيرة تحوّل للمايك'}
                    title={mode === 'mic' ? 'اضغط مطوّل للتسجيل · ضغطة قصيرة للكاميرا' : 'اضغط مطوّل للكاميرا · ضغطة قصيرة للمايك'}
                    disabled={busy || offline}
                    onPointerDown={modeDown} onPointerUp={modeUp} onPointerCancel={modeCancel} onPointerLeave={modeCancel}
                    onContextMenu={(e) => e.preventDefault()}>
              {mode === 'mic' ? (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <rect x="9" y="2.5" width="6" height="11.5" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" /><path d="M12 18v3.5" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <rect x="2.5" y="6" width="13.5" height="12" rx="3" /><path d="M16 11l5.5-3.2v8.4L16 13z" />
                </svg>
              )}
            </button>
          )}

          <div className="uc-cap">
            <div className="uc-attwrap">
              <button type="button" className="uc-att" aria-label="إرفاق" aria-expanded={menu === 'attach'}
                      onClick={() => setMenu((m) => (m === 'attach' ? 'none' : 'attach'))}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
                     strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.7-8.7a3.3 3.3 0 0 1 4.7 4.7l-8.7 8.7a1.7 1.7 0 0 1-2.4-2.4l8-8" />
                </svg>
              </button>
              {menu === 'attach' && (
                <>
                  <div className="uc-scrim" onClick={close} />
                  <div className={`uc-pop uc-pop-att${popDown ? ' down' : ''}`} role="menu" ref={popRef}>
                    <button type="button" role="menuitem" onClick={() => pickFile(imgRef)}>
                      <span className="uc-ic" aria-hidden>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
                             strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="8.5" cy="9.5" r="1.6" /><path d="M4 17l5-5 4 4 3-3 4 4" /></svg>
                      </span> صور من المعرض
                    </button>
                    <button type="button" role="menuitem" onClick={() => pickFile(vidRef)}>
                      <span className="uc-ic" aria-hidden>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
                             strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="6" width="13.5" height="12" rx="3" /><path d="M16 11l5.5-3.2v8.4L16 13z" /></svg>
                      </span> فيديو من المعرض
                    </button>
                    <button type="button" role="menuitem" onClick={() => docRef.current?.click()}>
                      <span className="uc-ic" aria-hidden>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
                             strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
                      </span> ملفات وصوت
                    </button>
                    <button type="button" role="menuitem" onClick={() => { close(); void openCam('photo'); }}>
                      <span className="uc-ic" aria-hidden>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
                             strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 8z" /><circle cx="12" cy="13.5" r="3.4" /></svg>
                      </span> كاميرا
                    </button>
                  </div>
                </>
              )}
            </div>

            <textarea ref={(el) => { taRef.current = el; if (inputRef) inputRef.current = el; }}
                      id={inputId} className="uc-in" rows={1} value={value} dir={textDir}
                      spellCheck={false} autoCorrect="off" autoCapitalize="off" enterKeyHint="enter"
                      placeholder={placeholder}
                      onChange={(e) => { onChange(e.target.value); grow(e.target); }}
                      onKeyDown={onKeyDown} />
          </div>

          <div className="uc-toolswrap">
            <button type="button" className="uc-menu-btn" aria-label="أدوات المجلس" aria-expanded={menu === 'tools'}
                    onClick={() => setMenu((m) => (m === 'tools' ? 'none' : 'tools'))}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
                   strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 6.5h16M4 12h16M4 17.5h10" />
              </svg>
            </button>
            {menu === 'tools' && (
              <>
                <div className="uc-scrim" onClick={close} />
                <div className={`uc-pop uc-pop-tools${popDown ? ' down' : ''}`} role="menu" ref={popRef}>
                  {onFinal && (
                    <button type="button" role="menuitem" onClick={() => { close(); onFinal(); }}>
                      <span className="uc-ic" aria-hidden>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
                             strokeLinecap="round" strokeLinejoin="round"><path d="M3 8l4.2 3.2L12 5l4.8 6.2L21 8l-1.6 10.2H4.6L3 8z" /><path d="M4.6 18.2h14.8" /></svg>
                      </span> حسم الرئيس
                    </button>
                  )}
                  {members.length > 0 && onTargets && (
                    <div className="uc-tblock">
                      <span className="uc-lbl">المستهدف</span>
                      <div className="uc-tchips">
                        <button type="button" className={allTargets ? 'on' : ''} onClick={() => onTargets([])}>المجلس</button>
                        {members.map((m) => (
                          <button key={m.key} type="button" className={targets.includes(m.key) ? 'on' : ''}
                                  style={{ ['--mc' as string]: m.color ?? 'var(--gold)' }}
                                  onClick={() => toggleTarget(m.key)}>
                            <MemberLogo k={m.key} size={12} /><span>{m.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {onLinkSession && (
                    <>
                      <button type="button" role="menuitem" className="uc-linkbtn" onClick={() => { close(); onLinkSession(); }}>
                        <span className="uc-ic" aria-hidden>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
                               strokeLinecap="round" strokeLinejoin="round"><path d="M10 13.5a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 0 0-5.7-5.7L11.4 6.4" /><path d="M14 10.5a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 0 0 5.7 5.7l1.2-1.2" /></svg>
                        </span> <span className="uc-linktxt">ربط جلسة سابقة</span>
                      </button>
                      {linkedLabel ? (
                        <div className="uc-linkrow">
                          <span className="uc-linknow" title={linkedLabel}>{linkedLabel}</span>
                          {onUnlinkSession && (
                            <button type="button" className="uc-unlink" onClick={() => { onUnlinkSession(); close(); }}>إلغاء الربط</button>
                          )}
                        </div>
                      ) : null}
                    </>
                  )}
                  {onSettings && (
                    <button type="button" role="menuitem" onClick={() => { close(); onSettings(); }}>
                      <span className="uc-ic" aria-hidden>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}
                             strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
                      </span> {settingsLabel ?? 'إعدادات الجلسة'}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* v61: مداخل منفصلة — صور image/* وفيديو video/* وملفات/صوت، وكلها **من غير capture**
          (وجود capture أو خلط الأنواع بيخلّي أندرويد يفتح منتقي الملفات/الكاميرا بدل معرض الصور). */}
      {/* v65-11: «صور من المعرض» صور فقط بصيغ صريحة — مفيش video/* ولا audio/* ولا capture،
          وزر المستندات ليه input منفصل، فـأندرويد ما يعرضش المسجل أبدًا. */}
      <input ref={imgRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden
             onChange={(e) => addFiles(e.target.files)} />
      <input ref={vidRef} type="file" accept="video/mp4,video/quicktime,video/webm" multiple hidden
             onChange={(e) => addFiles(e.target.files)} />
      <input ref={docRef} type="file" accept=".pdf,.doc,.docx,.txt,.csv,.xlsx,.zip" multiple hidden
             onChange={(e) => addFiles(e.target.files)} />

      {/* ---------- v61: شيت الكاميرا (شاتر عالي التباين + قلب كاميرا + سيلفي غير معكوس) ---------- */}
      {cam.open && mounted ? createPortal(
        <div className="uc-camwrap" role="dialog" aria-label="الكاميرا">
          <div className="uc-cam">
            <div className="uc-cam-head">
              <span>{cam.kind === 'photo' ? 'كاميرا · صورة' : 'كاميرا · فيديو قصير'}</span>
              <span className="uc-camface">{cam.facing === 'environment' ? 'خلفية' : 'أمامية'}</span>
              <button type="button" className="uc-camx" onClick={closeCam} aria-label="إغلاق">✕</button>
            </div>
            {cam.err ? (
              <div className="uc-camerr">{cam.err}</div>
            ) : (
              <>
                <video ref={camVideoRef} className={`uc-camv${cam.facing === 'user' ? ' mirror' : ''}`} playsInline muted autoPlay
                       style={camZoom > 1 && !camNativeRef.current
                         ? { transform: `scale(${camZoom})${cam.facing === 'user' ? ' scaleX(-1)' : ''}` }
                         : undefined} />
                {cam.rec && <div className="uc-camrec"><span className="uc-recdot on" aria-hidden /> <span dir="ltr">{fmtDur(cam.secs)}</span> / {fmtDur(CAM_MAX_SEC)}</div>}
                <div className="uc-camzoom">
                  <span>×{camZoom.toFixed(1)}</span>
                  <input type="range" min={1} max={4} step={0.5} value={camZoom}
                         onChange={(e) => void applyCamZoom(Number(e.target.value))} aria-label="زوم الكاميرا" />
                </div>
                <div className="uc-cam-bar">
                  <button type="button" className={`uc-camk${cam.kind === 'photo' ? ' on' : ''}`} onClick={() => { closeCam(); void openCam('photo', cam.facing); }}>صورة</button>
                  <button type="button" className={`uc-camk${cam.kind === 'video' ? ' on' : ''}`} onClick={() => { closeCam(); void openCam('video', cam.facing); }}>فيديو</button>
                  {cam.kind === 'photo' ? (
                    <button type="button" className="uc-shutter" aria-label="التقاط" title="التقاط" onClick={() => void shoot()} disabled={!cam.ready} />
                  ) : (
                    <button type="button" className={`uc-shutter rec${cam.rec ? ' on' : ''}`} aria-label={cam.rec ? 'إيقاف التسجيل' : 'ابدأ التسجيل'}
                            onClick={() => (cam.rec ? void stopCamRec() : startCamRec())} disabled={!cam.ready} />
                  )}
                  <button type="button" className="uc-camflip" aria-label="قلب الكاميرا" title="قلب الكاميرا"
                          onClick={() => void flipCam()} disabled={!cam.ready || cam.rec}>
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9}
                         strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M20 11a8 8 0 0 0-13.7-5.3L4 8" /><path d="M4 4.5V8h3.5" />
                      <path d="M4 13a8 8 0 0 0 13.7 5.3L20 16" /><path d="M20 19.5V16h-3.5" />
                    </svg>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      , document.body) : null}
    </div>
  );
}
