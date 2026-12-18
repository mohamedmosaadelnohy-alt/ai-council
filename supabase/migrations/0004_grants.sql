-- ============================================================
-- 0004 — صلاحيات service_role لعمليات جسر الوكيل
-- نفّذ مرة واحدة في Supabase > SQL Editor > Run.
-- السبب: schema.sql منح الصلاحيات لـauthenticated فقط، ودالة
-- agent-bridge تعمل بمفتاح service_role فكانت ترفض القراءة.
-- الحد الأدنى المطلوب فقط حسب عقد AGENT_BRIDGE.md.
-- ============================================================

grant select, update on public.jobs to service_role;
grant select, insert on public.messages to service_role;
grant select, insert on public.human_checks to service_role;
grant select on public.sessions, public.rounds, public.session_members, public.members, public.reports to service_role;
grant select, update on public.session_attachments to service_role;
grant select, insert on public.audit_log to service_role;
