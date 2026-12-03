# Tasks: Chirrelay

## Increment 1: local message board

- [x] 1. Scaffold Vite + React + TypeScript project (R1)
- [x] 2. Message model and validation in `src/lib/message.ts` (R1)
- [x] 3. IndexedDB store with dedup and ordering in `src/lib/store.ts` (R2, R4)
- [x] 4. Unit tests for validation and persistence (R1, R2, R4)
- [x] 5. Mobile-first UI with empty, success, error states (R1, R2, R3)
- [x] 6. Accessible styling: focus, contrast, reduced motion (R3)
- [x] 7. README, LICENSE, steering documents

## Increment 2: browser verification and offline shell

- [x] 8. Playwright tests against the production build (`vite preview`), Chromium (R1, R2, R3)
  - Result: all browser tests pass, including 3 consecutive repeats of the full suite (42/42).
  - Covered: valid post; invalid input errors and focus; refresh; close and reopen a page in the same context; keyboard-only posting; 320 px and 1280 px with no horizontal overflow.
- [x] 9. Manifest, service worker, build-time precache list (R9)
  - Bug found and fixed: assets were missing offline. Vite marks the script and stylesheet `crossorigin`, and `vite preview` sends `Vary: Origin`, so cache lookups failed. Lookups now use `ignoreVary` (same-origin static files only).
- [x] 10. "Offline ready" and network status indicators (R9)
  - Result: the offline test disables network in Playwright, reloads, creates a message, reloads again, and reopens a page. Messages from before and during the offline period are kept. With service workers blocked, the indicator shows "Offline not ready".
- [x] 11. Accessibility checks (R3)
  - axe-core (WCAG 2.0/2.1 A and AA rules): no violations in the empty, invalid and populated states.
  - Contrast computed in `src/lib/contrast.test.ts` from the real CSS values. Lowest normal-text pair: help heading on paper, 6.00:1. Estimated-contrast comments removed.
  - Fixed: the decorative warning sign was read as part of each field's error description. It now has empty alt text.
  - Not done: no manual screen-reader testing.
- [x] 12. Test-only bug noted: `getByText(body)` matched the textarea (React mirrors its value into text content), so tests reloaded before the save finished. Tests now wait for the saved card.

## Increment 3: QR transfer (see design.md "QR transfer")

- [x] 13. Packet v1 encode/decode with strict validation and 900-byte limit; unit tests (AC1, AC2, AC6)
  - Measured: short message 133 bytes (QR version 8); 40 + 280 ASCII 430 bytes (v16); worst-case escaped ASCII 750 bytes (v22); limit 900 bytes (v24, 113×113 modules), all at error correction M.
- [x] 14. Composer enforces the packet byte limit with a live byte counter (AC2)
  - Character limits now count code points, so an emoji is one character. C1 controls and unpaired surrogates are removed.
- [x] 15. `origin`/`receivedAt` on records; `importPacket` with added/duplicate/conflict; unit tests (AC4, AC5)
- [x] 16. "Show QR" dialog with full-size image, "Save QR image" and "Full screen" (AC1, AC8)
- [x] 17. "Receive a message": camera scanning where supported, image-file fallback, all states (AC6, AC7, AC8)
- [x] 18. Browser tests (AC1 to AC8). All pass; the QR and camera specs also passed 3 consecutive repeats (42/42).
  - Two independent offline contexts: Unicode help request A to B by saved PNG, kept after reload, re-shared bytes identical, A sees a duplicate.
  - Duplicate, conflict (stored record kept), 8 malformed codes plus no-QR image and non-image file, HTML shown as text.
  - Capacity: 430, 750 and 899-byte packets transfer; 902 bytes refused in the composer.
  - Camera: Chromium fake capture device with a QR video, while offline. Permission not granted shows the fallback message. Requires the full Chromium channel; the headless shell returns NotSupportedError.
  - Keyboard: dialog opens with Enter, Escape closes it, focus returns. axe clean with the dialog open and after a receive error. 320 px fits.
  - Test bugs fixed along the way: `getByLabel('Check-in')` also matched the new "Show QR for check-in…" buttons (now exact), and the board count included header badges.

Historical at increment 3: physical checks and timing were unverified. The owner now reports basic camera QR checks passed; device/browser metadata and the 5-second target remain unrecorded/unverified.

## Increment 4: sound transfer (see design.md "Sound transfer")

