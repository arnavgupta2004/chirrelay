import { go, importQr, importWav } from './navigation';
import AxeBuilder from '@axe-core/playwright';
import { PNG } from 'pngjs';
import { expect, test, type Page } from '@playwright/test';

async function post(page: Page, name: string, body: string, kind: 'Check-in' | 'Help request' = 'Check-in') {
  await go(page, 'Post');
  await page.getByLabel(kind, { exact: true }).check();
  await go(page, 'Post');
  await page.getByLabel('Name or callsign').fill(name);
  await page.getByLabel('Message', { exact: true }).fill(body);
  await go(page, 'Post');
  await page.getByRole('button', { name: 'Post to board' }).click();
}

/** A saved message on the board. Use this, not getByText: React mirrors the textarea value into its text. */
const card = (page: Page, text: string) => page.getByRole('listitem').filter({ hasText: text });

test.describe('message board (production build)', () => {
  test('creates a valid message and shows kind, time, status, id', async ({ page }) => {
    await page.goto('/chirrelay/');
    await go(page, 'Board');
    await expect(page.getByText('No messages yet')).toBeVisible();
    await post(page, 'Ada', 'Safe at the library.');
    const card = page.getByRole('listitem').filter({ hasText: 'Safe at the library.' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('Check-in');
    await expect(card).toContainText('From Ada');
    await expect(card).toContainText('Created on this device.');
    await expect(card.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d\d-\d\dT/);
    await expect(card).toContainText(/ID [0-9a-f-]{36}/);
    await expect(page.getByTestId('notice')).toContainText('posted and saved');
    await expect(page.getByLabel('Message', { exact: true })).toHaveValue('');
  });

  test('rejects invalid input with understandable errors and focuses the first invalid field', async ({ page }) => {
    await page.goto('/chirrelay/');
    await go(page, 'Post');
    await page.getByRole('button', { name: 'Post to board' }).click();
    await expect(page.getByText('Enter your name or callsign.')).toBeVisible();
    await expect(page.getByText('Write a message.')).toBeVisible();
    await expect(page.getByLabel('Name or callsign')).toBeFocused();
    await expect(page.getByLabel('Name or callsign')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Name or callsign')).toHaveAccessibleDescription('Enter your name or callsign.');

    await go(page, 'Post');
    await page.getByLabel('Name or callsign').fill('Ada');
    await page.getByLabel('Message', { exact: true }).fill('x'.repeat(281));
    await go(page, 'Post');
    await page.getByRole('button', { name: 'Post to board' }).click();
    await expect(page.getByText('Message must be 280 characters or fewer.')).toBeVisible();
    await expect(page.getByLabel('Message', { exact: true })).toBeFocused();
    await go(page, 'Board');
    await go(page, 'Board');
    await expect(page.getByText('No messages yet')).toBeVisible();
  });

  test('keeps messages after refresh and after closing and reopening a page', async ({ context, page }) => {
    await page.goto('/chirrelay/');
    await post(page, 'Bo', 'Need water at 5th St.', 'Help request');
    await go(page, 'Board');
    await expect(card(page, 'Need water at 5th St.')).toBeVisible();

    await page.reload();
    await go(page, 'Board');
    await expect(card(page, 'Need water at 5th St.')).toBeVisible();
    await go(page, 'Board');
    await expect(card(page, 'Need water at 5th St.')).toContainText('Help request');

    await page.close();
    const page2 = await context.newPage();
    await page2.goto('/chirrelay/');
    await go(page2, 'Board');
    await expect(card(page2, 'Need water at 5th St.')).toBeVisible();
  });

  test('can be completed using only the keyboard', async ({ page }) => {
    await page.goto('/chirrelay/');
    // Navigate to Post using the real destination links, then complete the form.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to messages' })).toBeFocused();
    await expect(page.getByRole('link', { name: 'Skip to messages' })).toBeInViewport();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Board', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Post', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Post a message', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Check-in')).toBeFocused();
    await page.keyboard.press('ArrowRight'); // radio group: choose Help request
    await expect(page.getByLabel('Help request')).toBeChecked();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Name or callsign')).toBeFocused();
    await page.keyboard.type('Kay');
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Message', { exact: true })).toBeFocused();
    await page.keyboard.type('Keyboard only message');
    await page.keyboard.press('Tab');
    await expect(page.getByText('Transfer size details', { exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Post to board' })).toBeFocused();
    await page.keyboard.press('Enter');
    const card = page.getByRole('listitem').filter({ hasText: 'Keyboard only message' });
    await expect(card).toContainText('Help request');
  });

  test('focus indicator is visible on keyboard focus', async ({ page }) => {
    await page.goto('/chirrelay/');
    await go(page, 'Post');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.getByLabel('Name or callsign').focus();
    const outline = await page.getByLabel('Name or callsign').evaluate((el) => {
      const s = getComputedStyle(el);
      return { w: parseFloat(s.outlineWidth), style: s.outlineStyle };
    });
    expect(outline.style).not.toBe('none');
    expect(outline.w).toBeGreaterThanOrEqual(3);
  });
});

test.describe('layout', () => {
  for (const [label, width, height] of [['320px', 320, 640], ['desktop 1280px', 1280, 800]] as const) {
    test(`no horizontal overflow or clipping at ${label}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/chirrelay/');
      await post(page, 'A'.repeat(40), 'W'.repeat(280));
      await expect(page.getByRole('listitem').filter({ hasText: 'WWWW' })).toBeVisible();
      const m = await page.evaluate(() => {
        const de = document.documentElement;
        const vw = de.clientWidth;
        const offenders = [...document.querySelectorAll('body *')]
          // The skip link is intentionally positioned off-screen until focused.
          .filter((el) => !el.classList.contains('skip'))
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && (r.right > vw + 0.5 || r.left < -0.5);
          })
          .map((el) => el.tagName + '.' + el.className);
        return { scrollW: de.scrollWidth, vw, offenders };
      });
      expect(m.scrollW).toBeLessThanOrEqual(m.vw);
      expect(m.offenders).toEqual([]);
      await page.screenshot({ path: `test-results/layout-${width}.png`, fullPage: true });
    });
  }
});

test.describe('accessibility', () => {
  test('axe finds no violations on empty, invalid, and populated states', async ({ page }) => {
    await page.goto('/chirrelay/');
    const scan = async (when: string) => {
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(r.violations.map((v) => `${when}: ${v.id} ${v.nodes.map((n) => n.target).join(',')}`)).toEqual([]);
    };
    await scan('empty');
    await go(page, 'Post');
    await page.getByRole('button', { name: 'Post to board' }).click();
    await scan('invalid');
    await post(page, 'Ada', 'Hello board');
    await go(page, 'Board');
    await expect(card(page, 'Hello board')).toBeVisible();
    await scan('populated');
  });

  test('success is announced via a polite status region', async ({ page }) => {
    await page.goto('/chirrelay/');
    const region = page.getByTestId('notice');
    await expect(region).toHaveAttribute('role', 'status');
    await expect(region).toHaveAttribute('aria-live', 'polite');
    await expect(region).toBeEmpty();
    await post(page, 'Ada', 'Announce me');
    await expect(region).toContainText('posted and saved');
  });

  test('reduced motion disables transitions and animations', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/chirrelay/');
    await go(page, 'Post');
    const d = await page.getByRole('button', { name: 'Post to board' }).evaluate((el) => {
      const s = getComputedStyle(el);
      return { td: s.transitionDuration, ad: s.animationName };
    });
    expect(d.ad).toBe('none');
    expect(parseFloat(d.td)).toBe(0);
  });
});

test.describe('offline / PWA (production build)', () => {
  test('manifest is valid and linked', async ({ page, request }) => {
    await page.goto('/chirrelay/');
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/chirrelay/manifest.webmanifest');
    const res = await request.get('/chirrelay/manifest.webmanifest');
    const m = await res.json();
    expect(m).toMatchObject({ name: 'Chirrelay', display: 'standalone', start_url: '/chirrelay/', scope: '/chirrelay/' });
    for (const size of [192, 512]) {
      expect(m.icons).toContainEqual({ src: `icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any' });
      const icon = await request.get(`/chirrelay/icon-${size}.png`);
      expect(icon.ok()).toBe(true);
      const png = PNG.sync.read(await icon.body());
      expect([png.width, png.height]).toEqual([size, size]);
    }
    const notices = await request.get('/chirrelay/THIRD-PARTY-NOTICES.txt');
    expect(notices.ok()).toBe(true);
    expect(await notices.text()).toContain('ggwave');
  });

  test('shows Offline ready only once cached and controlled; works offline; network status is separate', async ({ context, page }) => {
    await page.goto('/chirrelay/');
    // Network indicator is independent of offline-ready.
    await expect(page.getByTestId('network-status')).toHaveText('Network: online');
    // Eventually the SW installs, claims the page, and the shell is verified in Cache Storage.
    await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready', { timeout: 15_000 });
    const verified = await page.evaluate(async () => {
      const keys = await caches.keys();
      const cache = await caches.open(keys.find((k) => k.startsWith('chirrelay-shell:/chirrelay/:'))!);
      const urls = (await cache.keys()).map((r) => new URL(r.url).pathname);
      return { controlled: !!navigator.serviceWorker.controller, urls };
    });
    expect(verified.controlled).toBe(true);
    expect(verified.urls.some((u) => u.endsWith('.js'))).toBe(true);
    expect(verified.urls.some((u) => u.endsWith('.css'))).toBe(true);

    await post(page, 'Ada', 'Saved while online');
    await go(page, 'Board');
    await expect(card(page, 'Saved while online')).toBeVisible();

    // Go offline and reload.
    await context.setOffline(true);
    await expect(page.getByTestId('network-status')).toHaveText('Network: offline');
    await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready'); // still true: separate signal
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Chirrelay' })).toBeVisible();
    await go(page, 'Board');
    await expect(card(page, 'Saved while online')).toBeVisible();
    await expect(page.getByTestId('network-status')).toHaveText('Network: offline');
    await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready');

    await post(page, 'Bo', 'Created while offline', 'Help request');
    await go(page, 'Board');
    await expect(card(page, 'Created while offline')).toBeVisible();

    await page.reload();
    await go(page, 'Board');
    await expect(card(page, 'Created while offline')).toBeVisible();
    await go(page, 'Board');
    await expect(card(page, 'Saved while online')).toBeVisible();
    await page.goto('/chirrelay/relay/check?trial=1');
    await go(page, 'Board');
    await expect(card(page, 'Created while offline')).toBeVisible();
    await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready');

    // Reopen in a fresh page, still offline.
    await page.close();
    const p2 = await context.newPage();
    await p2.goto('/chirrelay/');
    await go(p2, 'Board');
    await expect(card(p2, 'Created while offline')).toBeVisible();

    await context.setOffline(false);
    await p2.reload();
    await expect(p2.getByTestId('network-status')).toHaveText('Network: online');
  });

  test('all runtime requests are same-origin', async ({ page, baseURL }) => {
    const external: string[] = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.protocol.startsWith('http') && u.origin !== new URL(baseURL!).origin) external.push(r.url());
    });
    await page.goto('/chirrelay/');
    await page.waitForLoadState('networkidle');
    expect(external).toEqual([]);
  });
});

test.describe('offline-ready is not claimed without a service worker', () => {
  test('with service workers blocked, the indicator says not ready', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.goto('/chirrelay/');
    await expect(page.getByTestId('offline-ready')).toHaveText('Offline not ready');
    await context.close();
  });
});
