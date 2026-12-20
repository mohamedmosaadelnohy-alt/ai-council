#!/usr/bin/env node
/**
 * اختبارات وحدة لموجّه المشاركة (lib/share.ts) — بدون شبكة وبدون متصفح.
 * التشغيل: npx tsx test/share.mjs
 */
import assert from 'node:assert/strict';
import {
  classifyLink,
  composePrompt,
  splitShare,
  routeShare,
  SHORT_VIDEO_PROMPT,
  LONG_VIDEO_PROMPT,
  ARTICLE_PROMPT,
  RELATED_LINK_PROMPT,
} from '../lib/share.ts';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`ok   ${name}`); }
  catch (e) { console.log(`FAIL ${name}\n     ${e.message}`); process.exitCode = 1; }
}

// ── تصنيف الروابط ──
test('يوتيوب شورتس = فيديو قصير', () => {
  assert.equal(classifyLink('https://www.youtube.com/shorts/aqz-KE-bpKQ'), 'short');
  assert.equal(classifyLink('https://m.youtube.com/shorts/aqz-KE-bpKQ?feature=share'), 'short');
});
test('يوتيوب watch و youtu.be = فيديو طويل', () => {
  assert.equal(classifyLink('https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=10s'), 'long');
  assert.equal(classifyLink('https://youtu.be/aqz-KE-bpKQ'), 'long');
  assert.equal(classifyLink('https://youtube.com/watch?v=x'), 'long');
});
test('تيك توك وإنستجرام وريلز وفيسبوك = فيديو قصير', () => {
  assert.equal(classifyLink('https://www.tiktok.com/@user/video/7695090484124929293'), 'short');
  assert.equal(classifyLink('https://vm.tiktok.com/ZMabc/'), 'short');
  assert.equal(classifyLink('https://www.instagram.com/reel/Dg0iHhQK_Q9/'), 'short');
  assert.equal(classifyLink('https://www.instagram.com/reels/Dg0iHhQK_Q9/'), 'short');
  assert.equal(classifyLink('https://www.instagram.com/p/DWm0UOZgVVf/'), 'short');
  assert.equal(classifyLink('https://www.facebook.com/reel/1234567890'), 'short');
  assert.equal(classifyLink('https://www.facebook.com/watch/?v=10153231379946729'), 'short');
  assert.equal(classifyLink('https://www.facebook.com/share/r/abc123/'), 'short');
});
test('مقالات ومواقع = مقال', () => {
  assert.equal(classifyLink('https://example.com/article'), 'article');
  assert.equal(classifyLink('https://www.theverge.com/2026/1/1/ai-thing'), 'article');
  assert.equal(classifyLink('https://www.instagram.com/nasa/'), 'article');
  assert.equal(classifyLink('https://www.youtube.com/@channel'), 'article');
  assert.equal(classifyLink('not a link'), 'article');
});

// ── فصل الكلام عن الرابط ──
test('رابط لوحده في text: مفيش كلام للمستخدم', () => {
  const r = splitShare({ title: 'How to Share', text: 'https://youtu.be/abc', url: 'https://youtu.be/abc' });
  assert.equal(r.link, 'https://youtu.be/abc');
  assert.equal(r.userText, '');
});
test('كلام + رابط: الكلام يتفصل صح والرابط يتشال منه', () => {
  const r = splitShare({ text: 'شوف الفيديو ده وقولي رأيك https://youtu.be/abc وبعدين كمل' });
  assert.equal(r.link, 'https://youtu.be/abc');
  assert.equal(r.userText, 'شوف الفيديو ده وقولي رأيك وبعدين كمل');
});
test('يرفض عنوان الصفحة كأنه كلام مستخدم', () => {
  const r = splitShare({ title: 'عنوان الصفحة', text: '', url: 'https://example.com/x' });
  assert.equal(r.userText, '');
  assert.equal(r.link, 'https://example.com/x');
});

