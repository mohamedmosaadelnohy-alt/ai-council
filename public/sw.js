/* Service Worker — يخلي التطبيق قابل للتثبيت (WebAPK على أندرويد) ويفتح بسرعة */
const CACHE = 'ai-council-v7';
const PRECACHE = ['/', '/share/', '/manifest.webmanifest', '/badge-96.png', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png',
  '/member-icons/instinct.png', '/member-icons/gemini.png', '/member-icons/chatgpt.png', '/member-icons/claude.png', '/member-icons/deepseek.png'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try { await cache.addAll(PRECACHE); } catch (e) { /* بعض الملفات قد تفشل، ما نكسرش التثبيت */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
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
        const cached = await caches.match(req);
        return cached || caches.match('/') || new Response('غير متصل', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  // أصول ثابتة: من الكاش أولًا ثم الشبكة
  if (url.pathname.startsWith('/_next/static/') || /\.(png|svg|webmanifest|woff2?)$/.test(url.pathname)) {
    event.respondWith((async () => {
      const cached = await caches.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok) { const cache = await caches.open(CACHE); cache.put(req, res.clone()); }
      return res;
    })());
  }
});

/* ---------- إشعارات Web Push ---------- */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch (e) { data = { body: event.data ? event.data.text() : '' }; }

  const title = data.title || 'المجلس';
  const body = data.body || 'فيه تحديث في المجلس.';
  const url = data.url || '/';
  const tag = data.tag || 'council';
  const icon = data.icon || '/icon-192.png';

  // أزرار الحالة (حد أقصى ٢ عشان تظهر دايماً على أندرويد كروم)
  const actions = Array.isArray(data.actions) ? data.actions.slice(0, 2).map((a) => ({ action: a.action, title: a.title })) : [];

  event.waitUntil(self.registration.showNotification(title, {
    body: body,
    tag: tag,
    renotify: true,
    icon: icon,              // أيقونة العضو (كبيرة)
    badge: '/badge-96.png',  // شارة أحادية اللون (M أبيض)
    dir: 'rtl',
    lang: 'ar',
    actions: actions,
    data: {
      url: url,
      tag: tag,
      icon: icon,
      actions: Array.isArray(data.actions) ? data.actions : [],   // ومعاها التوكن الموقّع لكل أمر
      action_url: data.action_url || ''                            // فنكشن تنفيذ الأوامر
    }
  }));
});

/** فتح/تركيز التطبيق على وجهة معيّنة */
async function openTarget(target) {
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const exact = all.find((c) => c.url.startsWith(target));
  if (exact) { try { await exact.focus(); } catch (e) { /* ignore */ } return; }
  if (all.length) {
    try { await all[0].navigate(target); } catch (e) { /* ignore */ }
    try { await all[0].focus(); } catch (e) { /* ignore */ }
    return;
  }
  try { await self.clients.openWindow(target); } catch (e) { /* ignore */ }
}

/** تنفيذ الأمر في الخلفية + تبديل الإشعار بتأكيد صامت قصير */
async function runAction(notif, d, spec) {
  await notif.close();
  const ack = {
    tag: (d.tag || 'council') + '-ack',
    icon: d.icon || '/icon-192.png',
    badge: '/badge-96.png',
    dir: 'rtl',
    lang: 'ar',
    silent: true,           // تأكيد صامت: بلا صوت ولا اهتزاز
    requireInteraction: false,
    data: { url: d.url || '/' }
  };
  let body = 'تمام…';
  try {
    const res = await fetch(d.action_url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: spec.token })
    });
    const out = await res.json().catch(() => ({}));
    if (out && out.message) body = out.message;
    else body = res.ok ? 'تمام…' : 'مقدرتش أنفّذ الأمر';
  } catch (e) {
    body = 'مش عارف أوصل دلوقتي — اضغط لفتح الجلسة';
  }
  try { await self.registration.showNotification(notif.title || 'المجلس', { ...ack, body: body }); } catch (e) { /* ignore */ }
}

self.addEventListener('notificationclick', (event) => {
  const d = event.notification.data || {};
  const target = new URL(d.url || '/', self.location.origin).href;
  const act = event.action || '';
  const spec = (d.actions || []).find((a) => a.action === act);

  // أمر في الخلفية (جولة تالية / تقرير نهائي / جولة إضافية): يتنفّذ من غير فتح التطبيق
  if (act && spec && spec.token && d.action_url) {
    event.waitUntil(runAction(event.notification, d, spec));
    return;
  }

  // زر بيفتح التطبيق على وجهة محددة (أضف توجيه / افتح الخلاصة) أو ضغط على جسم الإشعار
  event.notification.close();
  event.waitUntil(openTarget(target));
});
