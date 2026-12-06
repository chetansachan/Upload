import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

test.describe('authentication', () => {
  test('signs in with the seeded account', async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole('link', { name: 'Library', exact: true })).toBeVisible();
  });

  test('supports a keyboard-only sign in', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').focus();
    await page.keyboard.type('user@example.com');
    await page.keyboard.press('Tab');
    await page.keyboard.type('password123');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: /Welcome back/ })).toBeVisible();
  });

  test('shows a clear error for bad credentials', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('user@example.com');
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toContainText('Invalid email or password');
  });

  test('redirects unauthenticated visitors to login', async ({ page }) => {
    await page.goto('/files');
    await expect(page).toHaveURL(/\/login/);
  });
});
