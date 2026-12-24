/* Edge Function: إرسال إشعار Web Push لكل اشتراكات المستخدم، وتنفيذ أوامر أزرار الإشعار.
   الاستدعاء الأساسي داخلي فقط (trigger من الداتابيز أو agent-bridge) — مش من الواجهة.
   أوامر الأزرار تيجي من الـservice worker بتوكن موقّع قصير الصلاحية، مش بسر.
   الأسرار المطلوبة: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT / PUSH_TRIGGER_SECRET */
import { createClient } from 'npm:@supabase/supabase-js@2.48.1';
import webpush from 'npm:web-push@3.6.7';
import { pickText, pickMember, MEMBER_KEYS, memberName, type PushKind } from './texts.ts';
import { verifyAction } from './token.ts';
import { actionsFor } from './buttons.ts';
import { pickIconMember } from './icon.ts';
import { runAction } from './actions.ts';
import { buildSummary, type SummaryState } from './summary.ts';

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, x-push-secret, authorization',
  'access-control-allow-methods': 'POST, OPTIONS'
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } });

/** v64: تنضيف نص الإشعار من أكواد الاقتباس الخام (↩#3znr7z وأمثالها) والماركداون */
function cleanBody(raw: string): string {
  return String(raw ?? '')
    .replace(/↩\s*#[\w-]+/g, ' ')
    .replace(/\[#?[a-z0-9]{4,10}\]/gi, ' ')
    .replace(/[#*_>`]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** رد SKIP مش بيتبعت عليه إشعار */
function isSkip(raw: string): boolean {
  const t = cleanBody(raw).replace(/[.,،;:!«»"'()]+/g, ' ').trim().toUpperCase();
  return t === 'SKIP' || t === 'تخطي';
}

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
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const triggerSecret = Deno.env.get('PUSH_TRIGGER_SECRET') ?? '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const db = createClient(supabaseUrl, serviceKey);

  const body = await req.json().catch(() => null) as
    | { token?: string; session_id?: string; kind?: PushKind | 'test' | 'member'; member_key?: string; round_id?: string }
    | null;

  /* ---------- أوامر الأزرار: توكن موقّع بس، بلا سر ---------- */
  if (body?.token) {
    const check = await verifyAction(body.token, triggerSecret);
    if (!check.ok) {
      const status = check.reason === 'expired' ? 410 : 401;
      return json({ ok: false, error: check.reason }, status);
    }
    const out = await runAction(db, check.payload.a, check.payload.s);
    return json({ ok: out.ok, message: out.message, action: check.payload.a, ...(out.detail ?? {}) }, out.status);
  }

  /* ---------- إرسال إشعار ---------- */
  const auth = req.headers.get('authorization') ?? '';
  const given = req.headers.get('x-push-secret') ?? '';
  const authorized = (serviceKey && auth === `Bearer ${serviceKey}`) || (triggerSecret && given === triggerSecret);
  if (!authorized) return json({ error: 'unauthorized' }, 401);

  /* ---------- إشعار تجربة: عنوان ونص ثابتين، بلا أي قراءة جلسة ---------- */
  if (body?.kind === 'test') {
    const tPub = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
    const tPriv = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
    const tSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:noreply@example.com';
    if (!tPub || !tPriv) return json({ error: 'missing_vapid_keys' }, 500);
    webpush.setVapidDetails(tSubject, tPub, tPriv);

    const { data: testSubs, error: testErr } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth');
    if (testErr) return json({ error: testErr.message }, 500);
    if (!testSubs?.length) return json({ ok: true, kind: 'test', sent: 0, total: 0, removed: 0, failed: [] });

    const testAppUrl = Deno.env.get('APP_URL') ?? 'https://ai-council-6q9.pages.dev';
    const testPayload = JSON.stringify({
      title: 'إشعار تجربة — المجلس',
      body: 'دي تجربة لأيقونة الإشعارات الجديدة. مفيش جلسة ولا شغل حقيقي ورا الإشعار ده.',
      icon: '/notif-icon-192.png',
      url: testAppUrl,
      tag: 'council-test',
      actions: [],
      action_url: `${supabaseUrl}/functions/v1/push`
    });

    let tSent = 0;
    const tGone: string[] = [];
    const tFailed: { id: string; code: number }[] = [];
    for (const s of testSubs) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          testPayload,
          { TTL: 600, urgency: 'high' }
        );
        tSent++;
      } catch (e: any) {
        const code = e?.statusCode ?? 0;
        if (code === 404 || code === 410) tGone.push(s.id);
        else tFailed.push({ id: s.id, code });
      }
    }
    if (tGone.length) await db.from('push_subscriptions').delete().in('id', tGone);
    return json({ ok: true, kind: 'test', sent: tSent, total: testSubs.length, removed: tGone.length, failed: tFailed });
  }

  const sessionId = body?.session_id;
  const kind = body?.kind;
  if (!sessionId || (kind !== 'round' && kind !== 'done' && kind !== 'member')) return json({ error: 'bad_request' }, 400);

  const pub = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
  const priv = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
  const subject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:noreply@example.com';
  if (!pub || !priv) return json({ error: 'missing_vapid_keys' }, 500);

  webpush.setVapidDetails(subject, pub, priv);

  // عنوان الجلسة (ومعه آخر عضو ردّ لو النداء جاي من الـtrigger)
  const { data: sess } = await db.from('sessions').select('title, task_text, is_private').eq('id', sessionId).maybeSingle();
  /* v65-10: جلسة خاصة = إشعار مكتوم التفاصيل (عنوان ونص ثابتين، صفر اسم أو نص رد) */
  const privSession = !!(sess as { is_private?: boolean } | null)?.is_private;
  const privUrl = `${mAppUrl}/session/?id=${sessionId}&private=1`;
  const title = shortTitle(sess?.title || sess?.task_text || '');

  /* ---------- إشعار رد عضو واحد ----------
     كل رد بيوصل كإشعار مستقل: الـtag فيه معرّف الجولة + العضو، فإشعارات
     الأعضاء مابتمسحش بعضها (renotify بيخص نفس الـtag بس). */
  if (kind === 'member') {
    const wanted = body?.member_key ?? '';
    const mKey = MEMBER_KEYS.includes(wanted) ? wanted : pickMember();
    const { data: lastAnswer } = await db
      .from('messages')
      .select('content')
      .eq('session_id', sessionId)
      .eq('member_key', mKey)
      .eq('role', 'answer')
      .order('captured_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const mLines = cleanBody(String(lastAnswer?.content ?? ''))
      .split(/\n+/)
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 3);
    /* v64: رد SKIP ما بيبعتش إشعار أصلًا */
    if (isSkip(String(lastAnswer?.content ?? ''))) {
      return json({ ok: true, mode: 'member', skipped: 'skip-reply', member: mKey });
    }
    const mAppUrl = Deno.env.get('APP_URL') ?? 'https://ai-council-6q9.pages.dev';
    const mTag = `r-${body?.round_id ?? sessionId}-${mKey}`;
    const { data: subsR, error: errR } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth');
    if (errR) return json({ error: errR.message }, 500);
    if (!subsR?.length) return json({ ok: true, mode: 'member', sent: 0, total: 0, member: mKey, tag: mTag });
    const mPayload = JSON.stringify({
      title: privSession ? 'المجلس' : `${memberName(mKey)} رد — ${title}`,
      body: privSession ? 'لديك تحديث جديد' : (mLines.join('\n').slice(0, 240) || 'رد جديد في المجلس.'),
      icon: `/member-icons/${mKey}.png`,
      url: privSession ? privUrl : `${mAppUrl}/session/?id=${sessionId}`,
      session_id: sessionId,
      tag: mTag,
      renotify: true,
      timestamp: Date.now(),
      actions: privSession ? [] : [{ action: 'open', title: 'فتح المجلس' }, { action: 'mute', title: 'كتم' }],
      action_url: `${supabaseUrl}/functions/v1/push`
    });
    let mSent = 0;
    const mGone: string[] = [];
    for (const s of subsR) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          mPayload,
          { TTL: 3600, urgency: 'high' }
        );
        mSent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) mGone.push(s.id);
      }
    }
    if (mGone.length) await db.from('push_subscriptions').delete().in('id', mGone);
    return json({ ok: true, mode: 'member', sent: mSent, total: subsR.length, removed: mGone.length, member: mKey, tag: mTag });
  }

  /* ---------- أيقونة الإشعار: تدوير بين الأعضاء اللي ردّوا ---------- */
  const { data: roundRows0 } = await db
    .from('rounds')
    .select('id,idx,kind,started_at,summary')
    .eq('session_id', sessionId)
    .order('idx');
  const allRounds = (roundRows0 ?? []) as { id: string; idx: number; kind: string; started_at?: string }[];
  const finalForIcon = allRounds.filter((r) => r.kind === 'final').sort((a, b) => a.idx - b.idx).pop();
  const debateForIcon = allRounds.filter((r) => r.kind !== 'final').sort((a, b) => a.idx - b.idx).pop();
  const iconRoundId = kind === 'done' ? finalForIcon?.id : debateForIcon?.id;

  const { data: answeredRows } = iconRoundId
    ? await db.from('messages').select('member_key').eq('round_id', iconRoundId).eq('role', 'answer')
    : { data: [] };
  const candidates = [...new Set(((answeredRows ?? []) as { member_key: string }[]).map((r) => r.member_key))]
    .filter((k) => MEMBER_KEYS.includes(k));

  const { data: lastShown } = await db
    .from('push_log')
    .select('member_key, sent_at')
    .eq('session_id', sessionId)
    .not('member_key', 'is', null)
    .order('sent_at', { ascending: false })
    .limit(1);

  let member = pickIconMember(candidates, lastShown?.[0]?.member_key ?? null);
  if (!member) {
    const { data: last } = await db
      .from('messages')
      .select('member_key, captured_at')
      .eq('session_id', sessionId)
      .order('captured_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    member = last?.member_key && MEMBER_KEYS.includes(last.member_key) ? last.member_key : pickMember();
  }

  /* ---------- وضع المنشن: رسالة موجّهة لأعضاء بعينهم ----------
     لو آخر رسالة في الشات موجّهة (targets غير فاضية)، المتوقع = عدد الممنشنين بس،
     والإشعار يتبعت أول ما كلهم يردّوا — بصيغة «فلان رد على منشنك». */
  const { data: recentChat } = await db
    .from('chat_messages')
    .select('id,body,targets,created_at')
    .eq('session_id', sessionId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(10);
  const lastDirected = ((recentChat ?? []) as { id: string; body: string; targets: string[]; created_at: string }[])
    .find((r) => Array.isArray(r.targets) && r.targets.length > 0) ?? null;
  const targeted = ((lastDirected?.targets ?? []) as string[]).filter((k) => MEMBER_KEYS.includes(k));
  if (targeted.length && targeted.length < MEMBER_KEYS.length) {
    const { data: replyRows } = await db
      .from('messages')
      .select('member_key,content,captured_at,role')
      .eq('session_id', sessionId)
      .in('member_key', targeted)
      .gt('captured_at', lastDirected!.created_at)
      .order('captured_at', { ascending: true });
    const replied = [...new Set(((replyRows ?? []) as { member_key: string }[]).map((r) => r.member_key))];
    if (replied.length < targeted.length) {
      return json({ ok: true, skipped: 'mention-waiting', expected: targeted.length, replied: replied.length, targeted });
    }
    const lastReply = ((replyRows ?? []) as { member_key: string; content: string }[]).slice(-1)[0];
    const lines = cleanBody(String(lastReply?.content ?? '')).split(/\n+/).map((x) => x.trim()).filter(Boolean).slice(0, 2);
    const title = `${memberName(lastReply?.member_key ?? '')} رد على منشنك`;
    const body = lines.join('\n').slice(0, 240) || 'شوف ردّه في الشات.';
    const appUrl0 = Deno.env.get('APP_URL') ?? 'https://ai-council-6q9.pages.dev';
    const mentionUrl = `${appUrl0}/session/?id=${sessionId}&view=chat`;
    const { data: subsM } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth');
    if (!subsM?.length) return json({ ok: true, sent: 0, mode: 'mention', expected: targeted.length });
    const payloadM = JSON.stringify({
      title,
      body,
      icon: `/member-icons/${lastReply?.member_key ?? 'instinct'}.png`,
      url: mentionUrl,
      session_id: sessionId,
      tag: `m-${lastDirected?.id ?? sessionId}-${lastReply?.member_key ?? 'x'}`,
      renotify: true,
      timestamp: Date.now(),
      actions: [{ action: 'open', title: 'فتح الشات' }, { action: 'mute', title: 'كتم' }],
      action_url: `${supabaseUrl}/functions/v1/push`
    });
    let sentM = 0;
    const goneM: string[] = [];
    for (const s of subsM) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payloadM,
          { TTL: 3600, urgency: 'high' }
        );
        sentM++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) goneM.push(s.id);
      }
    }
    if (goneM.length) await db.from('push_subscriptions').delete().in('id', goneM);
    return json({ ok: true, mode: 'mention', sent: sentM, removed: goneM.length, expected: targeted.length, member: lastReply?.member_key });
  }

  /* ---------- الحالة من بيانات حقيقية (session_overview + الجولات) ---------- */
  const { data: ov } = await db
    .from('session_overview')
    .select('status,members,answered,decided,needs_human,round_idx,round_id')
    .eq('id', sessionId)
    .maybeSingle();

  const { data: roundRows } = await db
    .from('rounds')
    .select('id,idx,kind,started_at,summary')
    .eq('session_id', sessionId)
    .order('idx');
  const rounds = (roundRows ?? []) as { id: string; idx: number; kind: string; started_at?: string; summary?: string | null }[];
  const finalRound = rounds.filter((r) => r.kind === 'final').sort((a, b) => a.idx - b.idx).pop();
  const newerDebate = !!finalRound && rounds.some((r) => r.kind !== 'final' && (r.started_at ?? '') > (finalRound.started_at ?? ''));
  const decided = !!finalRound && !newerDebate;

  const members = ov?.members ?? 0;
  const answered = ov?.answered ?? 0;
  const status = ov?.status ?? 'draft';
  const state: SummaryState =
    ov?.needs_human ? 'blocked'
      : (decided || status === 'done') ? 'done'
        : status === 'draft' ? 'draft'
          : (members > 0 && answered >= members) ? 'waiting'
            : 'running';

  // آخر مداخلة + قرار الحسم للخلاصة
  const { data: lastMsg } = await db
    .from('messages')
    .select('member_key,content,captured_at')
    .eq('session_id', sessionId)
    .eq('role', 'answer')
    .order('captured_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data: verdictMsg } = finalRound
    ? await db.from('messages').select('content').eq('round_id', finalRound.id).eq('role', 'answer').limit(1).maybeSingle()
    : { data: null };

  // ملخص المشغّل: للجلسة المنتهية ملخص جولة الحسم، وغير كده ملخص الجولة الحالية
  const currentRound = rounds.filter((r) => r.id === ov?.round_id)[0]
    ?? rounds.filter((r) => r.kind !== 'final').sort((a, b) => a.idx - b.idx).pop();
  const roundSummary = state === 'done' ? (finalRound?.summary ?? null) : (currentRound?.summary ?? null);

  const summary = buildSummary({
    state,
    members,
    answered,
    roundIdx: ov?.round_idx ?? 0,
    verdict: verdictMsg?.content ?? null,
    lastAnswer: lastMsg ? { member_key: lastMsg.member_key, content: lastMsg.content } : null,
    roundSummary
  });

  /* شرط صارم: مفيش أي إشعار تقدّم/ردود لو مفيش ولا رد في الجولة الجارية.
     ولو الحالة «مستنية توجيه» أو «محتاجة تدخّل» أو «منتهية» الإشعار مسموح. */
  if (state === 'running' && answered === 0) {
    return json({ ok: true, skipped: 'no-answers-yet', state, members, answered });
  }

  // رابط التطبيق: من السر APP_URL وإلا الدومين الرسمي
  const appUrl = Deno.env.get('APP_URL') ?? 'https://ai-council-6q9.pages.dev';
  const { actions, url } = await actionsFor(state, sessionId, triggerSecret, Date.now(), appUrl);

  const { data: subs, error } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth');
  if (error) return json({ error: error.message }, 500);
  if (!subs?.length) return json({ ok: true, sent: 0, removed: 0, member, state });

  const payload = JSON.stringify({
    title,                                   // عنوان الجلسة (مختصر)
    body: `${pickText(kind as PushKind)}\n${summary}`,   // الجملة الودودة + خلاصة الجولة
    icon: kind === 'done' ? '/notif-icon-192.png' : `/member-icons/${member}.png`,  // التقرير النهائي: الأيقونة العامة؛ إشعارات الجولات: أيقونة العضو
    url,                                     // وجهة الضغط: رابط كامل فيه معرّف الجلسة
    session_id: sessionId,                   // للـservice worker (توجيه النافذة المفتوحة)
    // tag مميّز لكل نوع: ردود الجولة تفضل منفصلة، والملخص والنهائي ليهم tags لوحدهم
    tag: kind === 'done'
      ? `s-${sessionId}-final`
      : `r-${iconRoundId ?? sessionId}-round`,
    renotify: true,                          // نفس الـtag يتحدّث بهدوء بدل ما يختفي
    timestamp: Date.now(),                   // وقت العرض (ms) عشان الترتيب على أندرويد
    actions,                                 // أزرار الحالة (حد أقصى ٢)
    action_url: `${supabaseUrl}/functions/v1/push`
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

  // نحفظ آخر عضو ظهر عشان الإشعار الجاي يختار غيره (إشعارات الجولات بس، التقرير النهائي مالوش عضو)
  if (sent > 0 && iconRoundId && kind !== 'done') {
    await db
      .from('push_log')
      .update({ member_key: member })
      .eq('round_id', iconRoundId)
      .eq('kind', 'round');
  }

  return json({ ok: true, sent, removed: gone.length, total: subs.length, member, state, actions: actions.length });
});