- [x] 28. Spike: ggwave 0.4.0 (MIT) evaluated; API, payload limit (140 bytes, longer input silently truncated), durations and offline loading measured; PCM encode/decode round trip in Node. Result: adopted.
- [x] 29. Acoustic packet v1 (27-byte overhead, CRC-16) decoding into the QR validator; unit tests (AS1, AS3)
- [x] 30. `receivedVia` on received records (legacy received records read as QR); store and receive paths shared by QR and sound
- [x] 31. Sound eligibility and byte count in the composer and on each card; Send by sound only when it fits (AS5)
- [x] 32. "Send by sound" dialog: instructions, Play, Cancel, status, no delivery claim, "Save sound as WAV" (AS6)
- [x] 33. "Receive by sound": live microphone and separate WAV import, all states, resource release, send/listen exclusion (AS3, AS4)
- [x] 34. Microphone worklet emitted as a file; ggwave chunk and worklet precached (AS7)
- [x] 35. Third-party notices (`public/THIRD-PARTY-NOTICES.txt`) for ggwave, jsQR, qrcode, React, scheduler, idb
- [x] 36. Tests. 115 unit tests and 41 browser tests pass; the sound and microphone specs also passed 3 consecutive repeats (39/39).
  - **WAV decoding (real waveform from a file):** two offline contexts; A saves the WAV through the UI (32-bit float, 48 kHz, decoded in Node to the same packet); B decodes it, shows "Received from a sound file", keeps it after an offline reload; B re-shares by QR and A reports a duplicate; the WAV again on B is a duplicate. Unit tests also decode after 16-bit quantization, resampling to 44.1 kHz, added noise and 1 s of leading silence.
  - **Rejections:** unsupported version 2, damaged CRC, another app's ggwave payload, a 160-byte payload truncated by the library, a 1 kHz tone, silence, a non-WAV file and a 31 s file. Conflict keeps the stored message. HTML shown as text.
  - **Simulated microphone (Chromium fake audio input playing a generated 16-bit WAV, offline):** "Signal detected", then received and shown as "Received by microphone"; listening again is a duplicate; one track started and one stopped, one audio context opened and closed, on success, on Stop and on navigation. Denied permission explained. While listening, Play sound is disabled.
  - **Playback (headless Chromium audio output):** nothing starts before Play; status, Cancel, "Finished playing. This does not confirm the message arrived."; Escape closes the dialog, returns focus and closes the audio context. axe clean and no overflow at 320 px.

Historical at increment 4: sound was verified only through files and fake input. The owner now reports physical sound passed; attempts, devices, distance, volume and room conditions were not recorded. Controlled trials (task 21) remain unverified.

## Increment 5: Pages prototype

- [x] 27. Raster PNG icons (192/512), retained source artwork.
- [x] GitHub Actions Pages deployment, `/chirrelay/` scope, offline navigation and safe release updates. Live URL is in README.

## Increment 6: acknowledgement receipts

- [x] 24. Independent version-2 receipts (R8), deterministic SHA-256, separate storage and version-1 message compatibility. ID and fingerprint matching derives acknowledgement text without mutating messages.
- [x] Shared QR and acoustic controls, strict validation and exact 140-byte sound eligibility.
- [x] Three independent offline contexts: A → WAV → B → QR → C → receipt WAV → B → receipt QR → A; stable IDs/content and acknowledgement after reload.
- [x] Receipt-before-message reconciliation, duplicate/conflict handling, wrong fingerprints, malformed packets and oversize sound receipts.
- [x] Receipt simulated microphone: receipt and duplicate, offline persistence, and track/context cleanup on success, duplicate, Stop and navigation. No physical-device trial.
- [x] Four fast-check properties, 60 runs each, fixed seeds 20261201–20261204.
- [x] Native Kiro 1.0.437 user-triggered verification hook actually ran through Start Hook on December 3. Execution reported exit 0: 124 unit/property tests, 46 browser tests, production build and diff check. Evidence: `docs/kiro-verification.md`.

## Increment 7: product console design

- [x] Board-first destinations, desktop rail/wide layouts and mobile bottom navigation.
- [x] Comfortable system sans-serif text, local SVG identity and restrained amber/charcoal console styling.
- [x] Message/receipt hierarchy, expandable technical details, clear origin and unverified acknowledgement states.
- [x] Prominent capture actions and secondary file fallbacks; mobile Camera/Sound choices.
- [x] Draft preservation, visible keyboard focus, announcements, reduced motion and capture cleanup on navigation/late permission.
- [x] 124 unit/property tests and all 54 production-browser cases verified; rendered contrast and four viewport sizes checked.
- [x] 15 screenshots captured and visually reviewed. Rationale and capture index: `docs/design.md`.

## Final release verification

- [x] Owner-reported offline reload, physical sound, camera QR, acknowledgement return and persistence passes recorded separately from automation. Missing details marked "not recorded"; no success rate inferred.
- [x] Essential production journeys passed in Chromium 159.0.8154.6, Firefox 159.0 and Playwright WebKit 27.2 (three cases per engine). Real Safari/iPhone compatibility is not inferred.
- [x] Judge instructions, incorporated-library disclosure and public/MIT/tracked-file audit prepared.
- [x] Native final-implementation hook actually invoked through Start Hook: exit 0, 124 unit/property tests, 54 Chromium cases, 9 essential engine cases, build and diff check. Evidence: `docs/kiro-release-evidence.txt`.

The annotated release tag is created only after final verification, Pages deployment and live smoke checks pass.

## Remaining controlled/compatibility work

- [ ] 19. Recorded physical camera/device matrix and timed QR trials (basic camera scanning is an owner-reported pass; metadata not recorded).
- [ ] 21. Real speaker-to-microphone test: 20 trials at 10 to 30 cm in a quiet room, plus a noisy room, record results (R6.9)
- [ ] 37. Multipart sound for messages over 140 bytes
- [ ] 22. Relay hop limit (needs packet v2) (R7)
- [ ] 23. Documented physical three-device offline relay A to B to C (R7); not separately recorded in the owner's report.
- [ ] 25. Broader physical-device/mobile-browser testing (essential automated Firefox/WebKit journeys now pass).
- [ ] 26. Manual screen-reader testing (NVDA, VoiceOver, TalkBack)
