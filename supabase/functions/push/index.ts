/* Edge Function: إرسال إشعار Web Push لكل اشتراكات المستخدم.
   الاستدعاء داخلي فقط (trigger من الداتابيز أو agent-bridge) — مش من الواجهة.
   الأسرار المطلوبة: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT / PUSH_TRIGGER_SECRET */
import { createClient } from 'npm:@supabase/supabase-js@2.48.1';
import webpush from 'npm:web-push@3.6.7';
import { pickText, pickMember, MEMBER_KEYS, type PushKind } from './texts.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** عنوان الجلسة مختصر: أول ٤٨ حرف عند حدّ كلمة */
function shortTitle(raw: string): string {
  const flat = (raw || '').replace(/\s+/g, ' ').trim();
  if (!flat) return 'المجلس';
  if (flat.length <= 48) return flat;
  const cut = flat.slice(0, 48);
  const sp = cut.lastIndexOf(' ');
  return (sp > 24 ? cut.slice(0, sp) : cut).replace(/[\s،,.;:]+$/, '') + '…';
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const triggerSecret = Deno.env.get('PUSH_TRIGGER_SECRET') ?? '';
  const auth = req.headers.get('authorization') ?? '';
  const given = req.headers.get('x-push-secret') ?? '';

  const authorized = (serviceKey && auth === `Bearer ${serviceKey}`) || (triggerSecret && given === triggerSecret);
  if (!authorized) return json({ error: 'unauthorized' }, 401);

  const body = await req.json().catch(() => null) as { session_id?: string; kind?: PushKind; member_key?: string } | null;
  const sessionId = body?.session_id;
  const kind = body?.kind;
  if (!sessionId || (kind !== 'round' && kind !== 'done')) return json({ error: 'bad_request' }, 400);

  const pub = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
  const priv = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
  const subject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:noreply@example.com';
  if (!pub || !priv) return json({ error: 'missing_vapid_keys' }, 500);

  webpush.setVapidDetails(subject, pub, priv);

  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', serviceKey);

  // عنوان الجلسة (ومعه آخر عضو ردّ لو النداء جاي من الـtrigger)
  const { data: sess } = await db.from('sessions').select('title, task_text').eq('id', sessionId).maybeSingle();
  const title = shortTitle(sess?.title || sess?.task_text || '');

  let member = body?.member_key && MEMBER_KEYS.includes(body.member_key) ? body.member_key : '';
  if (!member) {
    // مفيش عضو معروف: آخر عضو ردّ فعلًا في الجلسة، وإلا عشوائي
    const { data: last } = await db
      .from('messages')
      .select('member_key, captured_at')
      .eq('session_id', sessionId)
      .order('captured_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    member = last?.member_key && MEMBER_KEYS.includes(last.member_key) ? last.member_key : pickMember();
  }

  const { data: subs, error } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth');
  if (error) return json({ error: error.message }, 500);
  if (!subs?.length) return json({ ok: true, sent: 0, removed: 0, member });

  const payload = JSON.stringify({
    title,                                   // عنوان الجلسة (مختصر)
    body: pickText(kind),                    // الجملة الودودة
    icon: `/member-icons/${member}.png`,     // أيقونة العضو
    url: `/session/?id=${sessionId}`,
    tag: sessionId                           // إشعار واحد لكل جلسة
  });

  let sent = 0;
  const gone: string[] = [];
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        payload,
        { TTL: 3600, urgency: 'high' }
      );
      sent++;
    } catch (e: any) {
      const code = e?.statusCode ?? 0;
      // الاشتراك مات (مسح بيانات/إلغاء تثبيت): نشيله
      if (code === 404 || code === 410) gone.push(s.id);
    }
  }
  if (gone.length) await db.from('push_subscriptions').delete().in('id', gone);

  return json({ ok: true, sent, removed: gone.length, total: subs.length, member });
});
