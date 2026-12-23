#!/usr/bin/env node
/**
 * اختبارات وحدة لأدوات النص وشريط الاقتباس في lib/views.ts — بدون شبكة.
 * التشغيل: npx tsx test/views.mjs
 */
import assert from 'node:assert/strict';
import { plainText, plainLines, pickQuote, cut } from '../lib/views.ts';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`ok   ${name}`); }
  catch (e) { console.log(`FAIL ${name}\n     ${e.message}`); process.exitCode = 1; }
}

/* ---------- البند ٢: الروابط حرفية ---------- */

test('الشرطة السفلية في اللينك تفضل زي ما هي (utm_source)', () => {
  const s = 'شوف https://example.com/p?utm_source=telegram&utm_medium=social كده';
  const out = plainText(s);
  assert.ok(out.includes('utm_source=telegram'), out);
  assert.ok(out.includes('utm_medium=social'), out);
  assert.ok(!out.includes('utm source'), out);
});

test('الشرطة السفلية في اللينك تفضل في plainLines كمان', () => {
  const s = 'لينك\nhttps://example.com/a_b_c?x=1_2\nوبعده كلام';
  const out = plainLines(s);
  assert.ok(out.includes('https://example.com/a_b_c?x=1_2'), out);
  assert.equal(out.split('\n')[1], 'https://example.com/a_b_c?x=1_2');
});

test('الشرطة العادية (-) جوه اللينك ما تتقلبش مسافة', () => {
  const out = plainText('https://ai-council-6q9.pages.dev/some-page?a=b');
  assert.equal(out, 'https://ai-council-6q9.pages.dev/some-page?a=b');
});

test('التنسيق بره اللينك لسه بيتشال', () => {
  const out = plainText('**عريض** و _تحت_ و ## عنوان');
  assert.ok(!out.includes('*'), out);
  assert.ok(!out.includes('_'), out);
  assert.ok(!out.includes('#'), out);
  assert.ok(out.includes('عريض') && out.includes('تحت') && out.includes('عنوان'), out);
});

test('الشرطة السفلية بره اللينك لسه بتتشال (مفيش تراجع)', () => {
  assert.equal(plainText('اسم_الملف هنا'), 'اسم الملف هنا');
});

test('لينك Markdown يفضل نصه، ولينك عادي جوه الاقتباس يفضل حرفي', () => {
  assert.equal(plainText('[شوف الرابط](https://example.com/a_b)'), 'شوف الرابط');
  assert.ok(plainText('(https://example.com/a_b)').includes('a_b'));
});

test('علامات التنسيق الملتزقة باللينك ما تلمسش اللينك', () => {
  const out = plainText('**https://example.com/a_b_c**');
  assert.equal(out, 'https://example.com/a_b_c');
});

test('التشكيل بيتشال من الكلام وبيفضل في اللينك العربي', () => {
  const out = plainText('مُحَمَّد https://example.com/مُحَمَّد');
  assert.equal(out.split(' ')[0], 'محمد');
  assert.ok(out.includes('https://example.com/مُحَمَّد'), out);
});

test('plainLines بيحفظ الفقرات وبيشيل المسافات الزايدة', () => {
  const out = plainLines('سطر أول   \n\n\n\nسطر تاني');
  assert.equal(out, 'سطر أول\n\nسطر تاني');
});

test('cut بيقص عند حد كلمة', () => {
  const out = cut('كلمة '.repeat(40), 20);
  assert.ok(out.length <= 21, out);
  assert.ok(out.endsWith('…'));
});

/* ---------- البند ١: شريط الاقتباس ---------- */

const ME = { id: 'me-1', name: 'محمد', text: 'ركّزوا على الوقت', mine: true };
const PEER = { id: 'p-1', name: 'Instinct', member: 'instinct', text: 'ابدأ بفيديو أسبوعي' };

test('اقتباس زميل بيظهر زي ما هو (Claude يقتبس Instinct)', () => {
  const q = pickQuote(PEER, 'claude', ME, null);
  assert.equal(q?.id, 'p-1');
  assert.equal(q?.name, 'Instinct');
});

test('اقتباس رسالة محمد بيظهر زي ما هي', () => {
  const q = pickQuote(ME, 'claude', PEER, null);
  assert.equal(q?.id, 'me-1');
  assert.equal(q?.name, 'محمد');
});

test('الاقتباس الذاتي ممنوع: بيظهر مكانه رسالة محمد اللي قبله', () => {
  const q = pickQuote(PEER, 'instinct', ME, null);
  assert.equal(q?.id, 'me-1');
});

test('الاقتباس الذاتي بلا رسالة محمد قبله: مفيش شريط', () => {
  assert.equal(pickQuote(PEER, 'instinct', null, null), null);
});

test('وراثة الاقتباس اللي جوّه رسالة محمد ممنوعة', () => {
  const q = pickQuote(PEER, 'claude', ME, 'p-1');
  assert.equal(q?.id, 'me-1');
});

test('كود مش معروف: مفيش شريط', () => {
  assert.equal(pickQuote(null, 'claude', ME, null), null);
  assert.equal(pickQuote(undefined, 'claude', ME, null), null);
});

test('اقتباس زميل تاني (مش اللي جوّه اقتباس محمد) مسموح', () => {
  const other = { id: 'p-2', name: 'Gemini Pro', member: 'gemini', text: 'فيديو أسبوعي' };
  const q = pickQuote(other, 'claude', ME, 'p-1');
  assert.equal(q?.id, 'p-2');
});

console.log(`\n${passed} اختبار نجح`);
