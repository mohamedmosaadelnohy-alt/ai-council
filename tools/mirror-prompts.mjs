#!/usr/bin/env node
/* مرآة البرومبت: supabase/functions/push/prompts.ts لازم يبقى نسخة حرفية من lib/prompt.ts
   من سطر ANTI_SYCOPHANCY لآخر الملف. السكربت ده بيبني الملف من جديد من المصدر،
   فمستحيل يفضلوا مختلفين. التشغيل: node tools/mirror-prompts.mjs [--check] */
import { readFileSync, writeFileSync } from 'node:fs';

const APP = 'lib/prompt.ts';
const FN = 'supabase/functions/push/prompts.ts';
const MARK = 'const ANTI_SYCOPHANCY';

const app = readFileSync(APP, 'utf8');
const i = app.indexOf(MARK);
if (i < 0) { console.error(`${APP}: ${MARK} مش موجود`); process.exit(1); }
const body = app.slice(i);

const current = readFileSync(FN, 'utf8');
const headEnd = current.indexOf(MARK);
if (headEnd < 0) { console.error(`${FN}: ${MARK} مش موجود`); process.exit(1); }
const head = current.slice(0, headEnd);
const next = head + body;

if (process.argv.includes('--check')) {
  if (next !== current) {
    console.error('مش متطابقين: شغّل node tools/mirror-prompts.mjs');
    process.exit(1);
  }
  console.log('متطابقين حرفيًا');
  process.exit(0);
}

if (next === current) { console.log('متطابقين بالفعل'); process.exit(0); }
writeFileSync(FN, next, 'utf8');
console.log('اتكتبت المرآة');
