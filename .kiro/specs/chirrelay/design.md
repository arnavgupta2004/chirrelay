# Design: Chirrelay

## Overview

A static single-page app (Vite, React, TypeScript). No backend. All data lives in the browser's IndexedDB. The domain logic is plain TypeScript in `src/lib` with no React dependency, so future transports can reuse it.

## Components (increment 1, implemented)

| File | Responsibility |
| --- | --- |
| `src/lib/message.ts` | `Message` type, `validateInput`, `createMessage`, `isMessage` guard. |
| `src/lib/store.ts` | `MessageStore`: open IndexedDB (via `idb`), `add` (dedupe by ID), `list` (newest first), `count`. |
| `src/App.tsx` | Form, board, loading/empty/success/error states. |
| `src/styles.css` | Bulletin-board and radio-panel styling; focus, contrast, reduced motion. |

## Data model

```ts
interface Message {
  id: string;          // crypto.randomUUID()
  kind: 'checkin' | 'help';
  author: string;      // 1..40
  body: string;        // 1..280
  createdAt: string;   // ISO 8601 UTC
  status: 'local';     // later: 'relayed' | 'acknowledged'
}
```

IndexedDB: database `chirrelay`, version 1, store `messages` with keyPath `id` and index `by-createdAt`.

## Key decisions

- **ID-based dedup.** `add` reads and writes in one readwrite transaction, so concurrent tabs cannot create duplicates. Existing records are never overwritten, so a later copy cannot alter content.
- **Validate at the boundary.** `isMessage` is checked on write and on read, so future QR or audio input goes through the same gate.
- **System fonts, no network assets.** The app must load offline once installed or cached.
- **Single status value for now.** Statuses are added only when the feature that sets them exists.

## Error handling

- Storage open failure: board shows an alert; posting is refused with an explanatory error.
- Write failure: alert shown, form text kept.
- Invalid stored record: skipped on list.

## Offline shell (increment 2, implemented)

- `public/sw.js` is copied to `dist/`. A small Vite plugin (`vite.config.ts`) then writes the list of emitted files and a content hash into it after the build. The hash names the cache (`chirrelay-shell-<hash>`), so each new build installs a fresh cache and removes the old ones.
- Install uses `cache.addAll`, so it fails if any file fails. Then `skipWaiting` and `clients.claim` let the first visit become controlled without a second reload.
- Fetch: same-origin GET only, cache first, falling back to the network. Navigations fall back to the cached `index.html`. Lookups use `ignoreVary` because `vite preview` sends `Vary: Origin` and the `crossorigin` script and stylesheet requests carry an `Origin` header.
- `src/lib/pwa.ts` reports "Offline ready" only if `navigator.serviceWorker.controller` is set and every page, script, stylesheet and manifest URL the document uses is in Cache Storage. Network status comes from `navigator.onLine` and `online`/`offline` events, and is shown separately.
- `base: './'` keeps all URLs relative, so the build also works from a subpath.

## Future design (not built)

- **QR transfer**: serialize a message as compact JSON, split into frames if needed, show as QR sequence; scan with camera. Library choice open.
- **Acoustic transfer**: audio FSK via Web Audio API with a framing header and CRC. Needs a feasibility spike before commitment.
- **Relay**: add `hops` and `receivedAt`; forward a message only if `hops` is below a limit. Receive path reuses `isMessage` and `store.add`.
- **Ack**: a separate record type referencing `messageId`, applied idempotently.


## Testing

- Vitest unit tests: validation rules, and store behavior (persistence across reopen, order, dedup, invalid record rejection) using `fake-indexeddb`. Contrast ratios are computed from `styles.css`.
- Playwright (`e2e/`): the production build served by `vite preview`, in Chromium. Covers user journeys, offline behavior via `context.setOffline`, layout at 320 px and 1280 px, keyboard use, reduced motion, and axe-core scans.
