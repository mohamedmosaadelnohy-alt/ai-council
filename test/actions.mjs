#!/usr/bin/env node
/**
 * اختبارات أزرار الإشعار: التوكن الموقّع، أزرار كل حالة، الخلاصة، وتطابق البرومبت والتقرير مع الواجهة.
 * التشغيل: npx tsx test/actions.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { signAction, verifyAction } from '../supabase/functions/push/token.ts';
import { actionsFor, TOKEN_TTL_SECONDS } from '../supabase/functions/push/buttons.ts';
import { buildSummary, firstSentence, ar, cleanSummary } from '../supabase/functions/push/summary.ts';
import { buildPrompt as fnPrompt } from '../supabase/functions/push/prompts.ts';
import { buildReportMarkdown as fnReport } from '../supabase/functions/push/report.ts';
import { pickIconMember } from '../supabase/functions/push/icon.ts';
import { sinceLabel } from '../lib/time.ts';
import { buildPrompt as appPrompt, msgCode } from '../lib/prompt.ts';
import { buildReportMarkdown as appReport } from '../lib/report.ts';

const SECRET = 'test-secret-not-real';
const SID = '8f14e45f-ceea-467a-9d0b-1a2b3c4d5e6f';
const NOW = 1_800_000_000_000;

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`ok   ${name}`); }
  catch (e) { console.log(`FAIL ${name}\n     ${e.message}`); process.exitCode = 1; }
}

/* ---------- التوكن ---------- */
await test('توكن سليم بيتحقق ويرجع نفس الجلسة والأمر', async () => {
  const t = await signAction({ s: SID, a: 'next', e: Math.floor(NOW / 1000) + 60 }, SECRET);
  const r = await verifyAction(t, SECRET, NOW);
  assert.equal(r.ok, true);
  assert.equal(r.payload.s, SID);
  assert.equal(r.payload.a, 'next');
});

await test('توكن منتهي الصلاحية بيترفض', async () => {
  const t = await signAction({ s: SID, a: 'report', e: Math.floor(NOW / 1000) - 1 }, SECRET);
  const r = await verifyAction(t, SECRET, NOW);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'expired');
});

await test('توكن متلاعب في جسمه بيترفض (تغيير الأمر)', async () => {
  const t = await signAction({ s: SID, a: 'next', e: Math.floor(NOW / 1000) + 60 }, SECRET);
  const [payload, sig] = t.split('.');
  const raw = Buffer.from(payload, 'base64url').toString('utf8').replace('.next.', '.report.');
  const forged = `${Buffer.from(raw, 'utf8').toString('base64url')}.${sig}`;
  const r = await verifyAction(forged, SECRET, NOW);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'bad_signature');
});

await test('توكن متلاعب في جلسته بيترفض', async () => {
  const t = await signAction({ s: SID, a: 'next', e: Math.floor(NOW / 1000) + 60 }, SECRET);
  const [payload, sig] = t.split('.');
  const raw = Buffer.from(payload, 'base64url').toString('utf8').replace(SID, '11111111-2222-3333-4444-555555555555');
  const forged = `${Buffer.from(raw, 'utf8').toString('base64url')}.${sig}`;
  const r = await verifyAction(forged, SECRET, NOW);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'bad_signature');
});

await test('توكن موقّع بسر تاني بيترفض', async () => {
  const t = await signAction({ s: SID, a: 'next', e: Math.floor(NOW / 1000) + 60 }, 'another-secret');
  const r = await verifyAction(t, SECRET, NOW);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'bad_signature');
});

await test('توكن تالف أو ناقص بيترفض كـmalformed', async () => {
  for (const bad of ['', 'abc', 'abc.def', '..', 'x.y.z']) {
    const r = await verifyAction(bad, SECRET, NOW);
    assert.equal(r.ok, false, bad);
    assert.equal(r.reason, 'malformed', bad);
  }
});

await test('أمر غير معروف جوه التوكن بيترفض', async () => {
  const raw = `${SID}.delete.${Math.floor(NOW / 1000) + 60}`;
  const t = `${Buffer.from(raw, 'utf8').toString('base64url')}.AAAA`;
  const r = await verifyAction(t, SECRET, NOW);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'malformed');
});

await test('صلاحية التوكن ١٢ ساعة', () => {
  assert.equal(TOKEN_TTL_SECONDS, 12 * 60 * 60);
});

