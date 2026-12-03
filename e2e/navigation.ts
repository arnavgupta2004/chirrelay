import { expect, type Page } from '@playwright/test';

export async function go(page: Page, destination: 'Board' | 'Post' | 'Receive' | 'Receipts') {
  const link = page.getByRole('navigation', { name: 'Main destinations' }).getByRole('link', { name: destination, exact: true });
  if (await link.getAttribute('aria-current') !== 'page') await link.click();
}
export async function importQr(page: Page, path: string) {
  await go(page, 'Receive');
  const camera = page.getByRole('group', { name: 'Receive transport' }).getByRole('button', { name: 'Camera', exact: true });
  if (await camera.isVisible()) await camera.click();
  const fallback = page.locator('.upload-fallback').filter({ hasText: 'Use a QR image instead' });
  if (!(await fallback.evaluate((d) => (d as HTMLDetailsElement).open))) await fallback.getByText('Use a QR image instead', { exact: true }).click();
  await page.getByLabel('Choose a QR image').setInputFiles(path);
  await expect(page.locator('[data-testid="receive-status"], [data-testid="receive-error"]').filter({ hasText: /Received |already have|Conflict:|not a valid|No QR code|could not|not contain|Nothing was saved/ }).first()).not.toBeEmpty();
}
export async function importWav(page: Page, path: string) {
  await go(page, 'Receive');
  const sound = page.getByRole('group', { name: 'Receive transport' }).getByRole('button', { name: 'Sound', exact: true });
  if (await sound.isVisible()) await sound.click();
  const fallback = page.locator('.upload-fallback').filter({ hasText: 'Use a WAV file instead' });
  if (!(await fallback.evaluate((d) => (d as HTMLDetailsElement).open))) await fallback.getByText('Use a WAV file instead', { exact: true }).click();
  await page.getByLabel('Decode a sound file (WAV)').setInputFiles(path);
  await expect(page.locator('[data-testid="wav-status"], [data-testid="wav-error"]').filter({ hasText: /Received |already have|Conflict:|Nothing was saved|could not/ }).first()).not.toBeEmpty();
}
