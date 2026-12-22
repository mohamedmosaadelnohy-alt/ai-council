'use client';
/* مسرح الصوت: تلات فصول (الردود / الخلافات / القرار)، بمشغّل كامل:
   موجة تقدّم لكل مقطع، تقديم/تأخير ١٥ ثانية، سرعات، وتشغيل من أي عضو.
   الصوت من Gemini TTS (دالة السيرفر) مع كاش لكل جلسة على الجهاز؛
   ولو المفتاح ناقص أو الكوتا خلصت: بنكمّل بصوت الجهاز مع سبب واضح مكتوب فوق. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MemberLogo } from '@/components/MemberLogo';
import { memberByKey } from '@/lib/types';
import { plainText, summaryText } from '@/lib/views';
import { digestAudio } from '@/lib/digest';
import type { Digest } from '@/lib/digest';
import type { Answer } from '@/lib/views';
import { ttsFor, clearTtsCache, TTS_REASON, DEFAULT_VOICE, VOICES } from '@/lib/tts';

type Chunk = { member: string; text: string };
type Chapter = 'replies' | 'clash' | 'verdict';

const SUMMARY = '__summary__';
const RATES = [0.85, 1, 1.25, 1.5];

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

/** أعمدة الموجة: طول مستمد من النص، عشان الشكل يبان موجة مش شريط */
function barsFor(text: string, n = 26): number[] {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
    out.push(28 + Math.abs(h % 72));
  }
  return out;
}

