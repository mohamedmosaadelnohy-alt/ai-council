'use client';
/* حاجز أخطاء للواجهات: لو شاشة وقعت، التطبيق كله ما يقعش — رسالة واضحة وزرار إعادة تحميل */
import { Component, type ReactNode } from 'react';

type Props = { children: ReactNode; name?: string; resetKey?: string };
type State = { error: Error | null };

export class ViewBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: unknown) {
    // نسجّل للمطور في الكونسول فقط — بلا أي إرسال خارجي
    try { console.error('[view-boundary]', this.props.name ?? '', error, info); } catch { /* ignore */ }
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  /** إعادة تحميل قوية: نفكّ الـSW ونمسح الكاش ثم نعيد التحميل — للخروج من أي نسخة قديمة عالقة */
  async hardReload() {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if (window.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch { /* ignore */ }
    window.location.reload();
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <section className="card" style={{ marginTop: 12, textAlign: 'center' }} role="alert">
        <h3 style={{ margin: '0 0 6px' }}>تعذّر عرض هذه الشاشة</h3>
        <p className="hint" style={{ margin: '0 0 10px' }}>
          حصل خطأ في {this.props.name ?? 'الشاشة'} نفسه، وباقي الجلسة شغالة عادي. جرّب إعادة التحميل أو بدّل لواجهة تانية.
        </p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="btn small primary" onClick={() => void this.hardReload()}>إعادة تحميل</button>
          <button className="btn small ghost" onClick={() => this.setState({ error: null })}>حاول تاني</button>
        </div>
        <details style={{ marginTop: 10, textAlign: 'start' }}>
          <summary className="hint" style={{ cursor: 'pointer' }}>تفاصيل الخطأ</summary>
          <pre className="hint" style={{ whiteSpace: 'pre-wrap', fontSize: 10.5, marginTop: 6 }}>{String(this.state.error?.message ?? '')}</pre>
        </details>
      </section>
    );
  }
}
