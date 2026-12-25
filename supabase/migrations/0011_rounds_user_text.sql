-- v65-21: نص رسالة محمد اللي فتحت الجولة — إضافي بالكامل، مفيش أي DROP أو RENAME.
-- السبب: رسايل كانت بتتكتب في rounds (والجولة بتتعمل) بينما صف chat_messages بيفشل،
-- فالشات كان بيبقى ناقص رسالة محمد. العمود ده بيخلي نصه محفوظ مع الجولة نفسها،
-- فالعرض يقدر يرجّعه في الخط الزمني حتى لو صف الشات ما اتكتبش.
alter table public.rounds add column if not exists user_text text;
comment on column public.rounds.user_text is 'نص رسالة المستخدم اللي بدأت الجولة (guidance) — v65-21';
