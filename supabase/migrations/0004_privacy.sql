-- ============================================================
-- AI Council — البوابة ٤: الخصوصية (تخفّي محلي / جلسة محايدة)
-- نفّذ هذا الملف مرة واحدة في Supabase > SQL Editor > Run.
-- لا يحتوي أي أسرار. آمن لإعادة التشغيل.
-- ============================================================

-- مهمة مخفية: الجسر لا يؤرشفها (لا audit_log) ويمسح نص البرومبت بعد الإتمام
alter table public.jobs add column if not exists incognito boolean not null default false;

-- جلسة محايدة: الجسر لا يحقن أي بادئات شخصية قبل البرومبت
alter table public.jobs add column if not exists neutral_context boolean not null default false;

create index if not exists jobs_incognito_idx on public.jobs (incognito) where incognito;
create index if not exists jobs_neutral_idx on public.jobs (neutral_context) where neutral_context;
