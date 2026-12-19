# نتائج اختبار «مستخرج الروابط الموحّد» (tools/linkctx.mjs)

تاريخ التشغيل: 2026-12-19، بيئة المشغّل (node 22.24، yt-dlp 2026.10.21، ffmpeg 8.1.3).

## الملفات

- `tools/linkctx.mjs` — السكربت (node stdlib فقط، بدون مكتبات خارجية).
- `test/unit.mjs` — 17 اختبار وحدة بدون شبكة (استخراج، تصنيف، تحليل VTT عربي، أولوية اللغات، السقوف، بناء السياق).
- `test/final_run.sh`، `test/integration.sh`، `test/yt_many.sh` — سكربتات التشغيل الحقيقي المستخدمة تحت.

## واجهة الاستخدام

```
node tools/linkctx.mjs --text "سؤال فيه https://..."
cat question.txt | node tools/linkctx.mjs
```

خيارات: `--max-urls` (افتراضي 8)، `--frames` (افتراضي 4)، `--outdir` (افتراضي `/downloads/linkctx/<hash>` أو `/tmp/linkctx`)، `--timeout` (سقف ثواني لكل رابط، افتراضي 180)، `--verbose`.

الخرج: `{ urls, blocks, context, meta }` حيث كل بلوك = `{url, kind, title, description, transcript, frames, error, error_detail, source, ...}` و`meta.timings` فيها زمن كل رابط.

## نتائج الاختبار الحقيقي

| الحالة | الرابط | الزمن | النتيجة |
|---|---|---|---|
| يوتيوب فيه كلام | youtube.com/watch?v=dQw4w9WgXcQ | 11.5 ث | ترانسكريبت حقيقي 2009 حرف (en) + وصف 1994 حرف + قناة ومدة |
| مقال عام | bbc.com/news | 0.38 ث | نص حقيقي 7794 حرف من r.jina.ai |
| تيك توك عام | tiktok.com/@nasa/video/7695090484124929293 | 4.3 ث | metadata كاملة (العنوان/الحساب/المدة 2:02) + 4 لقطات PNG |
| إنستجرام مقفول | instagram.com/stories/nasa/... | 0.86 ث | `protected` برسالة واضحة |
| فيسبوك عام (إضافي) | facebook.com/watch/?v=10153231379946729 | 3.0 ث | metadata + 4 لقطات |
| يوتيوب محجوب بوت | youtube.com/watch?v=jEjG1F-oYtk | 3.7 ث | `protected` برسالة واضحة |
| سؤال فيه 4 روابط | يوتيوب + مقال + تيك توك + إنستجرام | 17.0 ث | 4 بلوكات، سياق 13325 حرف (تحت سقف 18000) |

### أول 200 حرف من ترانسكريبت اليوتيوب

```
[♪♪♪] ♪ We're no strangers to love ♪ ♪ You know the rules and so do I ♪ ♪ A full commitment's what I'm thinking of ♪ ♪ You wouldn't get this from any other guy ♪ ♪ I just wanna tell you how I'm feelin
```

### أول 200 حرف من المقال

```
Skip to content

Watch Live

* Home
* News
* Sport
* Business
* Technology
...
```
(نص الصفحة الحقيقي بعد شيل هيدرز jina: Title / URL Source / Published Time / Warning / Markdown Content.)

### تيك توك

- metadata: العنوان «NASA's mission reached across the globe…»، الحساب `nasa`، المدة 122 ثانية.
- مفيش كابشنز، فاتنزّل الفيديو (7.4 ميجا، تحت سقف 8) واتولّدت 4 لقطات PNG في `/downloads/linkctx/b0d0448b5804/` عند 15 ث / 46 ث / 1:17 / 1:47. اتأكدت بصريًا إن اللقطة فيها صورة سليمة (576×1024) وكابشن محروق «meeting with leaders».

### الرسائل المقفولة

```
محتاج تسجيل دخول/صلاحية (ومفيش تسجيل دخول في السكربت): [instagram:story] 3456789012345678901: This content is unreachable.
محتاج تسجيل دخول/صلاحية (ومفيش تسجيل دخول في السكربت): [youtube] jEjG1F-oYtk: Sign in to confirm you're not a bot. This helps protect our community.
```

## حاجات ظهرت في البيئة (مهمة)

1. **يوتيوب محجوب بوت-تشيك لمعظم الفيديوهات من IP المشغّل حاليًا.** 8 من 9 فيديوهات (عربي وإنجليزي، مشهور وعادي) رجّعت «Sign in to confirm you're not a bot» بغض النظر عن player_client (web / web_safari / web_embedded / mweb / tv / tv_simply / tv_embedded / ios / android_vr / tv_simply). فيديو واحد فقط عدّى. السكربت بيصنّفها `protected` برسالة صريحة، ومش بيستخدم كوكيز ولا حسابات.
2. **الترانسكريبت العربي التلقائي بيرجع HTTP 429** على يوتيوب (زي ما محمد لاحظ). السكربت بيجرّب لغة واحدة في المرة، retry واحد عند 429، وبعدين ينزل للإنجليزي تلقائيًا.
3. **تيك توك محتاج User-Agent ديسكتوب.** من غيره yt-dlp بيرجع «Unexpected response from webpage request»؛ بالـUA بيرجع metadata عادية. ده مش تسجيل دخول.
4. **إنستجرام/فيسبوك العام شغالين من غير حساب** (ريل/بوست/فيديو عام). الستوريز والبروفايلات محتاجة تسجيل دخول → `protected`.
5. **r.jina.ai بيحجب نطاقات معينة للوصول المجهول** (مثال: theguardian.com → 403 AbuseAlleviationError). السكربت بيصنّفها `rate_limited` مع نص السبب.

## القيود المفروضة في الكود

- سقوف: ترانسكريبت 12000، وصف 2000، مقال 12000، سياق كلي 18000، فيديو 8 ميجا و3 دقايق معالجة للفيديو الواحد.
- مفيش قاعدة بيانات، مفيش جسر، مفيش كوكيز، مفيش تسجيل دخول، مفيش كتابة في أي حساب — قراءة روابط بس.
- كل أمر خارجي (yt-dlp / ffmpeg / ffprobe) بمهلة وقت قاطعة.
