#!/usr/bin/env node
/**
 * اختبارات وحدة لحالة الجلسة (lib/state.ts) — بدون شبكة.
 * التشغيل: npx tsx test/state.mjs
 */
import assert from 'node:assert/strict';
import { deriveState } from '../lib/state.ts';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`ok   ${name}`); }
  catch (e) { console.log(`FAIL ${name}\n     ${e.message}`); process.exitCode = 1; }
}
const o = (x) => ({ id: 's', status: 'running', members: 5, answered: 0, decided: false, needs_human: false, ...x });

test('مسودة', () => {
  const s = deriveState(o({ status: 'draft' }));
  assert.equal(s.key, 'draft');
  assert.equal(s.label, 'مسودة');
});

test('جاري النقاش مع عدّاد الردود', () => {
  const s = deriveState(o({ answered: 3 }));
  assert.equal(s.key, 'running');
  assert.equal(s.label, 'جاري النقاش…');
  assert.equal(s.count, '٣/٥');
  assert.equal(s.pulse, true);
});

test('الجولة خلصت → بانتظار ردّك', () => {
  const s = deriveState(o({ answered: 5 }));
  assert.equal(s.key, 'waiting');
  assert.equal(s.label, 'بانتظار ردّك');
  assert.equal(s.pulse, false);
});

test('الحسم وصل → منتهية حتى لو status لسه running', () => {
  const s = deriveState(o({ answered: 5, decided: true }));
  assert.equal(s.key, 'done');
  assert.equal(s.label, 'منتهية');
});

test('status=done كفاية', () => {
  assert.equal(deriveState(o({ status: 'done', answered: 2 })).key, 'done');
});

test('مهمة محتاجة تدخّل تغلب أي حالة تانية', () => {
  const s = deriveState(o({ answered: 5, decided: true, needs_human: true }));
  assert.equal(s.key, 'blocked');
  assert.equal(s.label, 'محتاجة تدخّل');
});

test('من غير بيانات (fallback) بيمشي على status', () => {
  assert.equal(deriveState(null, 'draft').key, 'draft');
  assert.equal(deriveState(undefined, 'running').key, 'running');
  assert.equal(deriveState(null, 'running').count, null);
});

test('مفيش أعضاء → مفيش عدّاد', () => {
  const s = deriveState(o({ members: 0, answered: 0 }));
  assert.equal(s.key, 'running');
  assert.equal(s.count, null);
});

console.log(`\n${passed} اختبار نجح`);
