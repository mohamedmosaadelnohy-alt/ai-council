#!/usr/bin/env node
/**
 * اختبارات وحدة لـ tools/linkctx.mjs — بدون شبكة.
 * التشغيل: node test/unit.mjs
 */
import assert from 'node:assert/strict';
import {
  extractUrls,
  classify,
  parseVtt,
  captionCandidates,
  clip,
  buildContext,
  cleanJina,
  looksLikeLoginWall,
  LIMITS,
} from '../tools/linkctx.mjs';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`ok   ${name}`);
  } catch (e) {
    console.log(`FAIL ${name}\n     ${e.message}`);
    process.exitCode = 1;
  }
}

// ── استخراج الروابط ──
test('يستخرج روابط من نص عربي مع ترقيم ملتصق', () => {
  const urls = extractUrls('شوف https://youtu.be/abc123، وكمان https://example.com/a?b=1).', 10);
  assert.deepEqual(urls, ['https://youtu.be/abc123', 'https://example.com/a?b=1']);
});

test('يزيل التكرار ويوحّد www', () => {
  const urls = extractUrls('https://example.com/x و https://example.com/x/ و www.example.com/x', 10);
  assert.equal(urls.length, 1);
  assert.equal(urls[0], 'https://example.com/x');
});

test('يحترم سقف عدد الروابط', () => {
  const urls = extractUrls('https://a.com/1 https://b.com/2 https://c.com/3', 2);
  assert.equal(urls.length, 2);
});

test('يتجاهل ما ليس رابط', () => {
  assert.deepEqual(extractUrls('مفيش روابط هنا، بس كلام.', 5), []);
});

