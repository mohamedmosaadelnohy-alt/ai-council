'use client';
/* v65-28: معاينة روابط اللينكات في الفقاعات.
   - يوتيوب: صورة i.ytimg.com محليًا من غير أي رنر.
   - باقي المنصات: جوب kind='link_preview' للرنر (og:image/oEmbed مضغوطة 20-40KB)،
     والتطبيق بيرفع الصورة على bucket link-previews بجلسة المستخدم، بيحفظ
     messages.link_preview، وبيصفّر image_base64 من صف الجوب فورًا.
   - الربط بالرسالة بـ(session_id + round_id + member_key) بالظبط. */
import { supabase } from './supabase';
import { isDemo } from './store';

export type LinkPreview = {
  url: string;
  platform: string;
  site?: string | null;
  title?: string | null;
  account?: string | null;
  image_url?: string | null;
};

const URL_RE = /https?:\/\/[^\s<>"'«»،؛]+/gi;

/** أول رابط في نص الرسالة (من غير ترقيم ملتصق) */
export function firstLink(text: string): string {
  const m = (text || '').match(URL_RE);
  if (!m || !m.length) return '';
  return m[0].replace(/[.,;:!?،؛)»"'\]}]+$/g, '');
}

export function platformOf(url: string): string {
  let h = '';
  try { h = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return 'web'; }
  if (h === 'youtu.be' || h === 'youtube.com' || h.endsWith('.youtube.com')) return 'youtube';
  if (h.endsWith('tiktok.com')) return 'tiktok';
  if (h.endsWith('facebook.com') || h === 'fb.watch') return 'facebook';
  if (h.endsWith('instagram.com')) return 'instagram';
  if (h === 'x.com' || h.endsWith('twitter.com')) return 'x';
  return 'web';
}

export const PLATFORM_LABEL: Record<string, string> = {
  youtube: 'YouTube', tiktok: 'TikTok', facebook: 'Facebook',
  instagram: 'Instagram', x: 'X', web: 'Web'
};

export function youtubeId(url: string): string {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase().replace(/^www\./, '');
    if (h === 'youtu.be') return (u.pathname.split('/')[1] || '');
    if (/^\/(shorts|embed|live|v)\//.test(u.pathname)) return (u.pathname.split('/')[2] || '');
    return u.searchParams.get('v') || '';
  } catch { return ''; }
}

/** معاينة فورية بدون رنر (يوتيوب فقط) */
export function instantPreview(url: string): LinkPreview | null {
  if (!url) return null;
  const p = platformOf(url);
  if (p !== 'youtube') return null;
  const id = youtubeId(url);
  if (!id) return null;
  return { url, platform: 'youtube', site: 'youtube.com', title: null, image_url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
}

type JobRow = { id: string; status: string; round_id?: string | null; result?: Record<string, unknown> | null };

/** يزامن معاينة الرسالة: يقرا نتيجة الجوب، يرفع الصورة، يحفظ link_preview، ولو مفيش جوب يعمل واحد */
export async function syncLinkPreview(
  sessionId: string,
  msg: { id: string; member_key: string; round_id?: string | null; content: string; link_preview?: LinkPreview | null }
): Promise<LinkPreview | null> {
  if (isDemo() || !supabase) return null;
  const saved = (msg.link_preview ?? null) as LinkPreview | null;
  if (saved && (saved.image_url || saved.title)) return saved;
  const url = firstLink(msg.content || '');
  if (!url) return null;
  /* v65-29: يوتيوب بيدي الصورة فورًا، بس العنوان الحقيقي بييجي من الجوب */
  const inst = instantPreview(url);

  const { data: jobs } = await supabase.from('jobs')
    .select('id,status,result,round_id')
    .eq('session_id', sessionId).eq('kind', 'link_preview').eq('member_key', msg.member_key)
    .order('created_at', { ascending: false }).limit(6);
  const wantRound = msg.round_id ?? null;
  const list = ((jobs ?? []) as JobRow[]).filter((j) => (j.round_id ?? null) === wantRound);

  const done = list.find((j) => j.status === 'done' && j.result);
  if (done) {
    const r = (done.result || {}) as Record<string, any>;
    let image_url: string | null = null;
    if (typeof r.image_base64 === 'string' && r.image_base64) {
      try {
        const bin = atob(String(r.image_base64));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const mime = String(r.mime || 'image/jpeg');
        const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
        const path = `${sessionId}/lp-${msg.id}.${ext}`;
        const blob = new Blob([bytes], { type: mime });
        const up = await supabase.storage.from('link-previews').upload(path, blob, { upsert: true, contentType: mime });
        if (!up.error) {
          const pub = supabase.storage.from('link-previews').getPublicUrl(path);
          image_url = pub.data.publicUrl;
          const kept: Record<string, unknown> = { ...r };
          delete kept.image_base64;
          await supabase.from('jobs').update({ result: { ...kept, uploaded: true } }).eq('id', done.id);
        }
      } catch { /* ignore */ }
    }
    const finalUrl = String(r.url || url);
    const preview: LinkPreview = {
      url: finalUrl,
      platform: String(r.platform || platformOf(finalUrl)),
      site: (r.site as string) ?? null,
      title: (r.title as string) ?? null,
      account: (r.account as string) ?? null,
      image_url: image_url || inst?.image_url || null
    };
    if (!preview.title && !preview.image_url) return null;
    await supabase.from('messages').update({ link_preview: preview }).eq('id', msg.id);
    return preview;
  }

  if (!list.length) {
    await supabase.from('jobs').insert({
      session_id: sessionId, round_id: msg.round_id ?? null,
      member_key: msg.member_key, kind: 'link_preview', prompt: url, status: 'queued'
    });
  }
  return inst;
}

/** معاينة لرسالة من محمد نفسه (الافتتاحية أو رسالة متابعة): مبتتكتبش في messages،
    بتتعرض من نتيجة الجوب مباشرة (أو فورًا ليوتيوب). */
function hashOf(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; }
  return Math.abs(h).toString(36);
}

export async function userLinkPreview(
  sessionId: string, roundId: string | null, text: string
): Promise<LinkPreview | null> {
  if (isDemo() || !supabase) return null;
  const url = firstLink(text || '');
  if (!url) return null;
  const inst = instantPreview(url);

  const { data: jobs } = await supabase.from('jobs')
    .select('id,status,result,round_id,prompt')
    .eq('session_id', sessionId).eq('kind', 'link_preview').eq('member_key', 'instinct')
    .order('created_at', { ascending: false }).limit(8);
  const wantRound = roundId ?? null;
  const list = ((jobs ?? []) as JobRow[]).filter((j) => (j.round_id ?? null) === wantRound && String((j as any).prompt || '') === url);

  const done = list.find((j) => j.status === 'done' && j.result);
  if (done) {
    const r = (done.result || {}) as Record<string, any>;
    let image_url: string | null = null;
    if (typeof r.image_base64 === 'string' && r.image_base64) {
      try {
        const bin = atob(String(r.image_base64));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const mime = String(r.mime || 'image/jpeg');
        const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
        const path = `${sessionId}/u-${hashOf(url)}.${ext}`;
        const up = await supabase.storage.from('link-previews').upload(path, new Blob([bytes], { type: mime }), { upsert: true, contentType: mime });
        if (!up.error) {
          image_url = supabase.storage.from('link-previews').getPublicUrl(path).data.publicUrl;
          const kept: Record<string, unknown> = { ...r };
          delete kept.image_base64;
          await supabase.from('jobs').update({ result: { ...kept, uploaded: true } }).eq('id', done.id);
        }
      } catch { /* ignore */ }
    }
    const finalUrl = String(r.url || url);
    const preview: LinkPreview = {
      url: finalUrl, platform: String(r.platform || platformOf(finalUrl)),
      site: (r.site as string) ?? null, title: (r.title as string) ?? null,
      account: (r.account as string) ?? null,
      image_url: image_url || inst?.image_url || null
    };
    if (!preview.title && !preview.image_url) return null;
    return preview;
  }

  if (!list.length) {
    await supabase.from('jobs').insert({
      session_id: sessionId, round_id: roundId ?? null, member_key: 'instinct',
      kind: 'link_preview', prompt: url, status: 'queued', neutral_context: true
    });
  }
  return inst;
}
