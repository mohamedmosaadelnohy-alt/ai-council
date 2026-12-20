-- 0007_summary_title.sql — ملخص حقيقي للجولة + عنوان يدوي للجلسة
-- ١) rounds.summary: ملخص الجولة اللي بيكتبه المشغّل بعد كل جولة (≤ ~١٢٠ حرف)، وبيظهر في الإشعار.
-- ٢) sessions.title_manual: العنوان اتكتب/اتعدّل بإيد محمد → ممنوع أي تغيير تلقائي بعد كده.
-- ملاحظة: مفيش أي تعديل على صفوف موجودة — الأعمدة جديدة بقيم افتراضية بس.

alter table public.rounds add column if not exists summary text;
alter table public.sessions add column if not exists title_manual boolean not null default false;

comment on column public.rounds.summary is 'ملخص الجولة (سطر أو سطرين، ≤١٢٠ حرف) يكتبه المشغّل بعد كل جولة — يظهر في نص الإشعار';
comment on column public.sessions.title_manual is 'true = العنوان اتكتب يدويًا؛ الواجهة والفنكشن ما يغيّروهوش تلقائيًا';

-- الصلاحيات: القراءة موجودة على مستوى الجدول، وبنضمن الأعمدة الجديدة صريحة
grant select (summary) on public.rounds to authenticated;
grant select (summary) on public.rounds to service_role;
grant select (title_manual) on public.sessions to authenticated;
grant select (title_manual) on public.sessions to service_role;
grant update (title, title_manual) on public.sessions to authenticated;
