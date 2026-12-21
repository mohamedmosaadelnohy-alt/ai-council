'use client';
/* الدردشة الجماعية بستايل تليجرام: فقاعات، صورة واسم وتوقيت كل عضو،
   اقتباس لما حد يرد على حد، و«عرض المزيد» للردود الطويلة. */
import { useMemo, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey, MEMBERS } from '@/lib/types';
import { plainText, plainLines, cut } from '@/lib/views';
import type { Msg, Round } from '@/lib/types2';

const time = (iso?: string | null) => {
  if (!iso) return '';
  try { return new Intl.DateTimeFormat('ar-EG', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso)); } catch { return ''; }
};

/** أقرب عضو مذكور في النص (لأجل الاقتباس) */
function quotedMember(text: string, self: string): string | null {
  const t = plainText(text);
  for (const m of MEMBERS) {
    if (m.key === self) continue;
    if (t.includes(m.name) || t.includes(m.ar)) return m.key;
  }
  return null;
}

export function TelegramChat({ rounds, msgs, taskText }: { rounds: Round[]; msgs: Msg[]; taskText: string }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const ordered = useMemo(() => [...msgs].sort((a, b) => (a.captured_at < b.captured_at ? -1 : 1)), [msgs]);
  if (!ordered.length) return <p className="hint" style={{ marginTop: 12 }}>لا ردود بعد.</p>;

  return (
    <div className="tg">
      <div className="tg-head">
        <div className="tg-title">
          <span className="tg-dot" aria-hidden />
          <b>المجلس</b>
          <span className="chip">{ordered.length} {ordered.length === 1 ? "رسالة" : ordered.length === 2 ? "رسالتين" : ordered.length <= 10 ? "رسائل" : "رسالة"}</span>
        </div>
        <p className="tg-sub">{cut(plainText(taskText), 90)}</p>
      </div>

      {ordered.map((m, i) => {
        const mm = memberByKey(m.member_key);
        const r = rounds.find((x) => x.id === m.round_id);
        const prev = ordered[i - 1];
        const newRun = !prev || prev.member_key !== m.member_key;
        const newRound = !prev || prev.round_id !== m.round_id;
        const q = quotedMember(m.content, m.member_key);
        const qMsg = q ? [...ordered].reverse().find((x) => x.member_key === q && x.captured_at < m.captured_at) : null;
        const isOpen = !!open[m.id];
        return (
          <div key={m.id}>
            {newRound && (
              <div className="tg-sep"><span>{r?.kind === 'round0' ? 'الطرح الأول' : r?.kind === 'final' ? 'قرار الحسم' : `الجولة ${(r?.idx ?? 0) + 1}`}</span></div>
            )}
            <div className={`tg-msg${newRun ? ' run' : ''}`} style={{ ['--mc' as any]: mm?.color ?? 'var(--gold)' }}>
              <div className="tg-av">
                {newRun ? <span className="tg-avb"><MemberLogo k={m.member_key} size={18} /></span> : null}
              </div>
              <div className="tg-bubble">
                {newRun && (
                  <div className="tg-name">
                    <b>{mm?.name ?? m.member_key}</b>
                    <span className="tg-tag">{mm?.tag}</span>
                    <span className="tg-time">{time(m.captured_at)}</span>
                  </div>
                )}
                {qMsg && (
                  <div className="tg-quote" style={{ ['--qc' as any]: memberByKey(qMsg.member_key)?.color ?? 'var(--gold)' }}>
                    <b>{memberByKey(qMsg.member_key)?.name}</b>
                    <span>{cut(plainText(qMsg.content), 70)}</span>
                  </div>
                )}
                <p className={`tg-tx${isOpen ? ' open' : ''}`}>{plainLines(m.content)}</p>
                {plainLines(m.content).length > 260 && (
                  <button className="tg-more" onClick={() => setOpen((o) => ({ ...o, [m.id]: !isOpen }))}>
                    {isOpen ? 'عرض أقل' : 'عرض المزيد'}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
