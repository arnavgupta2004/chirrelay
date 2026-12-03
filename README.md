# Chirrelay

An offline, store-and-forward community message board that revives the bulletin board system and the acoustic modem. Built for Kiroween 2026, Resurrection category.

Test the deployed prototype at **https://arnavgupta2004.github.io/chirrelay/**. No login is needed. Wait for **Offline ready** before disconnecting. The owner reports physical-device checks passed; trial metadata was not recorded.

[Judge walkthrough](docs/judge-guide.md) · [Device evidence](docs/device-test.md) · [Design and screenshots](docs/design.md) · [Actual Kiro usage](docs/kiro-verification.md) · [Submission audit](docs/submission-audit.md)

> **Prototype disclaimer.** Chirrelay is an experiment in community coordination. It is not a replacement for emergency services. In an emergency, call your local emergency number. Do not rely on this software for safety.

## Implemented

- **Board-first console.** Board, Post, Receive and Receipts have clear navigation, with a desktop side rail and reachable mobile bottom navigation. Drafts survive destination changes. Local/received origins and matching receipts are distinct; IDs, fingerprints and exact transfer sizes sit in expandable details. See [the design and reviewed screenshots](docs/design.md).
- Post a check-in or help request. Name: 1 to 40 characters. Message: 1 to 280 characters (an emoji counts as one), and the QR packet must be 900 bytes or less. Character and sound-eligibility cues are immediate; exact byte counts are in Transfer size details.
- Field-level validation errors. Focus moves to the first invalid field. Posting returns to Board with a save announcement.
- Each message has a UUID and creation time, and shows whether it was created here or received by QR, WAV file or microphone. Full IDs and sizes are expandable details.
- Messages are stored in the browser's IndexedDB. Adding an existing ID never overwrites it.
- **QR transfer.** Board and Receipts cards have "Show QR", with image export and conditional full screen. Receive offers "Scan with camera" and a secondary "Use a QR image instead" fallback. Received packets can be shared onward.
- **Sound transfer (short messages).** Messages whose sound packet is 140 bytes or less (113 bytes for the name and message together, e.g. 110 ASCII characters with a 3-letter name) have a "Send by sound" button. It plays an audible data signal made with [ggwave](https://github.com/ggerganov/ggwave), only after you press "Play sound", and can be cancelled. "Save sound as WAV" saves the exact signal. "Receive by sound" offers **Listen with microphone** and, separately, **Decode a sound file (WAV)**. The composer and each message show whether it fits in sound; longer messages stay QR-only.
- Imports are validated strictly, by QR or sound alike. A repeated message is reported as a duplicate, also when it arrives by the other transport. A message whose ID is already stored with different content is reported as a conflict, and the stored message is kept.
- **Acknowledgement receipts.** Someone with a received message can explicitly create a receipt with a callsign. The receipt has its own ID and references the original message ID and SHA-256 fingerprint. It can be re-shared by QR or, if its actual binary packet fits 140 bytes, by sound playback/WAV; both microphone and WAV import accept it. Receipts are stored independently, including when the original message has not arrived yet. A matching received receipt is shown on the original card as **“Acknowledgement received — callsign not verified.”** Neither callsign nor help resolution is verified.
- Installable web app: manifest and a service worker that caches the app shell, including the QR libraries.
- "Offline ready" indicator, shown only when a service worker controls the page and the shell files are in the cache. A separate indicator shows network status.
- All fonts, scripts, styles and assets are local, including the ggwave WASM (embedded in its JavaScript chunk) and microphone AudioWorklet. QR codes and signals are made and decoded locally. The app does not upload message content to servers; explicit QR/sound transfers pass it nearby. Microphone audio is not recorded or stored.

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

## Sound protocol (version 1)

Sound uses ggwave 0.4.0 (MIT), protocol `AUDIBLE_FAST`, 48 kHz. ggwave carries at most **140 bytes** and silently cuts longer input to 140, so Chirrelay refuses anything longer before encoding.

The sound packet is binary and carries the same immutable fields as the QR packet:

`0xC1` (magic + version 1) · type (1 byte) · ID (16 bytes) · creation time in ms (6 bytes) · author length (1 byte) · author · body · CRC-16 (2 bytes)

That is 27 bytes of overhead, leaving **113 bytes for the name and message together**. Decoding rebuilds the QR packet and runs the same validator, so a message keeps the same ID and exact content by either transport.

| Content | Sound packet | Audio length |
| --- | --- | --- |
| Name "Ada", message "hi" | 32 bytes | 2.73 s (measured) |
| Name "Zoë", "Need 2 jugs ✓ 水 🙂" | 55 bytes | 4.14 s (measured) |
| Largest allowed | 140 bytes | 9.26 s (measured) |

With the name "Ada", the message can be up to 110 ASCII characters, 36 CJK characters or 27 emoji.

## Receipt protocol (version 2)

Message QR version 1 and acoustic `0xC1` remain compatible. A receipt QR packet uses strict JSON with key order `v,id,k,m,h,a,t`:

```json
{"v":2,"id":"9b2d6f0e-3c1a-4d8e-b7f5-2a6c9e1d4b3f","k":"receipt","m":"3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c","h":"<64 lowercase SHA-256 hex digits>","a":"Cam","t":"2026-12-01T10:05:00.000Z"}
```

`id` is the receipt UUID; `m` is the original message UUID; `h` fingerprints the original immutable message content; `a` is the acknowledging callsign; `t` is the receipt time. Fingerprint generation is deterministic: serialize the validated original message with the version-1 canonical key order `v,id,k,a,b,t`, take its UTF-8 bytes, then compute SHA-256 in lowercase hexadecimal. The fingerprint includes the original ID, kind, author, body and timestamp, but excludes local status and receive metadata. No extra Unicode normalization is applied. The receipt validator enforces lowercase UUID v4 IDs, a lowercase 64-digit digest, a normalized 1–40-character callsign, a canonical UTC millisecond time from 2020–2100, exact fields and the 900-byte QR cap.

Acoustic receipts use `0xC2`, raw receipt UUID (16 bytes), message UUID (16), SHA-256 (32), time in milliseconds (6), callsign UTF-8 byte length (1), callsign and CRC-16 (2). Overhead is **74 bytes**, leaving 66 bytes for the callsign under ggwave's 140-byte limit. Oversized sound receipts remain QR-shareable. Transport encoding and validation are separate; both imports reach the same receipt validator and IndexedDB deduplication.

The database upgrade adds a `receipts` store without rewriting messages. A receipt with the same ID and immutable fields is a duplicate; different fields under that ID are a conflict and cannot overwrite the first copy. Matching requires both original message ID and fingerprint. A wrong fingerprint cannot acknowledge a stored message. A receipt received first is retained and reconciled when the matching original message arrives. The message record never changes when receipts arrive.

## Verified

Automated tests run against the production build at `/chirrelay/`. The full existing suite uses Chromium; essential release journeys also run in Firefox and Playwright WebKit.

| Engine | Essential release cases | Scope |
| --- | --- | --- |
| Chromium 159.0.8154.6 | 3 passed | Offline profiles, actual WAV/QR, receipts, drafts, dialogs, unsupported-API fallbacks |
| Firefox 159.0 | 3 passed | Same essential production journeys |
| Playwright WebKit 27.2 | 3 passed | Same essential production journeys; not proof of real Safari/iPhone compatibility |

The full Chromium suite covers 54 cases, including simulated microphone/camera capture and broader validation/accessibility checks. `npm run verify` runs unit/property tests, that suite, all nine engine compatibility cases, build/type-check and the diff check.

The Pages increment runs all browser tests under `/chirrelay/`, verifies the PNG icons and notices, and tests two build releases with different chunk names. An old tab can still generate QR and WAV after the update, a reload keeps stored messages and loads the new release offline, an incomplete update keeps the working worker, and deleting a lazy sound chunk makes offline readiness false. Other sites' caches and requests remain outside the worker's scope.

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
- Rejected with a specific reason and nothing saved: plain-text QR, URL QR, unsupported version 3, bad UUID, bad timestamp, unknown type, extra field, oversize packet, image with no QR, and a file that is not an image.
- Version 2 is accepted only for a valid receipt; malformed version-2 receipts are rejected.
- HTML in an imported author or body is shown as text. No elements are created and no script runs.
- Capacity: a 40-character name with a 280-character ASCII message, the worst-case escaped ASCII message (750 bytes), and a 262-character CJK message (899 bytes) each transfer from A to B. A 263-character CJK message (902 bytes) is refused in the composer.
- Camera: with Chromium's fake camera device playing a video of a QR code, "Scan with camera" decodes it while offline, saves the message and releases the camera. With camera permission not granted, the app says access was blocked and points to the image fallback. When `navigator.mediaDevices` is missing, only the image fallback is offered.
- The Show QR dialog opens with Enter, has focus inside, closes with Escape and returns focus to its button. "Full screen" makes the QR image the fullscreen element. The receive controls have accessible names and descriptions. At 320 px the dialog and receive panel fit with no horizontal overflow, and the QR image is about 266 px wide.

Sound transfer has three distinct evidence levels:

1. **WAV decoding (real generated waveform, from a file).** Two independent browser contexts, both offline after one online load:
   - A posts a Unicode help request ("Água ✓ 水 🙂 at gym" from "Zoë") and saves its WAV through "Save sound as WAV". The file is 32-bit float at 48 kHz, and the real library decodes it to the same packet in Node.
   - B loads the WAV, shows "Received from a sound file" and "Author name not verified", and keeps the message after an offline reload.
   - B re-shares it by QR and A reports "You already have this message". Loading the WAV again on B is also a duplicate.
   - A forged WAV with the same ID and different text is a conflict, and the original stays.
   - Each of these is rejected with a reason and nothing saved: unsupported version 3, damaged checksum, another app's ggwave data, a 160-byte payload that the library truncated, a 1 kHz tone, silence, a non-WAV file, and a file longer than 30 s.
   - HTML in a sound message is shown as text.
   - Unit tests also decode the signal after 16-bit quantization, resampling to 44.1 kHz, added noise and leading silence.
2. **Simulated microphone.** Chromium's fake audio input plays a generated 16-bit WAV as if it were the microphone, while offline:
   - "Listen with microphone" shows "Signal detected", then receives the message as "Received by microphone". Listening again gives a duplicate.
   - Instrumented counts show one microphone track stopped and one audio context closed on success, on "Stop listening", and when leaving the page.
   - Denied permission is explained, and the WAV option stays available.
   - Changing destinations stops capture before sharing. While playing, listening remains blocked; closing the dialog releases playback and lets the user return to Receive.
   - The ggwave chunk and the worklet are in the offline cache and work after an offline reload.
3. **User-reported physical checks.** The owner reports offline reload, physical sound transfer, camera QR scanning, acknowledgement return and persistence passed. Device models, browser versions, attempts, distance, volume and return transport are **not recorded**. No automated tool operated these devices. See [the device evidence](docs/device-test.md); no success rate or comprehensive field reliability is claimed.

Playback (headless Chromium audio output): nothing plays before "Play sound"; status and "Cancel sound" work; when it ends the app says "This does not confirm the message arrived"; Escape closes the dialog, returns focus and closes the audio context. When AudioWorklet is missing, only the WAV option is offered.

Accessibility checks:

- axe-core reports no WCAG 2.0/2.1 A or AA violations in the empty, invalid and populated states, with the QR dialog open, after a receive error, and with the sound dialog open at 320 px.
- A visible focus outline of at least 3 px; polite live regions for success; alerts for errors and conflicts; no transitions or animations under reduced motion.
- Color contrast is calculated from actual CSS values and rendered foreground/background colours. Covered normal text meets 4.5:1, with input/focus boundaries at least 3:1.

Unit tests (Vitest) cover validation, ID uniqueness, persistence, ordering, dedup, legacy records, the QR and sound packet formats, every strict-decoding rule, capacity boundaries, the WAV reader and writer, real ggwave encode/decode round trips, and import outcomes (added, duplicate, conflict) across transports.

The receipt browser tests use **three independent offline contexts**: A creates a message, B receives its generated WAV, B sends its QR to C, C creates a receipt, B receives the generated receipt WAV, then B sends the same receipt by QR to A. The test checks stable IDs and exact content, matching acknowledgement after an offline reload, duplicate receipt handling, and receipt playback/cancellation. Other tests cover a receipt arriving before its message, a retained wrong fingerprint that never acknowledges, malformed QR/WAV packets, and a receipt too large for sound.

Chromium's **simulated microphone** receives a generated receipt waveform, retains it and its matching acknowledgement after an offline reload, and reports a duplicate on a second reception. Instrumentation confirms microphone tracks and audio contexts are released on receipt, duplicate, Stop, and navigation (four started, four stopped/closed). These are software tests with files and fake audio input, not physical speaker-to-microphone or camera trials.

Four bounded `fast-check` properties cover QR/acoustic packet round trips with Unicode, duplicate imports leaving records unchanged, receipt imports preserving original messages, and wrong fingerprints never matching, including receipt-before-message order. They use 60 runs each with fixed seeds `20261201`–`20261204`. Replay with `FC_SEED` and `FC_PATH` if a failure prints a shrink path.

The acknowledgement increment's full verification passed on December 3, 2026: **124 unit/property tests**, including 240 generated property cases, **46 production-browser tests**, production build/type-check, and `git diff --check`. The full suite ran through the native Kiro verification hook described below.

The product-design pass verifies all **54 production-browser cases**, including navigation, drafts, capture cleanup, offline persistence and the existing receipt round trip. Layouts at 320, 390, 768 and 1600px, all destinations and QR/sound dialogs were checked. Fifteen mobile/desktop screenshots were captured and visually reviewed; they use synthetic test content. No physical-device trial was part of this automated pass.

## Limitations

- **Basic physical sound transfer is an owner-reported pass, with metadata not recorded.** Controlled distance/noise trials, phone audio processing, Bluetooth and screen-off behavior remain unverified. The 18-of-20 target cannot be evaluated without recorded attempts.
- Sound carries one short message per transmission (140-byte packet, about 9 s at most). There is no multipart sound; longer messages need QR.
- Sound is audible and anyone nearby with Chirrelay can receive it. It is not private.
- The bundled sound library is ggwave 0.4.0 (July 2022). Its bindings use `new Function`, which a strict Content-Security-Policy would block.
- The microphone stops listening after 2 minutes. Listening needs a secure context (HTTPS or localhost), like the camera.
- **Basic camera QR scanning is an owner-reported pass, with devices/browsers not recorded.** Controlled glare/motion/low-light trials, maximum-density codes and the 5-second target remain unverified.
- Automated coverage includes Chromium, Firefox and Playwright WebKit. This does not establish broader physical-device compatibility or real Safari/iPhone behavior. The owner's browser versions were not recorded. Full screen is shown only when the browser advertises support.
- Author names are not verified. Anyone can make a code with any name, and packets are not signed. The app says "Author name not verified" on received messages.
- Acknowledging callsigns are not verified. Someone may forge a message or receipt, so an acknowledgement does not prove identity, delivery, or resolution. It only says a matching receipt was imported locally.
- A conflict keeps whichever copy arrived first, which may not be the genuine one.
- The first visit needs a network connection. Offline use works only after that.
- The browser can clear or evict cached files and IndexedDB data (for example, when storage is low, when site data is cleared, or in private browsing). Messages can be lost.
- No manual screen-reader testing has been done.

## Planned (not built yet)

- Multipart sound for longer messages
- Relay rules such as hop limits (manual QR re-sharing already lets a message travel A to B to C)

The three-context offline demo is verified in automation. A physical three-device trial was not separately documented in the owner's report.

## Deployment and device testing

GitHub Pages builds the lockfile with `npm ci` and `npm run build`, then deploys `dist/` using GitHub's Pages artifact and deployment actions. In the repository's **Settings → Pages → Build and deployment**, the source must be **GitHub Actions**. Pushes to `main` and manual workflow runs deploy the prototype; no secrets are required.

The production base, manifest start URL, and service-worker scope are `/chirrelay/`. The worker intercepts only this path and uses caches named for that scope. A release installs only when every precached file succeeds. It activates immediately and serves the new shell on reload, while retaining older assets for open tabs that still use earlier chunks. It never deletes IndexedDB messages or other apps' caches. Older shell caches accumulate until browser eviction or a user clears site data; clearing site data can also delete messages.

Follow [the device guide](docs/device-test.md) for owner-reported passes and reproducible controlled trials. Missing metadata is marked "not recorded"; future controlled-trial rows remain blank. The app is a coordination prototype, with controlled field reliability and broader mobile compatibility unverified.

PNG installation icons (192 and 512 pixels) are rasterized locally from `public/icon.svg`, matching the interface's amber signal mark and dark background. To regenerate them with the Playwright Chromium browser installed, run `node scripts/generate-icons.mjs`.

## Run locally

Requires Node.js 22.12 or newer (the workflow uses Node.js 22).

```sh
git clone https://github.com/arnavgupta2004/chirrelay.git
cd chirrelay
npm ci
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173). The service worker is only registered in the production build:

```sh
npm run build    # type-check and production build into dist/
npm run preview  # open http://localhost:4173/chirrelay/
```

Camera access needs a secure context: `localhost`, `127.0.0.1`, or HTTPS.

Tests:

```sh
npm test                          # unit tests
npx playwright install chromium firefox webkit  # once, to download test engines
npm run test:e2e                   # builds, serves /chirrelay/ and runs browser tests
npm run test:compat                # essential Chromium/Firefox/WebKit journeys
npm run verify                     # unit, both browser suites, build, diff; no commit/push/tag
```

## Project layout

- `src/lib/message.ts`: message type, normalization and validation
- `src/lib/packet-format.ts`, `src/lib/packet.ts`: QR packet encoding and strict decoding
- `src/lib/qr.ts`: QR rendering and decoding (`qrcode`, `jsqr`, loaded on demand)
- `src/lib/acoustic-packet.ts`: sound packet encoding and strict decoding
- `src/lib/receipt.ts`, `src/lib/receipt-format.ts`, `src/lib/receipt-acoustic.ts`: receipt validation, canonical encoding and compact sound packet
- `src/lib/transfer.ts`: dispatch of both packet versions into shared transport controls
- `src/lib/sound.ts`: ggwave wrapper (signal generation and decoding)
- `src/lib/wav.ts`: WAV writer and bounded reader
- `src/lib/audio-io.ts`, `src/lib/mic-worklet.js`: playback and microphone listening
- `src/components/SoundDialog.tsx`, `src/components/SoundReceivePanel.tsx`: sound interface
- `src/lib/receive.ts`: import outcomes and messages, shared by QR and sound
- `src/lib/store.ts`: IndexedDB storage and import
- `src/lib/pwa.ts`: service worker registration, offline-ready and network status
- `src/components/QrDialog.tsx`, `src/components/ReceivePanel.tsx`: QR interface
- `public/sw.js`, `public/manifest.webmanifest`: offline shell
- `src/App.tsx`, `src/styles.css`: interface
- `e2e/`: Playwright browser tests
- `.kiro/specs/chirrelay/`: requirements, design and tasks
- `.kiro/steering/`: product and technical steering
- `.kiro/hooks/verify-chirrelay.kiro.hook`: user-triggered verification prompt for Kiro's installed legacy hook format

The specs and steering documents are tracked as plain files, not products of Kiro's interactive spec workflow. The **Verify Chirrelay** hook was genuinely invoked through Kiro 1.0.437's native **Start Hook** control for the final implementation. It reported exit 0: 124 unit/property tests, 54 full Chromium cases, all 9 compatibility cases, build/type-check and diff check passed. Kiro did not edit tracked files, commit, push or tag. See [the execution record](docs/kiro-verification.md) and [captured release evidence](docs/kiro-release-evidence.txt).

Actual Kiro evidence: [specs](.kiro/specs/chirrelay/), [steering](.kiro/steering/), [native hook](.kiro/hooks/verify-chirrelay.kiro.hook), [execution record](docs/kiro-verification.md), and [fixed-seed fast-check properties](src/lib/properties.test.ts). No interactive-spec, Crew, MCP or powers usage is claimed.

## License

MIT. See `LICENSE`.

Bundled dependencies and their licenses (ggwave MIT, jsQR Apache-2.0, qrcode/dijkstrajs MIT, React/React DOM/scheduler MIT, idb ISC) are disclosed in [third-party notices](public/THIRD-PARTY-NOTICES.txt), which ship with the build. The [submission audit](docs/submission-audit.md) distinguishes incorporated libraries from Chirrelay's protocol, storage and interface work.