/* ---------- الأزرار ---------- */
await test('حالة «بانتظار ردّك»: جولة تالية + التقرير النهائي بتوكن سليم', async () => {
  const { actions, url } = await actionsFor('waiting', SID, SECRET, NOW);
  assert.deepEqual(actions.map((a) => a.title), ['جولة تالية', 'التقرير النهائي']);
  assert.equal(actions.length, 2);
  assert.equal(url, `/session/?id=${SID}`);
  const n = await verifyAction(actions[0].token, SECRET, NOW);
  const r = await verifyAction(actions[1].token, SECRET, NOW);
  assert.equal(n.ok && n.payload.a, 'next');
  assert.equal(r.ok && r.payload.a, 'report');
});

await test('حالة «محتاجة تدخّل»: زر واحد يفتح شيت التوجيه بلا توكن', async () => {
  const { actions, url } = await actionsFor('blocked', SID, SECRET, NOW);
  assert.deepEqual(actions.map((a) => a.title), ['أضف توجيه']);
  assert.equal(actions[0].token, undefined);
  assert.ok(url.endsWith('&guide=1'));
});

await test('حالة «منتهية»: افتح الخلاصة + جولة إضافية بتوكن', async () => {
  const { actions, url } = await actionsFor('done', SID, SECRET, NOW);
  assert.deepEqual(actions.map((a) => a.title), ['افتح الخلاصة', 'جولة إضافية']);
  assert.ok(url.endsWith('#report'));
  const x = await verifyAction(actions[1].token, SECRET, NOW);
  assert.equal(x.ok && x.payload.a, 'extra');
});

await test('حالة «جاري النقاش» أو «مسودة»: مفيش أزرار', async () => {
  assert.equal((await actionsFor('running', SID, SECRET, NOW)).actions.length, 0);
  assert.equal((await actionsFor('draft', SID, SECRET, NOW)).actions.length, 0);
});

await test('الروابط مطلقة على دومين التطبيق (ضغطة الإشعار تفتح الجلسة)', async () => {
  const APP = 'https://ai-council-6q9.pages.dev';
  const w = await actionsFor('waiting', SID, SECRET, NOW, APP);
  const d = await actionsFor('done', SID, SECRET, NOW, APP);
  const b = await actionsFor('blocked', SID, SECRET, NOW, APP);
  assert.equal(w.url, `${APP}/session/?id=${SID}`);
  assert.equal(d.url, `${APP}/session/?id=${SID}#report`);
  assert.equal(b.url, `${APP}/session/?id=${SID}&guide=1`);
});

await test('كل حالة: ٢ أزرار كحد أقصى', async () => {
  for (const st of ['waiting', 'blocked', 'done', 'running', 'draft']) {
    const { actions } = await actionsFor(st, SID, SECRET, NOW);
    assert.ok(actions.length <= 2, st);
  }
});

/* ---------- الخلاصة ---------- */
await test('أرقام عربية في الخلاصة', () => {
  assert.equal(ar(0), '٠');
  assert.equal(ar(2026), '٢٠٢٦');
});

await test('خلاصة «بانتظار ردّك»: عدّاد + آخر مداخلة', () => {
  const s = buildSummary({
    state: 'waiting', members: 5, answered: 5, roundIdx: 1,
    lastAnswer: { member_key: 'claude', content: 'الخطة الأولى أسرع. وفيها خطر واضح على الميزانية.' }
  });
  const lines = s.split('\n');
  assert.equal(lines[0], 'الجولة ١: ٥ من ٥ ردّوا');
  assert.ok(lines[1].startsWith('آخر مداخلة (Claude): «'));
  assert.ok(lines[1].includes('الخطة الأولى أسرع.'));
});

await test('خلاصة «منتهية»: القرار النهائي', () => {
  const s = buildSummary({ state: 'done', members: 5, answered: 5, roundIdx: 1, verdict: 'نبدأ بفيديو واحد أسبوعيًا. الميزانية ٣٠٠ جنيه.' });
  assert.ok(s.startsWith('القرار النهائي جاهز'));
  assert.ok(s.includes('نبدأ بفيديو واحد أسبوعيًا.'));
});

await test('خلاصة «محتاجة تدخّل» و«فاضل أعضاء»', () => {
  assert.ok(buildSummary({ state: 'blocked', members: 5, answered: 2, roundIdx: 1 }).includes('محتاج تدخّلك'));
  const s = buildSummary({ state: 'running', members: 5, answered: 3, roundIdx: 2 });
  assert.ok(s.includes('٣ من ٥'));
  assert.ok(s.includes('فاضل ٢'));
});