// ── القرار ──
test('فيديو قصير لوحده → قالب الفيديو القصير + الرابط في سطر لوحده', () => {
  const r = routeShare({ text: 'https://www.tiktok.com/@u/video/1' });
  assert.equal(r.mode, 'template');
  assert.equal(r.kind, 'short');
  assert.equal(r.prompt, `${SHORT_VIDEO_PROMPT}\nhttps://www.tiktok.com/@u/video/1`);
});
test('يوتيوب طويل لوحده → قالب الفيديو الطويل', () => {
  const r = routeShare({ title: 'T', url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' });
  assert.equal(r.kind, 'long');
  assert.equal(r.prompt, `${LONG_VIDEO_PROMPT}\nhttps://www.youtube.com/watch?v=aqz-KE-bpKQ`);
});
test('مقال لوحده → قالب المقال', () => {
  const r = routeShare({ url: 'https://example.com/post' });
  assert.equal(r.kind, 'article');
  assert.equal(r.prompt, `${ARTICLE_PROMPT}\nhttps://example.com/post`);
});
test('كلام المستخدم يمشي حرفيًا بلا أي قالب', () => {
  const r = routeShare({ text: 'قارن ده باللي ناقشناه https://example.com/a', url: 'https://example.com/a' });
  assert.equal(r.mode, 'user');
  assert.equal(r.prompt, 'قارن ده باللي ناقشناه\nhttps://example.com/a');
  assert.ok(!r.prompt.includes(ARTICLE_PROMPT));
});
test('كلام المستخدم بدون رابط: مايتكررش الرابط ولا يتضاف', () => {
  const r = routeShare({ text: 'ابدأ من غير رابط' });
  assert.equal(r.prompt, 'ابدأ من غير رابط');
});
test('قالب الربط بالجلسة الجارية منفصل عن قالب الجلسة الجديدة', () => {
  const r = routeShare({ url: 'https://youtu.be/abc' });
  assert.equal(r.prompt, `${LONG_VIDEO_PROMPT}\nhttps://youtu.be/abc`);
  assert.equal(r.sessionPrompt, `${RELATED_LINK_PROMPT}\nhttps://youtu.be/abc`);
});
test('كلام المستخدم هو نفسه في الجلسة الجديدة والجارية (بلا قالب)', () => {
  const r = routeShare({ text: 'إيه رأيك؟ https://youtu.be/abc' });
  assert.equal(r.mode, 'user');
  assert.equal(r.prompt, 'إيه رأيك؟\nhttps://youtu.be/abc');
  assert.equal(r.sessionPrompt, r.prompt);
});
test('مفيش مشاركة خالص → null', () => {
  assert.equal(routeShare({ title: 'عنوان بس' }), null);
  assert.equal(routeShare({}), null);
});

// ── الاقتراح السريع + التوجيه المخصص ──
const R = () => routeShare({ url: 'https://youtu.be/abc' });

test('اختيار تلقائي + مفيش كلام → قالب حسب نوع الرابط', () => {
  assert.equal(composePrompt(R(), { choice: 'auto', custom: '' }), `${LONG_VIDEO_PROMPT}\nhttps://youtu.be/abc`);
});

test('اختيار صريح بيغلب نوع الرابط', () => {
  assert.equal(composePrompt(R(), { choice: 'article', custom: '' }), `${ARTICLE_PROMPT}\nhttps://youtu.be/abc`);
});

test('كلام مخصص فوق القالب والرابط في الآخر', () => {
  assert.equal(composePrompt(R(), { choice: 'auto', custom: 'ركّز على التوقيت' }), `ركّز على التوقيت\n${LONG_VIDEO_PROMPT}\nhttps://youtu.be/abc`);
});

test('«بدون قالب» + كلام → كلامه والرابط بس', () => {
  assert.equal(composePrompt(R(), { choice: 'none', custom: 'شوف ده' }), 'شوف ده\nhttps://youtu.be/abc');
});

test('جلسة جارية + تلقائي → قالب الربط، والصريح بقالبه', () => {
  assert.equal(composePrompt(R(), { choice: 'auto', target: 'session' }), `${RELATED_LINK_PROMPT}\nhttps://youtu.be/abc`);
  assert.equal(composePrompt(R(), { choice: 'short', target: 'session' }), `${SHORT_VIDEO_PROMPT}\nhttps://youtu.be/abc`);
});

console.log(`\n${passed} اختبار نجح`);
