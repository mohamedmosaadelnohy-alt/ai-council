/* Service Worker — يخلي التطبيق قابل للتثبيت (WebAPK على أندرويد) ويفتح بسرعة */
const CACHE = 'ai-council-v2';
const PRECACHE = ['/', '/share/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png'];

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
