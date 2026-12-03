import { go, importQr, importWav } from './navigation';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { decodeAcousticBytes, encodeAcousticPacket } from '../src/lib/acoustic-packet';
import { decodePngFile } from './qr-helpers';
import {
  decodeWavFile,
  packetWithVersion,
  writeBytesWav,
  writeMessageWav,
  writeOversizeWav,
  writeToneWav,
} from './sound-helpers';
import { encodeWavFloat32 } from '../src/lib/wav';

// Production build, independent browser contexts (separate storage and service workers), like two devices.
// "WAV decoding" here means the real generated waveform, saved through the UI and decoded from the file.
// It is not speaker-to-microphone testing.

async function device(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/chirrelay/');
  await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready', { timeout: 15_000 });
  return { ctx, page };
}

async function goOffline(d: { ctx: BrowserContext; page: Page }) {
  await d.ctx.setOffline(true);
  await d.page.reload();
  await expect(d.page.getByTestId('network-status')).toHaveText('Network: offline');
}

async function post(page: Page, author: string, body: string, kind: 'Check-in' | 'Help request' = 'Check-in') {
  await go(page, 'Post');
  await page.getByLabel(kind, { exact: true }).check();
  await go(page, 'Post');
  await page.getByLabel('Name or callsign').fill(author);
  await page.getByLabel('Message', { exact: true }).fill(body);
  await go(page, 'Post');
  await page.getByRole('button', { name: 'Post to board' }).click();
  await go(page, 'Board');
  await expect(card(page, body)).toBeVisible();
}

const card = (page: Page, body: string) =>
  page.locator('#board .cards > li').filter({ has: page.locator('p.msg', { hasText: body }) });
const boardCount = (page: Page) => page.locator('#board .cards > li').count();

async function saveWav(page: Page, body: string, info: TestInfo, name: string): Promise<string> {
  await go(page, 'Board');
  await card(page, body).getByRole('button', { name: /^Send by sound/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Send by sound' });
  await expect(dialog.getByTestId('sound-meta')).toContainText(/\d+ of 140 bytes · [\d.]+ seconds of audio/);
  const [dl] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('link', { name: 'Save sound as WAV' }).click()]);
  const path = info.outputPath(name);
  await dl.saveAs(path);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  return path;
}

