'use client';
/* مسرح الصوت: استماع للردود أو للملخص بالتتابع، بتمييز العضو اللي بيتكلم وشريط تقدم.
   الصوت بـWeb Speech API (speechSynthesis) على الجهاز، ولو مش متاح بيشتغل صامت
   بالتمييز والتقدم. مفيش أي طلب سيرفر ولا استهلاك رصيد. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { plainText, summaryText } from '@/lib/views';
import { digestAudio } from '@/lib/digest';
import type { Digest } from '@/lib/digest';
import type { Answer } from '@/lib/views';

type Chunk = { member: string; text: string };

const SUMMARY = '__summary__';

function chunkText(text: string, max = 220): string[] {
  const clean = plainText(text);
  if (!clean) return [];
  const parts = clean.split(/(?<=[.!؟؛])\s+/);
  const out: string[] = [];
  let cur = '';
  for (const p of parts) {
    if (cur && (cur + ' ' + p).length > max) { out.push(cur); cur = p; }
    else cur = cur ? cur + ' ' + p : p;
  }
  if (cur) out.push(cur);
  return out;
}

export function AudioView({ answers, verdict, digest }: { answers: Answer[]; verdict?: string | null; digest?: Digest | null }) {
  const [mode, setMode] = useState<'replies' | 'summary'>('replies');
  const [supported, setSupported] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [idx, setIdx] = useState(0);
  const [prog, setProg] = useState(0);
  const abort = useRef(false);

  useEffect(() => {
    setSupported(typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined');
    return () => { abort.current = true; try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } };
  }, []);

  const names = useMemo(() => Object.fromEntries(answers.map((a) => [a.member, memberByKey(a.member)?.name ?? a.member])), [answers]);

  const chunks = useMemo<Chunk[]>(() => {
    if (mode === 'summary') {
      const fromDigest = digest ? digestAudio(digest) : [];
      const lines = fromDigest.length ? fromDigest : summaryText(answers, names, verdict);
      return lines.flatMap((t) => chunkText(t, 240).map((x) => ({ member: SUMMARY, text: x })));
    }
    return answers.flatMap((a) => chunkText(a.text).map((t) => ({ member: a.member, text: t })));
  }, [mode, answers, names, verdict, digest]);

  const total = chunks.length;
  const pct = total ? Math.round(((idx + (playing ? prog : 0)) / total) * 100) : 0;
  const current = chunks[Math.min(idx, Math.max(0, total - 1))];

  function pickVoice(): SpeechSynthesisVoice | null {
    try {
      return window.speechSynthesis.getVoices().find((v) => (v.lang || '').toLowerCase().startsWith('ar')) ?? null;
    } catch { return null; }
  }

  function say(text: string, onProg: (p: number) => void): Promise<void> {
    return new Promise((resolve) => {
      if (!supported) {
        const ms = Math.min(9000, Math.max(1500, text.length * 24));
        const t0 = Date.now();
        const t = window.setInterval(() => {
          if (abort.current) { window.clearInterval(t); resolve(); return; }
          const p = Math.min(1, (Date.now() - t0) / ms);
          onProg(p);
          if (p >= 1) { window.clearInterval(t); resolve(); }
        }, 120);
        return;
      }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ar-EG';
      u.rate = 1;
      const v = pickVoice();
      if (v) u.voice = v;
      // حرس وقت: لو المتصفح قبل الطلب وسكت (جهاز بدون صوت عربي)، نكمّل بدل ما الواجهة تتعلّق
      let settled = false;
      const finish = () => { if (settled) return; settled = true; window.clearTimeout(watchdog); resolve(); };
      const watchdog = window.setTimeout(finish, Math.max(6000, text.length * 120));
      u.onboundary = (e: SpeechSynthesisEvent) => { if (text.length) onProg(Math.min(0.97, (e.charIndex || 0) / text.length)); };
      u.onend = () => { onProg(1); finish(); };
      u.onerror = () => finish();
      try { window.speechSynthesis.speak(u); } catch { finish(); }
    });
  }

  async function play(from: number) {
    if (!total) return;
    abort.current = false;
    setPlaying(true);
    for (let i = from; i < total; i++) {
      if (abort.current) return;
      setIdx(i); setProg(0);
      await say(chunks[i].text, (p) => { if (!abort.current) setProg(p); });
    }
    if (!abort.current) { setPlaying(false); setIdx(total - 1); setProg(1); }
  }

  function toggle() {
    if (playing) {
      abort.current = true;
      try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
      setPlaying(false);
      return;
    }
    void play(idx);
  }

  function stop() {
    abort.current = true;
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    setPlaying(false);
    setIdx(0);
    setProg(0);
  }

  function switchMode(next: 'replies' | 'summary') {
    stop();
    setMode(next);
  }

  if (!answers.length) return <p className="hint" style={{ marginTop: 12 }}>مفيش ردود تسمعها لسه.</p>;

  const order: string[] = mode === 'summary' ? [SUMMARY] : answers.map((a) => a.member);
  const stateOf = (member: string) => {
    if (!playing && idx === 0 && prog === 0) return 'idle';
    const first = chunks.findIndex((c) => c.member === member);
    const last = chunks.reduce((acc, c, i) => (c.member === member ? i : acc), -1);
    if (first < 0) return 'idle';
    if (idx > last) return 'done';
    if (idx >= first && idx <= last) return 'live';
    return 'idle';
  };

  return (
    <section className="aud">
      <header className="aud-top">
        <h3>مسرح الصوت</h3>
        <div className="aud-modes" role="tablist" aria-label="مصدر الاستماع">
          <button role="tab" aria-selected={mode === 'replies'} className={mode === 'replies' ? 'on' : ''} onClick={() => switchMode('replies')}>الردود</button>
          <button role="tab" aria-selected={mode === 'summary'} className={mode === 'summary' ? 'on' : ''} onClick={() => switchMode('summary')}>الملخص</button>
        </div>
      </header>

      {!supported && (
        <p className="aud-note">الجهاز ده مش بيدعم النطق (speechSynthesis) — التشغيل صامت: التمييز وشريط التقدم شغالين، بس مفيش صوت.</p>
      )}

      <div className="aud-transport">
        <button className="aud-play" aria-label={playing ? 'إيقاف مؤقت' : 'تشغيل'} onClick={toggle}>
          {playing ? '❚❚' : '▶'}
        </button>
        <button className="aud-stop" aria-label="إيقاف وإرجاع" onClick={stop}>■</button>
        <div className="aud-meta">
          <span className="num" dir="ltr">{Math.min(idx + 1, Math.max(1, total))} / {Math.max(1, total)} · {pct}%</span>
        </div>
      </div>

      <div className="aud-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: `${pct}%` }} />
      </div>

      <ul className="aud-list">
        {order.map((k) => {
          const m = k === SUMMARY ? null : memberByKey(k);
          const st = stateOf(k);
          const from = chunks.findIndex((c) => c.member === k);
          const label = k === SUMMARY ? 'ملخص المجلس' : (m?.name ?? k);
          const color = k === SUMMARY ? 'var(--gold)' : (m?.color ?? 'var(--gold)');
          const nowText = st === 'live' ? chunks[idx]?.text ?? '' : '';
          return (
            <li key={k} className={`aud-row ${st}`} style={{ ['--mc' as any]: color }}>
              <span className="aud-logo">{k === SUMMARY ? <span className="aud-sum" aria-hidden>◆</span> : <MemberLogo k={k} size={17} />}</span>
              <div className="aud-tx">
                <b>{label}</b>
                <span className={`aud-state ${st}`}>{st === 'live' ? 'بيتكلم' : st === 'done' ? 'اتقرأ' : 'لسه'}</span>
                {(nowText || chunks[from]?.text) && <span className="aud-now">{nowText || chunks[from]?.text}</span>}
              </div>
              <button className="aud-from" disabled={from < 0} onClick={() => void play(from)} aria-label={`اسمع من ${label}`}>من هنا</button>
            </li>
          );
        })}
      </ul>

      <p className="aud-cap">
        {mode === 'summary' ? 'الملخص بيتجمع من نفس تحليل الردود على الجهاز.' : 'كل رد بيتقسم لجمل قصيرة عشان التمييز يتحرك مع الكلام.'}
        {' '}مفيش أي طلب سيرفر من الشاشة دي.
      </p>
      {current && playing && <span className="sr-only" aria-live="polite">{memberByKey(current.member)?.name ?? 'الملخص'}</span>}
    </section>
  );
}
