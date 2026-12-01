# Chirrelay

An offline, store-and-forward community message board that revives the bulletin board system and the acoustic modem. Built for Kiroween 2026, Resurrection category.

> **Prototype disclaimer.** Chirrelay is an experiment in community coordination. It is not a replacement for emergency services. In an emergency, call your local emergency number. Do not rely on this software for safety.

## Implemented

- Post a check-in or help request. Name: 1 to 40 characters. Message: 1 to 280 characters.
- Field-level validation errors. Focus moves to the first invalid field.
- Each message has a UUID, a creation time, and a status. The only status today is "Saved on this device only".
- Messages are stored in the browser's IndexedDB. Adding an existing ID is ignored (dedup).
- Empty, loading, success and error states.
- Installable web app: manifest and a service worker that caches the app shell.
- "Offline ready" indicator, shown only when a service worker controls the page and the shell files are in the cache. A separate indicator shows network status.
- All fonts, scripts, styles and assets are local. The app makes no third-party requests.

Messages stay on the device that created them. Nothing is sent anywhere.

## Verified

Automated tests, run in Chromium (Playwright) against the production build served by `vite preview`:

- Creating a valid message through the UI.
- Rejecting invalid input with readable errors.
- Messages kept after refresh, and after closing and reopening a page in the same browser context.
- Posting a message using only the keyboard.
- No horizontal overflow at 320 px and 1280 px widths.
- Offline: after one online visit, with the network disabled, the app reloads, shows stored messages, creates a new message, and keeps it after another reload.
- "Offline not ready" is shown when service workers are blocked.
- axe-core reports no WCAG 2.0/2.1 A or AA violations in the empty, invalid and populated states.
- A visible focus outline of at least 3 px; a polite live region for success messages; no transitions or animations under reduced motion.
- Color contrast is calculated from the actual CSS values (`src/lib/contrast.test.ts`). Every normal text pair is at least 6.00:1.

Unit tests (Vitest) cover validation, ID uniqueness, persistence across reopening the database, ordering and dedup.

## Limitations

- The first visit needs a network connection. Offline use works only after that.
- The browser can clear or evict cached files and IndexedDB data (for example, when storage is low, when site data is cleared, or in private browsing). Messages can be lost.
- Browser tests run only in desktop Chromium. Firefox, Safari and real phones are not tested.
- No manual screen-reader testing has been done.
- The app icon is SVG only. Some platforms want PNG icons to install.

## Planned (not built yet)

- QR code transfer between devices
- Acoustic (sound) transfer between devices
- Relaying messages across devices
- Acknowledgements

The target demo is three disconnected devices relaying a short message. None of the planned features exist yet.

## Run locally

Requires Node.js 20 or newer.

```sh
git clone https://github.com/arnavgupta2004/chirrelay.git
cd chirrelay
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173). The service worker is only registered in the production build:

```sh
npm run build    # type-check and production build into dist/
npm run preview  # serve the production build (http://localhost:4173)
```

Tests:

```sh
npm test                          # unit tests
npx playwright install chromium   # once, to download the test browser
npm run test:e2e                  # builds, serves dist/ and runs browser tests
```

## Project layout

- `src/lib/message.ts`: message type and validation
- `src/lib/store.ts`: IndexedDB storage
- `src/lib/pwa.ts`: service worker registration, offline-ready and network status
- `public/sw.js`, `public/manifest.webmanifest`: offline shell
- `src/App.tsx`, `src/styles.css`: interface
- `e2e/`: Playwright browser tests
- `.kiro/specs/chirrelay/`: requirements, design and tasks
- `.kiro/steering/`: product and technical steering

The spec and steering documents were written in Kiro as plain files. They were not produced with Kiro's interactive spec workflow.

## License

MIT. See `LICENSE`.
