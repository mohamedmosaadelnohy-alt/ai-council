#!/usr/bin/env node
/**
 * linkctx.mjs — المستخرج الموحّد لسياق الروابط (AI Council).
 *
 * الاستخدام:
 *   echo "شوف الرابط ده https://youtu.be/XXXX" | node tools/linkctx.mjs
 *   node tools/linkctx.mjs --text "https://example.com/article"
 *
 * الخرج: JSON على stdout
 *   { urls: [...], blocks: [{url, kind, title, description, transcript, frames, error, ...}], context: "..." }
 *
 * قيود التصميم:
 *   - node stdlib فقط، بدون مكتبات خارجية.
 *   - قراءة روابط فقط: مفيش قاعدة بيانات، مفيش جسر، مفيش كوكيز، مفيش تسجيل دخول، مفيش كتابة في أي حساب.
 *   - كل أمر خارجي (yt-dlp / ffmpeg / ffprobe) ليه مهلة وقت صريحة.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const VERSION = '1.0.0';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const LIMITS = {
  transcript: 12000, // سقف الترانسكريبت لكل رابط
  description: 2000, // سقف الوصف
  article: 12000, // سقف نص المقال
  context: 18000, // سقف السياق الموحّد الكلي
  videoBytes: 8 * 1024 * 1024, // سقف تنزيل الفيديو للقطات
  videoBudgetMs: 180000, // سقف 3 دقايق معالجة للفيديو الواحد
};

// ─────────────────────────────────────────── CLI ───────────────────────────────────────────

function parseArgs(argv) {
  const opts = {
    text: null,
    outdir: null,
    maxUrls: 8,
    frames: 4,
    urlTimeoutMs: 180000,
    fetchTimeoutMs: 45000,
    verbose: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case '--text':
      case '-t':
        opts.text = next();
        break;
      case '--outdir':
        opts.outdir = next();
        break;
      case '--max-urls':
        opts.maxUrls = Math.max(1, parseInt(next(), 10) || 8);
        break;
      case '--frames':
        opts.frames = Math.min(6, Math.max(1, parseInt(next(), 10) || 4));
        break;
      case '--timeout':
        opts.urlTimeoutMs = Math.max(5000, (parseInt(next(), 10) || 180) * 1000);
        break;
      case '--verbose':
        opts.verbose = true;
        break;
      case '--version':
        process.stdout.write(VERSION + '\n');
        process.exit(0);
      case '--help':
      case '-h':
        process.stderr.write(
          [
            'linkctx.mjs — استخراج سياق موحّد من روابط داخل نص سؤال',
            '',
            'الاستخدام:',
            '  node tools/linkctx.mjs --text "سؤال فيه https://..."',
            '  cat question.txt | node tools/linkctx.mjs',
            '',
            'الخيارات:',
            '  --text, -t <نص>     نص السؤال (وإلا يُقرأ من stdin)',
            '  --outdir <مجلد>      مكان اللقطات (الافتراضي /downloads/linkctx أو /tmp/linkctx)',
            '  --max-urls <n>       أقصى عدد روابط (الافتراضي 8)',
            '  --frames <n>         عدد اللقطات للفيديو بدون كلام (الافتراضي 4)',
            '  --timeout <ثواني>    سقف الزمن لكل رابط (الافتراضي 180)',
            '  --verbose            تقدّم على stderr',
            '',
            'مفيش تسجيل دخول، مفيش كوكيز، مفيش حسابات، مفيش قاعدة بيانات.',
            '',
          ].join('\n')
        );
        process.exit(0);
      default:
        if (a.startsWith('--')) {
          process.stderr.write(`خيار غير معروف: ${a}\n`);
          process.exit(2);
        }
    }
  }
  return opts;
}

function log(opts, msg) {
  if (opts.verbose) process.stderr.write(`[linkctx] ${msg}\n`);
}

async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

// ─────────────────────────────────────── أدوات مساعدة ───────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CLIP_MARK = ' …[مقتطع]';

function clip(text, max) {
  const s = String(text || '');
  if (s.length <= max) return s;
  const room = Math.max(20, max - CLIP_MARK.length);
  const cut = s.slice(0, room);
  const sp = cut.lastIndexOf(' ');
  return (sp > room * 0.8 ? cut.slice(0, sp) : cut) + CLIP_MARK;
}

function cleanText(s) {
  return String(s || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function fmtDur(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m ? `${m}:${String(r).padStart(2, '0')}` : `${r} ث`;
}

/** تشغيل أمر خارجي بمهلة قاطعة، مع جمع stdout/stderr. */
function run(cmd, args, { timeoutMs = 60000, cwd = null, maxBuffer = 32 * 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      return resolve({ code: -1, stdout: '', stderr: String(e && e.message), timedOut: false });
    }
    let out = '';
    let err = '';
    let killed = false;
    const t = setTimeout(() => {
      killed = true;
      try {
        child.kill('SIGKILL');
      } catch {}
    }, Math.max(1000, timeoutMs));
    child.stdout.on('data', (d) => {
      if (out.length < maxBuffer) out += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      if (err.length < maxBuffer) err += d.toString('utf8');
    });
    child.on('error', (e) => {
      clearTimeout(t);
      resolve({ code: -1, stdout: out, stderr: String(e && e.message), timedOut: killed });
    });
    child.on('close', (code) => {
      clearTimeout(t);
      resolve({ code, stdout: out, stderr: err, timedOut: killed });
    });
  });
}

