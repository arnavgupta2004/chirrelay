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

## QR transfer (increment 3)

### Packet format, version 1

A packet is one UTF-8 JSON object, carried in a single QR code in byte mode. It holds only the immutable message fields. Local status, origin, receive time and UI state are never included.

```json
{"v":1,"id":"<uuid v4>","k":"checkin"|"help","a":"<author>","b":"<body>","t":"<createdAt>"}
```

| Key | Meaning | Rule |
| --- | --- | --- |
| `v` | Protocol version | Exactly the number `1`. Any other value is rejected as unsupported. |
| `id` | Message ID | Lowercase UUID v4: `xxxxxxxx-xxxx-4xxx-[89ab]xxx-xxxxxxxxxxxx`. |
| `k` | Message type | `"checkin"` or `"help"`. |
| `a` | Author | String, 1 to 40 characters, already normalized (trimmed, single spaces, no control characters, no unpaired surrogates). |
| `b` | Body | String, 1 to 280 characters, already normalized (trimmed, `\n` line breaks only, no other control characters, no unpaired surrogates). |
| `t` | Creation time | `YYYY-MM-DDTHH:mm:ss.sssZ`, must round-trip through `Date` unchanged, year 2020 to 2100. |

- Keys appear in the order shown and the object has no other keys. Senders produce this form with `JSON.stringify`. Receivers accept key order variations but reject extra or missing keys.
- "Already normalized" means running the composer's normalization on the value leaves it unchanged. A packet can only carry content the composer could have produced.
- **Size limit: 900 bytes** for the UTF-8 encoded packet. Receivers check the byte length before parsing. Every all-ASCII message the composer accepts fits, including the worst case where every character needs JSON escaping (about 750 bytes). Multibyte text can exceed the limit, so the composer computes the exact packet size and refuses messages over 900 bytes with a visible error and a live byte counter.
- QR encoding: one byte-mode segment of the UTF-8 bytes, error correction level M, 4-module quiet zone. The library picks the smallest QR version that fits.
- Receivers decode the raw QR bytes with a strict UTF-8 decoder (`fatal: true`), so invalid UTF-8 is rejected rather than replaced.

### Import rules

1. Reject by reason: not a Chirrelay code (not JSON / not an object), unsupported version, too large, or a named invalid field.
2. Look up the ID in one read-write transaction:
   - Not stored: save it with `origin: 'received'` and `receivedAt`.
   - Stored with the same `k`, `a`, `b`, `t`: duplicate. Nothing changes.
   - Stored with different content: conflict. The stored record is kept unchanged and the user is told.
3. Imported text is rendered only as React text nodes. Author and body use `unicode-bidi: isolate` so right-to-left override characters cannot spill into surrounding UI text.
4. Received messages can be shown as QR again. The re-shared packet is byte-identical to the original.

### Local record

`Message` gains `origin: 'created' | 'received'` and, for received messages, `receivedAt`. Records saved before increment 3 have no `origin` and are read as `created`. No IndexedDB schema change is needed.

The UI says "Received by QR" and "Author name not verified" for received messages. Packets are not signed, so anyone can make a packet with any author name.

### Components

| File | Responsibility |
| --- | --- |
| `src/lib/packet.ts` | `encodePacket`, `packetBytes`, `decodePacket` (strict validation). No React, no QR library. |
| `src/lib/qr.ts` | Lazy-loaded wrappers: render a packet to a PNG data URL (`qrcode`), decode `ImageData` to bytes (`jsqr`). |
| `src/lib/store.ts` | `importPacket` returning `added`, `duplicate` or `conflict`. |
| `src/components/QrDialog.tsx` | Modal `<dialog>` with a full-width QR image, "Save image" download link and Close. |
| `src/components/ReceivePanel.tsx` | Camera scanning (only shown when `getUserMedia` exists) and an image-file fallback, with permission, scanning, invalid, duplicate, conflict and success states. |

Decoding happens on the device. Message content is never sent to a server.

### Acceptance criteria

- AC1: Every message the composer accepts produces a QR code that decodes back to the identical packet. Tested with the largest ASCII message, the worst-case escaped ASCII message, and multibyte messages at the byte limit.
- AC2: The composer rejects messages whose packet is over 900 bytes, with a message that names the byte count.
- AC3: Two independent browser contexts, both offline after one online load: a message created in A and transferred by QR image to B is shown in B as received, survives a reload in B, and B's re-shared QR decodes to the same bytes as A's.
- AC4: Importing the same packet again reports a duplicate and leaves one copy.
- AC5: A packet with a stored ID but different content reports a conflict and leaves the stored message unchanged.
- AC6: Malformed input (non-Chirrelay QR, wrong version, bad UUID, bad timestamp, unknown type, oversize, image with no QR) is rejected with a specific reason and saves nothing.
- AC7: Camera scanning decodes a code from a camera stream (tested with Chromium's fake camera device), and a denied permission shows the image-upload fallback message.
- AC8: New controls are keyboard operable, labelled, and usable at 320 px.

## Future design (not built)

- **Acoustic transfer**: audio FSK via Web Audio API with a framing header and CRC. Needs a feasibility spike before commitment.
- **Relay limits**: a hop count would need a new packet version, because packet v1 is immutable content only. Manual QR re-sharing already lets a message travel A to B to C.
- **Ack**: a separate record type referencing `messageId`, applied idempotently.


## Testing

- Vitest unit tests: validation rules, and store behavior (persistence across reopen, order, dedup, invalid record rejection) using `fake-indexeddb`. Contrast ratios are computed from `styles.css`.
- Playwright (`e2e/`): the production build served by `vite preview`, in Chromium. Covers user journeys, offline behavior via `context.setOffline`, layout at 320 px and 1280 px, keyboard use, reduced motion, and axe-core scans.
