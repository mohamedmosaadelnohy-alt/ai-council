-- ============================================================
-- AI Council — البوابة ٣: الجلسة، المرفقات، المراجعة المزدوجة، الاعتماد التلقائي
-- نفّذ هذا الملف مرة واحدة في Supabase > SQL Editor > Run.
-- لا يحتوي أي أسرار. آمن لإعادة التشغيل.
-- ============================================================

alter table public.sessions add column if not exists template_key text;
alter table public.sessions add column if not exists current_round int not null default 0;
alter table public.sessions add column if not exists approved_attachments_text text;

create table if not exists public.session_attachments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  kind text not null check (kind in ('image','pdf','doc','link','video')),
  source text not null check (source in ('upload','drive','youtube','search','link')),
  title text,
  url text,
  storage_path text,
  mime_type text,
  size_bytes bigint,
  status text not null default 'pending'
    check (status in ('pending','transcribing','reviewing','ready','approved','failed','cleaned')),
  instinct_transcript text,
  gemini_review text,
  final_text text,
  auto_approve_at timestamptz,
  timer_paused boolean not null default false,
  approved_at timestamptz,
  approved_by text check (approved_by in ('auto','user')),
  cleaned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists attachments_session_idx on public.session_attachments (session_id, created_at);
create index if not exists attachments_due_idx on public.session_attachments (status, auto_approve_at);

alter table public.jobs add column if not exists kind text not null default 'member_answer'
  check (kind in ('member_answer','video_search','transcribe','review'));
alter table public.jobs add column if not exists attachment_id uuid references public.session_attachments(id) on delete cascade;
alter table public.jobs alter column round_id drop not null;

drop trigger if exists trg_touch_attachments on public.session_attachments;
create trigger trg_touch_attachments before update on public.session_attachments
for each row execute function public.touch_updated_at();

create or replace function public.attachment_ready_when_reviewed()
returns trigger language plpgsql as $$
begin
  if new.instinct_transcript is not null and new.gemini_review is not null
     and new.status in ('pending','transcribing','reviewing') then
    new.status := 'ready';
    new.final_text := coalesce(new.final_text, new.gemini_review, new.instinct_transcript);
    new.auto_approve_at := coalesce(new.auto_approve_at, now() + interval '30 seconds');
  end if;
  return new;
end $$;
drop trigger if exists trg_attachment_ready on public.session_attachments;
create trigger trg_attachment_ready before update on public.session_attachments
for each row execute function public.attachment_ready_when_reviewed();

create or replace function public.approve_due_attachments()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with due as (
    update public.session_attachments
       set status = 'approved',
           approved_at = now(),
           approved_by = 'auto',
           final_text = coalesce(final_text, gemini_review, instinct_transcript),
           updated_at = now()
     where status = 'ready'
       and timer_paused = false
       and auto_approve_at is not null
       and auto_approve_at <= now()
    returning 1
  ) select count(*) into n from due;
  return n;
end $$;

create or replace function public.approve_attachment(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'غير مصرح'; end if;
  update public.session_attachments
     set status='approved', approved_at=now(), approved_by='user',
         final_text = coalesce(final_text, gemini_review, instinct_transcript), updated_at=now()
   where id = p_id;
end $$;

create or replace function public.cleanup_attachment_files(p_session uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_owner() then raise exception 'غير مصرح'; end if;
  with done as (
    update public.session_attachments
       set storage_path = null,
           status = 'cleaned', cleaned_at = now(), updated_at = now()
     where (p_session is null or session_id = p_session)
       and storage_path is not null
       and status in ('approved','failed','ready')
    returning 1
  ) select count(*) into n from done;
  return n;
end $$;

alter table public.session_attachments enable row level security;
drop policy if exists owner_all on public.session_attachments;
create policy owner_all on public.session_attachments for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
grant select, insert, update, delete on public.session_attachments to authenticated;
revoke all on public.session_attachments from anon;

insert into storage.buckets (id, name, public, file_size_limit)
values ('session-attachments', 'session-attachments', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "attachments read" on storage.objects;
create policy "attachments read" on storage.objects for select to authenticated
  using (bucket_id = 'session-attachments' and public.is_owner());
drop policy if exists "attachments write" on storage.objects;
create policy "attachments write" on storage.objects for insert to authenticated
  with check (bucket_id = 'session-attachments' and public.is_owner());
drop policy if exists "attachments update" on storage.objects;
create policy "attachments update" on storage.objects for update to authenticated
  using (bucket_id = 'session-attachments' and public.is_owner());
drop policy if exists "attachments delete" on storage.objects;
create policy "attachments delete" on storage.objects for delete to authenticated
  using (bucket_id = 'session-attachments' and public.is_owner());

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'ai-council-auto-approve') then
      perform cron.unschedule('ai-council-auto-approve');
    end if;
    perform cron.schedule('ai-council-auto-approve', '30 seconds', 'select public.approve_due_attachments();');
  end if;
exception when others then
  raise notice 'pg_cron غير مجدول: %', sqlerrm;
end $$;

create index if not exists messages_round_idx on public.messages (round_id, member_key);
create index if not exists jobs_attachment_idx on public.jobs (attachment_id);
