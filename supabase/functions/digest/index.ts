/* «حسم» — تحليل منظم واحد لكل جولة.
   بينادي Gemini بمفتاح السيرفر (GEMINI_API_KEY) ويرجّع JSON بالسكيما الثابتة ويخزنه في rounds.digest.
   لو المفتاح مش موجود أو الكوتا خلصت (429) بيرجّع سبب واضح والواجهة تكمّل بالمسار المحلي. */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
const MODEL = Deno.env.get('DIGEST_MODEL') ?? 'gemini-3.5-flash-lite';
// أسماء متحققة من وثائق جوجل بس (helium مش متأكد منه، فمش في السلسلة)
const FALLBACK_MODELS = (Deno.env.get('DIGEST_FALLBACK_MODELS') ?? 'gemini-3.1-flash-lite')
  .split(',').map((s) => s.trim()).filter(Boolean);
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string' },
    consensus_percent: { type: 'integer' },
    consensus_points: {
      type: 'array',
      items: {
        type: 'object',
        properties: { text: { type: 'string' }, members: { type: 'array', items: { type: 'string' } } },
        required: ['text', 'members']
      }
    },
    disagreements: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          topic: { type: 'string' },
          sides: {
            type: 'array',
            items: {
              type: 'object',
              properties: { member: { type: 'string' }, stance: { type: 'string' } },
              required: ['member', 'stance']
            }
          }
        },
        required: ['topic', 'sides']
      }
    },
    warnings: {
      type: 'array',
      items: {
        type: 'object',
        properties: { member: { type: 'string' }, text: { type: 'string' } },
        required: ['member', 'text']
      }
    },
    ready_action: { type: 'string' },
    arena: {
      type: 'object',
      properties: {
        side_a: { type: 'string' },
        side_b: { type: 'string' },
        pivot: { type: 'string' },
        points_a: { type: 'array', items: { type: 'string' } },
        points_b: { type: 'array', items: { type: 'string' } },
        winner: { type: 'string' },
        weight_a: { type: 'integer' },
        weight_b: { type: 'integer' },
        rationale: { type: 'string' }
      },
      required: ['side_a', 'side_b', 'pivot', 'points_a', 'points_b', 'winner', 'weight_a', 'weight_b', 'rationale']
    },
    workspaces: {
      type: 'object',
      properties: {
        ideas: { type: 'array', items: { type: 'object', properties: { member: { type: 'string' }, text: { type: 'string' } }, required: ['member', 'text'] } },
        steps: { type: 'array', items: { type: 'object', properties: { member: { type: 'string' }, text: { type: 'string' } }, required: ['member', 'text'] } },
        review: { type: 'array', items: { type: 'object', properties: { member: { type: 'string' }, text: { type: 'string' } }, required: ['member', 'text'] } }
      },
      required: ['ideas', 'steps', 'review']
    },
    audio_script: { type: 'string' }
  },
  required: ['verdict', 'consensus_percent', 'consensus_points', 'disagreements', 'warnings', 'ready_action', 'arena', 'workspaces', 'audio_script']
};

