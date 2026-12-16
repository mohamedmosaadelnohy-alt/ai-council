-- ============================================================
-- AI Council — مخطط قاعدة البيانات الكامل (البوابة ٢)
-- الصقه مرة واحدة في Supabase > SQL Editor > Run.
-- لا يحتوي أي أسرار. قابل لإعادة التشغيل بأمان (idempotent).
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- مالك واحد فقط ----------
create table if not exists public.app_owner (
  id int primary key default 1 check (id = 1),
  email text not null,
  created_at timestamptz not null default now()
);

insert into public.app_owner (id, email)
values (1, 'mohamedmosaadelnohy@gmail.com')
on conflict (id) do update set email = excluded.email;

-- هل المستخدم الحالي هو المالك؟ (يُستخدم في كل سياسة)
create or replace function public.is_owner()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.app_owner
    where id = 1 and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- ---------- الملف الشخصي ----------
create table if not exists public.profiles (
  id uuid primary key default auth.uid(),
  email text,
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function public.single_profile()
returns trigger language plpgsql as $$
begin
  if (select count(*) from public.profiles) >= 1 and not exists (select 1 from public.profiles where id = new.id) then
    raise exception 'يُسمح بملف شخصي واحد فقط';
  end if;
  return new;
end $$;
drop trigger if exists trg_single_profile on public.profiles;
create trigger trg_single_profile before insert on public.profiles
for each row execute function public.single_profile();

-- ---------- المجلدات ----------
create table if not exists public.folders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  name text not null check (length(trim(name)) between 1 and 80),
  sort_order int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- الأعضاء (بيانات لا كود) ----------
create table if not exists public.members (
  key text primary key,
  name text not null,
  name_ar text not null,
  role_ar text not null,
  color text not null default '#e2b567',
  sort_order int not null default 0,
  enabled_by_default boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.members (key, name, name_ar, role_ar, color, sort_order) values
  ('instinct','Instinct','إنستنكت','المنظّم وعضو خامس باحث','#e2b567',1),
  ('gemini','Gemini Pro','جيميناي برو','البحث وصياغة التقرير','#5b9cf8',2),
  ('chatgpt','ChatGPT','شات جي بي تي','المراجعة ومسودة التدقيق','#3ecfbb',3),
  ('claude','Claude','كلود','الصياغة والسرد','#d99b6c',4),
  ('deepseek','DeepSeek','ديب سيك','المنطق والأرقام','#a78bfa',5)
on conflict (key) do nothing;

-- ---------- التشكيلات الجاهزة ----------
create table if not exists public.member_presets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  name text not null check (length(trim(name)) between 1 and 60),
  member_keys text[] not null check (array_length(member_keys, 1) >= 2),
  created_at timestamptz not null default now()
);

-- ---------- الجلسات ----------
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  folder_id uuid references public.folders(id) on delete set null,
  title text not null default '',
  task_text text not null check (length(trim(task_text)) > 0),
  context_card text,
  preset_id uuid references public.member_presets(id) on delete set null,
  rounds int not null default 2 check (rounds between 1 and 4),
  member_keys text[] not null check (array_length(member_keys, 1) between 2 and 12),
  status text not null default 'draft' check (status in ('draft','running','done','archived')),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- لقطة الأعضاء وقت البدء: تمنع تغيير التشكيل بعد بدء الجلسة
create table if not exists public.session_members (
  session_id uuid not null references public.sessions(id) on delete cascade,
  member_key text not null references public.members(key),
  mode text not null default 'browser' check (mode in ('browser','manual')),
  active boolean not null default true,
  silenced boolean not null default false,
  primary key (session_id, member_key)
);

create or replace function public.lock_members_after_start()
returns trigger language plpgsql as $$
declare st text; sid uuid;
begin
  if tg_op = 'DELETE' then sid := old.session_id; else sid := new.session_id; end if;
  select status into st from public.sessions where id = sid;
  if st is distinct from 'draft' then
    raise exception 'لا يمكن تعديل أعضاء الجلسة بعد بدء الجلسة';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists trg_lock_members on public.session_members;
create trigger trg_lock_members before insert or update or delete on public.session_members
for each row execute function public.lock_members_after_start();

-- ---------- الجولات ----------
create table if not exists public.rounds (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  idx int not null,
  kind text not null check (kind in ('round0','debate','review','draft','final')),
  started_at timestamptz,
  closed_at timestamptz,
  unique (session_id, kind, idx)
);

-- ---------- الرسائل ----------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  round_id uuid references public.rounds(id) on delete cascade,
  member_key text not null references public.members(key),
  role text not null default 'answer' check (role in ('prompt','answer')),
  content text not null,
  sources jsonb not null default '[]'::jsonb,
  confidence text check (confidence in ('confirmed','estimated','needs_check')),
  source_mode text not null default 'manual' check (source_mode in ('browser','manual')),
  captured_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- عزل رأي Instinct: لا رسالة لعضو آخر في الجولة ٠ قبل تسجيل رأي Instinct
create or replace function public.instinct_first_round0()
returns trigger language plpgsql as $$
declare k text;
begin
  select kind into k from public.rounds where id = new.round_id;
  if k = 'round0' and new.role = 'answer' and new.member_key <> 'instinct' then
    if not exists (
      select 1 from public.messages m
      join public.rounds r on r.id = m.round_id
      where m.session_id = new.session_id and r.kind = 'round0'
        and m.member_key = 'instinct' and m.role = 'answer'
    ) then
      raise exception 'يجب تسجيل رأي Instinct في الجولة ٠ قبل أي عضو آخر';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_instinct_first on public.messages;
create trigger trg_instinct_first before insert on public.messages
for each row execute function public.instinct_first_round0();

-- ---------- مهام الوكيل (العقد في AGENT_BRIDGE.md) ----------
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  round_id uuid not null references public.rounds(id) on delete cascade,
  member_key text not null references public.members(key),
  prompt text not null,
  status text not null default 'queued' check (status in ('queued','running','done','failed','needs_human','cancelled')),
  attempts int not null default 0,
  lease_token text,
  heartbeat_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists jobs_status_idx on public.jobs (status, created_at);

-- ---------- التحقق البشري ----------
create table if not exists public.human_checks (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  reason text not null check (reason in ('captcha','session_expired','other')),
  token_hash text not null,
  expires_at timestamptz not null,
  requested_at timestamptz not null default now(),
  resolved_at timestamptz,
  note text
);

-- ---------- التقارير ----------
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  markdown text not null,
  pdf_path text,
  generated_by text references public.members(key),
  version int not null default 1,
  created_at timestamptz not null default now()
);

