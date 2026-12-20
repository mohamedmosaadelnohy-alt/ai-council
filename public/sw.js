/* Service Worker — يخلي التطبيق قابل للتثبيت (WebAPK على أندرويد) ويفتح بسرعة */
const CACHE = 'ai-council-v4';
const PRECACHE = ['/', '/share/', '/manifest.webmanifest', '/badge-96.png', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png'];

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

  event.waitUntil(self.registration.showNotification(title, {
    body: body,
    tag: tag,
    renotify: true,
    icon: icon,              // أيقونة العضو (كبيرة)
    badge: '/badge-96.png',  // شارة أحادية اللون (M أبيض)
    dir: 'rtl',
    lang: 'ar',
    data: { url: url }
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;

  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // الجلسة مفتوحة بالفعل: نركّز عليها
    const exact = all.find((c) => c.url.startsWith(target));
    if (exact) { try { await exact.focus(); } catch (e) { /* ignore */ } return; }
    // فيه نافذة للتطبيق: نوجّهها للجلسة
    if (all.length) {
      try { await all[0].navigate(target); } catch (e) { /* ignore */ }
      try { await all[0].focus(); } catch (e) { /* ignore */ }
      return;
    }
    // مفيش نافذة: نفتح واحدة (مسموح لأن ده جاي من ضغطة إشعار)
    try { await self.clients.openWindow(target); } catch (e) { /* ignore */ }
  })());
});
