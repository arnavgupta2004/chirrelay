# Chirrelay

An offline, store-and-forward community message board that revives the bulletin board system and the acoustic modem. Built for Kiroween 2026, Resurrection category.

> **Prototype disclaimer.** Chirrelay is an experiment in community coordination. It is not a replacement for emergency services. In an emergency, call your local emergency number. Do not rely on this software for safety.

## Implemented

- Post a check-in or help request. Name: 1 to 40 characters. Message: 1 to 280 characters (an emoji counts as one), and the QR packet must be 900 bytes or less. A live counter shows both.
- Field-level validation errors. Focus moves to the first invalid field.
- Each message has a UUID and a creation time, and shows whether it was created on this device or received by QR.
- Messages are stored in the browser's IndexedDB. Adding an existing ID never overwrites it.
- **QR transfer.** Every message has a "Show QR" button that opens a dialog with the code, "Save QR image" and "Full screen". "Receive a message" scans with the camera, or reads a chosen image file in browsers without camera access or permission. Received messages can be shared again by QR.
- Imports are validated strictly. A repeated code is reported as a duplicate. A code whose ID is already stored with different content is reported as a conflict, and the stored message is kept.
- Installable web app: manifest and a service worker that caches the app shell, including the QR libraries.
- "Offline ready" indicator, shown only when a service worker controls the page and the shell files are in the cache. A separate indicator shows network status.
- All fonts, scripts, styles and assets are local. QR codes are made and read on the device. The app makes no third-party requests and sends message contents nowhere.

## QR protocol (version 1)

One QR code holds one message as UTF-8 JSON, in a single byte-mode segment, error correction level M:

```json
{"v":1,"id":"3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c","k":"help","a":"Ada","b":"Need water at 5th St.","t":"2026-12-01T10:00:00.000Z"}
```

- `v` is the version (exactly `1`), `id` a lowercase UUID v4, `k` is `checkin` or `help`, `a` the author (1 to 40 characters), `b` the body (1 to 280 characters), `t` the creation time in `YYYY-MM-DDTHH:mm:ss.sssZ` form, years 2020 to 2100.
- Only these immutable fields are sent. Local status, created/received origin and receive time stay on the device.
- Text must already be in the composer's normalized form: trimmed, no control characters except newline and tab in the body, no unpaired surrogates. Extra or missing keys are rejected. Invalid UTF-8 is rejected.
- **Size limit: 900 bytes.** Receivers check it before parsing.

Capacity, measured with the same library settings the app uses:

| Packet | Size | QR version |
| --- | --- | --- |
| Short message ("Safe at the library.") | 133 bytes | 8 (49×49 modules) |
| 40-character name, 280-character ASCII message | 430 bytes | 16 (81×81) |
| Worst-case ASCII (every character JSON-escaped) | 750 bytes | 22 (105×105) |
| Limit, e.g. name "Ada" + 262 CJK characters | 899–900 bytes | 24 (113×113) |

Every all-ASCII message the composer accepts fits. Text with emoji or non-Latin scripts can hit the byte limit before 280 characters; the composer then refuses the message and gives the byte count.

Full details: `.kiro/specs/chirrelay/design.md`, section "QR transfer".

## Verified

Automated tests, run in Chromium (Playwright) against the production build served by `vite preview`.

Board and offline shell:

- Creating a valid message; rejecting invalid input with readable errors.
- Messages kept after refresh, and after closing and reopening a page in the same browser context.
- Posting a message using only the keyboard.
- No horizontal overflow at 320 px and 1280 px.
- After one online visit, with the network disabled, the app reloads, shows stored messages, creates a new message, and keeps it after another reload. "Offline not ready" is shown when service workers are blocked.

QR transfer, using two independent browser contexts (separate storage and service workers), both loaded once and then taken offline:

