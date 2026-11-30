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

## Future design (not built)

- **QR transfer**: serialize a message as compact JSON, split into frames if needed, show as QR sequence; scan with camera. Library choice open.
- **Acoustic transfer**: audio FSK via Web Audio API with a framing header and CRC. Needs a feasibility spike before commitment.
- **Relay**: add `hops` and `receivedAt`; forward a message only if `hops` is below a limit. Receive path reuses `isMessage` and `store.add`.
- **Ack**: a separate record type referencing `messageId`, applied idempotently.
- **Offline install**: add a service worker and manifest.

## Testing

Vitest. Validation rules and store behavior (persistence across reopen, order, dedup, invalid record rejection) use `fake-indexeddb`. UI is checked manually in increment 1.
