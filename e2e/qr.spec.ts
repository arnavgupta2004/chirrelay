import { go, importQr, importWav } from './navigation';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { decodePngFile, writeBlankPng, writeQrPng } from './qr-helpers';
import { writeFileSync } from 'node:fs';

// Every test here uses the production build (see playwright.config.ts) and independent browser contexts:
// separate IndexedDB, Cache Storage and service worker, like two devices.

async function device(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/chirrelay/');
  await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready', { timeout: 15_000 });
  return { ctx, page };
}

/** Take a device offline and prove it by reloading from the service worker cache. */
async function goOffline(d: { ctx: BrowserContext; page: Page }) {
  await d.ctx.setOffline(true);
  await d.page.reload();
  await expect(d.page.getByTestId('network-status')).toHaveText('Network: offline');
  await expect(d.page.getByRole('heading', { name: 'Chirrelay', level: 1 })).toBeVisible();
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

/** Open "Show QR" on a card, save the PNG via the real download link, close the dialog. */
async function saveQr(page: Page, body: string, info: TestInfo, name: string): Promise<string> {
  await go(page, 'Board');
  await card(page, body).getByRole('button', { name: /^Show QR/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Share by QR' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('qr-image')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('link', { name: 'Save QR image' }).click()]);
  const path = info.outputPath(name);
  await dl.saveAs(path);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  return path;
}

async function upload(page: Page, path: string) {
  await importQr(page, path);
}

const boardCount = async (page: Page) => page.locator('#board .cards > li').count();

test.describe('QR transfer between two offline devices', () => {
  test('A creates, B receives by QR image, B keeps it after reload and re-shares identical bytes', async ({ browser }, info) => {
    const A = await device(browser);
    const B = await device(browser);
    await goOffline(A);
    await goOffline(B);

    const body = 'Café ✓ 水を持っています — مرحبا 👩‍👩‍👧 need 2 jugs';
    await post(A.page, 'Zoë 张', body, 'Help request');
    await go(A.page, 'Board');
    await expect(card(A.page, body)).toContainText('Created on this device.');

    const aPng = await saveQr(A.page, body, info, 'a.png');
    const aDecoded = decodePngFile(aPng)!;
    expect(aDecoded).not.toBeNull();
    const packet = JSON.parse(aDecoded.text);
    expect(Object.keys(packet)).toEqual(['v', 'id', 'k', 'a', 'b', 't']);
    expect(packet).toMatchObject({ v: 1, k: 'help', a: 'Zoë 张', b: body });

    // B has never seen this message.
    await go(B.page, 'Board');
    await expect(card(B.page, body)).toHaveCount(0);
    await upload(B.page, aPng);
    await expect(B.page.getByTestId('receive-status')).toContainText('Received a help request from Zoë 张');
    await go(B.page, 'Board');
    const bCard = card(B.page, body);
    await expect(bCard).toBeVisible();
    await expect(bCard).toContainText('Received by QR');
    await expect(bCard).toContainText('Author name not verified.');
    await expect(bCard).toContainText(`ID ${packet.id}`);
    await expect(bCard.locator('time').first()).toHaveAttribute('datetime', packet.t);

    // Still there after reload while offline.
    await B.page.reload();
    await expect(B.page.getByTestId('network-status')).toHaveText('Network: offline');
    await go(B.page, 'Board');
    await expect(card(B.page, body)).toContainText('Received by QR');

    // B re-shares: the QR holds exactly the same bytes as A's.
    const bPng = await saveQr(B.page, body, info, 'b.png');
    const bDecoded = decodePngFile(bPng)!;
    expect(bDecoded.bytes.equals(aDecoded.bytes)).toBe(true);

    // A importing B's re-share is a duplicate, and A still shows it as created here.
    await upload(A.page, bPng);
    await expect(A.page.getByTestId('receive-status')).toContainText('You already have this message. Nothing changed.');
    await go(A.page, 'Board');
    await expect(card(A.page, body)).toContainText('Created on this device.');
    await go(A.page, 'Board');
    await expect(card(A.page, body)).toHaveCount(1);

    await A.ctx.close();
    await B.ctx.close();
  });

  test('duplicate import is harmless', async ({ browser }, info) => {
    const A = await device(browser);
    const B = await device(browser);
    await goOffline(A);
    await goOffline(B);
    await post(A.page, 'Ada', 'Dup check: library open till 6');
    const png = await saveQr(A.page, 'Dup check: library open till 6', info, 'dup.png');

    await upload(B.page, png);
    await expect(B.page.getByTestId('receive-status')).toContainText('Received a check-in from Ada');
    await upload(B.page, png);
    await expect(B.page.getByTestId('receive-status')).toContainText('You already have this message. Nothing changed.');
    await expect(B.page.getByTestId('receive-error')).toBeEmpty();
    expect(await boardCount(B.page)).toBe(1);
    await B.page.reload();
    expect(await boardCount(B.page)).toBe(1);
    await A.ctx.close();
    await B.ctx.close();
  });

  test('ID conflict keeps the existing record and reports it', async ({ browser }, info) => {
    const A = await device(browser);
    const B = await device(browser);
    await goOffline(A);
    await goOffline(B);
    const body = 'Original: shelter at school gym';
    await post(A.page, 'Ada', body, 'Help request');
    const png = await saveQr(A.page, body, info, 'orig.png');
    await upload(B.page, png);
    await go(B.page, 'Board');
    await expect(card(B.page, body)).toBeVisible();

    // Same ID, different body: a forged or corrupted copy.
    const packet = JSON.parse(decodePngFile(png)!.text);
    const forged = info.outputPath('forged.png');
    await writeQrPng(forged, JSON.stringify({ ...packet, b: 'Changed: shelter moved to the mall' }));
    await upload(B.page, forged);
    await expect(B.page.getByTestId('receive-error')).toContainText(
      'Conflict: a different message with the same ID is already on this device. The stored message was kept',
    );
    await B.page.reload();
    await go(B.page, 'Board');
    await expect(card(B.page, body)).toBeVisible();
    await go(B.page, 'Board');
    await expect(card(B.page, 'Changed: shelter moved')).toHaveCount(0);
    expect(await boardCount(B.page)).toBe(1);
    await A.ctx.close();
    await B.ctx.close();
  });
});

test.describe('malformed input is rejected and saves nothing', () => {
  const ID = '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c';
  const ok = { v: 1, id: ID, k: 'help', a: 'Ada', b: 'hi', t: '2026-12-01T10:00:00.000Z' };
  const cases: [string, string, RegExp][] = [
    ['plain text QR', 'hello world', /not a valid Chirrelay code: it does not contain Chirrelay data/],
    ['URL QR', 'https://example.com/', /does not contain Chirrelay data/],
    ['version 3', JSON.stringify({ ...ok, v: 3 }), /unsupported format version \(3\)/],
    ['bad UUID', JSON.stringify({ ...ok, id: 'not-a-uuid' }), /message ID is not a valid UUID/],
    ['bad timestamp', JSON.stringify({ ...ok, t: 'yesterday' }), /creation time is not valid/],
    ['unknown type', JSON.stringify({ ...ok, k: 'sos' }), /type is not "checkin" or "help"/],
    ['extra field', JSON.stringify({ ...ok, origin: 'created' }), /unexpected fields \(origin\)/],
    ['oversize', JSON.stringify({ ...ok, b: 'x'.repeat(1200) }), /too large \(\d+ bytes, limit 900\)/],
  ];

  test('each malformed code shows a specific reason', async ({ browser }, info) => {
    const B = await device(browser);
    await goOffline(B);
    for (const [name, text, re] of cases) {
      const path = info.outputPath(`${name.replace(/\W+/g, '-')}.png`);
      await writeQrPng(path, text);
      await upload(B.page, path);
      await expect(B.page.getByTestId('receive-error'), name).toContainText(re);
      await expect(B.page.getByTestId('receive-error'), name).toContainText('Nothing was saved.');
    }
    // An image with no QR code, and a file that is not an image.
    const blank = info.outputPath('blank.png');
    writeBlankPng(blank);
    await upload(B.page, blank);
    await expect(B.page.getByTestId('receive-error')).toContainText('No QR code was found in this image.');
    const notImage = info.outputPath('not-image.png');
    writeFileSync(notImage, 'this is not an image');
    await upload(B.page, notImage);
    await expect(B.page.getByTestId('receive-error')).toContainText('This file could not be read as an image.');

    await go(B.page, 'Board');
    await expect(B.page.getByText('No messages yet')).toBeVisible();
    await B.page.reload();
    await go(B.page, 'Board');
    await expect(B.page.getByText('No messages yet')).toBeVisible();
    await B.ctx.close();
  });

  test('HTML in an imported packet is shown as text, never parsed', async ({ browser }, info) => {
    const B = await device(browser);
    const evil = '<img src=x onerror="window.__pwned=1"><b>bold</b>';
    const path = info.outputPath('html.png');
    await writeQrPng(path, JSON.stringify({ ...ok, a: '<i>Mallory</i>', b: evil }));
    await upload(B.page, path);
    const c = card(B.page, evil);
    await go(B.page, 'Board');
    await expect(c).toBeVisible();
    await expect(c.locator('img, b, i')).toHaveCount(0);
    await expect(c).toContainText('From <i>Mallory</i>');
    expect(await B.page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await B.ctx.close();
  });
});

test.describe('capacity: every message the composer accepts transfers', () => {
  test('largest ASCII, worst-case escaped ASCII, and multibyte at the byte limit all transfer A to B', async ({ browser }, info) => {
    const A = await device(browser);
    const B = await device(browser);
    await goOffline(A);
    await goOffline(B);
    const messages: [string, string][] = [
      ['A'.repeat(40), 'W'.repeat(280)],
      ['"'.repeat(40), '\\'.repeat(280)],
      ['Ada', '水'.repeat(262)], // 899 bytes: the largest that fits with this author
    ];
    for (const [i, [author, body]] of messages.entries()) {
      await post(A.page, author, body);
      await expect(A.page.getByTestId('count')).toContainText(/QR size \d+ \/ 900 bytes/);
      const png = await saveQr(A.page, body, info, `cap-${i}.png`);
      const decoded = decodePngFile(png)!;
      expect(decoded.bytes.length).toBeLessThanOrEqual(900);
      expect(JSON.parse(decoded.text)).toMatchObject({ a: author, b: body });
      await upload(B.page, png);
      await expect(B.page.getByTestId('receive-status')).toContainText('Received a check-in');
      await go(B.page, 'Board');
      await expect(card(B.page, body)).toContainText('Received by QR');
    }
    await A.ctx.close();
    await B.ctx.close();
  });

  test('composer refuses a multibyte message over 900 bytes, naming the byte count', async ({ page }) => {
    await page.goto('/chirrelay/');
    await go(page, 'Post');
    await page.getByLabel('Name or callsign').fill('Ada');
    await page.getByLabel('Message', { exact: true }).fill('水'.repeat(263));
    await expect(page.getByTestId('count')).toContainText('QR size 902 / 900 bytes');
    await go(page, 'Post');
    await page.getByRole('button', { name: 'Post to board' }).click();
    await expect(page.getByText(/Too long to share by QR: 902 of 900 bytes/)).toBeVisible();
    await expect(page.getByLabel('Message', { exact: true })).toBeFocused();
    await go(page, 'Board');
    await expect(page.getByText('No messages yet')).toBeVisible();
  });
});

test.describe('QR controls: keyboard, labels, layout', () => {
  test('Show QR dialog is keyboard operable and returns focus', async ({ page }) => {
    await page.goto('/chirrelay/');
    await post(page, 'Kay', 'Keyboard QR');
    const btn = card(page, 'Keyboard QR').getByRole('button', { name: 'Show QR for check-in from Kay' });
    await btn.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Share by QR' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('img', { name: 'QR code containing this check-in' })).toBeVisible();
    // Focus is inside the modal dialog.
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(btn).toBeFocused();
  });

  test('receive controls have accessible names; axe passes with the dialog open and after an error', async ({ page }, info) => {
    await page.goto('/chirrelay/');
    await go(page, 'Receive');
    await expect(page.getByRole('button', { name: 'Scan with camera' })).toBeVisible();
    await page.getByText('Use a QR image instead', { exact: true }).click();
    await expect(page.getByLabel('Choose a QR image')).toHaveAccessibleDescription('A saved Chirrelay QR image or a photo of one.');
    await post(page, 'Ada', 'axe check');
    await card(page, 'axe check').getByRole('button', { name: /^Show QR/ }).click();
    await expect(page.getByTestId('qr-image')).toBeVisible();
    const scan = async (when: string) => {
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(r.violations.map((v) => `${when}: ${v.id} ${v.nodes.map((n) => n.target).join(',')}`)).toEqual([]);
    };
    await scan('dialog open');
    await page.keyboard.press('Escape');
    const blank = info.outputPath('blank.png');
    writeBlankPng(blank);
    await upload(page, blank);
    await expect(page.getByTestId('receive-error')).toContainText('No QR code');
    await scan('receive error');
  });

  test('at 320px the dialog, QR image and receive panel fit without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/chirrelay/');
    await post(page, 'A'.repeat(40), 'W'.repeat(280));
    const noOverflow = () =>
      page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const bad = [...document.querySelectorAll('body *')]
          .filter((el) => !el.classList.contains('skip'))
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && (r.right > vw + 0.5 || r.left < -0.5);
          })
          .map((el) => `${el.tagName}.${el.className}`);
        return { scrollW: document.documentElement.scrollWidth, vw, bad };
      });
    let m = await noOverflow();
    expect(m.bad).toEqual([]);
    expect(m.scrollW).toBeLessThanOrEqual(m.vw);
    await card(page, 'W'.repeat(280)).getByRole('button', { name: /^Show QR/ }).click();
    const img = page.getByTestId('qr-image');
    await expect(img).toBeVisible();
    const box = (await img.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect(box.width).toBeGreaterThan(250); // large enough to scan from a 320px screen
    m = await noOverflow();
    expect(m.bad).toEqual([]);
    await page.screenshot({ path: 'test-results/qr-dialog-320.png' });
  });

  test('Full screen shows the QR image as the fullscreen element', async ({ page }) => {
    await page.goto('/chirrelay/');
    await post(page, 'Ada', 'Fullscreen QR');
    await card(page, 'Fullscreen QR').getByRole('button', { name: /^Show QR/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Share by QR' });
    await dialog.getByRole('button', { name: 'Full screen' }).click();
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute('data-testid')))
      .toBe('qr-image');
    await page.evaluate(() => document.exitFullscreen());
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
  });

  test('without camera support only the image fallback is offered', async ({ browser }) => {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'mediaDevices', { value: undefined }));
    const page = await ctx.newPage();
    await page.goto('/chirrelay/');
    await go(page, 'Receive');
    await expect(page.getByTestId('no-camera')).toHaveText(
      'Camera scanning is not available in this browser. Choose a QR image instead.',
    );
    await expect(page.getByRole('button', { name: 'Scan with camera' })).toHaveCount(0);
    await page.getByText('Use a QR image instead', { exact: true }).click();
    await expect(page.getByLabel('Choose a QR image')).toBeEnabled();
    await ctx.close();
  });
});
