-- v65-24: مسار الصوت لكل رد عضو — إضافي بالكامل
alter table public.messages add column if not exists audio_url text;
comment on column public.messages.audio_url is 'مسار MP3 على Supabase Storage لرد العضو (v65-24)';
alter table public.messages add column if not exists audio_voice text;
comment on column public.messages.audio_voice is 'اسم الصوت المستخدم في التوليد (v65-24)';
