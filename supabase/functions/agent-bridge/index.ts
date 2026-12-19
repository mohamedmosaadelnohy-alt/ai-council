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
    const { data: jobs, error } = await db
      .from('jobs').select('id,session_id,round_id,member_key,kind,prompt,attachment_id,incognito,neutral_context')
      .eq('status', 'queued').order('created_at').limit(limit);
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
    return json({ jobs: out });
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

  return json({ error: 'unknown op' }, 400);
});
