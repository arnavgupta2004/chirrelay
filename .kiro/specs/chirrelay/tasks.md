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

## Future (not started; do not describe as working)

- [ ] 13. QR transfer: encode/decode message payload, scan UI, validate and dedupe on receive (R5)
- [ ] 14. QR manual two-phone test, record results (R5)
- [ ] 15. Acoustic transfer spike: Web Audio FSK encode/decode with CRC (R6)
- [ ] 16. Acoustic 20-trial test at 1 m, record results (R6)
- [ ] 17. Relay: hop count, forward stored messages, dedupe on receive (R7)
- [ ] 18. Three-device offline demo A to B to C (R7)
- [ ] 19. Acknowledgement records and `acknowledged` status (R8)
- [ ] 20. Browser tests in Firefox and WebKit; testing on real mobile devices
- [ ] 21. Manual screen-reader testing (NVDA, VoiceOver, TalkBack)
- [ ] 22. Raster PNG icons (192/512) for broader install support
