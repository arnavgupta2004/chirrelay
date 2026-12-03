# Submission essentials

The final release audit checked the repository through GitHub's API and the local checkout:

| Essential | Evidence |
| --- | --- |
| Public repository | GitHub reports `arnavgupta2004/chirrelay`, visibility `public`, `private: false` |
| Root MIT license | Tracked [LICENSE](../LICENSE); GitHub repository/license endpoints detect SPDX `MIT` |
| Root `.kiro` content | Specs, steering and the native hook are tracked; `git check-ignore` does not ignore them |
| Reproducible source/build | [Source](../src/), [package lockfile](../package-lock.json), [Pages workflow](../.github/workflows/pages.yml) and README build/test commands |
| Local assets | Tracked SVG source, 192/512 PNG icons, manifest, service worker and inline console SVG artwork |
| No-login demo | [Live HTTPS application](https://arnavgupta2004.github.io/chirrelay/) |
| Evaluation instructions | [Judge guide](judge-guide.md), [device evidence](device-test.md) and [design rationale](design.md) |
| Commit identity | Configured `arnavgupta2004`, `142645487+arnavgupta2004@users.noreply.github.com` |

`package.json` has `private: true` to prevent npm publication; it does not make the GitHub repository private.

## Incorporated work

The app incorporates ggwave 0.4.0 (MIT) for signal/WASM encoding and decoding; qrcode 1.5.4 (MIT) and its dijkstrajs 1.0.3 dependency (MIT, adapted from Dijkstar) for QR generation; jsQR 1.4.0 (Apache-2.0) for image decoding; React/React DOM and scheduler (MIT) for the UI; and idb (ISC) for IndexedDB. [Notices with license text](../public/THIRD-PARTY-NOTICES.txt) ship with the production build. ggwave's npm package lacks a license file; the notice identifies the upstream source of its MIT text.

Vite, TypeScript, Vitest, Playwright/axe, fake-indexeddb, pngjs and fast-check are development/testing tools declared in the lockfile. They are not presented as original Chirrelay algorithms. Chirrelay's message/receipt protocol, validation, storage rules and interface are in this repository. The signal and QR engines are pre-existing libraries. SVG/icon artwork is local; reviewed screenshot messages are synthetic test fixtures, not community activity.

## Actual Kiro usage

Tracked [specs](../.kiro/specs/chirrelay/) and [steering](../.kiro/steering/) are plain files. They were not produced with Kiro's interactive spec workflow. The [user-triggered native hook](../.kiro/hooks/verify-chirrelay.kiro.hook) was genuinely invoked through Kiro's **Start Hook** control; [execution evidence](kiro-verification.md) records what actually ran. [fast-check properties](../src/lib/properties.test.ts) provide reproducible fixed-seed validation.

No interactive-spec, Crew, MCP or powers usage is claimed for this repository. Model/tool availability and an installed configuration alone are not evidence of usage. No video, presentation, blog or social-post materials are included in this increment.
