import { go, importQr, importWav } from './navigation';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createReceipt } from '../src/lib/receipt';
import { encodePacket } from '../src/lib/packet-format';
import { writeQrPng } from './qr-helpers';
import { writeFakeMicWav } from './sound-helpers';

// Chromium fake microphone input, not a physical speaker/microphone trial.
const message = { id: '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c', kind: 'help', author: 'Ada', body: 'Water at library', createdAt: '2026-12-01T10:00:00.000Z' };
const receiptId = '9b2d6f0e-3c1a-4d8e-b7f5-2a6c9e1d4b3f';
const dir = resolve('test-results', 'receipt-fake-mic');
mkdirSync(dir, { recursive: true });
const fixture = join(dir, 'receipt.wav');
const original = join(dir, 'original.png');
test.beforeAll(async () => {
  const receipt = await createReceipt(message, 'Cam', new Date(message.createdAt), receiptId);
  await writeFakeMicWav(fixture, receipt, 6);
  await writeQrPng(original, encodePacket(message));
});
test.use({
  channel: 'chromium',
  launchOptions: { args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${fixture}`] },
});

async function instrument(ctx: BrowserContext) {
  await ctx.addInitScript(() => {
    const get = () => JSON.parse(sessionStorage.getItem('__receiptResources') || '{"tracks":0,"stopped":0,"contexts":0,"closed":0}');
    const put = (value: object) => sessionStorage.setItem('__receiptResources', JSON.stringify(value));
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await gum(constraints);
      const counts = get(); counts.tracks += stream.getTracks().length; put(counts);
      return stream;
    };
    const stop = MediaStreamTrack.prototype.stop;
    MediaStreamTrack.prototype.stop = function () {
      if (this.readyState === 'live') { const counts = get(); counts.stopped++; put(counts); }
      return stop.call(this);
    };
    const AC = window.AudioContext;
    window.AudioContext = class extends AC {
      constructor(...args: ConstructorParameters<typeof AudioContext>) { super(...args); const counts = get(); counts.contexts++; put(counts); }
      close() {
        if (this.state !== 'closed') { const counts = get(); counts.closed++; put(counts); }
        return super.close();
      }
    };
  });
}
const resources = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('__receiptResources') || '{}'));

test('simulated microphone receives receipt, persists and deduplicates it, and releases all resources', async ({ browser }) => {
  test.setTimeout(60_000);
  const ctx = await browser.newContext({ permissions: ['microphone'] });
  try {
    await instrument(ctx);
    const page = await ctx.newPage();
    await page.goto('/chirrelay/');
    await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready', { timeout: 15_000 });
    await ctx.setOffline(true);
    await page.reload();
    await importQr(page, original);
    await go(page, 'Board');
    await expect(page.locator('#board .cards > li')).toContainText(message.body);
    await go(page, 'Receive');
    await page.getByRole('button', { name: 'Listen with microphone' }).click();
    await expect(page.getByTestId('mic-status')).toContainText('Received an acknowledgement from Cam', { timeout: 25_000 });
    await go(page, 'Board');
    await expect(page.getByTestId('ack-matched')).toContainText('Acknowledgement received — callsign not verified.');
    await expect(page.getByTestId('receipt-card')).toContainText(`Receipt ID ${receiptId}`);
    expect(await resources(page)).toEqual({ tracks: 1, stopped: 1, contexts: 1, closed: 1 });
    await page.reload();
    await go(page, 'Board');
    await expect(page.getByTestId('ack-matched')).toContainText('From Cam');
    await expect(page.getByTestId('receipt-card')).toHaveCount(1);
    await go(page, 'Receive');
    await page.getByRole('button', { name: 'Listen with microphone' }).click();
    await expect(page.getByTestId('mic-status')).toContainText('already have this acknowledgement', { timeout: 25_000 });
    await expect(page.getByTestId('receipt-card')).toHaveCount(1);
    expect(await resources(page)).toEqual({ tracks: 2, stopped: 2, contexts: 2, closed: 2 });
    await go(page, 'Receive');
    await page.getByRole('button', { name: 'Listen with microphone' }).click();
    await expect(page.getByTestId('mic-status')).toContainText('Listening.');
    await page.getByRole('button', { name: 'Stop listening' }).click();
    expect(await resources(page)).toEqual({ tracks: 3, stopped: 3, contexts: 3, closed: 3 });
    await go(page, 'Receive');
    await page.getByRole('button', { name: 'Listen with microphone' }).click();
    await expect(page.getByTestId('mic-status')).toContainText('Listening.');
    await page.goto('/chirrelay/?left-receipt-listener');
    await go(page, 'Board');
    await expect(page.getByTestId('ack-matched')).toContainText('From Cam');
    expect(await resources(page)).toEqual({ tracks: 4, stopped: 4, contexts: 4, closed: 4 });
  } finally { await ctx.close(); }
});
