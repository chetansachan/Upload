// probe 2: how long does an upload take at various sizes (MSW mock)?
const PLAYWRIGHT =
  process.env.BRAG_PLAYWRIGHT ||
  'C:/Users/Chetan/Documents/Developer/Projects/Booking-System/frontend/node_modules/playwright';
const { chromium } = require(PLAYWRIGHT);

const SIZES = [8, 24, 48, 96, 160];

(async () => {
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--disable-lcd-text'] });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:4309/login', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('input[name=email]', { timeout: 30000 });
  await page.waitForTimeout(600);
  for (const b of await page.$$('button')) {
    const t = (await b.textContent()) || '';
    if (t.trim() === 'user@example.com') { await b.click(); break; }
  }
  const submit = await page.$('button[type=submit]');
  await submit.click();
  await page.waitForSelector('input[aria-label="Choose files to upload"]', { timeout: 30000 });
  await page.waitForTimeout(800);

  for (const mb of SIZES) {
    // fresh file each time (unique name so no dedupe skip)
    const name = 'probe-' + mb + 'mb.png';
    await page.evaluate(({ mb, name }) => {
      const b = new Uint8Array(mb * 1024 * 1024);
      b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      window.__file = new File([b], name, { type: 'image/png' });
    }, { mb, name });

    const t0 = Date.now();
    await page.evaluate(() => {
      const inputs = [...document.querySelectorAll('input[type=file]')];
      const dz = inputs.find((i) => i.getAttribute('aria-label') === 'Choose files to upload');
      const dt = new DataTransfer();
      dt.items.add(window.__file);
      dz.files = dt.files;
      dz.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // poll for the first 'uploading' sample with progress > 0 and the terminal accepted
    let firstUploading = null;
    let acceptedAt = null;
    let maxProgress = 0;
    let samples = 0;
    while (Date.now() - t0 < 40000) {
      const st = await page.evaluate(() => {
        const li = document.querySelector('[data-testid=upload-item]');
        if (!li) return null;
        const bar = li.querySelector('[role=progressbar]');
        return {
          status: li.getAttribute('data-status'),
          now: bar ? Number(bar.getAttribute('aria-valuenow')) : -1,
          meta: li.querySelector('.meta') ? li.querySelector('.meta').innerText.replace(/\n/g, ' ') : '',
        };
      });
      if (st && st.status === 'uploading') {
        samples += 1;
        if (firstUploading === null) firstUploading = Date.now() - t0;
        maxProgress = Math.max(maxProgress, st.now);
      }
      if (st && (st.status === 'accepted' || /Done|Processing on the server/.test(st.meta || ''))) {
        acceptedAt = Date.now() - t0;
        break;
      }
      await page.waitForTimeout(16);
    }
    console.log(mb + 'MB: firstUploading@' + firstUploading + 'ms accepted@' + acceptedAt + 'ms samples=' + samples + ' maxPercent=' + maxProgress);
    // wait for the record to leave the active set before the next round
    await page.waitForTimeout(1200);
  }

  await browser.close();
})().catch((e) => { console.error('PROBE2 FAIL:', e && e.stack || e); process.exit(1); });