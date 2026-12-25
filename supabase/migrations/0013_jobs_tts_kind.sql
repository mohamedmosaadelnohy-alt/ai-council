-- v65-24: عقد جوبات الصوت مع الرنر
-- kind='tts' + حالات generating/error (الرنر بيرجع queued → generating → done/error)
alter table public.jobs drop constraint if exists jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check
  check (kind = any (array['member_answer','video_search','transcribe','review','tts']));

alter table public.jobs drop constraint if exists jobs_status_check;
alter table public.jobs add constraint jobs_status_check
  check (status = any (array['queued','running','generating','done','failed','error','needs_human','cancelled']));
