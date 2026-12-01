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

Not verified: real phones, physical cameras, and the 5-second transfer target (R5.6). See task 19.

## Future (not started; do not describe as working)

- [ ] 19. QR manual test between two real phones with real cameras, record results (R5)
- [ ] 20. Acoustic transfer spike: Web Audio FSK encode/decode with CRC (R6)
- [ ] 21. Acoustic 20-trial test at 1 m, record results (R6)
- [ ] 22. Relay hop limit (needs packet v2) (R7)
- [ ] 23. Three-device offline demo A to B to C on real devices (R7)
- [ ] 24. Acknowledgement records and `acknowledged` status (R8)
- [ ] 25. Browser tests in Firefox and WebKit; testing on real mobile devices
- [ ] 26. Manual screen-reader testing (NVDA, VoiceOver, TalkBack)
- [ ] 27. Raster PNG icons (192/512) for broader install support