async function saveQr(page: Page, body: string, info: TestInfo, name: string): Promise<string> {
  await go(page, 'Board');
  await card(page, body).getByRole('button', { name: /^Show QR/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Share by QR' });
  await expect(dialog.getByTestId('qr-image')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('link', { name: 'Save QR image' }).click()]);
  const path = info.outputPath(name);
  await dl.saveAs(path);
  await dialog.getByRole('button', { name: 'Close' }).click();
  return path;
}

const uploadWav = importWav;
const uploadQr = importQr;

test.describe('sound transfer by WAV file between two offline devices', () => {
  test('A makes a WAV of a Unicode message, B decodes and keeps it, B re-shares by QR, A sees a duplicate', async ({ browser }, info) => {
    const A = await device(browser);
    const B = await device(browser);
    await goOffline(A);
    await goOffline(B);

    // The ggwave chunk and the worklet are served from the cache while offline.
    const cached = await B.page.evaluate(async () => {
      const keys = await caches.keys();
      const c = await caches.open(keys.find((k) => k.startsWith('chirrelay-shell:/chirrelay/:'))!);
      return (await c.keys()).map((r) => new URL(r.url).pathname.split('/').pop());
    });
    expect(cached.some((n) => /^ggwave-.*\.js$/.test(n!))).toBe(true);
    expect(cached.some((n) => /^mic-worklet-.*\.js$/.test(n!))).toBe(true);

    const body = 'Água ✓ 水 🙂 at gym';
    await post(A.page, 'Zoë', body, 'Help request');
    await go(A.page, 'Board');
    await expect(card(A.page, body).getByTestId('sound-fit')).toContainText(/Sound: fits \(\d+ of 140 bytes\)/);

    const wav = await saveWav(A.page, body, info, 'a.wav');
    // The downloaded file is the exact generated signal: 32-bit float, 48 kHz, decodable by the library.
    const decoded = await decodeWavFile(wav);
    expect(decoded.format).toBe(3);
    expect(decoded.rate).toBe(48000);
    expect(decoded.bytes).not.toBeNull();
    const pkt = decodeAcousticBytes(decoded.bytes!);
    expect(pkt.ok && pkt.packet).toMatchObject({ kind: 'help', author: 'Zoë', body });

    await uploadWav(B.page, wav);
    await expect(B.page.getByTestId('wav-status')).toContainText('Received a help request from Zoë. Saved on this device.');
    await go(B.page, 'Board');
    await expect(card(B.page, body)).toContainText('Received from a sound file');
    await go(B.page, 'Board');
    await expect(card(B.page, body)).toContainText('Author name not verified.');
    const id = pkt.ok ? pkt.packet.id : '';
    await go(B.page, 'Board');
    await expect(card(B.page, body)).toContainText(`ID ${id}`);

    await B.page.reload();
    await expect(B.page.getByTestId('network-status')).toHaveText('Network: offline');
    await go(B.page, 'Board');
    await expect(card(B.page, body)).toContainText('Received from a sound file');

    // Same content by QR from B: A already has it.
    const png = await saveQr(B.page, body, info, 'b.png');
    expect(JSON.parse(decodePngFile(png)!.text)).toMatchObject({ id, a: 'Zoë', b: body, t: pkt.ok ? pkt.packet.createdAt : '' });
    await uploadQr(A.page, png);
    await expect(A.page.getByTestId('receive-status')).toContainText('You already have this message. Nothing changed.');
    await go(A.page, 'Board');
    await expect(card(A.page, body)).toContainText('Created on this device.');
    expect(await boardCount(A.page)).toBe(1);

    // And the same WAV again on B is a duplicate.
    await uploadWav(B.page, wav);
    await expect(B.page.getByTestId('wav-status')).toContainText('You already have this message. Nothing changed.');
    expect(await boardCount(B.page)).toBe(1);
    await A.ctx.close();
    await B.ctx.close();
  });

  test('ID conflict by sound keeps the stored message', async ({ browser }, info) => {
    const B = await device(browser);
    await goOffline(B);
    const f = { id: '0f8fad5b-d9cb-469f-a165-70867728950e', kind: 'help', author: 'Ada', body: 'Original by sound', createdAt: '2026-12-01T10:00:00.000Z' };
    const first = info.outputPath('first.wav');
    await writeMessageWav(first, f);
    await uploadWav(B.page, first);
    await go(B.page, 'Board');
    await expect(card(B.page, 'Original by sound')).toBeVisible();
    const forged = info.outputPath('forged.wav');
    await writeMessageWav(forged, { ...f, body: 'Changed by sound' });
    await uploadWav(B.page, forged);
    await expect(B.page.getByTestId('wav-error')).toContainText(
      'Conflict: a different message with the same ID is already on this device. The stored message was kept and this sound was ignored.',
    );
    await B.page.reload();
    await go(B.page, 'Board');
    await expect(card(B.page, 'Original by sound')).toBeVisible();
    await go(B.page, 'Board');
    await expect(card(B.page, 'Changed by sound')).toHaveCount(0);
    await B.ctx.close();
  });

  test('bad sound inputs are rejected with a reason and save nothing', async ({ browser }, info) => {
    const B = await device(browser);
    await goOffline(B);
    const f = { id: '0f8fad5b-d9cb-469f-a165-70867728950e', kind: 'checkin', author: 'Ada', body: 'hi', createdAt: '2026-12-01T10:00:00.000Z' };
    const cases: [string, (p: string) => Promise<void> | void, RegExp][] = [
      ['unsupported version', (p) => writeBytesWav(p, packetWithVersion(f, 3)), /unsupported sound format version \(3\)/],
      ['damaged packet (bad checksum)', (p) => writeBytesWav(p, Object.assign(encodeAcousticPacket(f), { 26: 0x00 })), /checksum does not match/],
      ['another app\'s data', (p) => writeBytesWav(p, new TextEncoder().encode('hello from another app')), /does not contain Chirrelay data/],
      [
        'oversized payload (library truncates to 140)',
        (p) => writeOversizeWav(p, Uint8Array.from({ length: 160 }, (_, i) => (i === 0 ? 0xc1 : 65))),
        /checksum does not match/,
      ],
      ['a tone with no signal', (p) => writeToneWav(p), /No Chirrelay sound signal was found in this file/],
      ['silence', (p) => void writeFileSync(p, encodeWavFloat32(new Float32Array(48000 * 2), 48000)), /No Chirrelay sound signal/],
      ['not a WAV file', (p) => void writeFileSync(p, 'ID3 this is not a wav'), /This is not a WAV file\./],
      ['too long', (p) => void writeFileSync(p, encodeWavFloat32(new Float32Array(8000 * 31), 8000)), /longer than 30 seconds/],
    ];
    for (const [name, make, re] of cases) {
      const path = info.outputPath(`${name.replace(/\W+/g, '-')}.wav`);
      await make(path);
      await uploadWav(B.page, path);
      await expect(B.page.getByTestId('wav-error'), name).toContainText(re, { timeout: 20_000 });
      await expect(B.page.getByTestId('wav-error'), name).toContainText('Nothing was saved.');
    }
    await go(B.page, 'Board');
    await expect(B.page.getByText('No messages yet')).toBeVisible();
    await B.page.reload();
    await go(B.page, 'Board');
    await expect(B.page.getByText('No messages yet')).toBeVisible();
    await B.ctx.close();
  });

  test('imported sound content is shown as text, never parsed', async ({ browser }, info) => {
    const B = await device(browser);
    const path = info.outputPath('html.wav');
    const evil = '<img src=x onerror="window.__pwned=1">';
    await writeMessageWav(path, { id: '0f8fad5b-d9cb-469f-a165-70867728950e', kind: 'help', author: '<b>M</b>', body: evil, createdAt: '2026-12-01T10:00:00.000Z' });
    await uploadWav(B.page, path);
    await go(B.page, 'Board');
    await expect(card(B.page, evil)).toBeVisible();
    await go(B.page, 'Board');
    await expect(card(B.page, evil).locator('img, b')).toHaveCount(0);
    expect(await B.page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await B.ctx.close();
  });
});

test.describe('sound eligibility', () => {
  test('long messages are QR-only, with the byte count explained, and still transfer by QR', async ({ page }) => {
    await page.goto('/chirrelay/');
    await go(page, 'Post');
    await page.getByLabel('Name or callsign').fill('Ada');
    await page.getByLabel('Message', { exact: true }).fill('x'.repeat(111));
    await expect(page.getByTestId('sound-count')).toHaveText('Sound: too long (141 / 140 bytes), QR only');
    await page.getByLabel('Message', { exact: true }).fill('x'.repeat(110));
    await expect(page.getByTestId('sound-count')).toHaveText('Sound: fits (140 / 140 bytes)');
    await post(page, 'Ada', 'y'.repeat(200));
    const c = card(page, 'y'.repeat(200));
    await expect(c.getByTestId('sound-fit')).toHaveText('Sound: too long (230 of 140 bytes). Share by QR.');
    await expect(c.getByRole('button', { name: /^Send by sound/ })).toHaveCount(0);
    await expect(c.getByRole('button', { name: /^Show QR/ })).toBeVisible();
    // Multibyte: 38 emoji = 152 bytes of text, over the sound limit though only 38 characters.
    await post(page, 'Ada', '🙂'.repeat(38));
    await go(page, 'Board');
    await expect(card(page, '🙂'.repeat(38)).getByTestId('sound-fit')).toHaveText('Sound: too long (182 of 140 bytes). Share by QR.');
  });
});

test.describe('playback', () => {
  test('nothing plays until Play; playback shows status, can be cancelled, and finishing does not claim delivery', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __starts: number };
      w.__starts = 0;
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof start>) {
        w.__starts++;
        return start.apply(this, a);
      };
    });
    await page.goto('/chirrelay/');
    await post(page, 'Ada', 'ok');
    await card(page, 'ok').getByRole('button', { name: /^Send by sound/ }).click();
    const d = page.getByRole('dialog', { name: 'Send by sound' });
    await d.getByText('Sound details', { exact: true }).click();
    await expect(d.getByTestId('sound-meta')).toBeVisible();
    await expect(d.getByText('Bring the speaker close to its microphone.', { exact: false })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __starts: number }).__starts)).toBe(0);

    await d.getByRole('button', { name: 'Play sound' }).click();
    await expect(d.getByTestId('sound-status')).toContainText(/Playing… \d+ s left/);
    expect(await page.evaluate(() => (window as unknown as { __starts: number }).__starts)).toBe(1);
    // Modal playback blocks navigation to live receiving.
    await expect(d).toBeVisible();
    await expect(page.getByRole('button', { name: 'Listen with microphone', includeHidden: true })).toBeDisabled();
    await d.getByRole('button', { name: 'Cancel sound' }).click();
    await expect(d.getByTestId('sound-status')).toHaveText('Sound cancelled. Nothing more was sent.');
    await expect(page.getByRole('button', { name: 'Listen with microphone', includeHidden: true })).toBeEnabled();

    await d.getByRole('button', { name: 'Play sound' }).click();
    await expect(d.getByTestId('sound-status')).toContainText('Finished playing. This does not confirm the message arrived.', { timeout: 15_000 });
  });

  test('closing the dialog stops playback; dialog is keyboard operable and passes axe; fits at 320px', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __ctx: AudioContext[] };
      w.__ctx = [];
      const AC = window.AudioContext;
      window.AudioContext = class extends AC {
        constructor(...a: ConstructorParameters<typeof AudioContext>) {
          super(...a);
          w.__ctx.push(this);
        }
      };
    });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/chirrelay/');
    await post(page, 'Kay', 'kbd');
    const btn = card(page, 'kbd').getByRole('button', { name: 'Send by sound: check-in from Kay' });
    await btn.focus();
    await page.keyboard.press('Enter');
    const d = page.getByRole('dialog', { name: 'Send by sound' });
    await expect(d.getByRole('button', { name: 'Play sound' })).toBeVisible();
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
    const overflow = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      return [...document.querySelectorAll('dialog[open] *')].filter((el) => {
        const b = el.getBoundingClientRect();
        return b.width > 0 && (b.right > vw + 0.5 || b.left < -0.5);
      }).length;
    });
    expect(overflow).toBe(0);
    await d.getByRole('button', { name: 'Play sound' }).click();
    await expect(d.getByTestId('sound-status')).toContainText('Playing');
    await page.keyboard.press('Escape');
    await expect(d).toBeHidden();
    await expect(btn).toBeFocused();
    // The playback context was closed, so no audio continues after the dialog closes.
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __ctx: AudioContext[] }).__ctx.map((c) => c.state)))
      .toEqual(['closed']);
    // Sending ended with the dialog, so listening is allowed again.
    await go(page, 'Receive');
    const soundMode = page.getByRole('group', { name: 'Receive transport' }).getByRole('button', { name: 'Sound', exact: true });
    if (await soundMode.isVisible()) await soundMode.click();
    await expect(page.getByRole('button', { name: 'Listen with microphone' })).toBeEnabled();
  });

  test('without AudioWorklet or getUserMedia, only WAV decoding is offered', async ({ browser }) => {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => {
      delete (window as unknown as { AudioWorkletNode?: unknown }).AudioWorkletNode;
    });
    const page = await ctx.newPage();
    await page.goto('/chirrelay/');
    await go(page, 'Receive');
    await expect(page.getByTestId('no-mic')).toHaveText('Microphone listening is not available in this browser. Decode a WAV file instead.');
    await expect(page.getByRole('button', { name: 'Listen with microphone' })).toHaveCount(0);
    await page.getByText('Use a WAV file instead', { exact: true }).click();
    await expect(page.getByLabel('Decode a sound file (WAV)')).toBeEnabled();
    await ctx.close();
  });
});
