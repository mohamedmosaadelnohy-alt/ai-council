/* Service Worker — يخلي التطبيق قابل للتثبيت (WebAPK على أندرويد) ويفتح بسرعة */
const CACHE = 'ai-council-v65-28';
/* v65-15: مهلة الشبكة قبل الرجوع للكاش في ملفات CSS/JS */
const NET_TIMEOUT = 1800;
const SHARE_CACHE = 'ai-council-share-target-v1';
/* v65-10: قائمة الجلسات الخاصة + دوال التمويه (نفس الملف بيتختبر بره) */
const PRIV_CACHE = 'ai-council-private-ids-v1';
/* v65-19: منطق التمويه مدمج جوه sw.js نفسه — مفيش importScripts ولا ملف خارجي ممكن يفشل تحميله.
   نفس منطق public/sw-sanitize.js بالحرف (الملف بره لسه بيتختبر لوحده، بس الـSW مش بيعتمد عليه). */
function isPrivatePush(data, privateIds, loaded) {
  var d = data || {};
  if (d.private === true || d.is_private === true) return true;
  if (d.private === false || d.is_private === false) return false;
  if (loaded !== true) return true;   /* حالة باردة: fail-closed — نعتبره خاص ونموّه */
  if (d.session_id && privateIds && privateIds.length) {
    return privateIds.map(String).indexOf(String(d.session_id)) !== -1;
  }
  return false;
}
function sanitizePush(data, privateIds, loaded) {
  var d = data || {};
  if (!isPrivatePush(d, privateIds, loaded)) return d;
  var sid = d.session_id ? String(d.session_id) : '';
  return {
    title: 'المجلس',
    body: 'لديك تحديث جديد',
    url: sid ? ('/session/?id=' + encodeURIComponent(sid) + '&private=1') : '/',
    tag: 'council',
    icon: '/notif-icon-192.png',
    session_id: sid,
    private: true,
    actions: [],
    silent: false
  };
}
self.__sanitizePush = sanitizePush;
self.__isPrivatePush = isPrivatePush;
let PRIVATE_IDS = [];
let PRIV_LOADED = false;
async function loadPrivateIds() {
  try {
    const c = await caches.open(PRIV_CACHE);
    const r = await c.match('/__priv/ids');
    if (r) { PRIVATE_IDS = (await r.json()) || []; PRIV_LOADED = true; }
  } catch (e) { /* ignore */ }
}
async function savePrivateIds(ids) {
  PRIVATE_IDS = Array.isArray(ids) ? ids.map(String) : [];
  PRIV_LOADED = true;
  try {
    const c = await caches.open(PRIV_CACHE);
    await c.put('/__priv/ids', new Response(JSON.stringify(PRIVATE_IDS), { headers: { 'content-type': 'application/json' } }));
  } catch (e) { /* ignore */ }
}
const PRECACHE = ['/', '/share/', '/session/', '/manifest.webmanifest', '/badge-96.png', '/badge-72.png', '/notif-icon-192.png', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/avatar-user.webp',
  '/member-icons/instinct.png', '/member-icons/gemini.png', '/member-icons/chatgpt.png', '/member-icons/claude.png', '/member-icons/deepseek.png'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try { await cache.addAll(PRECACHE); } catch (e) { /* بعض الملفات قد تفشل، ما نكسرش التثبيت */ }
    await self.skipWaiting();
  })());
});

