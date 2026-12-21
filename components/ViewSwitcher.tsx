'use client';
/* شريط تبديل الواجهات: ٤ واجهات (الأكثر استخدامًا فعليًا) + «المزيد» بيفرد كل الواجهات.
   التبديل محلي فوري، والعدّاد على الجهاز. */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { VIEW_META, viewMeta, topViews } from '@/lib/views';
import type { ViewKey } from '@/lib/views';

const ar = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

export function ViewSwitcher({ view, onChange, usage }: {
  view: ViewKey;
  onChange: (k: ViewKey) => void;
  usage: Partial<Record<ViewKey, number>>;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setMounted(true);
    try { setCollapsed(localStorage.getItem('ai-council-vbar-collapsed') === '1'); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const top = topViews(usage, 4);
  const current = viewMeta(view);

  function pick(k: ViewKey) {
    onChange(k);
    setOpen(false);
  }

  function toggleCollapsed() {
    setCollapsed((v) => {
      const next = !v;
      try { localStorage.setItem('ai-council-vbar-collapsed', next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  }

  const sheet = (
    <div className="vmore-layer" role="dialog" aria-modal="true" aria-label="كل الواجهات">
      <div className="vmore-backdrop" onClick={() => setOpen(false)} />
      <div className="vmore">
        <div className="vmore-h">
          <b>كل الواجهات</b>
          <span className="chip">{ar(VIEW_META.length)}</span>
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
                <span>{v.ready ? (n > 0 ? `استُخدمت ${ar(n)} مرة` : 'لسه ما اتستخدمتش') : 'قريبًا في نفس الدفعة'}</span>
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
      <div className={`vbar${collapsed ? ' compact' : ''}`} role="tablist" aria-label="شكل العرض">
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
        <button className={`vbar-more${collapsed ? ' icon' : ''}`} aria-haspopup="dialog"
                aria-label="كل الواجهات" title="كل الواجهات" onClick={() => setOpen(true)}>
          {collapsed ? '▾' : <>المزيد <span aria-hidden>▾</span></>}
        </button>
        <button className="vbar-toggle" aria-label={collapsed ? 'توسيع شريط الواجهات' : 'طي شريط الواجهات'} onClick={toggleCollapsed}>
          {collapsed ? '‹' : '›'}
        </button>
      </div>
      {open && mounted && createPortal(sheet, document.body)}
    </>
  );
}