- A creates a Unicode help request (accents, CJK, Arabic, an emoji ZWJ sequence). A saves the QR through the real download link. B loads that image, shows the message as "Received by QR" and "Author name not verified", keeps it after an offline reload, and re-shares it. B's QR decodes to exactly the same bytes as A's. A loading B's code reports a duplicate and keeps "Created on this device".
- Loading the same code twice reports a duplicate and leaves one copy, also after reload.
- A forged code with an existing ID and a different body reports a conflict. The original stays, also after reload.
- Rejected with a specific reason and nothing saved: plain-text QR, URL QR, version 2, bad UUID, bad timestamp, unknown type, extra field, oversize packet, image with no QR, and a file that is not an image.
- HTML in an imported author or body is shown as text. No elements are created and no script runs.
- Capacity: a 40-character name with a 280-character ASCII message, the worst-case escaped ASCII message (750 bytes), and a 262-character CJK message (899 bytes) each transfer from A to B. A 263-character CJK message (902 bytes) is refused in the composer.
- Camera: with Chromium's fake camera device playing a video of a QR code, "Scan with camera" decodes it while offline, saves the message and releases the camera. With camera permission not granted, the app says access was blocked and points to the image fallback. When `navigator.mediaDevices` is missing, only the image fallback is offered.
- The Show QR dialog opens with Enter, has focus inside, closes with Escape and returns focus to its button. "Full screen" makes the QR image the fullscreen element. The receive controls have accessible names and descriptions. At 320 px the dialog and receive panel fit with no horizontal overflow, and the QR image is about 266 px wide.

Accessibility checks:

- axe-core reports no WCAG 2.0/2.1 A or AA violations in the empty, invalid and populated states, with the QR dialog open, and after a receive error.
- A visible focus outline of at least 3 px; polite live regions for success; alerts for errors and conflicts; no transitions or animations under reduced motion.
- Color contrast is calculated from the actual CSS values (`src/lib/contrast.test.ts`). Every normal text pair is at least 6.00:1.

Unit tests (Vitest) cover validation, ID uniqueness, persistence, ordering, dedup, legacy records, the packet format, every strict-decoding rule, capacity boundaries, and import outcomes (added, duplicate, conflict).

## Limitations

- **Not tested on real phones or physical cameras.** Camera scanning was tested only with Chromium's fake camera, which feeds a perfectly sharp, steady image. Focus, glare, motion, low light, screen brightness and the 113×113 module codes near the size limit are untested with real lenses. The 5-second two-phone transfer target in the requirements is untested.
- Browser tests run only in desktop Chromium. Firefox, Safari (including iOS) and Android browsers are not tested. iPhone Safari does not support element full screen, so the "Full screen" button is hidden there by design (not verified on a device).
- Author names are not verified. Anyone can make a code with any name, and packets are not signed. The app says "Author name not verified" on received messages.
- A conflict keeps whichever copy arrived first, which may not be the genuine one.
- The first visit needs a network connection. Offline use works only after that.
- The browser can clear or evict cached files and IndexedDB data (for example, when storage is low, when site data is cleared, or in private browsing). Messages can be lost.
- No manual screen-reader testing has been done.
- The app icon is SVG only. Some platforms want PNG icons to install.

## Planned (not built yet)

- Acoustic (sound) transfer between devices
- Relay rules such as hop limits (manual QR re-sharing already lets a message travel A to B to C)
- Acknowledgements

The target demo is three disconnected devices relaying a short message. It has not been run on real devices.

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

Camera access needs a secure context: `localhost`, `127.0.0.1`, or HTTPS. To try QR transfer between two real devices, serve the build over HTTPS on your local network.

Tests:

```sh
npm test                          # unit tests
npx playwright install chromium   # once, to download the test browser
npm run test:e2e                  # builds, serves dist/ and runs browser tests
```

## Project layout

- `src/lib/message.ts`: message type, normalization and validation
- `src/lib/packet-format.ts`, `src/lib/packet.ts`: QR packet encoding and strict decoding
- `src/lib/qr.ts`: QR rendering and decoding (`qrcode`, `jsqr`, loaded on demand)
- `src/lib/receive.ts`: import outcomes and messages
- `src/lib/store.ts`: IndexedDB storage and import
- `src/lib/pwa.ts`: service worker registration, offline-ready and network status
- `src/components/QrDialog.tsx`, `src/components/ReceivePanel.tsx`: QR interface
- `public/sw.js`, `public/manifest.webmanifest`: offline shell
- `src/App.tsx`, `src/styles.css`: interface
- `e2e/`: Playwright browser tests
- `.kiro/specs/chirrelay/`: requirements, design and tasks
- `.kiro/steering/`: product and technical steering

The spec and steering documents were written in Kiro as plain files. They were not produced with Kiro's interactive spec workflow.

## License

MIT. See `LICENSE`.
