-- إلغاء قاعدة «Instinct أولًا» في الجولة صفر.
-- السبب: كانت ترفض رد أي عضو يصل قبل رد Instinct، فيضيع رد صحيح ويبقى الصف في الطابور.
-- بعد الإلغاء: أي عضو يمكنه تسجيل رده في أي ترتيب.
drop trigger if exists trg_instinct_first on public.messages;
drop function if exists public.instinct_first_round0();
