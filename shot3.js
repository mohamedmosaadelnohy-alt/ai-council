const puppeteer = require('puppeteer-core');

const seed = () => {
  const now = new Date().toISOString();
  const session = {
    id: 's1', folder_id: 'd1', title: 'خطة إطلاق القناة: فيديو طويل أم مقاطع قصيرة؟',
    task_text: 'هل ننشر فيديو طويل أسبوعيًا أم ٣ مقاطع قصيرة؟ مع أرقام من قنوات مشابهة.',
    rounds: 2, member_keys: ['instinct', 'gemini', 'chatgpt', 'claude', 'deepseek'],
    status: 'running', created_at: now, updated_at: now
  };
  const s2 = { ...session, id: 's2', title: 'عنوان أفضل لحلقة عن الذكاء الاصطناعي', task_text: 'اقترح عنوانًا يجذب المشاهد العربي دون مبالغة.', status: 'done', rounds: 1 };
  const s3 = { ...session, id: 's3', title: 'مقارنة خطة دراسة ٣ أشهر', task_text: 'أي خطة أنسب لتعلم تحليل البيانات في ٣ أشهر؟', status: 'draft', rounds: 3, member_keys: ['instinct', 'chatgpt', 'deepseek'] };
  localStorage.setItem('ai-council-demo-v1', JSON.stringify({
    folders: [{ id: 'd1', name: 'قنوات يوتيوب', created_at: now }, { id: 'd2', name: 'دراسة', created_at: now }],
    sessions: [session, s2, s3], presets: []
  }));
  const r0 = { id: 'r0', session_id: 's1', idx: 0, kind: 'round0', started_at: now, closed_at: null };
  const r1 = { id: 'r1', session_id: 's1', idx: 1, kind: 'debate', started_at: now, closed_at: null };
  const answers = {
    instinct: 'نبدأ بفيديو واحد أسبوعيًا مع مقطعين قصيرين مقتطعين منه، لأن الانتظام أهم من الكمية. الميزانية الحالية تكفي أربعة فيديوهات شهريًا بجودة مقبولة. لازم نقيس النتائج بعد ستة أسابيع قبل أي توسع.',
    gemini: 'الانتظام أهم من الكمية، وبيانات قنوات مشابهة تؤكد أن المقاطع القصيرة تجيب خمسة وستين بالمئة من المشاهدات. الميزانية الحالية تكفي أربعة فيديوهات شهريًا بجودة مقبولة. تحذير: ضعف جودة الصوت هو أكبر سبب لانخفاض نسبة الاحتفاظ.',
    chatgpt: 'أتفق أن الانتظام أهم من الكمية. مقترحي فيديو أسبوعي مع ثلاثة مقاطع قصيرة مقتطعة منه فلا عمل إضافي. لكن أربعة فيديوهات شهريًا رقم متفائل، والإنتاج الحقيقي ثلاثة فيديوهات فقط.',
    claude: 'المقاطع المقتطعة هي الحل الأذكى، والعنوان هو ما يحدد النجاح. أختلف في نقطة القياس: ستة أسابيع مدة قصيرة للحكم، والأفضل ثلاثة أشهر. خطر: الاعتماد على الترند يقتل هوية القناة.',
    deepseek: 'الأرقام تقول إن ثلاثة فيديوهات شهريًا أنسب للميزانية الحالية. أتفق أن قياس النتائج بعد ستة أسابيع ضروري، لكن بمؤشرات واضحة: نسبة النقر ونسبة الاحتفاظ.'
  };
  const messages = Object.entries(answers).map(([k, text], i) => ({
    id: 'm' + i, session_id: 's1', round_id: 'r1', member_key: k, role: 'answer', content: text,
    sources: [], confidence: 'estimated', source_mode: 'browser', captured_at: new Date(Date.now() + i * 60000).toISOString()
  }));
  localStorage.setItem('ai-council-demo-session-s1', JSON.stringify({ rounds: [r0, r1], messages, attachments: [], report: null }));
};

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--lang=ar']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(seed);

  // الرئيسية
  await page.goto('http://127.0.0.1:8099/?demo=1', { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForSelector('.home-hero', { timeout: 20000 });
  await new Promise(r => setTimeout(r, 700));
  await page.screenshot({ path: '/downloads/preview/p2_home.png' });

  // درج الجلسات
  await page.click('.acct-btn');
  await page.waitForSelector('.sdrawer', { timeout: 8000 });
  await new Promise(r => setTimeout(r, 450));
  await page.screenshot({ path: '/downloads/preview/p2_drawer.png' });
  const dr = await page.evaluate(() => ({
    rows: document.querySelectorAll('.srow').length,
    hasNew: !!document.querySelector('.sp .btn.wide'),
    hasSearch: !!document.querySelector('.sp .searchbar input')
  }));
  console.log('DRAWER', JSON.stringify(dr));

  // الجلسة
  await page.goto('http://127.0.0.1:8099/session/?id=s1&demo=1', { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForSelector('.vbar', { timeout: 20000 });
  await new Promise(r => setTimeout(r, 800));
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.vbar-tab')].map(t => t.textContent));
  console.log('TABS', JSON.stringify(tabs));
  await page.screenshot({ path: '/downloads/preview/p2_report.png' });

  const clipBar = async (name) => {
    const el = await page.$('.vbar');
    const b = await el.boundingBox();
    await page.screenshot({ path: name, clip: { x: 0, y: Math.max(0, b.y - 8), width: 390, height: Math.min(844, b.height + 16) } });
  };
  await clipBar('/downloads/preview/p2_bar_open.png');

  // شات
  await page.evaluate(() => { const b = [...document.querySelectorAll('.vbar-tab')].find(x => x.textContent.includes('الشات')); b && b.click(); });
  await new Promise(r => setTimeout(r, 500));
  await page.screenshot({ path: '/downloads/preview/p2_chat.png' });

  // الخريطة
  await page.evaluate(() => { const b = [...document.querySelectorAll('.vbar-tab')].find(x => x.textContent.includes('الخريطة')); b && b.click(); });
  await new Promise(r => setTimeout(r, 400));
  await page.evaluate(() => { const n = [...document.querySelectorAll('.mm-node')].slice(0, 3); n.forEach(x => x.querySelector('.mm-head').click()); });
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: '/downloads/preview/p2_map.png' });

  // المدمجة
  await page.evaluate(() => { const b = [...document.querySelectorAll('.vbar-tab')].find(x => x.textContent.includes('المدمجة')); b && b.click(); });
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: '/downloads/preview/p2_merged.png' });

  // مطوي + المزيد
  await page.click('.vbar-toggle');
  await new Promise(r => setTimeout(r, 300));
  await clipBar('/downloads/preview/p2_bar_collapsed.png');
  await page.click('.vbar-pill');
  await page.waitForSelector('.vmore', { timeout: 8000 });
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: '/downloads/preview/p2_more.png' });

  await browser.close();
})();
