-- 0005_push.sql — إشعارات Web Push
-- ١) جدول اشتراكات الإشعارات (كل جهاز صف) + RLS: صاحب الاشتراك بس.
-- ٢) جدول إعدادات الإرسال (رابط الفنكشن + السر) — مقفول على الواجهة تمامًا.
-- ٣) trigger على messages: لما الجولة تخلص أو قرار الحسم يوصل → نداء الفنكشن عبر pg_net.
-- ٤) سجل إرسال يمنع تكرار نفس الإشعار لنفس الجولة.

create extension if not exists pg_net with schema extensions;

-- ---------- اشتراكات الإشعارات ----------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  ua text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;

drop policy if exists push_own_select on public.push_subscriptions;
create policy push_own_select on public.push_subscriptions
  for select using (user_id = auth.uid());

drop policy if exists push_own_insert on public.push_subscriptions;
create policy push_own_insert on public.push_subscriptions
  for insert with check (user_id = auth.uid());

drop policy if exists push_own_update on public.push_subscriptions;
create policy push_own_update on public.push_subscriptions
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists push_own_delete on public.push_subscriptions;
create policy push_own_delete on public.push_subscriptions
  for delete using (user_id = auth.uid());

create index if not exists push_subs_user_idx on public.push_subscriptions (user_id);

-- ---------- إعدادات الإرسال (مش بتتقرأ من الواجهة: RLS بدون أي policy) ----------
create table if not exists public.push_config (
  id boolean primary key default true check (id),
  function_url text not null,
  secret text not null,
  updated_at timestamptz not null default now()
);
alter table public.push_config enable row level security;

-- ---------- سجل الإرسال (منع التكرار) ----------
create table if not exists public.push_log (
  round_id uuid primary key references public.rounds(id) on delete cascade,
  kind text not null,
  session_id uuid not null references public.sessions(id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table public.push_log enable row level security;

-- ---------- نداء فنكشن الإرسال ----------
create or replace function public.push_notify(p_session uuid, p_round uuid, p_kind text, p_member text default null)
returns void
language plpgsql
security definer
set search_path = public, net, extensions
as $$
declare
  cfg record;
  fresh int;
begin
  -- إشعار واحد بس لكل جولة/حسم
  insert into public.push_log (round_id, kind, session_id)
  values (p_round, p_kind, p_session)
  on conflict (round_id) do nothing;
  get diagnostics fresh = row_count;
  if fresh = 0 then return; end if;

  select * into cfg from public.push_config where id limit 1;
  if cfg is null then return; end if;

  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;

  perform net.http_post(
    url := cfg.function_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', cfg.secret),
    body := jsonb_build_object('session_id', p_session, 'kind', p_kind, 'member_key', p_member),
    timeout_milliseconds := 5000
  );
end $$;

-- ---------- الحدث: رسالة جديدة ----------
create or replace function public.on_message_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  total int;
  answered int;
begin
  select id, kind, session_id into r from public.rounds where id = new.round_id;
  if r is null then return new; end if;

  -- قرار الحسم = الجلسة انتهت
  if r.kind = 'final' then
    perform public.push_notify(new.session_id, r.id, 'done', new.member_key);
    return new;
  end if;

  -- جولة عادية: خلصت لما كل الأعضاء النشطين ردّوا
  select count(*) into total
    from public.session_members
   where session_id = new.session_id and active;

  select count(distinct m.member_key) into answered
    from public.messages m
    join public.session_members sm
      on sm.session_id = m.session_id and sm.member_key = m.member_key and sm.active
   where m.round_id = new.round_id and m.role = 'answer';

  if total > 0 and answered >= total then
    perform public.push_notify(new.session_id, r.id, 'round', new.member_key);
  end if;

  return new;
end $$;

drop trigger if exists trg_push_on_message on public.messages;
create trigger trg_push_on_message
  after insert on public.messages
  for each row execute function public.on_message_push();

-- ---------- الصلاحيات ----------
-- الواجهة (authenticated) تدير اشتراكها بس، وRLS هي اللي بتحدد الصفوف.
grant select, insert, update, delete on public.push_subscriptions to authenticated;
-- الفنكشن بتشتغل بمفتاح service_role: تقرأ الاشتراكات وتشيل الميت منها.
grant select, insert, update, delete on public.push_subscriptions to service_role;
grant select on public.push_config to service_role;
grant select, insert on public.push_log to service_role;
