import { chromium } from '@playwright/test';

const BASE = 'http://127.0.0.1:4318';
const OUT = 'C:/Users/Chetan/AppData/Local/Temp/shots';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 1000 } });
const network = [];
page.on('response', async (response) => {
  const url = response.url();
  if (url.includes('download-url')) {
    let body = '';
    try {
      body = (await response.text()).slice(0, 300);
    } catch {
      body = '<no body>';
    }
    network.push(`${response.status()} ${response.request().method()} ${url} :: ${body}`);
  }
});
page.on('pageerror', (error) => network.push(`pageerror: ${error}`));

await page.goto(`${BASE}/login`);
await page.getByLabel('Email').fill('user@example.com');
await page.getByLabel('Password').fill('password123');
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForURL(`${BASE}/`);

await page.locator('header input[type="file"]').setInputFiles({ name: 'share-check.png', mimeType: 'image/png', buffer: png });
await page.waitForTimeout(4000);
const trayText = await page.locator('aside[aria-label="Uploads"]').innerText().catch(() => '<no tray>');

await page.goto(`${BASE}/files`);
await page.waitForTimeout(2500);
const listText = await page.locator('main').innerText().catch(() => '<no main>');
const linkHrefs = await page.locator('main a').evaluateAll((nodes) =>
  nodes.map((node) => `${node.getAttribute('aria-label') ?? ''} -> ${node.getAttribute('href')}`),
);

const target = page.locator('main a[href^="/files/"]').first();
await target.click({ timeout: 15_000 });
await page.waitForTimeout(2000);
const heading = await page.locator('h1').innerText();

await page.getByRole('button', { name: 'Create share link' }).click();
await page.waitForTimeout(1800);
const cardAlerts = await page.locator('[role="alert"]').allTextContents();
const shareInputs = await page.getByLabel('Share link').count();
const shareValue = shareInputs ? await page.getByLabel('Share link').first().inputValue() : '<none>';
await page.screenshot({ path: `${OUT}/share-card.png` });
console.log(JSON.stringify({ trayText, listText: listText.slice(0, 400), linkHrefs, heading, network, cardAlerts, shareInputs, shareValue }, null, 2));

await page.getByRole('button', { name: 'Share link', exact: true }).click();
await page.waitForTimeout(400);
await page.getByRole('button', { name: 'Create link' }).click();
await page.waitForTimeout(1500);
const allAlerts = await page.locator('[role="alert"]').allTextContents();
await page.screenshot({ path: `${OUT}/share-header.png` });

console.log(
  JSON.stringify({ headerAlerts: allAlerts }, null, 2),
);
await browser.close();
