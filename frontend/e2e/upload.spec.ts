import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde]),
  Buffer.alloc(2048, 7),
]);

test('uploads a file, tracks processing, and lists it in the library', async ({ page }) => {
  await signIn(page);

  await page.locator('header input[type="file"]').setInputFiles({
    name: 'e2e-photo.png',
    mimeType: 'image/png',
    buffer: png,
  });

  const tray = page.locator('aside[aria-label="Uploads"]');
  await expect(tray).toBeVisible();
  await expect(tray.getByText('e2e-photo.png')).toBeVisible();
  await expect(tray.getByText('Done').first()).toBeVisible({ timeout: 20_000 });

  await page.getByRole('link', { name: 'View all uploads' }).click();
  await expect(page.getByText('e2e-photo.png').first()).toBeVisible();
  await page.getByRole('link', { name: 'Details' }).first().click();
  await expect(page.getByRole('heading', { name: 'e2e-photo.png' })).toBeVisible();
});

test('shows an error for a file with a disguised type', async ({ page }) => {
  await signIn(page);
  await page.locator('header input[type="file"]').setInputFiles({
    name: 'totally-a-photo.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('MZ not an image'),
  });

  const tray = page.locator('aside[aria-label="Uploads"]');
  await expect(tray).toBeVisible();
  await expect(tray.getByText(/UNSUPPORTED_TYPE|not supported/i)).toBeVisible();
});

test('supports library search and selection', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();

  await page.getByPlaceholder('Search by name').fill('nothing-matches-this');
  await expect(page.getByText('No files match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();

  const selectAll = page.getByRole('checkbox', { name: 'Select all visible files' });
  await selectAll.check();
  await expect(page.getByText(/\d+ selected/)).toBeVisible();
});
