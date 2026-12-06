import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

test.describe('resilience and accessibility', () => {
  test('has no horizontal page scroll at 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await signIn(page);
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    expect(fits).toBe(true);
  });

  test('honours reduced motion without losing functionality', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'reduced-motion', 'Reduced motion project only');
    await signIn(page);
    await page.locator('header input[type="file"]').setInputFiles({
      name: 'reduced.png',
      mimeType: 'image/png',
      buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(512)]),
    });
    await expect(page.locator('aside[aria-label="Uploads"]')).toBeVisible();
    await expect(page.getByText('reduced.png').first()).toBeVisible();
  });

  test('keeps controls visible in forced-colors mode', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await signIn(page);
    const button = page.locator('header button[aria-label="Upload files"]');
    await expect(button).toBeVisible();
    const outline = await button.evaluate((element) => {
      const style = getComputedStyle(element);
      return style.borderTopWidth !== '0px' || style.outlineStyle !== 'none';
    });
    expect(outline).toBe(true);
  });
});
