'use client';
/* ================= v59: شريط الإدخال الموحّد (UnifiedComposer) =================
   مكوّن واحد للشاشتين: بدء جلسة جديدة (app/page.tsx) وشات تليجرام (TelegramChat.tsx).

   الترتيب من اليمين للشمال (RTL):
     [ زر الإرسال الدائري ➤ ] [ كبسولة: 📎 إرفاق + خانة نص مرنة + @اسم ] [ ☰ أدوات المجلس ]

   - الإرسال: نفس سلوك كل شاشة بالحرف (onSubmit هو اللي بينفّذ). مفيش أي منطق توجيه هنا:
     المكوّن بيمرّر نفس `targets` اللي بتوصله، والتوجيه الحقيقي في lib/prompt.ts زي ما هو.
   - المرفقات: اختيار من الجهاز + معاينة مصغّرة فوق الخانة + زر × للحذف.
     الرفع على Storage وتشغيل الصوت/الفيديو = v60؛ المكوّن بيبلّغ الشاشة بالمرفقات المختارة.
   - ☰: كل عنصر بيفتح اللي بيخصه فعلًا (حسم الرئيس / اختيار المستهدف / شيت الإعدادات).
   - الخانة بتتمدد لحد ٤ سطور وبعدها سكرول داخلي.
   ================================================================================= */
import { useCallback, useEffect, useRef, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';

export type UCMember = { key: string; name: string; ar?: string; color?: string };
export type UCPick = { id: string; name: string; size: number; kind: 'image' | 'video' | 'file'; url?: string };

const MAX_LINES = 4;
const MAX_FILES = 6;

function bytes(n: number): string {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function UnifiedComposer({
  value, onChange, onSubmit, placeholder, busy, offline, sendDisabled,
  members = [], targets = [], onTargets, onFinal, onSettings, settingsLabel,
  top, sendOnEnter = false, autoMention = false, variant = 'home',
  sendLabel = 'إرسال', inputId, inputRef, autoFocus, minTargets = 0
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
  sendLabel?: string;
  inputId?: string;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
  autoFocus?: boolean;
  /** أقل عدد مستهدفين مسموح بيهم (شاشة البدء: الجلسة محتاجة عضويّن على الأقل) */
  minTargets?: number;
}) {
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const imgRef = useRef<HTMLInputElement | null>(null);
  const docRef = useRef<HTMLInputElement | null>(null);
  const urlsRef = useRef<string[]>([]);
  const [files, setFiles] = useState<UCPick[]>([]);
  const [menu, setMenu] = useState<'none' | 'attach' | 'tools'>('none');
  const [hint, setHint] = useState<string | null>(null);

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

  // تنظيف روابط المعاينة عند الخروج
  useEffect(() => () => { urlsRef.current.forEach((u) => { try { URL.revokeObjectURL(u); } catch { /* ignore */ } }); }, []);

  function addFiles(list: FileList | null) {
    if (!list || !list.length) return;
    const next: UCPick[] = [];
    Array.from(list).slice(0, MAX_FILES).forEach((f, i) => {
      const kind: UCPick['kind'] = f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : 'file';
      let url: string | undefined;
      if (kind !== 'file') {
        try { url = URL.createObjectURL(f); urlsRef.current.push(url); } catch { url = undefined; }
      }
      next.push({ id: `f-${Date.now()}-${i}`, name: f.name, size: f.size, kind, url });
    });
    setFiles((cur) => [...cur, ...next].slice(0, MAX_FILES));
    setHint(null);
    setMenu('none');
    if (imgRef.current) imgRef.current.value = '';
    if (docRef.current) docRef.current.value = '';
  }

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

  const canSend = !busy && !offline && !sendDisabled && !(targets.length > 0 && targets.length < minTargets)
    && (!!value.trim() || files.length > 0);

  async function submit() {
    if (!canSend) return;
    const text = value.trim();
    if (!text && files.length) {
      setHint('المرفق لوحده مش هيتبعت — اكتب نص معاه. رفع المرفقات نفسها بييجي في v60.');
      return;
    }
    setHint(null);
    try {
      await onSubmit(text, targets, files);
      if (files.length) setHint('النص اتبعت — المرفقات لسه في المعاينة (الرفع على Storage في v60).');
    } catch { /* الشاشة بتعرض رسايلها بنفسها */ }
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
                  : <span className="uc-fic" aria-hidden>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}
                           strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
                    </span>}
              <span className="uc-fname">{f.name}</span>
              {f.kind === 'file' && f.size ? <span className="uc-fsize">{bytes(f.size)}</span> : null}
              <button type="button" className="uc-x" aria-label={`حذف ${f.name}`} onClick={() => dropFile(f.id)}>×</button>
            </div>
          ))}
        </div>
      )}

      {belowMin && <div className="uc-hint">الحد الأدنى {minTargets} أعضاء في الجلسة.</div>}
      {hint && <div className="uc-hint">{hint}</div>}

      {acList.length > 0 && (
        <div className="uc-ac">
          {acList.map((m) => (
            <button key={m.key} type="button" onClick={() => pickMention(m)}>
              <MemberLogo k={m.key} size={13} /><span>{m.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className="uc-row">
        <button type="button" className="uc-send" aria-label={sendLabel} title={sendLabel}
                disabled={!canSend} onClick={() => void submit()}>
          {busy ? <span className="spin" /> : <span className="uc-plane" aria-hidden>➤</span>}
        </button>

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
                <div className="uc-pop uc-pop-att" role="menu">
                  <button type="button" role="menuitem" onClick={() => imgRef.current?.click()}>
                    <span className="uc-ic" aria-hidden>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
                           strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="8.5" cy="9.5" r="1.6" /><path d="M4 17l5-5 4 4 3-3 4 4" /></svg>
                    </span> معرض صور وفيديو
                  </button>
                  <button type="button" role="menuitem" onClick={() => docRef.current?.click()}>
                    <span className="uc-ic" aria-hidden>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
                           strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
                    </span> ملفات ومستندات
                  </button>
                </div>
              </>
            )}
          </div>

          <textarea ref={(el) => { taRef.current = el; if (inputRef) inputRef.current = el; }}
                    id={inputId} className="uc-in" rows={1} value={value}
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
              <div className="uc-pop uc-pop-tools" role="menu">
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
                                style={{ ['--mc' as any]: m.color ?? 'var(--gold)' }}
                                onClick={() => toggleTarget(m.key)}>
                          <MemberLogo k={m.key} size={12} /><span>{m.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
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

      <input ref={imgRef} type="file" accept="image/*,video/*" multiple hidden
             onChange={(e) => addFiles(e.target.files)} />
      <input ref={docRef} type="file" multiple hidden onChange={(e) => addFiles(e.target.files)} />
    </div>
  );
}
