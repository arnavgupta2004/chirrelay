import { go, importQr, importWav } from './navigation';
import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Two real build snapshots, with every chunk renamed in release 2. The server drops
// release 1's files, just as a new Pages artifact does.
test('updates preserve messages and old-tab lazy assets; failed installs keep the working release', async ({ browser }) => {
  const files = new Map<string, Buffer>();
  function collect(dir: string, prefix = '') {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) collect(join(dir, entry.name), prefix + entry.name + '/');
      else files.set(prefix + entry.name, readFileSync(join(dir, entry.name)));
    }
  }
  collect('dist');
  const names = [...files.keys()].filter((name) => name.startsWith('assets/'));
  const rename = (text: string) => {
    for (const name of names) text = text.replaceAll(name.slice(7), 'release2-' + name.slice(7));
    return text;
  };
  let release = 1;
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://localhost').pathname;
    if (!path.startsWith('/chirrelay/')) {
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end('other site');
      return;
    }
    let name = path.slice('/chirrelay/'.length) || 'index.html';
    if (release > 1 && name.startsWith('assets/')) {
      if (!name.startsWith('assets/release2-')) { res.writeHead(404).end(); return; }
      name = name.replace('assets/release2-', 'assets/');
    }
    let data = files.get(name);
    if (!data) { res.writeHead(404).end(); return; }
    if (release > 1 && /\.(js|css|html)$/.test(name)) {
      let text = rename(data.toString());
      if (name === 'sw.js') {
        text = text.replace(/const VERSION = '[^']+'/, `const VERSION = 'test-release-${release}'`);
        if (release === 3) text = text.replace('const PRECACHE = [', 'const PRECACHE = ["./missing.js",');
      }
      data = Buffer.from(text);
    }
    const type = name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css'
      : name.endsWith('.html') ? 'text/html' : name.endsWith('.png') ? 'image/png'
      : name.endsWith('.svg') ? 'image/svg+xml' : 'application/json';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(data);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const origin = `http://127.0.0.1:${address.port}`;
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${origin}/chirrelay/`);
    await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready');
    await go(page, 'Post');
    await page.getByLabel('Name or callsign').fill('Ada');
    await page.getByLabel('Message', { exact: true }).fill('Kept through release');
    await go(page, 'Post');
    await page.getByRole('button', { name: 'Post to board' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'Kept through release' })).toBeVisible();
    await page.evaluate(async () => {
      await (await caches.open('other-site-cache')).put('/other-site/', new Response('untouched'));
    });
    release = 2;
    await page.evaluate(async () => {
      const changed = new Promise<void>((resolve) => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }));
      await (await navigator.serviceWorker.getRegistration())!.update();
      await changed;
    });
    await context.setOffline(true);
    // This old tab has never loaded either lazy transport chunk before the update.
    await page.getByRole('button', { name: /^Show QR/ }).click();
    await expect(page.getByTestId('qr-image')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: /^Send by sound/ }).click();
    await expect(page.getByRole('link', { name: 'Save sound as WAV' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('listitem').filter({ hasText: 'Kept through release' })).toBeVisible();
    await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready');
    expect(await page.evaluate(async () => (await caches.match('/other-site/'))!.text())).toBe('untouched');
    // Out-of-scope navigation from a controlled client must not get Chirrelay's shell.
    const other = await page.evaluate(() => fetch('/other-site/').then((r) => r.text()).catch(() => 'offline'));
    expect(other).toBe('offline');
    await context.setOffline(false);
    release = 3;
    await page.evaluate(async () => {
      const reg = (await navigator.serviceWorker.getRegistration())!;
      const failed = new Promise<void>((resolve) => reg.addEventListener('updatefound', () => {
        const worker = reg.installing!;
        worker.addEventListener('statechange', () => { if (worker.state === 'redundant') resolve(); });
      }, { once: true }));
      await reg.update();
      await failed;
    });
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('offline-ready')).toHaveText('Offline ready');
    await expect(page.getByRole('listitem').filter({ hasText: 'Kept through release' })).toBeVisible();
    // Readiness checks the lazy chunks too, rather than just index/main/style.
    await page.evaluate(async () => {
      const cache = await caches.open('chirrelay-shell:/chirrelay/:test-release-2');
      const chunk = (await cache.keys()).find((r) => r.url.includes('ggwave-'))!;
      await cache.delete(chunk);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.getByTestId('offline-ready')).toHaveText('Offline not ready');
  } finally {
    await context.close();
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});
