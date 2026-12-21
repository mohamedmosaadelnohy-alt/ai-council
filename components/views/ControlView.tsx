'use client';
/* مركز التحكم: شاشة واحدة — حالة كل عضو، نسبة التوافق الكلية، وأزرار الجولات.
   كل الأزرار بتستخدم آليات المشروع نفسها (addRound / buildReport) وبتتنفّذ من صفحة الجلسة،
   والقراءة كلها من بيانات الجلسة على الجهاز. */
import { useMemo } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { compat } from '@/lib/views';
import type { Answer } from '@/lib/views';
import type { Job } from '@/lib/types2';

type Tone = 'ok' | 'wait' | 'bad';

const STATE_LABEL: Record<Tone, string> = { ok: 'ردّ', wait: 'لسه', bad: 'تعطّل' };

function stateOf(key: string, answers: Answer[], jobs: Job[], roundId: string | null): { label: string; tone: Tone } {
  if (answers.some((a) => a.member === key)) return { label: STATE_LABEL.ok, tone: 'ok' };
  const j = jobs.find((x) => x.member_key === key && (!roundId || x.round_id === roundId));
  if (j && (j.status === 'failed' || j.status === 'needs_human' || j.status === 'cancelled')) return { label: STATE_LABEL.bad, tone: 'bad' };
  if (j?.status === 'running') return { label: 'لسه · يكتب', tone: 'wait' };
  if (j?.status === 'queued') return { label: 'لسه · في الطابور', tone: 'wait' };
  return { label: STATE_LABEL.wait, tone: 'wait' };
}

export function ControlView({ memberKeys, answers, jobs, roundId, roundIdx, roundsTotal, decided, canNext, canFinal, busy, offline, onNext, onExtra, onFinal }: {
  memberKeys: string[];
  answers: Answer[];
  jobs: Job[];
  roundId: string | null;
  roundIdx: number;
  roundsTotal: number;
  decided: boolean;
  canNext: boolean;
  canFinal: boolean;
  busy: boolean;
  offline: boolean;
  onNext: () => void;
  onExtra: () => void;
  onFinal: () => void;
}) {
  const c = useMemo(() => compat(answers), [answers]);
  const rows = memberKeys.map((k) => ({ k, m: memberByKey(k), st: stateOf(k, answers, jobs, roundId) }));
  const answered = rows.filter((r) => r.st.tone === 'ok').length;
  const blocked = busy || offline;

  return (
    <section className="ctl">
      <header className="ctl-top">
        <h3>مركز التحكم</h3>
        <span className="chip num" dir="ltr">{answered} / {memberKeys.length}</span>
        <span style={{ flex: 1 }} />
        <span className="chip">{decided ? 'الجلسة محسومة' : 'جارية'}</span>
      </header>

      <div className="ctl-block">
        <div className="ctl-block-h"><b>حالة الأعضاء</b><span className="chip">{answers.length ? 'ردود الجولة الحالية' : 'مفيش ردود لسه'}</span></div>
        <ul className="ctl-list">
          {rows.map(({ k, m, st }) => (
            <li key={k} className="ctl-row" style={{ ['--mc' as any]: m?.color ?? 'var(--gold)' }}>
              <span className="ctl-logo"><MemberLogo k={k} size={17} /></span>
              <b>{m?.name ?? k}</b>
              <span className="ctl-tag">{m?.tag ?? ''}</span>
              <span style={{ flex: 1 }} />
              <span className={`ctl-state ${st.tone}`}>{st.label}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="ctl-block">
        <div className="ctl-block-h">
          <b>نسبة التوافق</b>
          <span className="chip">تقدير محلي</span>
          <span style={{ flex: 1 }} />
          <span className="ctl-pct num" dir="ltr">{c.pct}%</span>
        </div>
        <div className="ctl-track"><span style={{ width: `${c.pct}%` }} /></div>
        <p className="ctl-cap">
          <span className="num" dir="ltr">{c.shared}</span> نقطة مشتركة من <span className="num" dir="ltr">{c.total}</span> — محسوبة من تشابه نصوص الردود، مش نسبة من السيرفر.
        </p>
      </div>

      <div className="ctl-block">
        <div className="ctl-block-h">
          <b>الجولات</b>
          <span className="chip num" dir="ltr">{roundIdx + 1} / {roundsTotal}</span>
        </div>
        <div className="ctl-btns">
          <button className="btn primary ctl-btn" disabled={!canNext || blocked} onClick={onNext}>
            جولة تالية
            <small>{canNext ? 'تفتح الجولة اللي بعدها' : 'لسه فيه عضو ما ردّ'}</small>
          </button>
          <button className="btn ctl-btn" disabled={blocked} onClick={onExtra}>
            جولة إضافية
            <small>جولة زيادة بنفس الأعضاء</small>
          </button>
          <button className="btn ctl-btn" disabled={blocked || !canFinal} onClick={onFinal}>
            التقرير النهائي
            <small>{canFinal ? 'يتجمّع من ردود الجلسة' : 'بعد ما جولة تكمّل'}</small>
          </button>
        </div>
        <p className="ctl-cap">الأزرار بتستخدم آليات الجلسة الموجودة (نفس اللي في «جولة جديدة / توجيه»)، ومفيش أي طلب جديد للسيرفر من الشاشة دي.</p>
      </div>
    </section>
  );
}
