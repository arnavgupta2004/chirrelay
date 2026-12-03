import { go, importQr, importWav } from './navigation';
import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import { decodePngFile, writeQrPng } from './qr-helpers';
import { decodeWavFile, writeBytesWav } from './sound-helpers';
import { decodeTransferAcoustic } from '../src/lib/transfer';
import { encodeReceipt } from '../src/lib/receipt-format';
import { encodeReceiptAcoustic } from '../src/lib/receipt-acoustic';
import { createReceipt } from '../src/lib/receipt';

const card = (page: Page, body: string) => page.locator('#board .cards > li').filter({ has: page.locator('p.msg', { hasText: body }) });
const receiptCard = (page: Page, id: string) => page.getByTestId('receipt-card').filter({ hasText: id });
async function device(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/chirrelay/');
  await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready', { timeout: 15_000 });
  await ctx.setOffline(true);
  await page.reload();
  return { ctx, page };
}
async function download(page: Page, info: TestInfo, name: string, click: () => Promise<void>) {
  const [file] = await Promise.all([page.waitForEvent('download'), click()]);
  const path = info.outputPath(name);
  await file.saveAs(path);
  return path;
}
const qrImport = importQr;
const wavImport = importWav;
async function saveQr(page: Page, target: ReturnType<typeof card>, info: TestInfo, name: string) {
  await go(page, (await target.getAttribute('data-testid')) === 'receipt-card' ? 'Receipts' : 'Board');
  await target.getByRole('button', { name: 'Show QR' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share by QR' });
  await expect(dialog.getByTestId('qr-image')).toBeVisible();
  const path = await download(page, info, name, () => dialog.getByRole('link', { name: 'Save QR image' }).click());
  await dialog.getByRole('button', { name: 'Close' }).click();
  return path;
}
async function saveWav(page: Page, target: ReturnType<typeof card>, info: TestInfo, name: string) {
  await go(page, (await target.getAttribute('data-testid')) === 'receipt-card' ? 'Receipts' : 'Board');
  await target.getByRole('button', { name: /sound/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Send by sound' });
  await expect(dialog.getByRole('link', { name: 'Save sound as WAV' })).toBeVisible();
  if (name === 'c-receipt.wav') {
    await dialog.getByRole('button', { name: 'Play sound', exact: true }).click();
    await expect(dialog.getByTestId('sound-status')).toContainText('Playing');
    await dialog.getByRole('button', { name: 'Cancel sound' }).click();
    await expect(dialog.getByTestId('sound-status')).toContainText('Sound cancelled');
  }
  const path = await download(page, info, name, () => dialog.getByRole('link', { name: 'Save sound as WAV' }).click());
  await dialog.getByRole('button', { name: 'Close' }).click();
  return path;
}

test('A → B by WAV → C by QR → receipt WAV to B → QR to A, all offline with stable IDs', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const A = await device(browser), B = await device(browser), C = await device(browser);
  try {
    const body = 'Water at library, table 2';
    await go(A.page, 'Post');
    await A.page.getByLabel('Name or callsign').fill('Ada');
    await A.page.getByLabel('Message', { exact: true }).fill(body);
    await go(A.page, 'Post');
    await A.page.getByRole('button', { name: 'Post to board' }).click();
    const aCard = card(A.page, body);
    await expect(aCard).toBeVisible();
    const messageId = (await aCard.textContent())!.match(/ID ([0-9a-f-]{36})/)![1];
    const wav = await saveWav(A.page, aCard, info, 'a-message.wav');
    const decodedWav = await decodeWavFile(wav);
    expect(decodedWav.bytes).not.toBeNull();
    expect(decodeTransferAcoustic(decodedWav.bytes!)).toMatchObject({ ok: true, type: 'message', packet: { id: messageId, body } });
    await wavImport(B.page, wav);
    await go(B.page, 'Board');
    await expect(card(B.page, body)).toContainText(`ID ${messageId}`);
    const qr = await saveQr(B.page, card(B.page, body), info, 'b-message.png');
    const messageWire = JSON.parse(decodePngFile(qr)!.text);
    expect(messageWire).toMatchObject({ v: 1, id: messageId, b: body });
    await qrImport(C.page, qr);
    await go(C.page, 'Board');
    await expect(card(C.page, body)).toContainText(`ID ${messageId}`);
    await C.page.reload();
    await go(C.page, 'Board');
    await expect(card(C.page, body)).toContainText(body);
    await card(C.page, body).getByRole('button', { name: 'Acknowledge this message' }).click();
    await C.page.getByLabel('Your callsign for acknowledgement').fill('Cam');
    await C.page.getByRole('button', { name: 'Create acknowledgement' }).click();
    const cReceipt = C.page.getByTestId('receipt-card');
    await expect(cReceipt).toHaveCount(1);
    const receiptId = (await cReceipt.textContent())!.match(/Receipt ID ([0-9a-f-]{36})/)![1];
    const ackWav = await saveWav(C.page, cReceipt, info, 'c-receipt.wav');
    const ackBytes = (await decodeWavFile(ackWav)).bytes;
    expect(decodeTransferAcoustic(ackBytes!)).toMatchObject({ ok: true, type: 'receipt', packet: { id: receiptId, messageId, author: 'Cam' } });
    await wavImport(B.page, ackWav);
    await go(B.page, 'Receipts');
    await expect(receiptCard(B.page, receiptId)).toContainText('Matches the original');
    await wavImport(B.page, ackWav);
    await expect(B.page.getByTestId('wav-status')).toContainText('already have this acknowledgement');
    await expect(B.page.getByTestId('receipt-card')).toHaveCount(1);
    const ackQr = await saveQr(B.page, receiptCard(B.page, receiptId), info, 'b-receipt.png');
    expect(JSON.parse(decodePngFile(ackQr)!.text)).toMatchObject({ v: 2, id: receiptId, k: 'receipt', m: messageId });
    await qrImport(A.page, ackQr);
    await go(A.page, 'Board');
    await expect(aCard.getByTestId('ack-matched')).toContainText('Acknowledgement received — callsign not verified.');
    await A.page.reload();
    await go(A.page, 'Board');
    await expect(card(A.page, body)).toContainText(`ID ${messageId}`);
    await go(A.page, 'Board');
    await expect(card(A.page, body).getByTestId('ack-matched')).toContainText('From Cam');
    await qrImport(A.page, ackQr);
    await expect(A.page.getByTestId('receive-status')).toContainText('already have this acknowledgement');
    await expect(A.page.getByTestId('receipt-card')).toHaveCount(1);
    await go(C.page, 'Board');
    await expect(card(C.page, body)).toContainText('Received by QR');
    await go(B.page, 'Board');
    await expect(card(B.page, body)).toContainText('Received from a sound file');
    await go(B.page, 'Receipts');
    await expect(receiptCard(B.page, receiptId)).toContainText(`Receipt ID ${receiptId}`);
  } finally { await A.ctx.close(); await B.ctx.close(); await C.ctx.close(); }
});

test('receipt before message reconciles; wrong fingerprint is retained without acknowledgement', async ({ browser }, info) => {
  const D = await device(browser);
  try {
    const message = { id: '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c', kind: 'help', author: 'Ada', body: 'Original content', createdAt: '2026-12-01T10:00:00.000Z' };
    const good = await createReceipt(message, 'Cam', new Date(message.createdAt), '9b2d6f0e-3c1a-4d8e-b7f5-2a6c9e1d4b3f');
    const wrong = { ...good, id: 'fa2d6f0e-3c1a-4d8e-b7f5-2a6c9e1d4b3f', fingerprint: (good.fingerprint[0] === '0' ? '1' : '0') + good.fingerprint.slice(1) };
    const goodPng = info.outputPath('good.png'), wrongPng = info.outputPath('wrong.png'), messagePng = info.outputPath('message.png');
    await writeQrPng(goodPng, encodeReceipt(good));
    await writeQrPng(wrongPng, encodeReceipt(wrong));
    await writeQrPng(messagePng, JSON.stringify({ v: 1, id: message.id, k: message.kind, a: message.author, b: message.body, t: message.createdAt }));
    await qrImport(D.page, wrongPng);
    await qrImport(D.page, goodPng);
    await expect(D.page.getByTestId('receipt-card')).toHaveCount(2);
    await expect(D.page.getByTestId('receipt-card').first()).toContainText('Original message not on this device yet');
    await D.page.reload();
    await qrImport(D.page, messagePng);
    await go(D.page, 'Board');
    await expect(card(D.page, message.body).getByTestId('ack-matched')).toHaveCount(1);
    await go(D.page, 'Receipts');
    await expect(receiptCard(D.page, wrong.id)).toContainText('Fingerprint does not match');
    await D.page.reload();
    await go(D.page, 'Board');
    await expect(card(D.page, message.body).getByTestId('ack-matched')).toHaveCount(1);
    const badPng = info.outputPath('bad.png');
    await writeQrPng(badPng, JSON.stringify({ ...JSON.parse(encodeReceipt(good)), id: 'bad' }));
    await qrImport(D.page, badPng);
    await expect(D.page.getByTestId('receive-error')).toContainText('receipt ID is not a valid UUID');
    const corrupted = encodeReceiptAcoustic(good);
    corrupted[33] ^= 1;
    const badWav = info.outputPath('bad.wav');
    await writeBytesWav(badWav, corrupted);
    await wavImport(D.page, badWav);
    await expect(D.page.getByTestId('wav-error')).toContainText('checksum does not match');
    await go(D.page, 'Board');
    await expect(card(D.page, message.body).getByTestId('ack-matched')).toHaveCount(1);
  } finally { await D.ctx.close(); }
});

test('oversized receipt remains QR-shareable with sound controls absent', async ({ browser }, info) => {
  const D = await device(browser);
  try {
    const message = { id: '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c', kind: 'help', author: 'Ada', body: 'Original content', createdAt: '2026-12-01T10:00:00.000Z' };
    const messagePng = info.outputPath('oversize-message.png');
    await writeQrPng(messagePng, JSON.stringify({ v: 1, id: message.id, k: message.kind, a: message.author, b: message.body, t: message.createdAt }));
    await qrImport(D.page, messagePng);
    await go(D.page, 'Board');
    await card(D.page, message.body).getByRole('button', { name: 'Acknowledge this message' }).click();
    await D.page.getByLabel('Your callsign for acknowledgement').fill('水'.repeat(23));
    await D.page.getByRole('button', { name: 'Create acknowledgement' }).click();
    const receipt = D.page.getByTestId('receipt-card');
    await expect(receipt).toContainText('Sound: too long (143 of 140 bytes). Share by QR.');
    await expect(receipt.getByRole('button', { name: /sound/i })).toHaveCount(0);
    await expect(receipt.getByRole('button', { name: 'Show QR' })).toBeVisible();
  } finally { await D.ctx.close(); }
});