// نسخة جديدة مستنية: تاخد مكان القديمة فورًا
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'skip-waiting') { try { self.skipWaiting(); } catch (e) { /* ignore */ } }
  /* v65-10: التطبيق يبلّغ الـSW بمعرّفات الجلسات الخاصة عشان أي إشعار عليها يتموّه */
  if (event.data && event.data.type === 'private-ids') { event.waitUntil(savePrivateIds(event.data.ids)); }
  /* v65-22: التطبيق بيسأل الـSW نسخته — عشان زر «تجربة إشعار محلي» يعرض النسخة الشغالة فعلًا */
  if (event.data && event.data.type === 'sw-version') {
    try {
      if (event.ports && event.ports[0]) event.ports[0].postMessage({ version: CACHE });
      else if (event.source) event.source.postMessage({ type: 'sw-version', version: CACHE });
    } catch (e) { console.error('[sw] sw-version reply failed', e); }
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

/* v62: مشاركة أندرويد بملفات (POST multipart) — الملفات تتخزن في كاش خاص والتطبيق يقراها بعد التحويل */
async function handleShareTarget(event) {
  try {
    const form = await event.request.formData();
    const title = String(form.get('title') || '');
    const text = String(form.get('text') || '');
    const link = String(form.get('url') || '');
    const raw = form.getAll('media').filter((f) => f && typeof f !== 'string' && f.size > 0);
    const cache = await caches.open(SHARE_CACHE);
    const meta = {
      title, text, url: link, at: Date.now(),
      files: raw.map((f, i) => ({ i, name: f.name || `ملف-${i + 1}`, type: f.type || '', size: f.size }))
    };
    await cache.put('/__share/meta', new Response(JSON.stringify(meta), { headers: { 'content-type': 'application/json' } }));
    for (let i = 0; i < raw.length; i++) {
      await cache.put('/__share/f' + i, new Response(raw[i], {
        headers: { 'content-type': raw[i].type || 'application/octet-stream' }
      }));
    }
    const q = new URLSearchParams();
    if (title) q.set('title', title);
    if (text) q.set('text', text);
    if (link) q.set('url', link);
    if (raw.length) q.set('files', '1');
    /* v64.1: الملفات بتروح شيت اختيار الوجهة بدل ما تتحول إجباريًا على آخر جلسة */
    return Response.redirect('/share/?' + q.toString(), 303);
  } catch (e) {
    return Response.redirect('/?share=1', 303);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method === 'POST') {
    const u = new URL(req.url);
    if (u.origin === self.location.origin && /^\/share-target\/?$/.test(u.pathname)) {
      event.respondWith(handleShareTarget(event));
    }
    return;
  }
  if (req.method !== 'GET') return;                    // المشاركة GET فقط، والباقي يمر عادي
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;      // Supabase وغيرها ما تتحفظش
  // طلبات الـAPI والمصادقة: تمر مباشرة على الشبكة بدون كاش (حماية التوكن والتحديثات)
  if (/\/(api|auth|functions)\//.test(url.pathname) || req.headers.get('authorization')) return;

  // صفحات: شبكة أولًا، ولو فشلت نرجع النسخة المحفوظة
  // صفحات المشاركة فيها نص المستخدم: بلا كاش، ولا تتخزن على الجهاز
  if (req.mode === 'navigate' && /[?&](title|text|url|share)=/.test(url.search)) return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE);
        cache.put(req, fresh.clone());
        return fresh;
      } catch (e) {
        // أوفلاين: نفس الرابط، وإلا نفس المسار بلا query (مثل /session/ مع ?id=…)، وإلا الرئيسية
        const cache = await caches.open(CACHE);
        const hit = (await caches.match(req))
          || (await cache.match(url.pathname))
          || (await caches.match('/'));
        return hit || new Response('غير متصل — افتح التطبيق مرة وأنت متصل عشان تُحفظ نسخة للقراءة.', {
          status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // v65-15: CSS/JS = network-first بمهلة قصيرة (١٨٠٠ms) — أي تحديث يوصل كامل من أول فتحة،
  // ولو النت قطع أو المهلة ضربت نرجع النسخة المخزّنة فورًا (من غير 504 فاضي لو الكاش موجود)
  const isCode = /\.(css|js)$/.test(url.pathname);
  const isAsset = /\.(png|webp|jpg|jpeg|gif|svg|webmanifest|woff2?)$/.test(url.pathname);
  if (isCode) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req);
      const net = fetch(req).then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; });
      if (!cached) {
        try { return await net; } catch (e) { return new Response('', { status: 504, statusText: 'offline' }); }
      }
      try {
        return await Promise.race([
          net,
          new Promise((_, reject) => setTimeout(() => reject(new Error('sw-timeout')), NET_TIMEOUT))
        ]);
      } catch (e) {
        event.waitUntil(net.catch(() => null));   // الشبكة تكمّل في الخلفية وتحدّث الكاش
        return cached;
      }
    })());
    return;
  }

  // أصول ثابتة (صور/خطوط/أيقونات): Stale-While-Revalidate — الكاش فورًا والتحديث في الخلفية
  if (isAsset) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => null);
      if (cached) { event.waitUntil(network); return cached; }
      const res = await network;
      return res || new Response('', { status: 504, statusText: 'offline' });
    })());
  }
});

