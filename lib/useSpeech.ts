'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

type SR = {
  lang: string; continuous: boolean; interimResults: boolean;
  start: () => void; stop: () => void;
  onresult: ((e: any) => void) | null; onerror: ((e: any) => void) | null; onend: (() => void) | null;
};

export function useSpeech(onText: (text: string, final: boolean) => void) {
  const [supported, setSupported] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<SR | null>(null);

  useEffect(() => {
    const w = window as any;
    setSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);

  const stop = useCallback(() => {
    try { rec.current?.stop(); } catch { /* ignore */ }
    setRecording(false);
  }, []);

  const start = useCallback(() => {
    const w = window as any;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) { setError('هذا المتصفح لا يدعم الإدخال الصوتي. استخدم Chrome على أندرويد أو الكمبيوتر، أو اكتب النص.'); return; }
    setError(null);
    const r: SR = new Ctor();
    r.lang = 'ar-EG';
    r.continuous = false;
    r.interimResults = true;
    let finalText = '';
    r.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      onText(finalText + interim, false);
    };
    r.onerror = (e: any) => {
      setRecording(false);
      setError(e?.error === 'not-allowed' ? 'لم يُسمح باستخدام الميكروفون. اسمح به من إعدادات المتصفح.' : 'تعذر التعرف على الصوت. جرّب مرة أخرى.');
    };
    r.onend = () => { setRecording(false); onText(finalText, true); };
    rec.current = r;
    try { r.start(); setRecording(true); } catch { setError('تعذر بدء الميكروفون.'); }
  }, [onText]);

  useEffect(() => () => { try { rec.current?.stop(); } catch { /* ignore */ } }, []);

  return { supported, recording, error, start, stop };
}
