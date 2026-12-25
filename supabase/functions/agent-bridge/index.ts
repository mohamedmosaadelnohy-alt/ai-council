// Edge Function: عقد الجسر — انظر AGENT_BRIDGE.md
// النشر: supabase functions deploy agent-bridge --no-verify-jwt
// السر:  supabase secrets set AGENT_TOKEN=<توكن عشوائي طويل>
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const AGENT_TOKEN = Deno.env.get('AGENT_TOKEN') ?? '';

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!AGENT_TOKEN || token !== AGENT_TOKEN) return json({ error: 'unauthorized' }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }

  if (body.op === 'claim') {
    // استعادة المهام المعلقة: أي مهمة running بلا نبضة منذ ٥ دقائق ترجع للطابور
    const staleCutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    await db.from('jobs').update({ status: 'queued', lease_token: null, started_at: null })
      .eq('status', 'running').lt('heartbeat_at', staleCutoff);
    const limit = Math.min(Number(body.limit) || 1, 5);
    const { data: prefRows, error: prefErr } = await db.from('prompt_prefixes').select('member_key,prefix');
    if (prefErr) return json({ error: 'prompt_prefixes read failed: ' + prefErr.message }, 500);
    const prefixMap = new Map<string, string>((prefRows ?? []).map((r: any) => [r.member_key, r.prefix]));
    // v65-25: فلتر أنواع اختياري — الرنر يحجز tts بس من غير ما يقرا الجدول بالـPAT
    const kinds = Array.isArray(body.kinds) ? body.kinds.filter((k: any) => typeof k === 'string' && k) : [];
    let jq = db
      .from('jobs').select('id,session_id,round_id,member_key,kind,prompt,attachment_id,incognito,neutral_context')
      .eq('status', 'queued');
    if (kinds.length) jq = jq.in('kind', kinds);
    const { data: jobs, error } = await jq.order('created_at').limit(limit);
    if (error) return json({ error: error.message }, 500);
    const missing = [...new Set((jobs ?? []).filter((j: any) => !(j as any).neutral_context && !prefixMap.get(j.member_key)).map((j: any) => j.member_key as string))];
    if (missing.length) return json({ error: 'missing context card for members: ' + missing.join(', ') + ' - nothing claimed' }, 500);
    const out = [];
    for (const j of jobs ?? []) {
      const lease = crypto.randomUUID();
      const { data: updated } = await db.from('jobs')
        .update({ status: 'running', lease_token: lease, attempts: (j as any).attempts ?? 1, started_at: new Date().toISOString(), heartbeat_at: new Date().toISOString() })
        .eq('id', j.id).eq('status', 'queued').select('id').maybeSingle();
      const pfx = prefixMap.get((j as any).member_key);
      const neutral = !!(j as any).neutral_context;
      const incognito = !!(j as any).incognito;
      if (updated) out.push({ ...j, prompt: neutral ? (j as any).prompt : (pfx ? pfx + '\n\n' + (j as any).prompt : (j as any).prompt), incognito, neutral_context: neutral, lease_token: lease });
    }
    // v65-25: is_private للجلسة مع كل جوب — عشان الرنر ما يحتاجش يقرا sessions
    const sids = [...new Set(out.map((j: any) => j.session_id))];
    const privMap = new Map<string, boolean>();
    if (sids.length) {
      const { data: sess } = await db.from('sessions').select('id,is_private').in('id', sids);
      for (const s of sess ?? []) privMap.set((s as any).id, !!(s as any).is_private);
    }
    return json({ jobs: out.map((j: any) => ({ ...j, is_private: privMap.get(j.session_id) ?? false })) });
  }

  if (body.op === 'complete') {
    const { job_id, lease_token, content, sources, confidence, source_mode } = body;
    if (!job_id || !lease_token || !content) return json({ error: 'missing fields' }, 400);
    const { data: job } = await db.from('jobs').select('*').eq('id', job_id).eq('lease_token', lease_token).maybeSingle();
    if (!job) return json({ error: 'invalid lease' }, 409);
    if (job.kind === 'member_answer') {
      const { data: msg, error } = await db.from('messages').insert({
        session_id: job.session_id, round_id: job.round_id, member_key: job.member_key,
        role: 'answer', content, sources: sources ?? [], confidence: confidence ?? 'estimated',
        source_mode: source_mode ?? 'browser'
      }).select('id').single();
      if (error) return json({ error: error.message }, 500);
      const patch: any = { status: 'done', finished_at: new Date().toISOString() };
      if (job.incognito) patch.prompt = '';
      await db.from('jobs').update(patch).eq('id', job_id);
      if (!job.incognito) {
        await db.from('audit_log').insert({ session_id: job.session_id, actor: 'agent', action: 'answer_recorded', detail: { member: job.member_key, job: job_id } });
      }
      return json({ ok: true, message_id: msg.id, incognito: !!job.incognito });
    }
    if (job.attachment_id) {
      const patch: any = { updated_at: new Date().toISOString() };
      if (job.kind === 'transcribe' || job.kind === 'video_search') patch.instinct_transcript = content;
      if (job.kind === 'review') patch.gemini_review = content;
      if (job.kind === 'video_search' && body.url) patch.url = body.url;
      await db.from('session_attachments').update(patch).eq('id', job.attachment_id);
      await db.from('jobs').update({ status: 'done', finished_at: new Date().toISOString() }).eq('id', job_id);
      return json({ ok: true, attachment_id: job.attachment_id });
    }
    await db.from('jobs').update({ status: 'done', finished_at: new Date().toISOString() }).eq('id', job_id);
    return json({ ok: true });
  }

  if (body.op === 'need_human') {
    const { job_id, lease_token, reason } = body;
    const { data: job } = await db.from('jobs').select('*').eq('id', job_id).eq('lease_token', lease_token).maybeSingle();
    if (!job) return json({ error: 'invalid lease' }, 409);
    const raw = crypto.randomUUID();
    const expires = new Date(Date.now() + 3 * 60 * 1000).toISOString();
    const { data: check, error } = await db.from('human_checks').insert({
      job_id, reason: ['captcha', 'session_expired', 'other'].includes(reason) ? reason : 'other',
      token_hash: await sha256(raw), expires_at: expires
    }).select('id').single();
    if (error) return json({ error: error.message }, 500);
    await db.from('jobs').update({ status: 'needs_human' }).eq('id', job_id);
    await db.from('audit_log').insert({ session_id: job.session_id, actor: 'agent', action: 'needs_human', detail: { reason, job: job_id } });
    // التوكن الخام يُعاد مرة واحدة فقط؛ لا يُخزَّن.
    return json({ ok: true, check_id: check.id, token: raw, expires_at: expires });
  }

  // v65-25: استلام صوت الجوب من الرنر بدل ما يكتبه بالـPAT.
  // body: { op:'tts_result', job_id, lease_token, result:{ audio_base64, mime, duration_ms, bytes, cached, engine, voice } }
  if (body.op === 'tts_result') {
    const { job_id, lease_token, result } = body;
    if (!job_id || !lease_token || !result || typeof result !== 'object') return json({ error: 'missing fields' }, 400);
    const b64 = typeof result.audio_base64 === 'string' ? result.audio_base64 : '';
    if (!b64) return json({ error: 'result.audio_base64 missing or empty' }, 400);
    const { data: job, error: jErr } = await db.from('jobs')
      .select('id,kind,lease_token,status,session_id,member_key').eq('id', job_id).maybeSingle();
    if (jErr) return json({ error: 'jobs read failed: ' + jErr.message }, 500);
    if (!job) return json({ error: 'job not found' }, 404);
    if ((job as any).lease_token !== lease_token) return json({ error: 'invalid lease' }, 409);
    if ((job as any).kind !== 'tts') return json({ error: 'job is not kind=tts' }, 409);
    const clean: any = { audio_base64: b64 };
    for (const k of ['mime', 'engine', 'voice', 'cached', 'bytes', 'duration_ms']) {
      if (result[k] !== undefined && result[k] !== null) clean[k] = result[k];
    }
    const { error: upErr } = await db.from('jobs')
      .update({ result: clean, status: 'done', finished_at: new Date().toISOString(), error: null })
      .eq('id', job_id);
    if (upErr) return json({ error: 'jobs update failed: ' + upErr.message }, 500);
    return json({ ok: true, result_len: JSON.stringify(clean).length, job_id, member_key: (job as any).member_key });
  }

  // v65-25: فشل جوب الصوت من الرنر (بدل الكتابة بالـPAT)
  // body: { op:'tts_fail', job_id, lease_token, error }
  if (body.op === 'tts_fail') {
    const { job_id, lease_token, error: reason } = body;
    if (!job_id || !lease_token) return json({ error: 'missing fields' }, 400);
    const { data: job, error: jErr } = await db.from('jobs').select('id,kind,lease_token').eq('id', job_id).maybeSingle();
    if (jErr) return json({ error: 'jobs read failed: ' + jErr.message }, 500);
    if (!job) return json({ error: 'job not found' }, 404);
    if ((job as any).lease_token !== lease_token) return json({ error: 'invalid lease' }, 409);
    if (!['tts', 'link', 'link_preview'].includes((job as any).kind)) return json({ error: 'job is not kind=tts|link|link_preview' }, 409);
    const msg = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 500) : 'tts_failed';
    const { error: upErr } = await db.from('jobs')
      .update({ status: 'error', error: msg, finished_at: new Date().toISOString() }).eq('id', job_id);
    if (upErr) return json({ error: 'jobs update failed: ' + upErr.message }, 500);
    return json({ ok: true, job_id, error: msg });
  }

  // v65-28: نتيجة معاينة اللينك من الرنر — صورة مصغّرة base64 (20-40KB) + عنوان/حساب/منصة
  // body: { op:'link_result', job_id, lease_token, result:{ title, site, account, platform, url, image_base64, mime } }
  if (body.op === 'link_result') {
    const { job_id, lease_token, result } = body;
    if (!job_id || !lease_token || !result || typeof result !== 'object') return json({ error: 'missing fields' }, 400);
    const { data: job, error: jErr } = await db.from('jobs')
      .select('id,kind,lease_token,session_id,member_key').eq('id', job_id).maybeSingle();
    if (jErr) return json({ error: 'jobs read failed: ' + jErr.message }, 500);
    if (!job) return json({ error: 'job not found' }, 404);
    if ((job as any).lease_token !== lease_token) return json({ error: 'invalid lease' }, 409);
    if (!['link', 'link_preview'].includes((job as any).kind)) return json({ error: 'job is not kind=link_preview' }, 409);
    const clean: any = {};
    for (const k of ['title', 'site', 'account', 'platform', 'url', 'image_base64', 'mime', 'width', 'height']) {
      if (result[k] !== undefined && result[k] !== null) clean[k] = result[k];
    }
    if (!clean.title && !clean.image_base64) return json({ error: 'result needs title or image_base64' }, 400);
    if (typeof clean.image_base64 === 'string' && clean.image_base64.length > 400000) return json({ error: 'image too large (max ~300KB base64)' }, 413);
    const { error: upErr } = await db.from('jobs')
      .update({ result: clean, status: 'done', finished_at: new Date().toISOString(), error: null }).eq('id', job_id);
    if (upErr) return json({ error: 'jobs update failed: ' + upErr.message }, 500);
    return json({ ok: true, result_len: JSON.stringify(clean).length, job_id, has_image: !!clean.image_base64 });
  }

  return json({ error: 'unknown op' }, 400);
});
