'use client';
/* عارض Markdown آمن لردود الأعضاء.
   - يبني عناصر React مباشرة: مفيش dangerouslySetInnerHTML ولا HTML خام من المحتوى.
   - يمنع ظهور أي رموز ماركداون خام (###، **، ---، *).
   - RTL-first: القوائم بمسافة بادئة من اليمين، والعناوين والـbold بتنسيق هادي. */
import { Fragment, type ReactNode } from 'react';

/* ---------- نص عادي: يشيل رموز الماركداون من العنوان والمقتطفات ---------- */
export function plain(text: string): string {
  return (text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~|\*|_)/g, '')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*([-*+•]|\d{1,2}[.)])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ---------- بلوكات ---------- */
type Block =
  | { k: 'h'; level: number; text: string }
  | { k: 'p'; lines: string[] }
  | { k: 'ul'; items: { text: string; depth: number }[] }
  | { k: 'ol'; items: { text: string; depth: number }[]; start: number }
  | { k: 'q'; lines: string[] }
  | { k: 'hr' }
  | { k: 'code'; text: string };

const HR_RE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const UL_RE = /^(\s*)([-*+•])\s+(.*)$/;
const OL_RE = /^(\s*)(\d{1,2})[.)]\s+(.*)$/;
const H_RE = /^(#{1,6})\s+(.+)$/;
const depthOf = (spaces: string) => Math.min(2, Math.floor(spaces.replace(/\t/g, '  ').length / 2));

function parseBlocks(src: string): Block[] {
  const text = (src || '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  let i = 0;
  const flush = () => { if (para.length) { out.push({ k: 'p', lines: para }); para = []; } };

  while (i < lines.length) {
    const raw = lines[i];
    const t = raw.trim();

    if (/^```/.test(t)) {
      flush();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) { buf.push(lines[i]); i++; }
      i++;
      out.push({ k: 'code', text: buf.join('\n') });
      continue;
    }

    if (!t) { flush(); i++; continue; }

    if (HR_RE.test(t.replace(/\s+/g, ''))) { flush(); out.push({ k: 'hr' }); i++; continue; }

    const h = t.match(H_RE);
    if (h) { flush(); out.push({ k: 'h', level: Math.min(6, h[1].length), text: h[2].replace(/\s*#+\s*$/, '') }); i++; continue; }

    if (/^>\s?/.test(t)) {
      flush();
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) { buf.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
      out.push({ k: 'q', lines: buf });
      continue;
    }

    const ul = raw.match(UL_RE);
    if (ul) {
      flush();
      const items: { text: string; depth: number }[] = [];
      while (i < lines.length) {
        const m = lines[i].match(UL_RE);
        if (!m) break;
        items.push({ text: m[3], depth: depthOf(m[1]) });
        i++;
      }
      out.push({ k: 'ul', items });
      continue;
    }

    const ol = raw.match(OL_RE);
    if (ol) {
      flush();
      const items: { text: string; depth: number }[] = [];
      while (i < lines.length) {
        const m = lines[i].match(OL_RE);
        if (!m) break;
        items.push({ text: m[3], depth: depthOf(m[1]) });
        i++;
      }
      out.push({ k: 'ol', items, start: Math.max(1, Number(ol[2])) });
      continue;
    }

    para.push(t);
    i++;
  }
  flush();
  return out;
}

/* ---------- سطر واحد: bold / italic / كود / روابط ---------- */
const INLINE_SRC = String.raw`\`([^\`\n]+)\`|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|\*([^*\n]+?)\*|_([^_\n]+?)_|\[([^\]\n]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>"«»،]+)`;

/** يشيل أي رموز ماركداون سايبة في النص العادي (نجوم/شرطات سفلية متبقية) */
function tidy(s: string): string {
  return s.replace(/\*\*|__|~~/g, '').replace(/(^|\s)\*(?=\S)/g, '$1').replace(/(\S)\*(\s|$)/g, '$1$2');
}

function safeHref(raw: string): string | null {
  const href = raw.trim();
  if (/^https?:\/\//i.test(href) || /^mailto:/i.test(href)) return href;
  return null;
}

function link(href: string, label: string, key: string): ReactNode {
  const safe = safeHref(href);
  if (!safe) return <Fragment key={key}>{label}</Fragment>;
  return (
    <a key={key} href={safe} target="_blank" rel="noopener noreferrer nofollow">{label}</a>
  );
}

function inline(text: string): ReactNode[] {
  const src = (text || '').replace(/\*{3,}/g, '**');
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  // تعبير جديد لكل نداء: النداء المتداخل (bold جوه bold) ما يلخبطش حالة تعبير عام مشترك
  const re = new RegExp(INLINE_SRC, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    if (m.index > last) {
      const t = tidy(src.slice(last, m.index));
      if (t) out.push(t);
    }
    const k = `t${n++}`;
    if (m[1] !== undefined) out.push(<code key={k} className="md-code-in">{m[1]}</code>);
    else if (m[2] !== undefined) out.push(<strong key={k}>{inline(m[2])}</strong>);
    else if (m[3] !== undefined) out.push(<strong key={k}>{inline(m[3])}</strong>);
    else if (m[4] !== undefined) out.push(<em key={k}>{inline(m[4])}</em>);
    else if (m[5] !== undefined) out.push(<em key={k}>{inline(m[5])}</em>);
    else if (m[6] !== undefined) out.push(link(m[7], m[6], k));
    else if (m[8] !== undefined) out.push(link(m[8], m[8], k));
    last = m.index + (m[0].length || 1);
  }
  if (last < src.length) {
    const t = tidy(src.slice(last));
    if (t) out.push(t);
  }
  return out;
}

function Lines({ lines }: { lines: string[] }) {
  return <>{lines.map((l, i) => <Fragment key={i}>{i ? <br /> : null}{inline(l)}</Fragment>)}</>;
}

/* ---------- المكوّن ---------- */
export function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks = parseBlocks(text);
  if (!blocks.length) return null;
  return (
    <div className={`md${className ? ' ' + className : ''}`} dir="rtl">
      {blocks.map((b, i) => {
        if (b.k === 'h') {
          const Tag = (b.level <= 1 ? 'h4' : b.level === 2 ? 'h5' : 'h6') as 'h4' | 'h5' | 'h6';
          return <Tag key={i} className={`md-h md-h${b.level}`}>{inline(b.text)}</Tag>;
        }
        if (b.k === 'p') return <p key={i} className="md-p"><Lines lines={b.lines} /></p>;
        if (b.k === 'ul') {
          return (
            <ul key={i} className="md-ul">
              {b.items.map((it, j) => (
                <li key={j} style={{ marginInlineStart: it.depth * 14 }}>{inline(it.text)}</li>
              ))}
            </ul>
          );
        }
        if (b.k === 'ol') {
          return (
            <ol key={i} className="md-ol" start={b.start}>
              {b.items.map((it, j) => (
                <li key={j} style={{ marginInlineStart: it.depth * 14 }}>{inline(it.text)}</li>
              ))}
            </ol>
          );
        }
        if (b.k === 'q') return <blockquote key={i} className="md-q"><Lines lines={b.lines} /></blockquote>;
        if (b.k === 'hr') return <hr key={i} className="md-hr" />;
        return <pre key={i} className="md-code">{b.text}</pre>;
      })}
    </div>
  );
}

/* ---------- تقسيم كارت الرد: عنوان قصير + جسم ---------- */
export function cardParts(content: string): { title: string; body: string } {
  const raw = (content || '').replace(/\r\n?/g, '\n').trim();
  if (!raw) return { title: '', body: '' };
  const lines = raw.split('\n');
  const first = lines[0].trim();
  const rest = lines.slice(1).join('\n').trim();

  // ١) أول سطر عنوان → العنوان هو، والجسم باقي النص
  const h = first.match(H_RE);
  if (h) return { title: plain(h[2].replace(/\s*#+\s*$/, '')), body: rest };

  // ٢) أول سطر بند → عنوان قصير من البند، والجسم القائمة كاملة
  const li = first.match(UL_RE) ?? first.match(OL_RE);
  if (li) {
    const itemText = (li[3] ?? '').trim();
    return { title: shortTitle(plain(itemText)), body: raw };
  }

  // ٣) نص عادي: أول جملة عنوان، والباقي جسم — مع الحفاظ على السطور الجديدة
  const head = shortTitle(plain(first));
  const headCore = head.replace(/…$/, '');
  let body = raw;
  if (headCore && plain(first).startsWith(headCore)) {
    const idx = first.indexOf(headCore);
    const after = idx >= 0 ? first.slice(idx + headCore.length) : '';
    body = (after.replace(/^[\s،,.;:!؟]+/, '').trim() + (rest ? '\n' + rest : '')).trim();
  }
  return { title: head, body };
}

/** عنوان الكارت: أول جملة مقصوصة عند حدّ كلمة (زي السلوك القديم) */
function shortTitle(text: string, max = 90): string {
  const flat = (text || '').replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  const m = flat.match(/^(.{20,90}?[.؟!؛])\s/);
  const head = m ? m[1] : flat;
  if (head.length <= max) return head;
  const cut = head.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > 40 ? cut.slice(0, sp) : cut).replace(/[\s،,.;:]+$/, '') + '…';
}
