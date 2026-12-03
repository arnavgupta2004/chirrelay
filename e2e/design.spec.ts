import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { go, importQr } from './navigation';
import { decodePngFile, writeQrPng } from './qr-helpers';
import { createReceipt } from '../src/lib/receipt';
import { encodeReceipt } from '../src/lib/receipt-format';
import { encodePacket } from '../src/lib/packet-format';
import { contrastRatio } from '../src/lib/contrast';

async function post(page: Page, author: string, body: string) {
  await go(page, 'Post');
  await page.getByLabel('Name or callsign').fill(author);
  await page.getByLabel('Message', { exact: true }).fill(body);
  await page.getByRole('button', { name: 'Post to board' }).click();
  await expect(page.locator('#board .card').filter({ hasText: body })).toBeVisible();
}
async function axe(page: Page) {
  const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) }))).toEqual([]);
}
async function layout(page: Page) {
  const result = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return { width, scroll: document.documentElement.scrollWidth, clipped: [...document.querySelectorAll('body *')].filter((el) => !el.classList.contains('skip')).filter((el) => {
      const r = el.getBoundingClientRect(); return r.width > 0 && (r.left < -.5 || r.right > width + .5);
    }).map((el) => el.tagName + '.' + el.className) };
  });
  expect(result.scroll).toBeLessThanOrEqual(result.width);
  expect(result.clipped).toEqual([]);
}
async function renderedContrast(page: Page) {
  const pairs = await page.evaluate(() => {
    const rgb = (value: string) => '#' + value.match(/\d+/g)!.slice(0, 3).map((v) => Number(v).toString(16).padStart(2, '0')).join('');
    return [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => el.getBoundingClientRect().width > 0 && [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())).map((el) => {
      let background: Element | null = el;
      while (background && getComputedStyle(background).backgroundColor === 'rgba(0, 0, 0, 0)') background = background.parentElement;
      return { text: el.textContent!.slice(0, 50), foreground: rgb(getComputedStyle(el).color), background: rgb(getComputedStyle(background || document.body).backgroundColor) };
    });
  });
  const failing = pairs.filter((pair) => contrastRatio(pair.foreground, pair.background) < 4.5);
  expect(failing).toEqual([]);
}

