# عقد جسر الوكيل — AGENT_BRIDGE.md

هذا الملف هو المرجع الوحيد لربط أي وكيل (Instinct أو غيره) بالمجلس. من يقرأه يستطيع كتابة وكيل بديل كامل دون لمس كود التطبيق.

## الفكرة في سطر

التطبيق لا يعرف من ينفّذ المهمة. هو يكتب صفًا في `jobs`، وأي وكيل يقرأه، ينفّذه في متصفحه، ثم يكتب النتيجة في `messages`. كل شيء عبر Edge Function واحدة بصلاحيات محدودة.

## التدفق

1. المستخدم يبدأ جلسة ← التطبيق ينشئ `rounds` و`jobs` بحالة `queued`.
2. الوكيل يسحب المهمة (`claim`) فتتحول إلى `running` مع `lease_token`.
3. الوكيل يفتح محادثة العضو في متصفحه، يلصق `prompt`، ينتظر انتهاء الرد، وينسخ النص.
4. الوكيل يرسل النتيجة فيصبح الصف `done` وتُكتب رسالة في `messages`.
5. لو ظهر تحقق بشري أو انتهت جلسة العضو: `needs_human` + صف في `human_checks`، وينتظر تدخل المالك.
6. لو فشل أو انتهت المهلة: `failed`، ويتحول العضو في الواجهة إلى **يدوي احتياطي** (لصق الرد أو تخطي العضو). لا يوجد «صامت» تلقائي.

## جدول `jobs`

| العمود | النوع | الوصف |
|---|---|---|
| `id` | uuid | معرّف المهمة |
| `session_id` | uuid | الجلسة |
| `round_id` | uuid | الجولة |
| `member_key` | text | العضو (`instinct` / `gemini` / `chatgpt` / `claude` / `deepseek`) |
| `prompt` | text | النص الذي يُلصق حرفيًا في محادثة العضو |
| `status` | text | `queued` / `running` / `done` / `failed` / `needs_human` / `cancelled` |
| `attempts` | int | عدد المحاولات |
| `lease_token` | text | رمز الحجز، يمنع وكيلين من نفس المهمة |
| `heartbeat_at` | timestamptz | آخر نبضة، لاستعادة المهام المعلّقة |
| `error` | text | سبب الفشل |
| `created_at` / `started_at` / `finished_at` | timestamptz | الأوقات |
| `incognito` | boolean | مهمة من جلسة «تخفّي محلي»: لا أرشفة، ونص البرومبت يُمسح بعد الإتمام |
| `neutral_context` | boolean | جلسة محايدة: لا تُحقن أي بادئات شخصية قبل البرومبت |

قواعد الانتقال: `queued → running → done | failed | needs_human`. من `needs_human` إما `queued` بعد تدخل المالك، أو `failed` بعد انتهاء مهلة التدخل (٣ دقائق).

## الخصوصية: `incognito` و`neutral_context`

الواجهة ترسل علمين على صف المهمة (الهجرة `0004_privacy.sql`):

- **`incognito = true`** (من وضع «تخفّي محلي»):
  - الجسر **لا يكتب** `audit_log` لهذه المهمة.
  - بعد الإتمام يُمسح نص البرومبت من الصف (`prompt = ''`)، فلا يبقى نص المهمة على السيرفر.
  - على الوكيل أن يستخدم **Temporary Chat** إن كان الموقع يدعمه، أو يمسح المحادثة من عنده بعد نسخ الرد. الجسر لا يستطيع فعل ذلك نيابة عنه.
  - الجلسة نفسها تبقى محفوظة على جهاز المالك فقط (خزنة محلية مشفّرة)، ويمكنه بعدها مسح صفوفها من السيرفر من داخل التطبيق («مسح نسخة السيرفر»).

- **`neutral_context = true`** (من وضع «جلسة محايدة»):
  - الجسر لا يضيف أي بادئة شخصية: `AGENT_PROMPT_PREFIXES` (بطاقة المالك ومشاريعه السابقة، مفصولة بـ `|||` في أسرار الدالة) تُلغى كليًا، ويصل البرومبت كما هو.
  - لو كان الوكيل نفسه يضيف سياقًا شخصيًا، عليه أن يتوقف عنه عندما يستلم `neutral_context: true`.

`claim` يعيد العلمين مع كل مهمة، و`complete` يعيد `{ ok, message_id, incognito }`.

## واجهة الوكيل (Edge Function)

- المسار: `POST https://<PROJECT>.supabase.co/functions/v1/agent-bridge`
- الترويسة: `Authorization: Bearer <agent_token>` و`Content-Type: application/json`
- التوكن يُقارن داخل الدالة بقيمة في أسرار الدالة (`AGENT_TOKEN`). لا يصل التطبيق ولا المتصفح.

