// probe: verify login + upload + file detail flow on the dev server
const PLAYWRIGHT =
  process.env.BRAG_PLAYWRIGHT ||
  'C:/Users/Chetan/Documents/Developer/Projects/Booking-System/frontend/node_modules/playwright';
const { chromium } = require(PLAYWRIGHT);

const URL = 'http://127.0.0.1:4309/login';
const OUT = process.argv[2] || 'C:/Users/Chetan/Documents/Developer/Projects/Upload/brag-output/work';

(async () => {
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--disable-lcd-text'] });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => console.log('  [console]', m.type(), m.text().slice(0, 160)));
  page.on('pageerror', (e) => console.log('  [pageerror]', String(e).slice(0, 200)));
  page.on('requestfailed', (r) => console.log('  [reqfail]', r.url().slice(0, 120), r.failure() && r.failure().errorText));

  console.log('== goto login ==');
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('.credentialPill, [class*=credentialPill]', { timeout: 30000 }).catch((e) => console.log('pill wait fail', e.message.slice(0, 80)));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + '/p1-login.png' });
  console.log('login html has credentialPill?', await page.evaluate(() => document.body.innerHTML.includes('credentialPill')));
  console.log('inputs:', await page.evaluate(() => [...document.querySelectorAll('input')].map((i) => i.type + '|' + i.name + '|' + i.getAttribute('aria-label'))));

  console.log('== autofill + submit ==');
  const pills = await page.$$('button');
  for (const b of pills) {
    const t = (await b.textContent()) || '';
    if (t.trim() === 'user@example.com') { await b.click(); console.log('clicked autofill'); break; }
  }
  await page.waitForTimeout(300);
  await page.screenshot({ path: OUT + '/p2-filled.png' });
  for (const b of await page.$$('button[type=submit]')) {
    const t = (await b.textContent()) || '';
    console.log('submit btn:', t.trim());
    await b.click();
    break;
  }
  await page.waitForTimeout(2500);
  console.log('url now:', page.url());
  await page.screenshot({ path: OUT + '/p3-home.png' });

  console.log('== find file inputs ==');
  console.log(await page.evaluate(() => [...document.querySelectorAll('input[type=file]')].map((i) => i.getAttribute('aria-label') + ' @' + (i.parentElement.className || '').slice(0, 40))));

  console.log('== set files (8MB png-flavoured bytes) ==');
  await page.evaluate(() => {
    const mk = (n) => { const b = new Uint8Array(n); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return b; };
    window.__file = new File([mk(8 * 1024 * 1024)], 'launch-keynote.png', { type: 'image/png' });
  });
  const setOk = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll('input[type=file]')];
    const dz = inputs.find((i) => i.getAttribute('aria-label') === 'Choose files to upload') || inputs[0];
    if (!dz) return 'no input';
    const dt = new DataTransfer();
    dt.items.add(window.__file);
    dz.files = dt.files;
    dz.dispatchEvent(new Event('change', { bubbles: true }));
    return 'dispatched on ' + (dz.getAttribute('aria-label') || 'first');
  });
  console.log('drop result:', setOk);

  // watch the tray
  for (let i = 0; i < 24; i++) {
    const st = await page.evaluate(() => {
      const items = [...document.querySelectorAll('[data-testid=upload-item]')];
      const tray = document.querySelector('aside[aria-label="Uploads"]');
      const bars = [...document.querySelectorAll('[role=progressbar]')].map((p) => p.getAttribute('aria-valuenow'));
      return {
        items: items.map((li) => ({
          name: li.querySelector('.name') && li.querySelector('.name').textContent,
          status: li.getAttribute('data-status'),
          meta: li.querySelector('.meta') && li.querySelector('.meta').innerText.replace(/\n/g, ' '),
        })),
        tray: tray ? tray.innerText.replace(/\n/g, ' | ').slice(0, 220) : null,
        bars,
      };
    });
    console.log('t+' + (i * 250) + 'ms', JSON.stringify(st).slice(0, 400));
    await page.waitForTimeout(250);
  }
  await page.screenshot({ path: OUT + '/p4-tray.png' });

  console.log('== open file detail ==');
  const clicked = await page.evaluate(() => {
    const links = [...document.querySelectorAll('a')].filter((a) => /\/files\//.test(a.getAttribute('href') || ''));
    if (!links.length) return 'none';
    links[0].click();
    return links[0].getAttribute('href');
  });
  console.log('detail link:', clicked);
  await page.waitForTimeout(3000);
  console.log('url now:', page.url());
  await page.screenshot({ path: OUT + '/p5-detail.png' });
  console.log('pipeline nodes:', await page.evaluate(() => [...document.querySelectorAll('[data-status]')].map((n) => n.getAttribute('data-status') + ':' + (n.querySelector('.title') ? n.querySelector('.title').textContent : '')).slice(0, 12)));
  console.log('graph summary:', await page.evaluate(() => { const s = document.querySelector('section[aria-label="Processing pipeline"] .summary'); return s ? s.innerText : null; }));

  await browser.close();
})().catch((e) => { console.error('PROBE FAIL:', e && e.stack || e); process.exit(1); });