/* ---------- إشعارات Web Push ---------- */
self.addEventListener('push', (event) => {
  /* v65-19: إشعار دايماً بيظهر. أي خطأ أو فشل في أي خطوة → إشعار مموّه آمن، والخطأ يتسجل
     في الكونسول من غير ما نبلعه. ممنوع تمامًا عرض النص الخام في catch/else. */
  const MASKED_TITLE = 'المجلس';
  const MASKED_BODY = 'لديك تحديث جديد';

  const showMasked = async (reason) => {
    try {
      const masked = {
        body: MASKED_BODY,
        tag: 'council-' + CACHE,
        renotify: true,
        icon: '/notif-icon-192.png',
        badge: '/badge-96.png',
        dir: 'rtl',
        lang: 'ar',
        actions: [],
        data: { url: '/', session_id: '', tag: 'council', icon: '/notif-icon-192.png', actions: [], action_url: '', sw: CACHE }
      };
      try {
        await self.registration.showNotification(MASKED_TITLE, masked);
      } catch (e1) {
        /* v65-22: لو الأيقونة/الشارة هي المانع، نعيد بدونهم قبل ما نستسلم */
        console.error('[sw v65-22] masked showNotification failed — retry without icon/badge', reason, e1);
        const { icon, badge, ...rest } = masked;
        void icon; void badge;
        await self.registration.showNotification(MASKED_TITLE, rest);
      }
    } catch (e) {
      console.error('[sw v65-22] masked notification failed', reason, e);
    }
  };

  event.waitUntil((async () => {
    /* v65-20: payload مش JSON ⇒ صفر عرض للنص الخام — على طول الإشعار المموّه */
    let data = {};
    let badPayload = false;
    try {
      data = event.data ? event.data.json() : {};
    } catch (e) {
      badPayload = true;
      console.error('[sw v65-20] push payload is not JSON — masked notification only', e);
    }
    if (badPayload) { await showMasked('bad-payload'); return; }

    /* v65-10: تمويه كامل لأي إشعار على جلسة خاصة — بنستنى تحميل القائمة الأول (مفيش سباق)،
       ولو الكاش بطيء بنكمل على وضع fail-closed (نموّه) بدل ما نسرّب. */
    try {
      if (!PRIV_LOADED) {
        await Promise.race([
          loadPrivateIds(),
          new Promise((r) => setTimeout(r, 300))
        ]);
      }
    } catch (e) {
      console.error('[sw v65-20] private-ids load failed — continuing fail-closed', e);
    }

    try {
      const sanitizer = (typeof self.__sanitizePush === 'function') ? self.__sanitizePush : sanitizePush;
      const clean = sanitizer(data, PRIVATE_IDS, PRIV_LOADED) || {};
      const title = clean.title || MASKED_TITLE;
      const body = clean.body || MASKED_BODY;
      /* v65-22: علامة النسخة جوه الـtag (مش باينة للمستخدم) عشان نعرف أي SW عرض الإشعار.
         وفي حالة «تجربة»: tag فريد لكل إشعار وrenotify مقفول — عشان إشعار قديم بنفس الـtag
         ما يمنعش ظهور الجديد على أندرويد. */
      const isTest = String((data && data.kind) || '') === 'test';
      const tagBase = clean.tag || 'council';
      const opts = {
        body,
        tag: isTest ? `${tagBase}-test-${Date.now()}` : `${tagBase}-${CACHE}`,
        renotify: !isTest,
        icon: clean.icon || '/notif-icon-192.png',
        badge: '/badge-96.png',
        dir: 'rtl',
        lang: 'ar',
        actions: Array.isArray(clean.actions) ? clean.actions.slice(0, 2).map((a) => ({ action: a.action, title: a.title })) : [],
        data: {
          url: clean.url || '/',
          session_id: clean.session_id || '',
          tag: tagBase,
          icon: clean.icon || '/notif-icon-192.png',
          actions: [],
          action_url: '',
          sw: CACHE
        }
      };
      try {
        await self.registration.showNotification(title, opts);
      } catch (e1) {
        console.error('[sw v65-22] showNotification failed — retry without icon/badge', e1);
        const { icon, badge, ...rest } = opts;
        void icon; void badge;
        await self.registration.showNotification(title, rest);
      }
    } catch (e) {
      /* فشل التمويه أو العرض نفسه: إشعار مموّه بديل + الخطأ مسجّل (مش متبلّع) */
      console.error('[sw v65-20] push handler failed — falling back to masked notification', e);
      await showMasked(e);
    }
  })());
  return;
});

