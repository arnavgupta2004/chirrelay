import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { writeQrY4m } from './qr-helpers';

// Chromium's fake camera plays this Y4M file, which shows a QR code. This exercises the real
// getUserMedia -> video -> canvas -> decode path, but not a physical camera or lens.
const PACKET = JSON.stringify({
  v: 1,
  id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
  k: 'help',
  a: 'Cam',
  b: 'Scanned from a camera stream 📷',
  t: '2026-12-01T09:30:00.000Z',
});
const dir = resolve('test-results', 'fake-camera');
mkdirSync(dir, { recursive: true });
const video = join(dir, 'qr.y4m');
writeQrY4m(video, PACKET);

test.use({
  // The default headless shell rejects getUserMedia with NotSupportedError; full Chromium
  // (new headless mode) supports the fake capture device.
  channel: 'chromium',
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`],
  },
});

test('scans a QR code from the camera while offline', async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ['camera'] });
  const page = await ctx.newPage();
  await page.goto('/chirrelay/');
  await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready', { timeout: 15_000 });
  await ctx.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('network-status')).toHaveText('Network: offline');

  await page.getByRole('button', { name: 'Scan with camera' }).click();
  await expect(page.getByTestId('receive-status')).toContainText('Received a help request from Cam', { timeout: 15_000 });
  const c = page.getByRole('listitem').filter({ hasText: 'Scanned from a camera stream 📷' });
  await expect(c).toContainText('Received by QR');
  // The camera is released after a successful scan.
  await expect(page.getByRole('button', { name: 'Scan with camera' })).toBeVisible();
  expect(await page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).srcObject)).toBeNull();
  await ctx.close();
});

test('denied camera permission explains the image fallback', async ({ browser }) => {
  const ctx = await browser.newContext(); // camera permission not granted
  const page = await ctx.newPage();
  await page.goto('/chirrelay/');
  await page.getByRole('button', { name: 'Scan with camera' }).click();
  await expect(page.getByTestId('receive-error')).toContainText(
    'Camera access was blocked. Allow the camera in your browser settings, or choose a QR image below.',
  );
  await expect(page.getByLabel('Choose a QR image')).toBeEnabled();
  await ctx.close();
});
