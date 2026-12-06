// probe 4: can we throttle an XHR upload by streaming the multipart body?
const PLAYWRIGHT =
  process.env.BRAG_PLAYWRIGHT ||
  'C:/Users/Chetan/Documents/Developer/Projects/Booking-System/frontend/node_modules/playwright';
const { chromium } = require(PLAYWRIGHT);

(async () => {
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--disable-lcd-text'] });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();

  // Patch XHR.send BEFORE app boot: convert the FormData into a chunked stream body.
  await page.addInitScript(() => {
    window.__log = [];
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
      const xhr = this;
      if (typeof ReadableStream !== 'undefined' && body instanceof FormData) {
        const file = body.get('file');
        const parts = [];
        for (const [k, v] of body.entries()) if (k !== 'file') parts.push(new TextEncoder().encode('--bnd\r\nContent-Disposition: form-data; name="' + k + '"\r\n\r\n' + String(v) + '\r\n'));
        const head = new TextEncoder().encode('--bnd\r\nContent-Disposition: form-data; name="file"; filename="' + file.name + '"\r\nContent-Type: ' + file.type + '\r\n\r\n');
        const tail = new TextEncoder().encode('\r\n--bnd--\r\n');
        const blob = new Blob([head, file, tail], { type: 'multipart/form-data; boundary=bnd' });
        blob.arrayBuffer().then((buf) => {
          const bytes = new Uint8Array(buf);
          const CH = 64 * 1024;
          let i = 0;
          let last = 0;
          const stream = new ReadableStream({
            pull(ctrl) {
              if (i >= bytes.length) { ctrl.close(); return; }
              const end = Math.min(i + CH, bytes.length);
              ctrl.enqueue(bytes.subarray(i, end));
              i = end;
              const now = performance.now();
              if (end < bytes.length && now - last < 40) {
                // wait a frame before the next chunk to simulate a slow link
                return new Promise((r) => setTimeout(r, 40)).then(() => undefined);
              }
              last = now;
              return undefined;
            },
          });
          try {
            xhr.setRequestHeader('Content-Type', 'multipart/form-data; boundary=bnd');
            window.__log.push('stream body bytes=' + bytes.length);
            return origSend.call(xhr, stream);
          } catch (e) {
            window.__log.push('stream send threw: ' + e.message);
            return origSend.call(xhr, body);
          }
        });
        return;
      }
      return origSend.call(xhr, body);
    };
  });

  await page.goto('http://127.0.0.1:4309/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2500);
  console.log('url after boot (expect /login):', page.url());

  // login
  await page.waitForSelector('input[name=email]', { timeout: 30000 });
  for (const b of await page.$$('button')) {
    const t = (await b.textContent()) || '';
    if (t.trim() === 'user@example.com') { await b.click(); break; }
  }
  await (await page.$('button[type=submit]')).click();
  await page.waitForSelector('input[aria-label="Choose files to upload"]', { timeout: 30000 });
  await page.waitForTimeout(600);

  // real 4MB PNG (random bytes decodable as an image)
  const b64 = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 1200; c.height = 800;
    const g = c.getContext('2d');
    const img = g.createImageData(1200, 800);
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = (i * 7) % 255; img.data[i + 1] = (i * 3) % 255; img.data[i + 2] = (i * 11) % 200; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const url = c.toDataURL('image/png');
    const bin = atob(url.split(',')[1]);
    window.__png = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) window.__png[i] = bin.charCodeAt(i);
    return window.__png.length;
  });
  console.log('png bytes:', b64);

  await page.evaluate(() => {
    window.__file = new File([window.__png], 'hero-shot.png', { type: 'image/png' });
    const dz = [...document.querySelectorAll('input[type=file]')].find((i) => i.getAttribute('aria-label') === 'Choose files to upload');
    const dt = new DataTransfer();
    dt.items.add(window.__file);
    dz.files = dt.files;
    dz.dispatchEvent(new Event('change', { bubbles: true }));
  });

  const t0 = Date.now();
  const timeline = [];
  while (Date.now() - t0 < 25000) {
    const st = await page.evaluate(() => {
      const li = document.querySelector('[data-testid=upload-item]');
      if (!li) return null;
      const bar = li.querySelector('[role=progressbar]');
      const meta = li.querySelector('.meta');
      return { status: li.getAttribute('data-status'), now: bar ? Number(bar.getAttribute('aria-valuenow')) : -1, meta: meta ? meta.innerText.replace(/\n/g, ' ') : '' };
    });
    timeline.push(st);
    if (st && st.status !== 'uploading' && st.status !== 'queued' && st.status !== 'validating' && st.status !== 'retrying') {
      console.log('terminal', st.status, 'at', Date.now() - t0, 'ms');
      break;
    }
    await page.waitForTimeout(60);
  }
  const uniq = timeline.filter((s, i) => i === 0 || JSON.stringify(s) !== JSON.stringify(timeline[i - 1]));
  console.log('DOM timeline:', JSON.stringify(uniq));
  console.log('item text:', await page.evaluate(() => { const li = document.querySelector('[data-testid=upload-item]'); return li ? li.innerText.replace(/\n/g, ' | ') : null; }));
  console.log('xhr log:', JSON.stringify(await page.evaluate(() => window.__log)));
  await page.screenshot({ path: 'C:/Users/Chetan/Documents/Developer/Projects/Upload/brag-output/work/p6-stream.png' });
  await browser.close();
})().catch((e) => { console.error('PROBE4 FAIL:', e && e.stack || e); process.exit(1); });