-- 0009: رسائل المستخدم في شات المجلس.
-- إضافي بالكامل: جدول جديد فقط. مفيش DROP، مفيش RENAME، مفيش تعديل على جداول موجودة،
-- والجلسات القديمة تفضل تفتح بنفس سلوكها (الشات بيقرأ الجدول الجديد، ولو فاضي بيرجع للنسخة المحلية).
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  round_id uuid references public.rounds(id) on delete set null,
  body text not null,
  quote_id text,
  quote_member text,
  quote_text text,
  targets text[] not null default '{}',
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_session_idx on public.chat_messages (session_id, created_at);

alter table public.chat_messages enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'chat_messages' and policyname = 'owner_all') then
    create policy owner_all on public.chat_messages for all to authenticated using (public.is_owner()) with check (public.is_owner());
  end if;
end $$;

grant select, insert, update, delete on public.chat_messages to authenticated;
grant select on public.chat_messages to service_role;