test('Board first, focused destinations, draft preservation and accessible keyboard navigation', async ({ page }) => {
  await page.goto('/chirrelay/');
  await expect(page.getByRole('link', { name: 'Board', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('No messages yet.')).toBeVisible();
  await go(page, 'Post');
  await page.getByLabel('Name or callsign').fill('Draft');
  await page.getByLabel('Message', { exact: true }).fill('Keep this draft ✓');
  await page.getByLabel('Help request', { exact: true }).check();
  for (const destination of ['Receive', 'Receipts', 'Board'] as const) {
    await go(page, destination);
    await expect(page.locator('#post')).toBeHidden();
    await expect(page.getByTestId('network-status')).toBeVisible();
    await expect(page.getByTestId('offline-ready')).toBeVisible();
    await axe(page);
  }
  const postLink = page.getByRole('navigation').getByRole('link', { name: 'Post', exact: true });
  await postLink.focus(); await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Post a message', exact: true })).toBeFocused();
  await expect(page.getByLabel('Name or callsign')).toHaveValue('Draft');
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('Keep this draft ✓');
  await expect(page.getByLabel('Help request', { exact: true })).toBeChecked();
  await axe(page);
  await page.getByRole('button', { name: 'Post to board' }).click();
  await expect(page.locator('#board .card')).toContainText('Keep this draft ✓');
  await expect(page.locator('#post')).toBeHidden();
});

for (const width of [320, 390, 768, 1600]) {
  test(`all destinations fit at ${width}px and use rendered AA colours`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/chirrelay/');
    await post(page, 'A'.repeat(40), 'W'.repeat(280));
    for (const destination of ['Board', 'Post', 'Receive', 'Receipts'] as const) {
      await go(page, destination);
      await layout(page);
      await renderedContrast(page);
      if (destination === 'Receive' && width <= 800) {
        await page.getByRole('group', { name: 'Receive transport' }).getByRole('button', { name: 'Sound', exact: true }).click();
        await layout(page); await renderedContrast(page);
      }
      for (const nav of await page.getByRole('navigation').getByRole('link').all()) {
        const rect = await nav.boundingBox(); expect(rect!.height).toBeGreaterThanOrEqual(48);
      }
    }
  });
}

test('mobile and desktop visual review fixtures: empty, local/received, acknowledgement, Receive and dialogs', async ({ browser }, info) => {
  test.setTimeout(60_000);
  // Keep reviewed historical captures stable during verification; refresh explicitly.
  const output = resolve(process.env.CHIRRELAY_REFRESH_SCREENSHOTS === '1' ? 'docs/screenshots/design' : 'test-results/design-screenshots');
  mkdirSync(output, { recursive: true });
  // Synthetic data created through actual UI/QR imports, not seeded production activity.
  for (const [label, width, height] of [['mobile', 390, 844], ['desktop', 1600, 1000]] as const) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    try {
      const page = await ctx.newPage();
      await page.goto('/chirrelay/');
      await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready', { timeout: 15_000 });
      const capture = async (name: string) => {
        if (!(await page.getByRole('dialog').isVisible())) await page.evaluate(() => window.scrollTo(0, 0));
        await layout(page); await axe(page);
        await page.screenshot({ path: `${output}/${label}-${name}.png` });
      };
      await capture('empty-board');
      const body = 'Safe at the community library. Doors open until 8.';
      await post(page, 'Ada', body);
      const local = page.locator('#board .card').filter({ hasText: body });
      await local.getByRole('button', { name: /^Show QR/ }).click();
      await expect(page.getByTestId('qr-image')).toBeVisible();
      const [qr] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Save QR image' }).click()]);
      const localPng = info.outputPath(`${label}-local.png`); await qr.saveAs(localPng);
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
      const packet = JSON.parse(decodePngFile(localPng)!.text);
      const message = { id: packet.id, kind: packet.k, author: packet.a, body: packet.b, createdAt: packet.t };
      const remote = { id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', kind: 'help', author: 'Mira', body: 'Can someone bring drinking water to the north entrance?', createdAt: new Date().toISOString() };
      const remotePng = info.outputPath(`${label}-remote.png`); await writeQrPng(remotePng, encodePacket(remote));
      await importQr(page, remotePng); await go(page, 'Board'); await capture('populated-board');
      if (label === 'mobile') { await local.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${output}/mobile-populated-board-scroll.png` }); }
      const receipt = await createReceipt(message, 'Noor');
      const receiptPng = info.outputPath(`${label}-receipt.png`); await writeQrPng(receiptPng, encodeReceipt(receipt));
      await importQr(page, receiptPng); await go(page, 'Board');
      await expect(local.getByTestId('ack-matched')).toBeVisible();
      await capture('acknowledgement');
      if (label === 'mobile') { await local.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${output}/mobile-acknowledgement-scroll.png` }); }
      await go(page, 'Receive');
      for (const fallback of await page.locator('.upload-fallback[open]').all()) await fallback.locator('summary').click();
      await capture('receive');
      if (label === 'mobile') {
        await page.getByRole('group', { name: 'Receive transport' }).getByRole('button', { name: 'Sound', exact: true }).click();
        await capture('receive-sound');
      }
      await go(page, 'Board');
      await local.getByRole('button', { name: /^Show QR/ }).click();
      await expect(page.getByTestId('qr-image')).toBeVisible(); await capture('qr-dialog');
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
      await local.getByRole('button', { name: /^Send by sound/ }).click();
      await expect(page.getByRole('link', { name: 'Save sound as WAV' })).toBeVisible(); await capture('sound-dialog');
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    } finally { await ctx.close(); }
  }
});
