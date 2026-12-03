import { expect, test, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';
import { go, importQr, importWav } from './navigation';
import { decodePngFile, writeQrPng } from './qr-helpers';
import { decodeWavFile, writeMessageWav } from './sound-helpers';
import { decodeTransferAcoustic } from '../src/lib/transfer';
import { encodePacket } from '../src/lib/packet-format';

test.beforeAll(async ({ browser, browserName }) => {
  console.log(`Release engine: ${browserName}; version: ${browser.version()}`);
});
const boardCard = (page: Page, body: string) => page.locator('#board .cards > li').filter({ hasText: body });
async function profile(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/chirrelay/');
  await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready', { timeout: 25_000 });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready');
  return { context, page };
}
async function post(page: Page, author: string, body: string) {
  await go(page, 'Post');
  await page.getByLabel('Help request', { exact: true }).check();
  await page.getByLabel('Name or callsign').fill(author);
  await page.getByLabel('Message', { exact: true }).fill(body);
  await page.getByRole('button', { name: 'Post to board' }).click();
  const card = boardCard(page, body);
  await expect(card).toBeVisible();
  return { id: (await card.locator('.id').textContent())!.slice(3), kind: 'help', author, body, createdAt: (await card.locator('time').getAttribute('datetime'))! };
}
async function exportFile(page: Page, card: Locator, type: 'QR' | 'WAV', info: TestInfo, name: string) {
  await card.getByRole('button', { name: type === 'QR' ? /^Show QR/ : /sound/i }).click();
  const dialog = page.getByRole('dialog', { name: type === 'QR' ? 'Share by QR' : 'Send by sound' });
  const link = dialog.getByRole('link', { name: type === 'QR' ? 'Save QR image' : 'Save sound as WAV' });
  await expect(link).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  const path = info.outputPath(name); await download.saveAs(path);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  return path;
}

test('offline profiles: actual WAV message out, receipt QR back, exact content and offline reopening', async ({ browser }, info) => {
  test.setTimeout(90_000);
  const A = await profile(browser), B = await profile(browser);
  try {
    const body = 'Water at library ✓ 水';
    const message = await post(A.page, 'Zoë', body);
    const wav = await exportFile(A.page, boardCard(A.page, body), 'WAV', info, 'message.wav');
    const decoded = (await decodeWavFile(wav)).bytes;
    expect(decoded).not.toBeNull();
    expect(decodeTransferAcoustic(decoded!)).toEqual({ ok: true, type: 'message', packet: message });
    await importWav(B.page, wav);
    await expect(B.page.getByTestId('wav-status')).toContainText('Received a help request from Zoë');
    await go(B.page, 'Board');
    await expect(boardCard(B.page, body)).toContainText(`ID ${message.id}`);
    await boardCard(B.page, body).getByRole('button', { name: 'Acknowledge this message' }).click();
    await B.page.getByLabel('Your callsign for acknowledgement').fill('Cam');
    await B.page.getByRole('button', { name: 'Create acknowledgement' }).click();
    const receipt = B.page.getByTestId('receipt-card');
    await expect(receipt).toBeVisible();
    const receiptId = (await receipt.textContent())!.match(/Receipt ID ([0-9a-f-]{36})/)![1];
    const png = await exportFile(B.page, receipt, 'QR', info, 'receipt.png');
    const wire = JSON.parse(decodePngFile(png)!.text);
    expect(wire).toMatchObject({ v: 2, id: receiptId, k: 'receipt', m: message.id, a: 'Cam' });
    expect(wire.h).toMatch(/^[0-9a-f]{64}$/);
    await importQr(A.page, png);
    await go(A.page, 'Board');
    await expect(boardCard(A.page, body).getByTestId('ack-matched')).toContainText('Acknowledgement received — callsign not verified.');
    await A.page.reload();
    await expect(boardCard(A.page, body).getByTestId('ack-matched')).toContainText('From Cam');
    await B.page.reload();
    await go(B.page, 'Board'); await expect(boardCard(B.page, body)).toContainText(`ID ${message.id}`);
    await A.page.close();
    const reopened = await A.context.newPage(); await reopened.goto('/chirrelay/');
    await expect(reopened.getByTestId('offline-ready')).toHaveText('Offline ready');
    await expect(boardCard(reopened, body).getByTestId('ack-matched')).toContainText('From Cam');
  } finally { await A.context.close(); await B.context.close(); }
});