await test('أول جملة: بتقطع عند حدّ كلمة وبتحط …', () => {
  const long = 'كلمة '.repeat(60);
  const out = firstSentence(long, 40);
  assert.ok(out.length <= 41, out);
  assert.ok(out.endsWith('…'));
  assert.equal(firstSentence('قصيرة جدًا.'), 'قصيرة جدًا.');
});

/* ---------- ملخص المشغّل ---------- */
await test('ملخص المشغّل بيغلب قص آخر مداخلة', () => {
  const real = 'المجلس اتفق على فيديو واحد أسبوعيًا بميزانية ٣٠٠ جنيه.\nالخطر الأكبر هو ثبات النشر.';
  const s = buildSummary({
    state: 'waiting', members: 5, answered: 5, roundIdx: 2, roundSummary: real,
    lastAnswer: { member_key: 'claude', content: 'نص آخر مداخلة طويل جدًا المفروض ما يظهرش.' }
  });
  assert.equal(s, `الجولة ٢: ٥ من ٥ ردّوا\n${real}`);
  assert.ok(!s.includes('آخر مداخلة'));
});

await test('ملخص فاضي → يرجع لآخر مداخلة (fallback)', () => {
  const s = buildSummary({
    state: 'waiting', members: 5, answered: 5, roundIdx: 1, roundSummary: '   ',
    lastAnswer: { member_key: 'claude', content: 'الخطة الأولى أسرع.' }
  });
  assert.ok(s.includes('آخر مداخلة (Claude)'));
});

await test('ملخص طويل بيتقطع عند نهاية جملة، بلا كسر كلمة', () => {
  const long = 'أول جملة كاملة هنا. تاني جملة كاملة هنا. تالت جملة كاملة هنا. رابع جملة كاملة هنا.';
  const out = cleanSummary(long, 40);
  assert.ok(out.length <= 40, out);
  assert.ok(out.endsWith('.'), out);
  assert.ok(long.startsWith(out));
});

await test('ملخص أكتر من سطرين → أول سطرين بس', () => {
  const out = cleanSummary('سطر أول\nسطر تاني\nسطر تالت', 120);
  assert.equal(out, 'سطر أول\nسطر تاني');
});

/* ---------- أيقونة الإشعار: تدوير ---------- */
const FIVE = ['instinct', 'gemini', 'chatgpt', 'claude', 'deepseek'];

await test('أيقونة الإشعار ما تتكررش مرتين ورا بعض', () => {
  for (let i = 0; i < 30; i++) {
    const pick = pickIconMember(FIVE, 'deepseek');
    assert.notEqual(pick, 'deepseek');
    assert.ok(FIVE.includes(pick));
  }
});

await test('لو كل الأعضاء واحد، بنختاره برضه', () => {
  assert.equal(pickIconMember(['claude'], 'claude'), 'claude');
  assert.equal(pickIconMember([], 'claude'), '');
});

await test('الاختيار من الأعضاء اللي ردّوا بس', () => {
  const answered = ['gemini', 'claude'];
  for (let i = 0; i < 20; i++) {
    assert.ok(answered.includes(pickIconMember(answered, null)));
    assert.equal(pickIconMember(answered, 'gemini'), 'claude');
  }
});

/* ---------- عدّاد الوقت ---------- */
await test('صياغة الوقت: ثواني ودقايق وساعات بأرقام عربية', () => {
  const t0 = 1_800_000_000_000;
  assert.equal(sinceLabel(new Date(t0).toISOString(), t0 + 45_000), '٤٥ ث');
  assert.equal(sinceLabel(new Date(t0).toISOString(), t0 + 3 * 60_000), '٣ د');
  assert.equal(sinceLabel(new Date(t0).toISOString(), t0 + 65 * 60_000), '١ س ٥ د');
  assert.equal(sinceLabel(null, t0), '');
});

/* ---------- تطابق البرومبت والتقرير مع الواجهة ---------- */
const session = {
  id: 's1', title: 'خطة الإطلاق', task_text: 'أفضل طريقة لإطلاق قناة يوتيوب عن الذكاء الاصطناعي',
  member_keys: ['instinct', 'gemini', 'chatgpt', 'claude', 'deepseek'], rounds: 2, status: 'running'
};
const msgs = [
  { member_key: 'instinct', content: 'ابدأ بفيديو أسبوعي.', round_id: 'r0', role: 'answer' },
  { member_key: 'claude', content: 'أتفق مع البداية البطيئة، لكن الصياغة تحتاج صوتًا ثابتًا.', round_id: 'r0', role: 'answer' }
];

