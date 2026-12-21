'use client';
/* شريط تبديل الواجهات: ٤ واجهات (الأكثر استخدامًا فعليًا) + «المزيد» بيفرد كل الواجهات.
   التبديل محلي فوري، والعدّاد على الجهاز. الشريط مضغوط عشان الأربع + «المزيد» يركبوا على ٣٦٠px. */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { VIEW_META, viewMeta, DEFAULT_ORDER } from '@/lib/views';
import type { ViewKey } from '@/lib/views';

const num = (n: number) => String(n);

export function ViewSwitcher({ view, onChange, usage }: {
  view: ViewKey;
  onChange: (k: ViewKey) => void;
  usage: Partial<Record<ViewKey, number>>;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // الأربع الأساسية بترتيب ثابت — ممنوع تتطاطى أو تختفي
  const top = DEFAULT_ORDER;
  const inBar = top.includes(view);

  function pick(k: ViewKey) {
    onChange(k);
    setOpen(false);
  }

  const sheet = (
    <div className="vmore-layer" role="dialog" aria-modal="true" aria-label="كل الواجهات">
      <div className="vmore-backdrop" onClick={() => setOpen(false)} />
      <div className="vmore">
        <div className="vmore-h">
          <b>كل الواجهات</b>
          <span className="chip num" dir="ltr">{VIEW_META.length}</span>
          <span style={{ flex: 1 }} />
          <button className="sdrawer-x" aria-label="إغلاق" onClick={() => setOpen(false)}>✕</button>
        </div>
        <div className="vmore-grid">
          {VIEW_META.map((v) => {
            const on = v.key === view;
            const n = usage[v.key] ?? 0;
            return (
              <button key={v.key} className={`vmore-item${on ? ' on' : ''}${v.ready ? '' : ' soon'}`}
                      disabled={!v.ready} onClick={() => pick(v.key)}>
                <b>{v.label}</b>
                <span>{v.ready ? (n > 0 ? `استُخدمت ${num(n)} مرة` : 'لسه ما اتستخدمتش') : 'قريبًا في نفس الدفعة'}</span>
                {on && <span className="vmore-on" aria-hidden>◉</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="vbar compact" role="tablist" aria-label="شكل العرض">
        <div className="vbar-tabs">
          {top.map((k) => {
            const v = viewMeta(k);
            const on = k === view;
            return (
              <button key={k} role="tab" aria-selected={on} className={`vbar-tab${on ? ' on' : ''}`}
                      onClick={() => pick(k)}>{v.short}</button>
            );
          })}
        </div>
        <button className={`vbar-more${inBar ? '' : ' on'}`} aria-haspopup="dialog" aria-label="كل الواجهات"
                title="كل الواجهات" onClick={() => setOpen(true)}>
          {inBar ? 'المزيد' : viewMeta(view).short} <span aria-hidden>▾</span>
        </button>
      </div>
      {open && mounted && createPortal(sheet, document.body)}
    </>
  );
}