/** رابط مطلق دايماً: https://<origin>/session/?id=… */
function absoluteUrl(raw, sessionId) {
  const fallback = sessionId ? `/session/?id=${sessionId}` : '/';
  try { return new URL(raw || fallback, self.location.origin).href; }
  catch (e) { return self.location.origin + fallback; }
}

/** فتح الجلسة: نافذة موجودة تتوجّه، وإلا نافذة جديدة — كل الخطوات جوه waitUntil */
async function openSession(target, sessionId) {
  let opened = false;
  try {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const appWindow = all.find((c) => (c.url || '').startsWith(self.location.origin)) || all[0] || null;

    if (appWindow) {
      try {
        const nav = await appWindow.navigate(target);
        if (nav) { try { await nav.focus(); } catch (e) { /* ignore */ } opened = true; }
      } catch (e) { /* navigate مش مسموح أحيانًا في WebAPK */ }

      if (!opened) {
        try { appWindow.postMessage({ type: 'open-session', sessionId: sessionId, url: target }); } catch (e) { /* ignore */ }
        try { await appWindow.focus(); } catch (e) { /* ignore */ }
        await new Promise((r) => setTimeout(r, 700));
        const again = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        opened = again.some((c) => (c.url || '').startsWith(target));
      }
    }
  } catch (e) { /* ignore */ }

  if (!opened) {
    try { await self.clients.openWindow(target); } catch (e) { /* ignore */ }
  }
}

/** تنفيذ الأمر في الخلفية + تأكيد بصري صامت على نفس الإشعار (نفس الـtag، بلا أزرار) */
async function runAction(notif, d, spec) {
  const tag = d.tag || 'council';
  const base = {
    tag: tag,                                  // نفس الـtag = استبدال في نفس المكان
    icon: d.icon || '/notif-icon-192.png',
    badge: '/badge-96.png',
    dir: 'rtl',
    lang: 'ar',
    silent: true,                              // بلا صوت ولا اهتزاز
    renotify: false,
    requireInteraction: false,
    actions: [],                               // الأزرار تختفي بعد الضغط
    data: { url: d.url || '/', session_id: d.session_id || '', tag: tag }
  };
  const show = async (body) => {
    try { await self.registration.showNotification(notif.title || 'المجلس', { ...base, body: body }); }
    catch (e) { /* ignore */ }
  };

  // (١) لحظة الضغط، قبل ما الـfetch يخلص
  await show('⏳ جاري تنفيذ الأمر…');

  let body;
  try {
    const res = await fetch(d.action_url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: spec.token })
    });
    const out = await res.json().catch(() => ({}));
    if (res.ok && out && out.ok !== false) {
      // (٢) نجاح: نص ثابت واضح لكل أمر
      body = spec.action === 'report' ? '✓ جاري كتابة التقرير النهائي' : '✓ تم الإرسال — الأعضاء شغالين على الجولة';
    } else {
      body = out && out.message ? `⚠️ ${out.message}` : '⚠️ فشل الإرسال — اضغط للمحاولة';
    }
  } catch (e) {
    // (٣) انقطاع أو فشل: الضغط على الإشعار يفتح الجلسة
    body = '⚠️ فشل الإرسال — اضغط للمحاولة';
  }
  await show(body);
}

self.addEventListener('notificationclick', (event) => {
  const d = event.notification.data || {};
  const act = event.action || '';
  const spec = (d.actions || []).find((a) => a.action === act);

  // أمر في الخلفية (جولة تالية / تقرير نهائي / جولة إضافية): يتنفّذ من غير فتح التطبيق
  if (act && spec && spec.token && d.action_url) {
    event.waitUntil(runAction(event.notification, d, spec));
    return;
  }

  // زر «أضف توجيه» / «افتح الخلاصة» أو ضغط على جسم الإشعار: نفتح الجلسة نفسها
  const sessionId = d.session_id || '';
  const target = absoluteUrl(d.url, sessionId);
  event.waitUntil((async () => {
    try { await event.notification.close(); } catch (e) { /* ignore */ }
    await openSession(target, sessionId);
  })());
});
