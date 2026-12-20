-- 0008_polish.sql — دفعة التلميع قبل الـAPK
-- ١) push_log.member_key: آخر عضو ظهر في الإشعار (لمنع تكرار نفس الروبوت مرتين ورا بعض).
-- ٢) sessions.auto_approve: الاعتماد التلقائي للمرفقات مقفول افتراضيًا (يدوي)، ولو اتفعّل فأقل مدة ٣٠ ثانية.
-- ٣) إيقاف العدّادات الشغالة على مرفقات لسه ما اتعتمدتش، عشان الافتراضي الجديد يبقى يدوي فعلًا.

alter table public.push_log add column if not exists member_key text;
alter table public.sessions add column if not exists auto_approve boolean not null default false;

comment on column public.push_log.member_key is 'العضو اللي أيقونته ظهرت في الإشعار — لتدوير الأيقونات';
comment on column public.sessions.auto_approve is 'true = اعتماد تلقائي للمرفقات بعد ٣٠ ثانية؛ false = اعتماد يدوي بعد مراجعة محمد';

-- الدالة: مفيش اعتماد تلقائي غير لما الجلسة تسمح، والحد الأدنى ٣٠ ثانية (أكبر من ١٥)
create or replace function public.attachment_ready_when_reviewed()
returns trigger
language plpgsql
as $function$
declare
  auto_ok boolean;
begin
  if new.instinct_transcript is not null and new.gemini_review is not null
     and new.status in ('pending','transcribing','reviewing') then
    new.status := 'ready';
    new.final_text := coalesce(new.final_text, new.gemini_review, new.instinct_transcript);
    select coalesce(auto_approve, false) into auto_ok from public.sessions where id = new.session_id;
    if auto_ok then
      new.auto_approve_at := coalesce(new.auto_approve_at, now() + interval '30 seconds');
    end if;
  end if;
  return new;
end $function$;

-- إيقاف أي عدّاد اعتماد تلقائي شغال على مرفق لسه ما اتعتمدش
update public.session_attachments
   set auto_approve_at = null
 where status = 'ready'
   and approved_at is null
   and auto_approve_at is not null;