await test('البرومبت في الفنكشن مطابق للواجهة (جولة مناظرة)', () => {
  assert.equal(fnPrompt(session, 'debate', msgs, {}), appPrompt(session, 'debate', msgs, {}));
});

await test('البرومبت في الفنكشن مطابق للواجهة (توجيه + صراحة)', () => {
  const opts = { honesty: 'strict', guidance: 'ركّز على الوقت مش الفلوس' };
  assert.equal(fnPrompt(session, 'debate', msgs, opts), appPrompt(session, 'debate', msgs, opts));
});

await test('تقرير الفنكشن مطابق لتقرير الواجهة', () => {
  const atts = [
    { kind: 'link', title: 'فيديو مرجعي', url: 'https://youtu.be/x', status: 'approved', final_text: 'خلاصة الفيديو' },
    { kind: 'link', title: 'مسودة', url: 'https://x.test', status: 'draft' }
  ];
  assert.equal(fnReport(session, msgs, atts), appReport(session, msgs, atts));
});

/* ---------- v56: قاعدة اقتباس الزملاء ---------- */
const chatLog = [
  { at: '2026-12-23T13:00:00Z', name: 'محمد', text: 'أفضل طريقة لإطلاق قناة يوتيوب', mine: true, id: 'm-0' },
  { at: '2026-12-23T13:01:00Z', name: 'Instinct', member: 'instinct', text: 'ابدأ بفيديو أسبوعي.', id: 'm-1' }
];
const chatOpts = {
  chatLog,
  self: { key: 'claude', name: 'Claude' },
  peers: [
    { key: 'instinct', name: 'Instinct' }, { key: 'gemini', name: 'Gemini Pro' },
    { key: 'chatgpt', name: 'ChatGPT' }, { key: 'deepseek', name: 'DeepSeek' }
  ]
};

await test('البرومبت: اقتباس الزميل مسموح، والذاتي والوراثة ممنوعين', () => {
  for (const p of [appPrompt(session, 'debate', null, chatOpts), fnPrompt(session, 'debate', null, chatOpts)]) {
    assert.ok(p.includes('اقتباس زميلك مسموح عادي'), 'الزميل مش مسموح');
    assert.ok(p.includes('ممنوع تقتبس رسالتك إنت (اقتباس ذاتي)'), 'الذاتي مش ممنوع');
    assert.ok(p.includes('ممنوع تورث الاقتباس اللي جوّه رسالة محمد'), 'الوراثة مش ممنوعة');
    assert.ok(!p.includes('الاقتباس يكون لرسالة محمد بس'), 'القاعدة القديمة لسه موجودة');
  }
});

await test('replyBlock: بيقتبس رسالة محمد نفسها (selfId) مش اللي هو رد عليها', () => {
  const replyTo = { id: 'm-1', name: 'Instinct', member: 'instinct', text: 'ابدأ بفيديو أسبوعي.', scope: 'member',
    selfId: 'me-77', selfText: 'ركّزوا على الوقت' };
  const opts = { ...chatOpts, guidance: 'ركّزوا على الوقت', replyTo };
  for (const p of [appPrompt(session, 'debate', null, opts), fnPrompt(session, 'debate', null, opts)]) {
    assert.ok(p.includes(`↩#${msgCode('me-77')}`), 'مفيش كود رسالة محمد');
    assert.ok(!p.includes(`↩#${msgCode('m-1')}`), 'بيورث كود الرسالة اللي محمد رد عليها');
    assert.ok(p.includes('اقتباس زميل تاني مسموح لو بتصحّحه'), 'مفيش استثناء تصحيح الزميل');
  }
});

await test('prompts.ts (الفنكشن) مرآة حرفية لـlib/prompt.ts', () => {
  const mark = 'const ANTI_SYCOPHANCY';
  const appSrc = readFileSync(new URL('../lib/prompt.ts', import.meta.url), 'utf8');
  const fnSrc = readFileSync(new URL('../supabase/functions/push/prompts.ts', import.meta.url), 'utf8');
  assert.ok(appSrc.includes(mark) && fnSrc.includes(mark));
  assert.equal(fnSrc.slice(fnSrc.indexOf(mark)), appSrc.slice(appSrc.indexOf(mark)));
});

console.log(`\n${passed} اختبار نجح`);
