import { go, importQr, importWav } from './navigation';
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

  await go(page, 'Receive');
  await page.getByRole('button', { name: 'Scan with camera' }).click();
  await expect(page.getByTestId('receive-status')).toContainText('Received a help request from Cam', { timeout: 15_000 });
  // Check capture cleanup while still on Receive, then review the saved card on Board.
  await expect(page.getByRole('button', { name: 'Scan with camera' })).toBeVisible();
  expect(await page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).srcObject)).toBeNull();
  await go(page, 'Board');
  const c = page.getByRole('listitem').filter({ hasText: 'Scanned from a camera stream 📷' });
  await expect(c).toContainText('Received by QR');
  await ctx.close();
});

test('denied camera permission explains the image fallback', async ({ browser }) => {
  const ctx = await browser.newContext(); // camera permission not granted
  const page = await ctx.newPage();
  await page.goto('/chirrelay/');
  await go(page, 'Receive');
  await page.getByRole('button', { name: 'Scan with camera' }).click();
  await expect(page.getByTestId('receive-error')).toContainText(
    'Camera access was blocked. Allow the camera in your browser settings, or choose a QR image below.',
  );
  await page.getByText('Use a QR image instead', { exact: true }).click();
  await expect(page.getByLabel('Choose a QR image')).toBeEnabled();
  await ctx.close();
});

for (const mobile of [false, true]) {
  test(`camera permission completing after ${mobile ? 'switching to Sound' : 'leaving Receive'} releases the stream`, async ({ browser }) => {
    const ctx = await browser.newContext({ permissions: ['camera'], viewport: { width: mobile ? 390 : 1280, height: 844 } });
    try {
      await ctx.addInitScript(() => {
        const w = window as unknown as { __pendingCamera?: MediaStream; __releaseCamera?: () => void };
        const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (constraints) => {
          const stream = await gum(constraints);
          w.__pendingCamera = stream;
          await new Promise<void>((resolve) => { w.__releaseCamera = resolve; });
          return stream;
        };
      });
      const page = await ctx.newPage();
      const errors: string[] = []; page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('/chirrelay/');
      await go(page, 'Receive');
      await page.getByRole('button', { name: 'Scan with camera' }).click();
      await expect.poll(() => page.evaluate(() => !!(window as unknown as { __releaseCamera?: () => void }).__releaseCamera)).toBe(true);
      if (mobile) await page.getByRole('group', { name: 'Receive transport' }).getByRole('button', { name: 'Sound', exact: true }).click();
      else await go(page, 'Board');
      await page.evaluate(() => (window as unknown as { __releaseCamera: () => void }).__releaseCamera());
      await expect.poll(() => page.evaluate(() => (window as unknown as { __pendingCamera: MediaStream }).__pendingCamera.getTracks().map((track) => track.readyState))).toEqual(['ended']);
      expect(errors).toEqual([]);
      expect(await page.locator('video').evaluate((video) => (video as HTMLVideoElement).srcObject)).toBeNull();
    } finally { await ctx.close(); }
  });
}
