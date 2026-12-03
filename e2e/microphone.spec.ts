import { go, importQr, importWav } from './navigation';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { writeFakeMicWav } from './sound-helpers';

// SIMULATED MICROPHONE. Chromium's fake audio capture device plays this WAV as microphone input.
// It exercises getUserMedia -> AudioWorklet -> ggwave decoding with a real generated signal,
// but no speaker, air, room or physical microphone is involved.
const FIELDS = {
  id: '9b2d6f0e-3c1a-4d8e-b7f5-2a6c9e1d4b3f',
  kind: 'help',
  author: 'Mic',
  body: 'Heard over the mic ✓',
  createdAt: '2026-12-01T11:00:00.000Z',
};
const LEAD_SECONDS = 6; // silence before the signal, so stop/navigation tests act before it plays
const dir = resolve('test-results', 'fake-mic');
mkdirSync(dir, { recursive: true });
const fixture = join(dir, 'signal.wav');

test.beforeAll(async () => {
  await writeFakeMicWav(fixture, FIELDS, LEAD_SECONDS);
});

test.use({
  channel: 'chromium', // the default headless shell does not provide capture devices
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${fixture}`],
  },
});

/** Count live microphone tracks vs stop() calls, and AudioContexts vs close(), in sessionStorage (survives navigation). */
async function instrument(ctx: BrowserContext) {
  await ctx.addInitScript(() => {
    const get = () => JSON.parse(sessionStorage.getItem('__res') || '{"tracks":0,"stopped":0,"ctx":0,"closed":0}');
    const put = (o: object) => sessionStorage.setItem('__res', JSON.stringify(o));
    const md = navigator.mediaDevices;
    if (md?.getUserMedia) {
      const gum = md.getUserMedia.bind(md);
      md.getUserMedia = async (c) => {
        const s = await gum(c);
        const o = get();
        o.tracks += s.getTracks().length;
        put(o);
        return s;
      };
    }
    const stop = MediaStreamTrack.prototype.stop;
    MediaStreamTrack.prototype.stop = function () {
      if (this.readyState === 'live') {
        const o = get();
        o.stopped++;
        put(o);
      }
      return stop.call(this);
    };
    const AC = window.AudioContext;
    window.AudioContext = class extends AC {
      constructor(...a: ConstructorParameters<typeof AudioContext>) {
        super(...a);
        const o = get();
        o.ctx++;
        put(o);
      }
      close() {
        if (this.state !== 'closed') {
          const o = get();
          o.closed++;
          put(o);
        }
        return super.close();
      }
    };
  });
}
const resources = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('__res') || '{}'));

async function offlineDevice(browser: import('@playwright/test').Browser, grant = true) {
  const ctx = await browser.newContext(grant ? { permissions: ['microphone'] } : {});
  await instrument(ctx);
  const page = await ctx.newPage();
  await page.goto('/chirrelay/');
  await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready', { timeout: 15_000 });
  await ctx.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('network-status')).toHaveText('Network: offline');
  return { ctx, page };
}

test('simulated microphone: receives a message offline and releases the microphone on success', async ({ browser }) => {
  test.setTimeout(60_000);
  const { ctx, page } = await offlineDevice(browser);
  await go(page, 'Receive');
  await page.getByRole('button', { name: 'Listen with microphone' }).click();
  await expect(page.getByTestId('mic-status')).toContainText('Listening. Play the sound on the other device now.');
  await expect(page.getByTestId('mic-status')).toContainText('Signal detected. Receiving', { timeout: 20_000 });
  await expect(page.getByTestId('mic-status')).toContainText('Received a help request from Mic. Saved on this device.', { timeout: 20_000 });
  const c = page.locator('#board .cards > li').filter({ hasText: 'Heard over the mic ✓' });
  await expect(c).toContainText('Received by microphone');
  await expect(c).toContainText(`ID ${FIELDS.id}`);
  await expect(page.getByRole('button', { name: 'Listen with microphone' })).toBeVisible();
  const r = await resources(page);
  expect(r.tracks).toBe(1);
  expect(r.stopped).toBe(1);
  expect(r.ctx).toBe(1);
  expect(r.closed).toBe(1);

  // Listening again hears the same signal (the fake file loops): a harmless duplicate.
  await go(page, 'Receive');
  await page.getByRole('button', { name: 'Listen with microphone' }).click();
  await expect(page.getByTestId('mic-status')).toContainText('You already have this message. Nothing changed.', { timeout: 30_000 });
  expect(await page.locator('#board .cards > li').count()).toBe(1);
  const r2 = await resources(page);
  expect(r2.stopped).toBe(r2.tracks);
  expect(r2.closed).toBe(r2.ctx);
  await ctx.close();
});

test('Stop listening releases the microphone and saves nothing', async ({ browser }) => {
  const { ctx, page } = await offlineDevice(browser);
  await go(page, 'Receive');
  await page.getByRole('button', { name: 'Listen with microphone' }).click();
  await expect(page.getByTestId('mic-status')).toContainText('Listening.');
  await page.getByRole('button', { name: 'Stop listening' }).click();
  await expect(page.getByRole('button', { name: 'Listen with microphone' })).toBeVisible();
  expect(await resources(page)).toEqual({ tracks: 1, stopped: 1, ctx: 1, closed: 1 });
  await go(page, 'Board');
  await go(page, 'Board');
  await expect(page.getByText('No messages yet')).toBeVisible();
  await ctx.close();
});

test('leaving the page releases the microphone', async ({ browser }) => {
  const { ctx, page } = await offlineDevice(browser);
  await go(page, 'Receive');
  await page.getByRole('button', { name: 'Listen with microphone' }).click();
  await expect(page.getByTestId('mic-status')).toContainText('Listening.');
  // Same-origin navigation (served from cache offline); sessionStorage keeps the counters.
  await page.goto('/chirrelay/?left');
  await expect(page.getByRole('heading', { name: 'Chirrelay', level: 1 })).toBeVisible();
  expect(await resources(page)).toEqual({ tracks: 1, stopped: 1, ctx: 1, closed: 1 });
  await ctx.close();
});

test('changing to Board stops listening before this device can send by sound', async ({ browser }) => {
  const { ctx, page } = await offlineDevice(browser);
  await go(page, 'Post');
  await page.getByLabel('Name or callsign').fill('Ada');
  await page.getByLabel('Message', { exact: true }).fill('local');
  await go(page, 'Post');
  await page.getByRole('button', { name: 'Post to board' }).click();
  await go(page, 'Receive');
  await page.getByRole('button', { name: 'Listen with microphone' }).click();
  await expect(page.getByTestId('mic-status')).toContainText('Listening.');
  await go(page, 'Board');
  expect(await resources(page)).toEqual({ tracks: 1, stopped: 1, ctx: 1, closed: 1 });
  await page.locator('#board .cards > li').filter({ hasText: 'local' }).getByRole('button', { name: /^Send by sound/ }).click();
  const d = page.getByRole('dialog', { name: 'Send by sound' });
  await expect(d.getByTestId('sound-busy')).toHaveCount(0);
  await expect(d.getByRole('button', { name: 'Play sound' })).toBeEnabled();
  await d.getByRole('button', { name: 'Close' }).click();
  await ctx.close();
});

test('denied microphone permission explains the WAV fallback', async ({ browser }) => {
  const { ctx, page } = await offlineDevice(browser, false);
  await go(page, 'Receive');
  await page.getByRole('button', { name: 'Listen with microphone' }).click();
  await expect(page.getByTestId('mic-error')).toHaveText(
    'Microphone access was blocked. Allow the microphone in your browser settings, or decode a WAV file below.',
  );
  await page.getByText('Use a WAV file instead', { exact: true }).click();
  await expect(page.getByLabel('Decode a sound file (WAV)')).toBeEnabled();
  await ctx.close();
});
