/* مسرح الصوت — صوت عربي طبيعي من Gemini TTS.
   المفتاح سيرفر فقط (GEMINI_API_KEY). بيرجّع WAV base64، والواجهة بتكاشه لكل جلسة على الجهاز،
   ولو المفتاح ناقص أو الكوتا خلصت بيرجّع سبب واضح والواجهة تكمّل بصوت الجهاز. */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
const MODEL = Deno.env.get('TTS_MODEL') ?? 'gemini-3.8-flash-lite-tts';
const VOICE = Deno.env.get('TTS_VOICE') ?? 'Charon';   // صوت رجالي رزين (محمد اختاره)
const ALLOWED_VOICES = new Set([
  // رجالي
  'Charon', 'Orus', 'Puck', 'Fenrir', 'Enceladus', 'Iapetus',
  // نسائي
  'Kore', 'Aoede', 'Leda', 'Zephyr', 'Achernar', 'Sulafat', 'Callirrhoe', 'Autonoe', 'Laomedeia', 'Vindemiatrix'
]);
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const MAX = 1200;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try {
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth) return json({ error: 'unauthorized' }, 401);
    const asUser = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } });
    const { data: userData, error: userErr } = await asUser.auth.getUser();
    if (userErr || !userData?.user) return json({ error: 'unauthorized' }, 401);

    const body = await req.json().catch(() => ({}));
    const sessionId: string = body?.session_id ?? '';
    const text: string = String(body?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX);
    const wanted: string = String(body?.voice ?? '');
    const voice = ALLOWED_VOICES.has(wanted) ? wanted : VOICE;
    if (!sessionId) return json({ error: 'session_id' }, 400);
    if (text.length < 2) return json({ error: 'text' }, 400);

    const admin = createClient(SUPABASE_URL, SERVICE);
    const { data: session } = await admin.from('sessions').select('id,owner_id').eq('id', sessionId).maybeSingle();
    if (!session || session.owner_id !== userData.user.id) return json({ error: 'not_found' }, 404);

    if (!KEY) return json({ error: 'no_key', fallback: true }, 503);

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${KEY}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `اقرأ النص التالي بصوت عربي واضح ومحايد، بدون تعليق أو إضافات:\n${text}` }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } }
      })
    });
    const out: any = await res.json().catch(() => null);
    if (!res.ok) {
      const quota = res.status === 429;
      return json({ error: quota ? 'quota' : 'provider', fallback: true, status: res.status, detail: out?.error?.status ?? '' }, quota ? 429 : 502);
    }
    const part = out?.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data);
    const data = part?.inlineData?.data;
    if (!data) return json({ error: 'no_audio', fallback: true }, 502);
    const mime = part?.inlineData?.mimeType ?? 'audio/wav';
    return json({ audio: data, mime, model: MODEL, voice, chars: text.length });
  } catch (e) {
    return json({ error: 'server', detail: String(e) }, 500);
  }
});
