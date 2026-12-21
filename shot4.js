const puppeteer = require('puppeteer-core');
const seed = require('./seedfn.js');
(async () => {
  const b = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new', args:['--no-sandbox','--disable-dev-shm-usage','--font-render-hinting=none','--lang=ar'] });
  const p = await b.newPage();
  await p.setViewport({ width:390, height:844, deviceScaleFactor:2, isMobile:true, hasTouch:true });
  await p.evaluateOnNewDocument(seed);
  await p.goto('http://127.0.0.1:8099/session/?id=s1&demo=1', { waitUntil:'networkidle0', timeout:60000 });
  await p.waitForSelector('.vbar', { timeout:20000 });
  await new Promise(r=>setTimeout(r,700));
  const pick = async (label, file) => {
    await p.click('.vbar-more');
    await p.waitForSelector('.vmore', { timeout:8000 });
    await new Promise(r=>setTimeout(r,300));
    await p.evaluate((l) => { const x=[...document.querySelectorAll('.vmore-item')].find(n=>n.textContent.includes(l)); x&&x.click(); }, label);
    await new Promise(r=>setTimeout(r,600));
    await p.screenshot({ path:file });
  };
  await pick('المقال الورقي', '/downloads/preview/p3_paper.png');
  await pick('البطاقات الزجاجية', '/downloads/preview/p3_cards.png');
  await pick('مساحات العمل', '/downloads/preview/p3_workspaces.png');
  await b.close();
})();