-- ---------- سجل التدقيق والنسخ الاحتياطي ----------
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.sessions(id) on delete cascade,
  actor text not null,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.backups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  size_bytes bigint not null default 0,
  storage_path text,
  created_at timestamptz not null default now()
);

-- ---------- updated_at ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists trg_touch_sessions on public.sessions;
create trigger trg_touch_sessions before update on public.sessions
for each row execute function public.touch_updated_at();

-- ---------- RLS ----------
do $$
declare t text;
begin
  foreach t in array array['profiles','folders','member_presets','sessions','session_members','rounds','messages','jobs','human_checks','reports','audit_log','backups']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
  end loop;
end $$;

-- الأعضاء: قراءة فقط للمالك
alter table public.members enable row level security;
drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using (public.is_owner());

-- app_owner: قراءة للمالك فقط
alter table public.app_owner enable row level security;
drop policy if exists owner_read on public.app_owner;
create policy owner_read on public.app_owner for select to authenticated using (public.is_owner());

-- صلاحيات الجداول: القراءة والكتابة للمستخدم المُسجَّل فقط، ثم منع الزائر المجهول
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- فهارس مساعدة
create index if not exists sessions_owner_created_idx on public.sessions (owner_id, created_at desc);
create index if not exists sessions_folder_idx on public.sessions (folder_id);
create index if not exists messages_session_idx on public.messages (session_id, captured_at);
create index if not exists rounds_session_idx on public.rounds (session_id, idx);

-- ============================================================
-- بعد التنفيذ:
-- 1) Authentication > Sign In / Providers: أطفئ Allow new users to sign up.
-- 2) أنشئ مستخدمك من Authentication > Users قبل الإطفاء إن لم يكن موجودًا.
-- 3) أول دخول من التطبيق سيسألك بريدك فقط (رابط سحري).
-- ============================================================
