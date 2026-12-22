# النشر: GitHub ثم Cloudflare Pages

## ١) ارفع المشروع إلى مستودعك الخاص

المستودع: `mohamedmosaadelnohy-alt/ai-council` (Private).

> الرابط الحي: `https://ai-council-6q9.pages.dev`. أي إشارة قديمة لـ`ai-council.pages.dev` بترجع 404 — استخدم رابط 6q9 دايمًا (Site URL وRedirect URLs في Supabase لازم يكونوا عليه).

من مجلد المشروع:

```bash
git init
git add .
git commit -m "AI Council — Gate 2"
git branch -M main
git remote add origin https://github.com/mohamedmosaadelnohy-alt/ai-council.git
git push -u origin main
```

ملاحظات:
- لا ترفع `.env.local` (مستثنى في `.gitignore`). المفاتيح تُضبط في Cloudflare لا في الريبو.
- `node_modules` و`out` و`.next` مستثناة أيضًا.

## ٢) اربط Cloudflare Pages بالمستودع

1. Workers & Pages ← Create ← Pages ← **Import an existing Git repository** ← GitHub.
2. فوّض تطبيق **Cloudflare Pages**: اختر **Only select repositories** وحدد `ai-council` فقط.
3. Select repository ← `ai-council` ← **Begin setup**.
4. الإعدادات:
   - **Project name**: `ai-council` — الدومين الفعلي للمشروع المنشور هو `ai-council-6q9.pages.dev` (لو اتغيّر، صحّحه هنا وفي Supabase)
   - **Production branch**: `main`
   - **Framework preset**: `Next.js (Static HTML Export)`
   - **Build command**: `npx next build`
   - **Build output directory**: `out`
5. **Environment variables** (Production و Preview): أضف
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://buuchxgkapedwarpkmyw.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = المفتاح العام `sb_publishable_…`
6. **Save and Deploy**. بعد دقيقة ستحصل على `https://ai-council-6q9.pages.dev`.

## ٣) قبل أول دخول

1. نفّذ `supabase/schema.sql` مرة واحدة في Supabase ← SQL Editor ← Run.
2. تأكد أن مستخدمك موجود: Authentication ← Users.
3. أغلق التسجيل: Authentication ← Sign In / Providers ← **Allow new users to sign up** = off.
4. Authentication ← URL Configuration: **Site URL** = `https://ai-council-6q9.pages.dev`، وفي **Redirect URLs** أضف `https://ai-council-6q9.pages.dev/**`.
5. افتح الموقع، اكتب بريدك، واضغط «أرسل رابط الدخول»، ثم افتح الرابط من بريدك.

## ما يجب أن تعرفه عن الحماية

- **لا Cloudflare Access** (طلب بطاقة). لذلك صفحة الدخول نفسها متاحة لأي شخص يملك الرابط، ولا شيء غيرها: كل البيانات خلف تسجيل الدخول، وRLS تمنع أي قراءة لغير المالك، والتسجيل مقفول.
- من يملك الرابط يرى بطاقة الدخول فقط. لا يرى جلسة ولا مجلدًا ولا اسمًا.
- لو أردت طبقة ثانية لاحقًا: Cloudflare Access (ببطاقة) أو نطاق خاص. لا يلزم الآن.

## التحديثات بعد ذلك

كل `git push` على `main` يبني وينشر تلقائيًا. لا خطوة يدوية.

## وضع المعاينة المحلي

للمراجعة فقط، بدون تسجيل دخول وبدون Supabase:

```
npm run dev   ثم افتح  http://localhost:3000/?demo=1
```

أو على النسخة المبنية: `http://localhost:8000/?demo=1` بعد `npx next build` ثم خدمة مجلد `out`.

هذا الوضع يقرأ بيانات تجريبية من `localStorage`، ولا يلمس قاعدة بياناتك، ولا يظهر في التنقل العادي.
