#!/usr/bin/env node
/**
 * اختبارات وحدة لنصوص إشعارات Push — بدون شبكة.
 * التشغيل: npx tsx test/push.mjs
 */
import assert from 'node:assert/strict';
import { ROUND_TEXTS, DONE_TEXTS, BODY_PREFIX, pickText } from '../supabase/functions/push/texts.ts';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`ok   ${name}`); }
  catch (e) { console.log(`FAIL ${name}\n     ${e.message}`); process.exitCode = 1; }
}

test('٦ نصوص لكل حالة', () => {
  assert.equal(ROUND_TEXTS.length, 6);
  assert.equal(DONE_TEXTS.length, 6);
});

test('كل النصوص غير فاضية ومفيش عنوان جلسة', () => {
  for (const t of [...ROUND_TEXTS, ...DONE_TEXTS]) {
    assert.ok(t.trim().length > 10, t);
    assert.ok(!t.includes('{') && !t.includes('%s'), t);
  }
});

test('العشوائي بيغطي أول وآخر نص', () => {
  assert.equal(pickText('round', () => 0), BODY_PREFIX + ROUND_TEXTS[0]);
  assert.equal(pickText('round', () => 0.999), BODY_PREFIX + ROUND_TEXTS[5]);
  assert.equal(pickText('done', () => 0), BODY_PREFIX + DONE_TEXTS[0]);
  assert.equal(pickText('done', () => 0.999), BODY_PREFIX + DONE_TEXTS[5]);
});

test('النص المختار دايمًا من قائمة حالته', () => {
  for (let i = 0; i < 40; i++) {
    assert.ok(ROUND_TEXTS.includes(pickText('round').slice(BODY_PREFIX.length)));
    assert.ok(DONE_TEXTS.includes(pickText('done').slice(BODY_PREFIX.length)));
  }
});

test('الحالتين مختلفتين (مفيش نص مشترك)', () => {
  const shared = ROUND_TEXTS.filter((t) => DONE_TEXTS.includes(t));
  assert.equal(shared.length, 0);
});

test('كل نص إشعار بيبدأ بـ💭', () => {
  assert.equal(BODY_PREFIX, '💭 ');
  for (let i = 0; i < 20; i++) {
    assert.ok(pickText('round').startsWith('💭 '));
    assert.ok(pickText('done').startsWith('💭 '));
  }
});

console.log(`\n${passed} اختبار نجح`);