export function AudioView({ answers, verdict, digest, sessionId }: {
  answers: Answer[]; verdict?: string | null; digest?: Digest | null; sessionId?: string;
}) {
  const [chapter, setChapter] = useState<Chapter>('replies');
  const [supported, setSupported] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [idx, setIdx] = useState(0);
  const [prog, setProg] = useState(0);
  const [rate, setRate] = useState(1);
  const [voice, setVoice] = useState<string>(DEFAULT_VOICE);
  const [reason, setReason] = useState<string | null>(null);
  const [usingGemini, setUsingGemini] = useState(false);
  const abort = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setSupported(typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined');
    return () => {
      abort.current = true;
      try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
      try { audioRef.current?.pause(); } catch { /* ignore */ }
    };
  }, []);

  const names = useMemo(() => Object.fromEntries(answers.map((a) => [a.member, memberByKey(a.member)?.name ?? a.member])), [answers]);

  const chunks = useMemo<Chunk[]>(() => {
    if (chapter === 'replies') return answers.flatMap((a) => chunkText(a.text).map((t) => ({ member: a.member, text: t })));
    if (chapter === 'clash') {
      const clash = digest?.disagreements?.length
        ? digest.disagreements.map((d) => `${d.topic}: ` + d.sides.map((s) => `${names[s.member] ?? s.member} يرى ${s.stance}`).join('، بينما '))
        : (digest?.warnings ?? []).map((w) => `${names[w.member] ?? w.member}: ${w.text}`);
      return clash.flatMap((t) => chunkText(t, 240).map((x) => ({ member: SUMMARY, text: x })));
    }
    const lines = digest ? digestAudio(digest) : summaryText(answers, names, verdict);
    return lines.flatMap((t) => chunkText(t, 240).map((x) => ({ member: SUMMARY, text: x })));
  }, [chapter, answers, names, verdict, digest]);

  const total = chunks.length;
  const pct = total ? Math.round(((idx + (playing ? prog : 0)) / total) * 100) : 0;
  const current = chunks[Math.min(idx, Math.max(0, total - 1))];

  function pickVoice(): SpeechSynthesisVoice | null {
    try { return window.speechSynthesis.getVoices().find((v) => (v.lang || '').toLowerCase().startsWith('ar')) ?? null; }
    catch { return null; }
  }

  const speakDevice = useCallback((text: string, onProg: (p: number) => void, speed: number) => new Promise<void>((resolve) => {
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
    u.rate = speed;
    const v = pickVoice();
    if (v) u.voice = v;
    let settled = false;
    const finish = () => { if (settled) return; settled = true; window.clearTimeout(watchdog); resolve(); };
    const watchdog = window.setTimeout(finish, Math.max(6000, (text.length * 120) / speed));
    u.onboundary = (e: SpeechSynthesisEvent) => { if (text.length) onProg(Math.min(0.97, (e.charIndex || 0) / text.length)); };
    u.onend = () => { onProg(1); finish(); };
    u.onerror = () => finish();
    try { window.speechSynthesis.speak(u); } catch { finish(); }
  }), [supported]);

  const playAudio = useCallback((url: string, speed: number, onProg: (p: number) => void) => new Promise<void>((resolve) => {
    const a = audioRef.current ?? new Audio();
    audioRef.current = a;
    a.src = url;
    a.playbackRate = speed;
    a.onended = () => { onProg(1); resolve(); };
    a.onerror = () => resolve();
    a.ontimeupdate = () => { if (a.duration && isFinite(a.duration)) onProg(Math.min(0.99, a.currentTime / a.duration)); };
    a.play().catch(() => resolve());
  }), []);

  const play = useCallback(async (from: number) => {
    if (!total) return;
    abort.current = false;
    setPlaying(true);
    for (let i = from; i < total; i++) {
      if (abort.current) return;
      setIdx(i); setProg(0);
      const chunk = chunks[i];
      let started = false;
      if (sessionId) {
        const r = await ttsFor(sessionId, chunk.text, { voice });
        if (abort.current) return;
        if (r.url) {
          started = true;
          setUsingGemini(true); setReason(null);
          await playAudio(r.url, rate, (p) => { if (!abort.current) setProg(p); });
        } else {
          setUsingGemini(false);
          setReason(TTS_REASON[r.error ?? 'provider'] ?? TTS_REASON.provider);
        }
      } else {
        setReason(TTS_REASON.demo);
      }
      if (abort.current) return;
      if (!started) await speakDevice(chunk.text, (p) => { if (!abort.current) setProg(p); }, rate);
    }
    if (!abort.current) { setPlaying(false); setIdx(total - 1); setProg(1); }
  }, [chunks, total, rate, sessionId, voice, playAudio, speakDevice]);

  function stop() {
    abort.current = true;
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    try { audioRef.current?.pause(); } catch { /* ignore */ }
    setPlaying(false); setIdx(0); setProg(0);
  }

  function toggle() {
    if (playing) {
      abort.current = true;
      try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
      try { audioRef.current?.pause(); } catch { /* ignore */ }
      setPlaying(false);
      return;
    }
    void play(idx);
  }

  /** ±15 ثانية: للصوت الحقيقي بنحرّك المؤشر، ولصوت الجهاز بنتنقل مقطع (كل مقطع ~١٥ ث) */
  function skip(dir: 1 | -1) {
    if (usingGemini && audioRef.current) {
      const a = audioRef.current;
      a.currentTime = Math.max(0, Math.min((a.duration || a.currentTime) - 0.3, a.currentTime + dir * 15));
      return;
    }
    const next = Math.max(0, Math.min(total - 1, idx + dir));
    if (playing) { abort.current = true; setTimeout(() => { void play(next); }, 30); }
    else { setIdx(next); setProg(0); }
  }

  function setSpeed(r: number) {
    setRate(r);
    if (audioRef.current) audioRef.current.playbackRate = r;
  }

  function switchChapter(next: Chapter) { stop(); setChapter(next); }

  if (!answers.length) return <p className="hint" style={{ marginTop: 12 }}>مفيش ردود تسمعها لسه.</p>;

  const order: string[] = chapter === 'replies' ? answers.map((a) => a.member) : [SUMMARY];
  const stateOf = (member: string) => {
    if (!playing && idx === 0 && prog === 0) return 'idle';
    const first = chunks.findIndex((c) => c.member === member);
    const last = chunks.reduce((acc, c, i) => (c.member === member ? i : acc), -1);
    if (first < 0) return 'idle';
    if (idx > last) return 'done';
    if (idx >= first && idx <= last) return 'live';
    return 'idle';
  };
  const bars = barsFor(current?.text ?? '', 26);

  return (
    <section className="aud">
      <header className="aud-top">
        <h3>مسرح الصوت</h3>
        <div className="aud-modes" role="tablist" aria-label="فصل الاستماع">
          <button role="tab" aria-selected={chapter === 'replies'} className={chapter === 'replies' ? 'on' : ''} onClick={() => switchChapter('replies')}>الردود</button>
          <button role="tab" aria-selected={chapter === 'clash'} className={chapter === 'clash' ? 'on' : ''} onClick={() => switchChapter('clash')}>الخلافات</button>
          <button role="tab" aria-selected={chapter === 'verdict'} className={chapter === 'verdict' ? 'on' : ''} onClick={() => switchChapter('verdict')}>القرار</button>
        </div>
      </header>

      {reason && <p className="aud-note">{reason}</p>}
      {!reason && usingGemini && <p className="aud-note ok">صوت Gemini شغال · <span className="num" dir="ltr">gemini-3.8-flash-lite-tts</span> · الكاش على الجهاز</p>}
      {!supported && !usingGemini && <p className="aud-note">الجهاز مش بيدعم النطق — التمييز والتقدم شغالين، بس مفيش صوت.</p>}

      <div className="aud-transport">
        <button className="aud-play" aria-label={playing ? 'إيقاف مؤقت' : 'تشغيل'} onClick={toggle}>{playing ? '❚❚' : '▶'}</button>
        <button className="aud-skip" aria-label="ارجع ١٥ ثانية" onClick={() => skip(-1)}>−15</button>
        <button className="aud-skip" aria-label="قدّم ١٥ ثانية" onClick={() => skip(1)}>+15</button>
        <button className="aud-stop" aria-label="إيقاف وإرجاع" onClick={stop}>■</button>
        <div className="aud-meta">
          <span className="num" dir="ltr">{Math.min(idx + 1, Math.max(1, total))} / {Math.max(1, total)} · {pct}%</span>
        </div>
      </div>

      <div className="aud-wave" aria-hidden>
        {bars.map((h, i) => (
          <i key={i} style={{ height: `${h}%`, opacity: playing ? (i / bars.length <= prog ? 1 : 0.35) : 0.55 }} />
        ))}
      </div>
      <div className="aud-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: `${pct}%` }} />
      </div>

      <div className="aud-rate" role="group" aria-label="سرعة القراءة">
        <span>السرعة</span>
        {RATES.map((r) => (
          <button key={r} className={rate === r ? 'on' : ''} onClick={() => setSpeed(r)}><span className="num" dir="ltr">{r}×</span></button>
        ))}
        {sessionId && <span className="aud-voice">الصوت
          {VOICES.map((v) => (
            <button key={v} className={voice === v ? 'on' : ''} onClick={() => { stop(); setVoice(v); }}><span dir="ltr">{v}</span></button>
          ))}
        </span>}
        {sessionId && <button className="aud-clear" onClick={() => { void clearTtsCache(); setReason('اتمسح الصوت المحفوظ — هيتولد من جديد عند التشغيل.'); }}>امسح الصوت المحفوظ</button>}
      </div>

      <ul className="aud-list">
        {order.map((k) => {
          const m = k === SUMMARY ? null : memberByKey(k);
          const st = stateOf(k);
          const from = chunks.findIndex((c) => c.member === k);
          const label = k === SUMMARY ? (chapter === 'clash' ? 'فصل الخلافات' : 'قرار المجلس') : (m?.name ?? k);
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
        {chapter === 'replies' ? 'كل رد بيتقسم لجمل قصيرة عشان التمييز يتحرك مع الكلام.' : chapter === 'clash' ? 'الخلافات من تحليل «حسم» أو من تحذيرات الأعضاء.' : 'القرار والخطة من تحليل «حسم».'}
        {' '}الصوت بيتولد مرة لكل جلسة ويتخزن على الجهاز؛ لو الخدمة مش متاحة بنقرأ بصوت الجهاز.
      </p>
      {current && playing && <span className="sr-only" aria-live="polite">{memberByKey(current.member)?.name ?? 'الملخص'}</span>}
    </section>
  );
}
