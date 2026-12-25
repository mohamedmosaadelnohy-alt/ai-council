/* Service Worker — يخلي التطبيق قابل للتثبيت (WebAPK على أندرويد) ويفتح بسرعة */
const CACHE = 'ai-council-v65-17';
/* v65-15: مهلة الشبكة قبل الرجوع للكاش في ملفات CSS/JS */
const NET_TIMEOUT = 1800;
const SHARE_CACHE = 'ai-council-share-target-v1';
/* v65-10: قائمة الجلسات الخاصة + دوال التمويه (نفس الملف بيتختبر بره) */
const PRIV_CACHE = 'ai-council-private-ids-v1';
try { importScripts('/sw-sanitize.js'); } catch (e) { /* ignore */ }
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
  let data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch (e) { data = { body: event.data ? event.data.text() : '' }; }
  /* v65-10: تمويه كامل لأي إشعار على جلسة خاصة — بنستنى تحميل القائمة الأول (مفيش سباق)،
     ولو الكاش بطيء بنكمل على وضع fail-closed (نموّه) بدل ما نسرّب. */
  event.waitUntil((async () => {
    if (!PRIV_LOADED) {
      await Promise.race([
        loadPrivateIds(),
        new Promise((r) => setTimeout(r, 300))
      ]);
    }
    try {
      if (typeof self.__sanitizePush === 'function') {
        const clean = self.__sanitizePush(data, PRIVATE_IDS, PRIV_LOADED);
        const title = clean.title || 'المجلس';
        const body = clean.body || 'لديك تحديث جديد';
        const opts = {
          body,
          tag: clean.tag || 'council',
          renotify: true,
          icon: clean.icon || '/notif-icon-192.png',
          badge: '/badge-96.png',
          dir: 'rtl',
          lang: 'ar',
          actions: Array.isArray(clean.actions) ? clean.actions.slice(0, 2).map((a) => ({ action: a.action, title: a.title })) : [],
          data: {
            url: clean.url || '/',
            session_id: clean.session_id || '',
            tag: clean.tag || 'council',
            icon: clean.icon || '/notif-icon-192.png',
            actions: [],
            action_url: ''
          }
        };
        await self.registration.showNotification(title, opts);
      }
    } catch (e) { /* ignore */ }
  })());
  return;

  const title = data.title || 'المجلس';
  const body = data.body || 'فيه تحديث في المجلس.';
  const url = data.url || '/';
  const tag = data.tag || 'council';
  const icon = data.icon || '/notif-icon-192.png';   // الأيقونة العامة (إشعار مش تابع لعضو)

  // أزرار الحالة (حد أقصى ٢ عشان تظهر دايماً على أندرويد كروم)
  const actions = Array.isArray(data.actions) ? data.actions.slice(0, 2).map((a) => ({ action: a.action, title: a.title })) : [];

  event.waitUntil(self.registration.showNotification(title, {
    body: body,
    tag: tag,
    renotify: true,
    icon: icon,              // أيقونة العضو (كبيرة)
    badge: '/badge-96.png',  // شارة أحادية اللون (كلمة «المجلس» بيضاء)
    dir: 'rtl',
    lang: 'ar',
    actions: actions,
    data: {
      url: url,                                                  // رابط كامل (https://…) جاي من الفنكشن
      session_id: data.session_id || '',                         // معرّف الجلسة للتوجيه
      tag: tag,
      icon: icon,
      actions: Array.isArray(data.actions) ? data.actions : [],   // ومعاها التوكن الموقّع لكل أمر
      action_url: data.action_url || ''                            // فنكشن تنفيذ الأوامر
    }
  }));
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