test('QR message round trip, duplicate, navigation drafts and keyboard dialogs', async ({ browser }, info) => {
  test.setTimeout(90_000);
  const A = await profile(browser), B = await profile(browser);
  try {
    await go(A.page, 'Post');
    await A.page.getByLabel('Name or callsign').fill('Draft');
    await A.page.getByLabel('Message', { exact: true }).fill('Keep this draft 🙂');
    for (const destination of ['Receive', 'Receipts', 'Board', 'Post'] as const) {
      await go(A.page, destination);
      await expect(A.page.getByRole('link', { name: destination, exact: true })).toHaveAttribute('aria-current', 'page');
    }
    await expect(A.page.getByLabel('Name or callsign')).toHaveValue('Draft');
    await expect(A.page.getByLabel('Message', { exact: true })).toHaveValue('Keep this draft 🙂');
    const body = 'Café مرحبا 水 🙂';
    const message = await post(A.page, 'Ada', body);
    const card = boardCard(A.page, body);
    const qr = await exportFile(A.page, card, 'QR', info, 'message.png');
    expect(decodePngFile(qr)!.text).toBe(encodePacket(message));
    await importQr(B.page, qr);
    await go(B.page, 'Board');
    await expect(boardCard(B.page, body)).toContainText(body);
    await expect(boardCard(B.page, body)).toContainText(`ID ${message.id}`);
    await importQr(B.page, qr);
    await expect(B.page.getByTestId('receive-status')).toContainText('already have this message');
    await go(B.page, 'Board');
    await expect(B.page.locator('#board .card')).toHaveCount(1);
    const share = card.getByRole('button', { name: /^Show QR/ });
    await share.focus(); await A.page.keyboard.press('Enter');
    await expect(A.page.getByRole('dialog', { name: 'Share by QR' })).toBeVisible();
    await A.page.keyboard.press('Escape'); await expect(share).toBeFocused();
    const sound = card.getByRole('button', { name: /^Send by sound/ });
    await sound.focus(); await A.page.keyboard.press('Enter');
    await expect(A.page.getByRole('dialog', { name: 'Send by sound' }).getByRole('link', { name: 'Save sound as WAV' })).toBeVisible();
    await A.page.keyboard.press('Escape'); await expect(sound).toBeFocused();
  } finally { await A.context.close(); await B.context.close(); }
});

test('unsupported capture and blocked workers explain limitations with usable QR/WAV fallbacks', async ({ browser }, info) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
      Object.defineProperty(window, 'AudioWorkletNode', { value: undefined, configurable: true });
    });
    const page = await context.newPage(); await page.goto('/chirrelay/');
    await expect(page.getByTestId('offline-ready')).toHaveText('Offline not ready');
    await go(page, 'Receive');
    await expect(page.getByTestId('no-camera')).toContainText('Camera scanning is not available');
    await expect(page.getByTestId('no-mic')).toContainText('Microphone listening is not available');
    const message = { id: '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c', kind: 'help', author: 'Ada', body: 'Fallback works', createdAt: '2026-12-01T10:00:00.000Z' };
    const qr = info.outputPath('fallback.png'), wav = info.outputPath('fallback.wav');
    await writeQrPng(qr, encodePacket(message)); await writeMessageWav(wav, message);
    await importQr(page, qr); await expect(page.getByTestId('receive-status')).toContainText('Received a help request');
    await importWav(page, wav); await expect(page.getByTestId('wav-status')).toContainText('already have this message');
    await go(page, 'Board'); await expect(page.locator('#board .card')).toHaveCount(1);
  } finally { await context.close(); }
});