// ─────────────────────────────────── استخراج وتصنيف الروابط ───────────────────────────────────

const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'`«»\u060C\u061B\u060D]+/gi;

function extractUrls(text, maxUrls) {
  const found = [];
  const seen = new Set();
  for (const m of String(text || '').matchAll(URL_RE)) {
    let raw = m[0];
    // إزالة علامات الترقيم الملتصقة في النهاية (إنجليزي وعربي)
    raw = raw.replace(/[.,;:!?،؛"'»)\]}]+$/u, '');
    // موازنة الأقواس
    while (raw.endsWith(')') && (raw.match(/\(/g) || []).length < (raw.match(/\)/g) || []).length) {
      raw = raw.slice(0, -1);
    }
    if (!raw) continue;
    if (/^www\./i.test(raw)) raw = 'https://' + raw;
    let norm;
    let key;
    try {
      const u = new URL(raw);
      if (!/^https?:$/.test(u.protocol)) continue;
      u.hash = '';
      norm = u.toString();
      key = (u.hostname.replace(/^www\./i, '') + u.pathname + u.search).replace(/\/+$/, '').toLowerCase();
    } catch {
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(norm);
    if (found.length >= maxUrls) break;
  }
  return found;
}

function classify(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return 'unknown';
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  const p = u.pathname || '/';

  if (host === 'youtu.be') return 'youtube';
  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    if (/\/(watch|shorts|embed|live|v)(\/|$)/.test(p) || u.searchParams.get('v')) return 'youtube';
    return 'unknown';
  }
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
  if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') return 'instagram';
  if (
    host === 'facebook.com' ||
    host.endsWith('.facebook.com') ||
    host === 'fb.watch' ||
    host === 'fb.com' ||
    host === 'fb.me'
  )
    return 'facebook';
  if (/^https?:$/.test(u.protocol)) return 'article';
  return 'unknown';
}

const KIND_LABEL = {
  youtube: 'يوتيوب',
  tiktok: 'تيك توك',
  instagram: 'إنستجرام',
  facebook: 'فيسبوك',
  article: 'مقال/صفحة',
  unknown: 'رابط غير معروف',
};

// ────────────────────────────────────── yt-dlp والأخطاء ──────────────────────────────────────

const YTDLP_BASE = ['--no-warnings', '--no-playlist', '--socket-timeout', '20', '--retries', '2'];

function ytdlpError({ raw = '', timedOut = false, code = null }) {
  const s = String(raw || '');
  const first =
    (s
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l && !/^Deprecated Feature/i.test(l)) || '')
      .replace(/^ERROR:\s*/i, '')
      .trim() || 'yt-dlp failed';

  if (timedOut) return { token: 'timeout', detail: 'انتهى الوقت المسموح قبل ما العملية ترجّع نتيجة' };
  if (/429|too many requests|rate.?limit/i.test(s))
    return { token: 'rate_limited', detail: first };
  if (
    /sign in|log ?in|login|cookies|authentication|private video|this video is private|age.?restricted|members-only|ip address is blocked|empty media response|not available in your country|confirm you.{0,3}re not a bot|content is unreachable/i.test(
      s
    )
  )
    return { token: 'protected', detail: sanitizeReason(first) };
  if (/timed out|timeout|connection reset|etimedout|temporary failure|network is unreachable/i.test(s))
    return { token: 'timeout', detail: first };
  if (
    /unsupported url|no video formats|unable to extract|cannot parse data|is not a valid url|does not exist|not found|requested format is not available|http error 404/i.test(
      s
    )
  )
    return { token: 'unsupported', detail: first };
  return { token: 'unsupported', detail: first || `exit ${code}` };
}

/** تنضيف رسالة yt-dlp من نصائح الكوكيز/الروابط، مع توضيح إن السكربت ممنوع عليه تسجيل الدخول. */
function sanitizeReason(msg) {
  const clean = String(msg || '')
    .replace(/Use --cookies[^.]*\.?/gi, '')
    .replace(/\s*(?:for how to manually pass cookies|--cookies\S*|See\s+https?:\/\/\S+)/gi, '')
    .replace(/filling out the appropriate issue template\.?/gi, '')
    .replace(/Confirm you are on the latest version using\s+yt-dlp -U\.?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[^.]*\bcookies?\b[^.]*\.?/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+\./g, '.')
    .replace(/\.{2,}/g, '.')
    .trim();
  return `محتاج تسجيل دخول/صلاحية (ومفيش تسجيل دخول في السكربت): ${clean}`;
}

/** yt-dlp -J مع إعادة محاولة واحدة عند الإشارات المؤقتة. */
async function ytMetadata(url, { kind, timeoutMs }) {
  const headerArgs = kind && kind !== 'youtube' ? ['--add-header', `User-Agent:${UA}`] : [];
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await run('yt-dlp', [...YTDLP_BASE, ...headerArgs, '-J', url], { timeoutMs });
    if (r.code === 0) {
      try {
        return { ok: true, data: JSON.parse(r.stdout) };
      } catch {
        last = { raw: 'رد yt-dlp مش JSON صالح', timedOut: false, code: r.code };
      }
    } else {
      last = { raw: r.stderr, timedOut: r.timedOut, code: r.code };
    }
    const transient = /429|too many requests|timed out|timeout|sign in to confirm|connection reset/i.test(
      last.raw || ''
    );
    if (!transient || attempt === 1) break;
    await sleep(1500);
  }
  return { ok: false, error: ytdlpError(last) };
}

