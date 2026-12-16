'use client';
import { useEffect } from 'react';

export function Sheet({ title, onClose, children, closeLabel = 'إغلاق' }: {
  title: string; onClose: () => void; children: React.ReactNode; closeLabel?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="grab" />
        <div className="sheet-head">
          <h3>{title}</h3>
          <button className="btn small ghost x" onClick={onClose} aria-label={closeLabel}>إغلاق</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Confirm({ text, confirmLabel = 'حذف', onConfirm, onClose }: {
  text: string; confirmLabel?: string; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Sheet title="تأكيد" onClose={onClose}>
      <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>{text}</p>
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button className="btn danger" onClick={onConfirm}>{confirmLabel}</button>
        <button className="btn ghost" onClick={onClose}>إلغاء</button>
      </div>
    </Sheet>
  );
}