function buildPrompt(task: string, answers: { key: string; name: string; text: string }[]) {
  const list = answers.map((a) => `### ${a.name} (${a.key})\n${a.text}`).join('\n\n');
  return `أنت «حسم» — منسّق مجلس آراء. اقرأ طلب المستخدم وردود الأعضاء، وأخرج JSON واحد فقط بالسكيما المطلوبة.
قواعد صارمة:
- جمل كاملة ومصاغة، ممنوع أي جملة مبتورة أو نصف فكرة.
- verdict: القرار المباشر في جملتين واضحتين.
- consensus_percent: نسبة توافق حقيقية بالمعنى (اتفاق في الجوهر) بين 0 و100 — مش تشابه كلمات.
- consensus_points: من 3 إلى 5 نقاط متفق عليها فعلًا، كل نقطة جملة كاملة + أسماء الموافقين بمفاتيحهم (instinct/gemini/chatgpt/claude/deepseek).
- disagreements: كل محور خلاف بعنوان واضح + موقف كل طرف في سطر واحد.
- warnings: تحذيرات فعلية فقط، بدون تكرار نفس العضو بنفس المعنى.
- ready_action: خطوة عملية واحدة كاملة جاهزة للنسخ (مش سطر مقصوص).
- arena: أقوى طرفين مختلفين فعلًا، محور الخلاف بينهم، 3 نقاط لكل طرف، الفائز، ووزن كل طرف من 100 مع سبب مختصر.
- workspaces: تصنيف حقيقي لكل نقطة تحت أفكار / خطوات وكود / نقد ومراجعة، مع مفتاح صاحبها، وكل عضو مرة واحدة لكل نقطة (بدون تكرار).
- audio_script: نص نشرة صوتية طبيعية متماسكة 45–60 ثانية (كلام بشري، بدون رموز ولا تعداد).
- ممنوع أي كلام خارج الJSON.

طلب المستخدم:
${task}

ردود الأعضاء:
${list}`;
}

async function callGemini(model: string, prompt: string) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.35,
        maxOutputTokens: 4096,
        responseMimeType: 'application/json',
        responseSchema: SCHEMA
      }
    })
  });
  const body = await r.json().catch(() => null);
  return { status: r.status, body };
}

/** مرة واحدة عند أول نداء ناجح: نسجّل أسماء الموديلات المتاحة فعليًا (بدون أي مفاتيح) */
let modelsLogged = false;
let availableModels: string[] | null = null;
/** ListModels مرة واحدة: بنسجّل الأسماء وبنرجّعها في الرد نفسه عشان تبان من غير الداشبورد */
async function logModels(): Promise<string[] | null> {
  if (modelsLogged) return availableModels;
  modelsLogged = true;
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': KEY } });
    const b = await r.json().catch(() => null);
    const names = Array.isArray(b?.models) ? b.models.map((m: any) => String(m?.name ?? '').replace('models/', '')).filter(Boolean) : [];
    availableModels = names;
    console.log('digest: available models =', names.join(', '));
  } catch (e) {
    console.log('digest: models list failed', String((e as Error)?.message ?? e));
  }
  return availableModels;
}

function textOf(body: any): string {
  const parts = body?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) return parts.map((p: any) => p?.text ?? '').join('');
  return '';
}