// ───────────────────────────────────── ترانسكريبت (VTT) ─────────────────────────────────────

const NOISE_LINE =
  /^[\[(♪]?\s*(music|applause|laughter|silence|no audio|موسيقى|تصفيق|صمت)\s*[\])♪]?$/i;

function parseVtt(raw) {
  const lines = String(raw || '')
    .replace(/\r/g, '')
    .split('\n');

  const out = [];
  const recent = [];

  for (let line of lines) {
    const t = line.trim();
    if (!t) continue;
    if (/^WEBVTT/i.test(t)) continue;
    if (/^(Kind|Language|NOTE|STYLE|REGION)\b/i.test(t)) continue;
    if (/-->/.test(t)) continue;
    if (/^\d+$/.test(t)) continue; // فهرس الكيوهات
    if (/^align:|position:|line:|size:|vertical:/.test(t)) continue;

    let s = t
      .replace(/<[^>]*>/g, '') // وسوم <c> <00:00:00.000> <v Speaker>
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/^[-–]\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!s) continue;
    if (NOISE_LINE.test(s)) continue;

    // كابشنز يوتيوب التلقائية بتكرر السطر المتدحرج: نتجاهل التكرار داخل نافذة قصيرة بس،
    // عشان الجُمل اللي بتتكرر طبيعي بعد دقايق (زي اللازمة في أغنية) تفضل موجودة.
    const key = s.toLowerCase();
    if (recent.includes(key)) continue;
    if (out.length && out[out.length - 1].toLowerCase() === key) continue;
    if (out.length && key.length < 40 && out[out.length - 1].toLowerCase().endsWith(key)) continue;

    recent.push(key);
    if (recent.length > 6) recent.shift();
    out.push(s);
  }

  // لصق الأسطر مع منع تكرار الجُمل المتداخلة
  let text = '';
  for (const s of out) {
    if (text.endsWith(s)) continue;
    text += (text ? ' ' : '') + s;
  }
  return cleanText(text.replace(/\s+([.,!?،؛])/g, '$1'));
}