// ── التصنيف ──
test('تصنيف المنصات', () => {
  assert.equal(classify('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'youtube');
  assert.equal(classify('https://youtu.be/dQw4w9WgXcQ'), 'youtube');
  assert.equal(classify('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'youtube');
  assert.equal(classify('https://www.tiktok.com/@nasa/video/123'), 'tiktok');
  assert.equal(classify('https://vm.tiktok.com/ZMabc/'), 'tiktok');
  assert.equal(classify('https://www.instagram.com/reel/ABC/'), 'instagram');
  assert.equal(classify('https://fb.watch/abc/'), 'facebook');
  assert.equal(classify('https://www.facebook.com/watch/?v=1'), 'facebook');
  assert.equal(classify('https://example.com/article'), 'article');
  assert.equal(classify('https://www.youtube.com/@channel'), 'unknown');
});

// ── تحليل VTT ──
const VTT_AR = `WEBVTT
Kind: captions
Language: ar

00:00:00.320 --> 00:00:03.790 align:start position:0%
 
مرحبا بكم في الفيديو

00:00:03.790 --> 00:00:03.800 align:start position:0%
 
 

00:00:03.800 --> 00:00:06.790 align:start position:0%
 
مرحبا بكم في الفيديو
<00:00:04.039><c> النهاردة</c><c> هنتكلم</c>

00:00:06.790 --> 00:00:09.000 align:start position:0%
النهاردة هنتكلم
عن الذكاء الاصطناعي

00:00:09.000 --> 00:00:11.000
[Music]

00:00:11.000 --> 00:00:13.000
&amp; خلاص كده
`;

test('VTT: يشيل التوقيتات والوسوم والتكرار ويحافظ على العربي', () => {
  const t = parseVtt(VTT_AR);
  assert.ok(t.startsWith('مرحبا بكم في الفيديو'), t);
  assert.ok(t.includes('النهاردة هنتكلم'));
  assert.ok(t.includes('عن الذكاء الاصطناعي'));
  assert.ok(!t.includes('-->'));
  assert.ok(!/<c>/.test(t));
  assert.ok(!/\[Music\]/i.test(t));
  assert.ok(!t.includes('&amp;'), t);
  // التكرار المتدحرج مايتكررش
  assert.equal(t.split('مرحبا بكم في الفيديو').length - 1, 1, t);
});

test('VTT: نص فاضي أو هيدر بس يرجع فاضي', () => {
  assert.equal(parseVtt('WEBVTT\nKind: captions\n'), '');
});

// ── أولوية اللغات ──
test('اللغة: عربي أولاً ثم إنجليزي', () => {
  const c = captionCandidates({ subtitles: { en: [{}] }, automatic_captions: { ar: [{}], 'en-orig': [{}] } });
  assert.deepEqual(c[0], { lang: 'ar', auto: true });
  assert.deepEqual(c[1], { lang: 'en', auto: false });
});

test('اللغة: إنجليزي لو مفيش عربي', () => {
  const c = captionCandidates({ subtitles: {}, automatic_captions: { 'en-orig': [{}], de: [{}] } });
  assert.deepEqual(c, [{ lang: 'en-orig', auto: true }]);
});

test('اللغة: مفيش كابشنز', () => {
  assert.deepEqual(captionCandidates({}), []);
});

// ── السقوف ──
test('clip: يحترم السقف ويضيف علامة الاقتطاع', () => {
  const long = 'ا'.repeat(5000);
  const out = clip(long, 2000);
  assert.ok(out.length <= 2000, `len=${out.length}`);
  assert.ok(out.includes('[مقتطع]'));
  assert.equal(clip('قصير', 2000), 'قصير');
});

test('السقوف المعلنة', () => {
  assert.equal(LIMITS.transcript, 12000);
  assert.equal(LIMITS.description, 2000);
  assert.equal(LIMITS.article, 12000);
  assert.equal(LIMITS.context, 18000);
  assert.equal(LIMITS.videoBytes, 8 * 1024 * 1024);
});

// ── السياق ──
test('buildContext: عنوان ورابط ونص من غير تكرار الرابط', () => {
  const ctx = buildContext([
    {
      url: 'https://example.com/a',
      kind: 'article',
      title: 'عنوان',
      description: 'وصف',
      transcript: 'نص المقال',
      frames: [],
      error: null,
      source: 'r.jina.ai',
    },
  ]);
  assert.ok(ctx.includes('عنوان'));
  assert.ok(ctx.includes('نص المقال'));
  assert.equal(ctx.split('https://example.com/a').length - 1, 1);
});

test('buildContext: رابط فاشل بيوضح السبب', () => {
  const ctx = buildContext([
    { url: 'https://x.com/p/1', kind: 'instagram', title: '', description: '', transcript: '', frames: [], error: 'protected', error_detail: 'محتاج تسجيل دخول', source: '' },
  ]);
  assert.ok(ctx.includes('protected'));
  assert.ok(ctx.includes('محتاج تسجيل دخول'));
});

test('buildContext: السقف الكلي 18000', () => {
  const blocks = Array.from({ length: 6 }, (_, i) => ({
    url: `https://example.com/${i}`,
    kind: 'article',
    title: `مقال ${i}`,
    description: 'وصف',
    transcript: 'س'.repeat(8000),
    frames: [],
    error: null,
    source: 'r.jina.ai',
  }));
  const ctx = buildContext(blocks);
  assert.ok(ctx.length <= LIMITS.context, `ctx len=${ctx.length}`);
});

// ── تنضيف jina ──
test('cleanJina: يشيل الهيدرز ويحتفظ بالعنوان والنص', () => {
  const raw = `Title: مقال تجريبي\nURL Source: https://example.com/a\nPublished Time: 2026-01-01\nWarning: x\nMarkdown Content:\n# عنوان\n\nالنص هنا [رابط](https://x) ![صورة](https://y/i.png)`;
  const p = cleanJina(raw);
  assert.equal(p.title, 'مقال تجريبي');
  assert.ok(p.body.includes('النص هنا'));
  assert.ok(p.body.includes('رابط'));
  assert.ok(!p.body.includes('https://y/i.png'));
  assert.ok(!p.body.includes('URL Source'));
});

test('كشف حائط تسجيل الدخول', () => {
  const raw = 'Title: Login • Instagram\nURL Source: https://www.instagram.com/nasa/\nFinal URL: https://www.instagram.com/accounts/login/?next=/nasa/\nMarkdown Content:\n...';
  const p = cleanJina(raw);
  assert.equal(looksLikeLoginWall(raw, p), true);
  const ok = cleanJina('Title: مقال\nURL Source: https://example.com\nMarkdown Content:\nنص عادي طويل شوية عن الموضوع');
  assert.equal(looksLikeLoginWall('', ok), false);
});

console.log(`\n${passed} tests passed`);
