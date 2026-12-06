// probe 3: what do the real xhr upload progress events look like under MSW?
const PLAYWRIGHT =
  process.env.BRAG_PLAYWRIGHT ||
  'C:/Users/Chetan/Documents/Developer/Projects/Booking-System/frontend/node_modules/playwright';
const { chromium } = require(PLAYWRIGHT);

const SIZES = [24, 64, 128];

(async () => {
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--disable-lcd-text'] });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();

  // instrument BEFORE any app code runs: addInitScript equivalent via evaluateOnNewDocument
  await page.addInitScript(() => {
    window.__ev = [];
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m, u, ...rest) {
      this.__url = u;
      return origOpen.call(this, m, u, ...rest);
    };
    XMLHttpRequest.prototype.send = function (body) {
      const xhr = this;
      const t0 = performance.now();
      window.__ev.push({ t: Math.round(t0), url: String(this.__url).slice(-24), size: body && body.size ? body.size : (body instanceof FormData ? -1 : -2) });
      if (xhr.upload) {
        xhr.addEventListener('progress', (e) => {
          if (e.lengthComputable) window.__ev.push({ t: Math.round(performance.now() - t0), loaded: e.loaded, total: e.total });
        });
      }
      return origSend.call(this, body);
    };
  });

  await page.goto('http://127.0.0.1:4309/login', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('input[name=email]', { timeout: 30000 });
  await page.waitForTimeout(500);
  for (const b of await page.$$('button')) {
    const t = (await b.textContent()) || '';
    if (t.trim() === 'user@example.com') { await b.click(); break; }
  }
  const submit = await page.$('button[type=submit]');
  await submit.click();
  await page.waitForSelector('input[aria-label="Choose files to upload"]', { timeout: 30000 });
  await page.waitForTimeout(600);

  for (const mb of SIZES) {
    const name = 'timing-' + mb + '.png';
    const t0 = Date.now();
    await page.evaluate(({ mb, name }) => {
      const b = new Uint8Array(mb * 1024 * 1024);
      b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      window.__file = new File([b], name, { type: 'image/png' });
    }, { mb, name });
    const fileMs = Date.now() - t0;
    await page.evaluate(() => {
      const inputs = [...document.querySelectorAll('input[type=file]')];
      const dz = inputs.find((i) => i.getAttribute('aria-label') === 'Choose files to upload');
      const dt = new DataTransfer();
      dt.items.add(window.__file);
      dz.files = dt.files;
      dz.dispatchEvent(new Event('change', { bubbles: true }));
    });
    // track the DOM status to know when it left 'uploading'
    let leftUploadingAt = null;
    const start = Date.now();
    let seenUploading = false;
    while (Date.now() - start < 30000) {
      const st = await page.evaluate(() => {
        const li = document.querySelector('[data-testid=upload-item]');
        if (!li) return null;
        const bar = li.querySelector('[role=progressbar]');
        return { status: li.getAttribute('data-status'), now: bar ? Number(bar.getAttribute('aria-valuenow')) : -1 };
      });
      if (st && st.status === 'uploading') seenUploading = true;
      if (seenUploading && st && st.status !== 'uploading') { leftUploadingAt = Date.now() - start; break; }
      await page.waitForTimeout(10);
    }
    const ev = await page.evaluate(() => window.__ev.splice(0));
    console.log('--- ' + mb + 'MB (file build ' + fileMs + 'ms, uploading lasted ' + leftUploadingAt + 'ms)');
    console.log('  events:', JSON.stringify(ev));
    await page.waitForTimeout(1500);
  }

  await browser.close();
})().catch((e) => { console.error('PROBE3 FAIL:', e && e.stack || e); process.exit(1); });