function captionCandidates(data) {
  const manual = Object.keys(data.subtitles || {});
  const auto = Object.keys(data.automatic_captions || {});
  const find = (list, re) => list.find((k) => re.test(k)) || null;
  const list = [];
  const push = (lang, isAuto) => {
    if (lang) list.push({ lang, auto: isAuto });
  };
  // الأولوية: عربي (يدوي ثم تلقائي) ثم إنجليزي (يدوي ثم تلقائي)
  push(find(manual, /^ar(-|$)/i), false);
  push(find(auto, /^ar(-|$)/i), true);
  push(find(manual, /^en(-|$)/i), false);
  push(find(auto, /^en(-|$)/i), true);
  return list;
}

async function fetchCaptions(url, sel, dir, timeoutMs) {
  const out = path.join(dir, 'cap.%(ext)s');
  const args = [
    '--skip-download',
    '--no-warnings',
    '--no-playlist',
    '--socket-timeout',
    '20',
    '--sub-format',
    'vtt',
    '--sub-langs',
    sel.lang,
    sel.auto ? '--write-auto-subs' : '--write-subs',
    '-o',
    out,
    url,
  ];
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await run('yt-dlp', args, { timeoutMs });
    if (r.code === 0) {
      last = null;
      break;
    }
    last = { raw: r.stderr, timedOut: r.timedOut, code: r.code };
    if (!/429|too many requests|timed out/i.test(r.stderr || '')) break;
    await sleep(2000 * (attempt + 1));
  }
  if (last) return { ok: false, error: ytdlpError(last) };

  const files = (await fsp.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.vtt'));
  if (!files.length) return { ok: false, error: { token: 'unsupported', detail: 'مفيش ملف ترانسكريبت' } };
  const raw = await fsp.readFile(path.join(dir, files[0]), 'utf8');
  const text = parseVtt(raw);
  if (!text) return { ok: false, error: { token: 'unsupported', detail: 'ملف الترانسكريبت فاضي' } };
  return { ok: true, text, lang: sel.lang, auto: sel.auto };
}

async function tryCaptions(url, data, dir, block, opts, timeoutMs) {
  const cands = captionCandidates(data);
  if (!cands.length) return false;
  let lastErr = null;
  for (const sel of cands) {
    log(opts, `subs ${sel.lang}${sel.auto ? ' (auto)' : ''}`);
    const cap = await fetchCaptions(url, sel, dir, timeoutMs);
    if (cap.ok) {
      block.transcript = clip(cap.text, LIMITS.transcript);
      block.transcript_lang = cap.lang;
      block.source += ` + ${sel.auto ? 'auto-subs' : 'subs'} (${cap.lang})`;
      return true;
    }
    lastErr = cap.error;
    if (cap.error.token === 'timeout') break;
  }
  if (lastErr) block.notes = (block.notes || []).concat([`الترانسكريبت فشل: ${lastErr.token} — ${lastErr.detail}`]);
  return false;
}

