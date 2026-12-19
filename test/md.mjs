#!/usr/bin/env node
/**
 * اختبارات وحدة لعارض Markdown (lib/md.tsx) — بدون متصفح.
 * التشغيل: npx tsx test/md.mjs
 */
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
// tsx بيترجم JSX للـclassic runtime، فبنوفّر React عالميًا للاختبار
globalThis.React = React;
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown, plain, cardParts } from '../lib/md.tsx';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`ok   ${name}`); }
  catch (e) { console.log(`FAIL ${name}\n     ${e.message}`); process.exitCode = 1; }
}
const render = (md) => renderToStaticMarkup(createElement(Markdown, { text: md }));
const visible = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('العناوين تتحول عناصر مش رموز خام', () => {
  const html = render('### الهوك\nنص\n\n## عنوان تاني');
  assert.ok(html.includes('<h6 class="md-h md-h3">') || html.includes('<h6'), html);
  assert.ok(!visible(html).includes('#'), visible(html));
  assert.ok(!html.includes('###'));
});

test('الـbold والـitalic بلا نجوم', () => {
  const html = render('**المشهد الأول** بيفتح على *وش قريب* وبعدين __تأكيد__');
  assert.ok(html.includes('<strong>المشهد الأول</strong>'));
  assert.ok(html.includes('<em>وش قريب</em>'));
  assert.ok(!visible(html).includes('*'));
  assert.ok(!visible(html).includes('__'));
});

test('القوائم النقطية والمرقمة عناصر حقيقية', () => {
  const html = render('- أول\n- تاني\n  - متداخل\n\n1. واحد\n2. اتنين');
  assert.equal((html.match(/<ul class="md-ul">/g) || []).length, 1);
  assert.equal((html.match(/<li/g) || []).length, 5);
  assert.ok(html.includes('<ol class="md-ol" start="1">'));
  assert.ok(html.includes('margin-inline-start:14px'), 'المتداخل له مسافة بادئة');
});

test('السطر الأفقي والاقتباس', () => {
  const html = render('فوق\n\n---\n\n> ملاحظة مهمة');
  assert.ok(html.includes('<hr class="md-hr"/>'));
  assert.ok(html.includes('<blockquote class="md-q">'));
  assert.ok(!visible(html).includes('---'));
  assert.ok(!visible(html).includes('> ملاحظة'));
});

test('السطور الجديدة والفواصل محفوظة', () => {
  const html = render('سطر أول\nسطر تاني\n\nفقرة جديدة');
  assert.equal((html.match(/<br\/>/g) || []).length, 1);
  assert.equal((html.match(/class="md-p"/g) || []).length, 2);
});

test('أمان: HTML خام مايتنفذش', () => {
  const html = render('<script>alert(1)</script> و <img src=x onerror=alert(1)>');
  assert.ok(!html.includes('<script'), html);
  assert.ok(!html.includes('<img'), html);
  assert.ok(visible(html).includes('alert(1)'));
});

test('أمان: روابط javascript: ممنوعة', () => {
  const html = render('[اضغط](javascript:alert(1)) و [موقع](https://example.com/x)');
  assert.ok(!html.includes('javascript:'), html);
  assert.ok(html.includes('href="https://example.com/x"'));
  assert.ok(html.includes('rel="noopener noreferrer nofollow"'));
});

test('الروابط العادية والكود', () => {
  const html = render('شوف https://example.com/a?b=1 وكمان `code_here`');
  assert.ok(html.includes('href="https://example.com/a?b=1"'));
  assert.ok(html.includes('<code class="md-code-in">code_here</code>'));
});

test('plain يشيل الرموز للعنوان والمقتطف', () => {
  assert.equal(plain('### الهوك **قوي**\n- بند\n> اقتباس'), 'الهوك قوي بند اقتباس');
});

test('cardParts: عنوان من أول heading وجسم الباقي', () => {
  const { title, body } = cardParts('### الهوك (أول ٣ ثواني)\n**المشهد** بيفتح\n- بند');
  assert.equal(title, 'الهوك (أول ٣ ثواني)');
  assert.ok(body.startsWith('**المشهد**'));
});

test('cardParts: نص عادي زي السلوك القديم', () => {
  const { title, body } = cardParts('أرى أن نبدأ بثلاثة فيديوهات قصيرة أسبوعيًا. والباقي تفاصيل.\nسطر تاني');
  assert.ok(title.startsWith('أرى أن نبدأ'));
  assert.ok(body.includes('والباقي تفاصيل'));
  assert.ok(body.includes('سطر تاني'));
});

console.log(`\n${passed} اختبار نجح`);