العمليات الثلاث المسموحة فقط:

### 1) سحب مهمة
```json
{ "op": "claim", "limit": 1 }
```
الرد:
```json
{ "jobs": [ { "id": "uuid", "member_key": "gemini", "prompt": "…", "lease_token": "uuid", "session_id": "uuid", "round_id": "uuid" } ] }
```

### 2) إتمام مهمة
```json
{
  "op": "complete",
  "job_id": "uuid",
  "lease_token": "uuid",
  "content": "نص رد العضو حرفيًا",
  "sources": ["https://example.com/report"],
  "confidence": "confirmed",
  "source_mode": "browser"
}
```
الرد: `{ "ok": true, "message_id": "uuid" }`

### 3) طلب تدخل بشري
```json
{ "op": "need_human", "job_id": "uuid", "lease_token": "uuid", "reason": "captcha" }
```
`reason`: `captcha` أو `session_expired` أو `other`. الرد يحمل `check_id` ورابطًا لمرة واحدة صالحًا ٣ دقائق، محميًا بجلسة Supabase للمالك.

## شكل الرسالة في `messages`

| العمود | القيمة |
|---|---|
| `session_id`, `round_id` | من المهمة |
| `member_key` | من المهمة |
| `role` | `answer` |
| `content` | نص العضو حرفيًا، بلا تعديل |
| `sources` | مصفوفة JSON من الروابط أو المراجع |
| `confidence` | `confirmed` / `estimated` / `needs_check` |
| `source_mode` | `browser` أو `manual` |
| `captured_at` | وقت الالتقاط |

قاعدة مفروضة في قاعدة البيانات: لا تُقبل رسالة أي عضو في الجولة ٠ قبل رسالة Instinct في الجولة ٠ (trigger `instinct_first_round0`).

## التوكن: الإنشاء والإلغاء

- يُنشأ عشوائيًا (٣٢ بايت على الأقل) ويُحفظ في أسرار Edge Function باسم `AGENT_TOKEN`.
- يُلغى بتغيير القيمة في الأسرار، فيتوقف كل وكلاء العالم فورًا.
- لا يملك أي صلاحية على الجداول مباشرة: الدالة وحدها تقرأ `jobs` وتكتب `messages` و`human_checks`، ولا تلمس `sessions` أو `reports` أو `profiles`.
- الدالة تحمل مفتاح `service_role` في بيئتها (سر Supabase)، ولا يظهر أبدًا في المتصفح.

## قواعد التشغيل التي يلتزم بها أي وكيل

- مهمة واحدة في المرة، وبالتسلسل لكل موقع.
- فاصل زمني بطيء بين المهام (٦٠ ثانية كحد أدنى مقترح)، وسقف يومي منخفض.
- مهلة المهمة ٣٠٠ ثانية، ثم `failed`.
- لا حل لأي CAPTCHA آليًا. التحقق البشري يوقف المهمة ويطلب المالك.
- عند فشل الوكيل: العضو «يدوي احتياطي»، والمستخدم يختار لصق الرد أو تخطي العضو.

## كيف تكتب وكيلًا بديلًا في ٢٠ سطرًا

```js
const BASE = 'https://<PROJECT>.supabase.co/functions/v1/agent-bridge';
const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.AGENT_TOKEN}` };
while (true) {
  const { jobs } = await (await fetch(BASE, { method: 'POST', headers: H, body: JSON.stringify({ op: 'claim' }) })).json();
  for (const job of jobs) {
    try {
      const answer = await myBrowserStep(job.member_key, job.prompt); // متصفحك أنت
      await fetch(BASE, { method: 'POST', headers: H, body: JSON.stringify({
        op: 'complete', job_id: job.id, lease_token: job.lease_token,
        content: answer.text, sources: answer.sources, confidence: 'estimated', source_mode: 'browser'
      })});
    } catch (e) {
      await fetch(BASE, { method: 'POST', headers: H, body: JSON.stringify({
        op: 'need_human', job_id: job.id, lease_token: job.lease_token, reason: 'session_expired'
      })});
    }
  }
  await new Promise(r => setTimeout(r, 60000));
}
```

## ممنوعات

- لا `service_role` في المتصفح أو الريبو أو أي حزمة.
- لا كتابة في جداول غير `messages` و`human_checks` عبر الدالة.
- لا لمس أي جلسة إنتاج (تيك توك أو يوتيوب). متصفح الوكيل لهذا المشروع معزول تمامًا.
- لا تجاوز تحقق بشري، ولا تخمين رد باسم أي عضو.
