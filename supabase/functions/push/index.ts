/* Edge Function: إرسال إشعار Web Push لكل اشتراكات المستخدم.
   الاستدعاء داخلي فقط (trigger من الداتابيز أو agent-bridge) — مش من الواجهة.
   الأسرار المطلوبة: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT / PUSH_TRIGGER_SECRET */
import { createClient } from 'npm:@supabase/supabase-js@2.48.1';
import webpush from 'npm:web-push@3.6.7';
import { pickText, type PushKind } from './texts.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const triggerSecret = Deno.env.get('PUSH_TRIGGER_SECRET') ?? '';
  const auth = req.headers.get('authorization') ?? '';
  const given = req.headers.get('x-push-secret') ?? '';

  const authorized = (serviceKey && auth === `Bearer ${serviceKey}`) || (triggerSecret && given === triggerSecret);
  if (!authorized) return json({ error: 'unauthorized' }, 401);

  const body = await req.json().catch(() => null) as { session_id?: string; kind?: PushKind } | null;
  const sessionId = body?.session_id;
  const kind = body?.kind;
  if (!sessionId || (kind !== 'round' && kind !== 'done')) return json({ error: 'bad_request' }, 400);

  const pub = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
  const priv = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
  const subject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:noreply@example.com';
  if (!pub || !priv) return json({ error: 'missing_vapid_keys' }, 500);

  webpush.setVapidDetails(subject, pub, priv);

  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', serviceKey);
  const { data: subs, error } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth');
  if (error) return json({ error: error.message }, 500);
  if (!subs?.length) return json({ ok: true, sent: 0, removed: 0 });

  const payload = JSON.stringify({
    title: 'المجلس',
    body: pickText(kind),
    url: `/session/?id=${sessionId}`,
    tag: `${kind}-${sessionId}`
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

  return json({ ok: true, sent, removed: gone.length, total: subs.length });
});