// ─────────────────────────────────────── لقطات الفيديو ───────────────────────────────────────

async function ffprobeDuration(file) {
  const r = await run(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file],
    { timeoutMs: 20000 }
  );
  const v = parseFloat((r.stdout || '').trim());
  return Number.isFinite(v) ? v : 0;
}

async function downloadVideo(url, dir, budgetMs) {
  const out = path.join(dir, 'video.%(ext)s');
  const r = await run(
    'yt-dlp',
    [
      '--no-warnings',
      '--no-playlist',
      '--socket-timeout',
      '20',
      '--retries',
      '1',
      '--max-filesize',
      '8M',
      '-f',
      'bv*+ba/b',
      '-S',
      'res:480',
      '--merge-output-format',
      'mp4',
      '--add-header',
      `User-Agent:${UA}`,
      '-o',
      out,
      url,
    ],
    { timeoutMs: Math.max(15000, budgetMs) }
  );

  const files = (await fsp.readdir(dir).catch(() => [])).filter((f) => /^video\.(mp4|webm|mkv|mov|flv)$/i.test(f));
  if (!files.length) {
    return { ok: false, error: ytdlpError({ raw: r.stderr, timedOut: r.timedOut, code: r.code }) };
  }
  const file = path.join(dir, files[0]);
  const st = await fsp.stat(file).catch(() => null);
  if (!st || !st.size) return { ok: false, error: { token: 'unsupported', detail: 'ملف الفيديو فاضي' } };

  // لازم يكون فيه مسار فيديو فعلاً (مش صوت بس)
  const probe = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file], {
    timeoutMs: 20000,
  });
  if (!/video/i.test(probe.stdout || '')) {
    return { ok: false, error: { token: 'unsupported', detail: 'الفيديو اللي اتنزّل مفيش فيه مسار صورة' } };
  }
  return { ok: true, file, bytes: st.size, stderr: r.stderr };
}

async function grabFrames(file, dir, duration, count, budgetMs) {
  const frames = [];
  const n = Math.max(1, count);
  const dur = duration && duration > 1 ? duration : 0;
  if (!dur) return frames;
  for (let i = 0; i < n; i++) {
    // توقيتات موزّعة داخل الفيديو مع تجنّب البداية والنهاية الميتة
    const frac = (i + 0.5) / n;
    const t = Math.max(0.3, Math.min(dur - 0.3, dur * frac));
    const outFile = path.join(dir, `frame-${String(i + 1).padStart(2, '0')}.png`);
    const r = await run(
      'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', '-ss', t.toFixed(2), '-i', file, '-frames:v', '1', '-vf', "scale='min(720,iw)':-2", '-y', outFile],
      { timeoutMs: Math.min(budgetMs, 30000) }
    );
    if (r.code === 0 && fs.existsSync(outFile)) {
      const st = await fsp.stat(outFile);
      if (st.size > 0) frames.push({ path: outFile, at: +t.toFixed(2), at_label: fmtDur(t) });
    }
  }
  return frames;
}

// ────────────────────────────────────────── المقالات ──────────────────────────────────────────

function cleanJina(raw) {
  const lines = String(raw || '').replace(/\r/g, '').split('\n');
  let title = '';
  let finalUrl = '';
  let published = '';
  let inBody = false;
  const body = [];

  for (const line of lines) {
    const m = line.match(
      /^(Title|URL Source|Published Time|Final URL|Description|Keywords|Author|Site Name|Language|Markdown Content|Warning|Images):\s*(.*)$/
    );
    if (m) {
      const [, k, v] = m;
      if (k === 'Title') title = v.trim();
      else if (k === 'Final URL') finalUrl = v.trim();
      else if (k === 'Published Time') published = v.trim();
      else if (k === 'Markdown Content') inBody = true;
      continue;
    }
    if (/^This is a cached snapshot|^This page maybe not yet fully loaded/i.test(line.trim())) continue;
    body.push(line);
  }

  let text = (inBody ? body : lines).join('\n');
  text = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // صور ماركداون
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // روابط ماركداون → نصها
    .replace(/^\s*[-*_]{3,}\s*$/gm, '') // فواصل
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { title: title.trim(), finalUrl, published, body: text };
}