function sanitize(raw: any) {
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  const d = raw ?? {};
  return {
    verdict: s(d.verdict),
    consensus_percent: Math.max(0, Math.min(100, Math.round(Number(d.consensus_percent) || 0))),
    consensus_points: arr(d.consensus_points).slice(0, 6).map((p: any) => ({ text: s(p?.text), members: arr(p?.members).map(s).filter(Boolean) })).filter((p: any) => p.text),
    disagreements: arr(d.disagreements).slice(0, 5).map((x: any) => ({
      topic: s(x?.topic),
      sides: arr(x?.sides).slice(0, 4).map((y: any) => ({ member: s(y?.member), stance: s(y?.stance) })).filter((y: any) => y.member && y.stance)
    })).filter((x: any) => x.topic),
    warnings: arr(d.warnings).slice(0, 5).map((w: any) => ({ member: s(w?.member), text: s(w?.text) })).filter((w: any) => w.text),
    ready_action: s(d.ready_action),
    arena: {
      side_a: s(d.arena?.side_a), side_b: s(d.arena?.side_b), pivot: s(d.arena?.pivot),
      points_a: arr(d.arena?.points_a).map(s).filter(Boolean).slice(0, 4),
      points_b: arr(d.arena?.points_b).map(s).filter(Boolean).slice(0, 4),
      winner: s(d.arena?.winner), weight_a: Math.round(Number(d.arena?.weight_a) || 0),
      weight_b: Math.round(Number(d.arena?.weight_b) || 0), rationale: s(d.arena?.rationale)
    },
    workspaces: {
      ideas: arr(d.workspaces?.ideas).slice(0, 10).map((x: any) => ({ member: s(x?.member), text: s(x?.text) })).filter((x: any) => x.text),
      steps: arr(d.workspaces?.steps).slice(0, 10).map((x: any) => ({ member: s(x?.member), text: s(x?.text) })).filter((x: any) => x.text),
      review: arr(d.workspaces?.review).slice(0, 10).map((x: any) => ({ member: s(x?.member), text: s(x?.text) })).filter((x: any) => x.text)
    },
    audio_script: s(d.audio_script)
  };
}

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
    const force = !!body?.force;
    if (!sessionId) return json({ error: 'session_id' }, 400);

    const admin = createClient(SUPABASE_URL, SERVICE);
    const { data: session } = await admin.from('sessions').select('id,owner_id,title,task_text,member_keys').eq('id', sessionId).maybeSingle();
    if (!session || session.owner_id !== userData.user.id) return json({ error: 'not_found' }, 404);

    const { data: rounds } = await admin.from('rounds').select('id,idx,kind,started_at,digest,digest_at,digest_model')
      .eq('session_id', sessionId).order('idx', { ascending: false });
    if (!rounds || !rounds.length) return json({ error: 'no_rounds' }, 409);

    const target = body?.round_id
      ? rounds.find((r: any) => r.id === body.round_id)
      : (rounds.find((r: any) => r.kind !== 'final') ?? rounds[0]);
    if (!target) return json({ error: 'no_round' }, 409);
    if (target.digest && !force) return json({ digest: target.digest, model: target.digest_model, cached: true });

    if (!KEY) return json({ error: 'no_key', fallback: true }, 503);

    const { data: msgs } = await admin.from('messages').select('member_key,content,round_id,captured_at')
      .eq('session_id', sessionId).order('captured_at', { ascending: true });
    const usable = (msgs ?? []).filter((m: any) => (m.content ?? '').trim().length > 0);
    const perMember = new Map<string, any>();
    for (const m of usable) perMember.set(m.member_key, m); // آخر رد لكل عضو
    const answers = [...perMember.entries()].map(([key, m]) => ({ key, name: key, text: String(m.content).slice(0, 6000) }));
    if (answers.length < 2) return json({ error: 'not_enough_answers', fallback: true }, 409);

    const prompt = buildPrompt(session.task_text ?? '', answers);
    let last: any = null;
    const tried: any[] = [];
    for (const model of [MODEL, ...FALLBACK_MODELS]) {
      const r = await callGemini(model, prompt);
      tried.push({ model, status: r.status });
      if (r.status === 200) {
        const txt = textOf(r.body);
        let parsed: any = null;
        try { parsed = JSON.parse(txt); } catch { parsed = null; }
        if (!parsed) { last = { status: 502, model }; continue; }
        const digest = sanitize(parsed);
        // الحفظ بصلاحية صاحب الجلسة (RLS: owner_all) — service_role عنده SELECT بس على rounds
        const upd = await asUser.from('rounds')
          .update({ digest, digest_at: new Date().toISOString(), digest_model: model })
          .eq('id', target.id).select('id,digest_model,digest_at').maybeSingle();
        const available_models = await logModels();
        return json({
          digest, model, cached: false, tried, available_models,
          saved: !upd.error && !!upd.data,
          save_error: upd.error?.message ?? (upd.data ? null : 'no_row_updated'),
          saved_row: upd.data ? { id: upd.data.id, model: upd.data.digest_model, at: upd.data.digest_at } : null
        });
      }
      last = { status: r.status, model, error: r.body?.error?.status ?? r.body?.error?.message ?? '' };
      // 429/500: نجرّب الموديل الاحتياطي، وأي خطأ تاني (مفتاح غلط) يوقف
      if (![429, 500, 503].includes(r.status)) break;
    }
    const quota = last?.status === 429;
    return json({ error: quota ? 'quota' : 'provider', fallback: true, detail: last ?? null, tried }, quota ? 429 : 502);
  } catch (e) {
    return json({ error: 'server', message: String((e as Error)?.message ?? e), fallback: true }, 500);
  }
});
