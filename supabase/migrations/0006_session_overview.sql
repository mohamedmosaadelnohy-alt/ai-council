-- 0006_session_overview.sql — نظرة واحدة لكل جلسة تحسب حالتها من بيانات حقيقية:
-- status + عدد الأعضاء النشطين + عدد الردود في الجولة الحالية + وجود قرار حسم + وجود مهمة محتاجة تدخّل.
-- security_invoker = true: الـRLS بتاعة الجداول الأصلية تفضل شغالة على المستدعي.

create or replace view public.session_overview
with (security_invoker = true) as
select
  s.id,
  s.status,
  s.created_at,
  s.updated_at,
  coalesce(sm.members, 0)::int as members,
  r.id as round_id,
  r.idx as round_idx,
  coalesce(ans.answered, 0)::int as answered,
  exists (
    select 1 from public.rounds rf
    where rf.session_id = s.id and rf.kind = 'final'
  ) as decided,
  exists (
    select 1 from public.jobs j
    where j.session_id = s.id and j.status = 'needs_human'
  ) as needs_human
from public.sessions s
left join lateral (
  select count(*) as members
  from public.session_members m
  where m.session_id = s.id and m.active
) sm on true
left join lateral (
  select rr.id, rr.idx
  from public.rounds rr
  where rr.session_id = s.id and rr.kind <> 'final'
  order by rr.idx desc
  limit 1
) r on true
left join lateral (
  select count(distinct m2.member_key) as answered
  from public.messages m2
  where m2.round_id = r.id and m2.role = 'answer'
) ans on true;

grant select on public.session_overview to authenticated;
grant select on public.session_overview to service_role;