function firstParagraph(body) {
  const paras = String(body || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const good = paras.find((p) => p.replace(/[*#>\-\s]/g, '').length >= 80);
  return (good || paras[0] || '').replace(/^[#*>\s]+/gm, '');
}

function looksLikeLoginWall(raw, parsed) {
  const hay = `${parsed.title}\n${parsed.finalUrl}\n${parsed.body.slice(0, 1200)}`;
  return (
    /accounts\/login|checkpoint\/|login\.php|\/login\?/i.test(hay) ||
    /^(log ?in|sign ?in|تسجيل الدخول)\b/i.test(parsed.title || '') ||
    /you must log in|log in to continue|تسجيل الدخول للمتابعة/i.test(hay)
  );
}

async function fetchArticle(url, opts) {
  const endpoint = `https://r.jina.ai/${url}`;
  let res;
  try {
    res = await fetch(endpoint, {
      headers: { accept: 'text/plain' },
      signal: AbortSignal.timeout(opts.fetchTimeoutMs),
    });
  } catch (e) {
    const timedOut = e && (e.name === 'TimeoutError' || /abort/i.test(String(e && e.message)));
    return { ok: false, error: { token: timedOut ? 'timeout' : 'unsupported', detail: String(e && e.message) } };
  }

  const bodyText = await res.text().catch(() => '');

  if (!res.ok) {
    let j = null;
    try {
      j = JSON.parse(bodyText);
    } catch {}
    const jName = String((j && j.name) || '');
    const jMsg = String((j && (j.readableMessage || j.message)) || '').slice(0, 200);
    if (
      res.status === 429 ||
      /AbuseAlleviation/i.test(jName) ||
      /AbuseAlleviationError|blocked until|rate limit/i.test(bodyText.slice(0, 400))
    )
      return {
        ok: false,
        error: {
          token: 'rate_limited',
          detail:
            jMsg ||
            bodyText.slice(0, 200).trim() ||
            `r.jina.ai رجّع ${res.status} (حد مؤقت للنطاق)`,
        },
      };
    if (res.status === 401 || res.status === 403 || res.status === 451)
      return { ok: false, error: { token: 'protected', detail: jMsg || `r.jina.ai رجّع ${res.status}` } };
    return { ok: false, error: { token: 'unsupported', detail: jMsg || `r.jina.ai رجّع ${res.status}` } };
  }

  const parsed = cleanJina(bodyText);
  if (looksLikeLoginWall(bodyText, parsed)) {
    return {
      ok: false,
      error: { token: 'protected', detail: 'الصفحة بتحوّل لتسجيل دخول/تحقق، ومفيش وصول بدون حساب' },
    };
  }
  if (!parsed.body || parsed.body.length < 40) {
    return { ok: false, error: { token: 'unsupported', detail: 'الصفحة رجعت نص فاضي أو قصير جدًا' } };
  }
  return { ok: true, parsed };
}

// ─────────────────────────────────────────── المعالجة ───────────────────────────────────────────

function baseBlock(url, kind) {
  return {
    url,
    kind,
    title: '',
    description: '',
    transcript: '',
    frames: [],
    error: null,
    error_detail: '',
    source: '',
  };
}

async function handleYouTube(url, opts) {
  const block = baseBlock(url, 'youtube');
  const dir = workDir(url, opts);
  const meta = await ytMetadata(url, { kind: 'youtube', timeoutMs: 60000 });
  if (!meta.ok) {
    block.error = meta.error.token;
    block.error_detail = meta.error.detail;
    return block;
  }
  const d = meta.data;
  block.title = d.title || d.fulltitle || '';
  block.channel = d.channel || d.uploader || '';
  block.duration = d.duration ?? null;
  block.description = clip(cleanText(d.description || ''), LIMITS.description);
  block.source = 'yt-dlp -J';

  const ok = await tryCaptions(url, d, dir, block, opts, 60000);
  if (!ok && !block.notes) block.notes = ['مفيش ترانسكريبت عربي أو إنجليزي متاح لهذا الفيديو'];
  await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  return block;
}

async function handleVideo(url, kind, opts) {
  const block = baseBlock(url, kind);
  const dir = workDir(url, opts);
  const deadline = Date.now() + LIMITS.videoBudgetMs;

  const meta = await ytMetadata(url, { kind, timeoutMs: 60000 });
  if (!meta.ok) {
    block.error = meta.error.token;
    block.error_detail = meta.error.detail;
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    return block;
  }
  const d = meta.data;
  block.title = d.title || d.description?.slice(0, 80) || '';
  block.channel = d.uploader || d.channel || d.uploader_id || '';
  block.duration = d.duration ?? null;
  block.description = clip(cleanText(d.description || d.title || ''), LIMITS.description);
  block.source = 'yt-dlp -J';

  // ١) كابشنز لو موجودة
  await tryCaptions(url, d, dir, block, opts, 45000);

  // ٢) مفيش كلام منطوق → لقطات
  if (!block.transcript) {
    const budget = Math.min(deadline - Date.now(), LIMITS.videoBudgetMs);
    if (budget > 15000) {
      log(opts, `${kind}: تنزيل فيديو للقطات`);
      const dl = await downloadVideo(url, dir, budget);
      if (dl.ok) {
        const dur = (await ffprobeDuration(dl.file)) || block.duration || 0;
        block.video_bytes = dl.bytes || null;
        block.duration = block.duration || (dur ? Math.round(dur) : null);
        block.frames = await grabFrames(dl.file, dir, dur, opts.frames, 60000);
        block.source += ' + ffmpeg frames';
        if (!block.frames.length) block.notes = ['الفيديو اتنزّل لكن مفيش لقطة اتولدت'];
        // نسيب ملف الفيديو؟ نحذفه لتوفير المساحة، اللقطات بس هي المطلوبة
        await fsp.rm(dl.file, { force: true }).catch(() => {});
      } else {
        block.notes = [`تنزيل الفيديو فشل: ${dl.error.token} — ${dl.error.detail}`];
      }
    } else {
      block.notes = ['انتهى سقف الـ3 دقايق قبل تنزيل الفيديو'];
    }
  }
  return block;
}

async function handleArticle(url, opts) {
  const block = baseBlock(url, 'article');
  const art = await fetchArticle(url, opts);
  if (!art.ok) {
    block.error = art.error.token;
    block.error_detail = art.error.detail;
    return block;
  }
  const { parsed } = art;
  block.title = parsed.title || '';
  const body = parsed.body;
  block.description = clip(cleanText(firstParagraph(body)), 400);
  block.transcript = clip(body, LIMITS.article);
  block.source = 'r.jina.ai';
  if (parsed.published) block.published = parsed.published;
  return block;
}

function workDir(url, opts) {
  const base =
    opts.outdir ||
    (fs.existsSync('/downloads') ? '/downloads/linkctx' : path.join(os.tmpdir(), 'linkctx'));
  const id = crypto.createHash('sha1').update(url).digest('hex').slice(0, 12);
  const dir = path.join(base, id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// ─────────────────────────────────────── السياق العربي ───────────────────────────────────────

function buildContext(blocks) {
  const chunks = [];
  let total = 0;
  let i = 0;
  for (const b of blocks) {
    i++;
    const head = [];
    head.push(`${i}) ${KIND_LABEL[b.kind] || b.kind}${b.title ? ` — ${b.title}` : ''}`);
    head.push(`الرابط: ${b.url}`);
    const metaBits = [];
    if (b.channel) metaBits.push(`الحساب/القناة: ${b.channel}`);
    if (b.duration) metaBits.push(`المدة: ${fmtDur(b.duration)}`);
    if (metaBits.length) head.push(metaBits.join(' | '));
    if (b.description) head.push(`الوصف: ${b.description}`);

    if (b.error) {
      head.push(`الحالة: تعذّر سحب المحتوى (${b.error}) — ${b.error_detail || 'بدون تفاصيل'}`);
    } else {
      if (b.transcript) {
        const label = b.kind === 'article' ? 'النص' : 'الترانسكريبت';
        const lang = b.transcript_lang ? ` (${b.transcript_lang})` : '';
        head.push(`${label}${lang}:\n${b.transcript}`);
      } else if (b.frames && b.frames.length) {
        head.push(
          `مفيش كلام منطوق. لقطات من الفيديو (${b.frames.length}) في التوقيتات: ${b.frames
            .map((f) => f.at_label)
            .join(', ')}`
        );
        head.push(`ملفات اللقطات: ${b.frames.map((f) => f.path).join(', ')}`);
      } else {
        head.push('مفيش نص أو لقطات متاحة لهذا الرابط');
      }
      if (b.notes && b.notes.length) head.push(`ملاحظات: ${b.notes.join('؛ ')}`);
    }
    head.push(`مصدر البيانات: ${b.source || '—'}`);
    head.push('');

    let chunk = head.join('\n');
    if (total + chunk.length > LIMITS.context) {
      const room = LIMITS.context - total - 120;
      if (room > 300) {
        chunk = clip(chunk, room) + '\n[باقي الروابط مقتطع بسبب سقف السياق]';
        chunks.push(chunk);
      }
      break;
    }
    chunks.push(chunk);
    total += chunk.length + 1;
  }
  return chunks.join('\n').trim();
}

// ──────────────────────────────────────────── main ────────────────────────────────────────────

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const t0 = Date.now();

  let text = opts.text;
  if (text == null) text = await readStdin();
  text = String(text || '');

  const urls = extractUrls(text, opts.maxUrls);
  const blocks = [];
  const timings = [];

  for (const url of urls) {
    const kind = classify(url);
    const started = Date.now();
    log(opts, `(${kind}) ${url}`);
    let block;
    try {
      if (kind === 'youtube') block = await handleYouTube(url, opts);
      else if (kind === 'tiktok' || kind === 'instagram' || kind === 'facebook')
        block = await handleVideo(url, kind, opts);
      else if (kind === 'article') block = await handleArticle(url, opts);
      else {
        block = baseBlock(url, 'unknown');
        block.error = 'unsupported';
        block.error_detail = 'نوع الرابط مش مدعوم (مش فيديو معروف ولا http/https عادي)';
      }
    } catch (e) {
      block = baseBlock(url, kind);
      block.error = 'unsupported';
      block.error_detail = `خطأ غير متوقع: ${e && e.message}`;
    }
    blocks.push(block);
    timings.push({ url, kind, ms: Date.now() - started, error: block.error, frames: block.frames?.length || 0 });
  }

  const context = buildContext(blocks);
  const out = {
    urls,
    blocks,
    context,
    meta: {
      version: VERSION,
      generated_at: new Date().toISOString(),
      elapsed_ms: Date.now() - t0,
      count: blocks.length,
      timings,
    },
  };
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}

const invokedDirectly = (() => {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname);
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  main().catch((e) => {
    process.stderr.write(`linkctx fatal: ${e && e.stack ? e.stack : e}\n`);
    process.stdout.write(
      JSON.stringify({ urls: [], blocks: [], context: '', meta: { error: String(e && e.message) } }) + '\n'
    );
    process.exit(1);
  });
}

// تصدير الدوال عشان الاختبارات (test/unit.mjs)
export { extractUrls, classify, parseVtt, captionCandidates, clip, buildContext, cleanJina, looksLikeLoginWall, fmtDur, LIMITS, VERSION };
