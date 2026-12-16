import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** العميل يُنشأ مرة واحدة في المتصفح. المفتاح هنا publishable وعام بطبيعته،
 *  والحماية الحقيقية من RLS في قاعدة البيانات، لا من إخفاء المفتاح. */
export const hasConfig = Boolean(url && key);

export const supabase: SupabaseClient | null = hasConfig
  ? createClient(url as string, key as string, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce'
      }
    })
  : null;

export const ALLOWED_EMAIL = 'mohamedmosaadelnohy@gmail.com';
