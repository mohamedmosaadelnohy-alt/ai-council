/* transcribe — تفريغ صوتي عربي حقيقي عبر Gemini.
   المدخل: { audio: base64, mime?: 'audio/wav' } (WAV/PCM جاي من المتصفح بعد فك الترميز)
   المخرج: { ok: true, text: '…', model: '…' } أو { ok: false, error: '…' }

   - المفتاح GEMINI_API_KEY في أسرار الفنكشن بس، وعمره ما بيوصل للمتصفح.
   - الحماية: لازم JWT صاحب المشروع (is_owner)، وإلا 403.
   - مفيش أي نص وهمي: لو الموديل رجع فاضي أو الصوت مش مفهوم، النص بيبقى «غير واضح». */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS'
};

/* الترتيب: موديلات التفريغ المخصّصة الأول، وبعدها فلاش الحديث، وبعدها احتياطي قديم. */
const MODELS = ['gemini-3.5-transcribe', 'gemini-transcribe-1', 'gemini-3.8-flash', 'gemini-2.5-flash'];

const PROMPT = [
  'فرّغ الكلام اللي في الصوت ده حرفيًا بالعربي، بنفس اللهجة اللي بيتكلم بيها.',
  'قواعد صارمة:',
  '1) اكتب النص المسموع فقط، بدون أي مقدمة أو تعليق أو تلخيص أو ترجمة.',
  '2) حافظ على علامات الترقيم الطبيعية، وسطر جديد عند تغيّر المتكلم أو عند وقفة طويلة.',
  '3) الكلمات الإنجليزية أو الأسماء الأجنبية تُكتب زي ما اتقالت.',
  '4) لو الصوت فاضي أو مش مسموع أو مش مفهوم، اكتب كلمة واحدة بس: غير واضح',
  '5) ممنوع تخترع أي كلام مش مسموع.'
].join('\n');

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

  const started = Date.now();
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) return json({ ok: false, error: 'GEMINI_API_KEY مش متظبط على المشروع' }, 500);

  // (١) صاحب المشروع بس
  const auth = req.headers.get('authorization') ?? '';
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!auth.startsWith('Bearer ')) return json({ ok: false, error: 'unauthorized' }, 401);
  const db = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: owner, error: ownErr } = await db.rpc('is_owner');
  if (ownErr) return json({ ok: false, error: `auth: ${ownErr.message}` }, 401);
  if (owner !== true) return json({ ok: false, error: 'unauthorized' }, 403);

  // (٢) المدخل
  let body: { audio?: string; mime?: string };
  try { body = await req.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }
  const b64 = String(body.audio ?? '').replace(/^data:[^,]+,/, '').trim();
  if (!b64) return json({ ok: false, error: 'مفيش صوت مرفوع' }, 400);
  if (b64.length > 26_000_000) return json({ ok: false, error: 'الصوت أكبر من الحد' }, 413);
  const mime = body.mime || 'audio/wav';

  // (٣) Gemini — بنجرّب الموديلات بالترتيب لحد ما واحد يرد
  const errors: string[] = [];
  for (const model of MODELS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ inline_data: { mime_type: mime, data: b64 } }, { text: PROMPT }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 4096 }
      })
    });
    const out = await r.json().catch(() => null);
    if (!r.ok) {
      errors.push(`${model}: ${out?.error?.message ?? r.status}`);
      // 404 = الموديل مش موجود، 429 = حصة — نجرّب اللي بعده في الحالتين
      continue;
    }
    const cand = out?.candidates?.[0];
    const text = (cand?.content?.parts ?? [])
      .map((p: { text?: string }) => p.text ?? '')
      .join('')
      .trim();
    if (cand?.finishReason && cand.finishReason !== 'STOP' && !text) {
      errors.push(`${model}: ${cand.finishReason}`);
      continue;
    }
    return json({ ok: true, text: text || 'غير واضح', model, ms: Date.now() - started });
  }

  return json({ ok: false, error: errors.join(' | ') || 'فشل التفريغ' }, 502);
});
