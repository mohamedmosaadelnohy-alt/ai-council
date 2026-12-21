const puppeteer = require('puppeteer-core');

const seed = () => {
  const now = new Date().toISOString();
  const session = {
    id: 's1', folder_id: 'd1', title: 'خطة إطلاق القناة: فيديو طويل أم مقاطع قصيرة؟',
    task_text: 'هل ننشر فيديو طويل أسبوعيًا أم ٣ مقاطع قصيرة؟ مع أرقام من قنوات مشابهة.',
    rounds: 2, member_keys: ['instinct', 'gemini', 'chatgpt', 'claude', 'deepseek'],
    status: 'running', created_at: now, updated_at: now
  };
  localStorage.setItem('ai-council-demo-v1', JSON.stringify({ folders: [{ id: 'd1', name: 'قنوات يوتيوب', created_at: now }], sessions: [session], presets: [] }));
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
  await page.goto('http://127.0.0.1:8099/session/?id=s1&demo=1', { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForSelector('.vbar', { timeout: 20000 });
  await new Promise(r => setTimeout(r, 900));

  const info = await page.evaluate(() => ({
    view: document.querySelector('.vbar-tab.on')?.textContent,
    tabs: [...document.querySelectorAll('.vbar-tab')].map(t => t.textContent),
    rep: !!document.querySelector('.rep'),
    agreements: document.querySelectorAll('.rep-block .rep-list li').length,
    clashes: document.querySelectorAll('.rep-clash').length,
    warns: document.querySelectorAll('.rep-warn').length,
    step: (document.querySelector('.rep-step')?.textContent || '').slice(0, 80)
  }));
  console.log('REPORT', JSON.stringify(info));

  await page.screenshot({ path: '/downloads/preview/p1_report.png' });
  // الشريط (مفتوح)
  const bar = await page.$('.vbar');
  const box = await bar.boundingBox();
  await page.screenshot({ path: '/downloads/preview/p1_bar_open.png', clip: { x: 0, y: Math.max(0, box.y - 8), width: 390, height: Math.min(844, box.height + 16) } });

  // الشريط مطوي
  await page.click('.vbar-toggle');
  await new Promise(r => setTimeout(r, 350));
  const pill = await page.$('.vbar');
  const pb = await pill.boundingBox();
  await page.screenshot({ path: '/downloads/preview/p1_bar_collapsed.png', clip: { x: 0, y: Math.max(0, pb.y - 8), width: 390, height: Math.min(844, pb.height + 16) } });

  // المزيد مفتوح
  await page.click('.vbar-pill');
  await page.waitForSelector('.vmore', { timeout: 8000 });
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: '/downloads/preview/p1_more.png' });

  // المدمجة
  await page.evaluate(() => { const b = [...document.querySelectorAll('.vmore-item')].find(x => x.textContent.includes('الطاولة المدمجة')); b && b.click(); });
  await new Promise(r => setTimeout(r, 500));
  const mg = await page.evaluate(() => ({ seats: document.querySelectorAll('.mg-seat').length, panel: !!document.querySelector('.mg-panel') }));
  console.log('MERGED', JSON.stringify(mg));
  await page.screenshot({ path: '/downloads/preview/p1_merged.png' });

  await browser.close();
})();
