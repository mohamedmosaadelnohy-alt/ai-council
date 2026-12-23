-- 0010: ميديا رسائل الشات (ملاحظة صوتية / صورة / فيديو / ملف) + bucket خاص ليها.
-- إضافي بالكامل: عمود جديد على chat_messages + bucket جديد. مفيش أي DROP أو RENAME
-- على أي جدول أو bucket موجود، والرسائل القديمة تفضل زي ما هي (media = []).
alter table public.chat_messages
  add column if not exists media jsonb not null default '[]'::jsonb;

-- bucket خاص (مش عام): القراءة والكتابة للمالك بس، والعرض بـsigned URL من التطبيق.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-media', 'chat-media', false, 52428800, null)
on conflict (id) do update set public = false, file_size_limit = 52428800;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'chat media write') then
    create policy "chat media write" on storage.objects
      for insert to authenticated
      with check (bucket_id = 'chat-media' and public.is_owner());
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'chat media read') then
    create policy "chat media read" on storage.objects
      for select to authenticated
      using (bucket_id = 'chat-media' and public.is_owner());
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'chat media delete') then
    create policy "chat media delete" on storage.objects
      for delete to authenticated
      using (bucket_id = 'chat-media' and public.is_owner());
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'chat media update') then
    create policy "chat media update" on storage.objects
      for update to authenticated
      using (bucket_id = 'chat-media' and public.is_owner())
      with check (bucket_id = 'chat-media' and public.is_owner());
  end if;
end $$;
