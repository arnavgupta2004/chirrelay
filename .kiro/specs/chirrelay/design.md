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
  status: 'local';     // acknowledgement is derived from separate receipts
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

## Sound transfer (increment 4)

### Spike: ggwave

- **Package:** `ggwave` 0.4.0 on npm (MIT, Copyright (c) 2020 Georgi Gerganov). Upstream `ggerganov/ggwave` is active (v0.4.3, March 2026), but npm still has 0.4.0 from July 2022. The npm build is the one bundled; upgrading would mean building the WASM ourselves.
- **Shape:** a single 154 KB Emscripten file, `ggwave.js`. The 83,370-byte WASM is embedded as a base64 data URI and instantiated from memory, so there is no `.wasm` to host and no network fetch. The Node-only `require('fs')`/`require('path')` branches are removed by the bundler. The built chunk has no `require` calls and no URLs. Embind uses `new Function` once, so a future Content-Security-Policy would need `'unsafe-eval'` or a rebuilt library.
- **API actually exported** (`emscripten.cpp`; the package README's `TxProtocolId` example is out of date): `getDefaultParameters`, `init`, `free`, `encode(instance, Uint8Array, ProtocolId, volume)`, `decode(instance, Uint8Array)`, `enableLog`/`disableLog`, `ProtocolId`, `SampleFormat`, operating-mode constants. `encode` and `decode` return views of static buffers that the next call overwrites, so the wrapper copies them out at once.
- **Measured limits** (48 kHz float, `AUDIBLE_FAST`): payloads of 1 to 140 bytes round-trip exactly, including all 256 byte values. **Payloads over 140 bytes are silently truncated to 140** (the library logs "Truncating data"), so the app refuses them before encoding. Audio length is 0.94 s for 1 byte, 4.14 s for 55 bytes, and 9.26 s for 140 bytes. Three seconds of noise decode to nothing. For a 28-byte payload the audio is 3.37 s with `AUDIBLE_NORMAL`, 2.47 s with `AUDIBLE_FAST` and 1.58 s with `AUDIBLE_FASTEST`.
- **Decision:** use ggwave with `GGWAVE_PROTOCOL_AUDIBLE_FAST`, volume 50, separate TX and RX instances, always freed.

### Acoustic packet, version 1

Binary, big-endian, at most 140 bytes:

| Bytes | Field | Notes |
| --- | --- | --- |
| 0 | header | `0xC1`: magic nibble `0xC`, version `1` in the low nibble |
| 1 | type | 0 = check-in, 1 = help |
| 2–17 | ID | 16 raw UUID bytes |
| 18–23 | creation time | milliseconds since the Unix epoch, 48-bit unsigned |
| 24 | author length | UTF-8 bytes |
| 25… | author, then body | UTF-8 |
| last 2 | CRC | CRC-16/CCITT-FALSE over all earlier bytes |

- Overhead is 27 bytes, leaving **113 bytes for author and body together**. For example, author "Ada" leaves 110 ASCII characters, 36 CJK characters (3 bytes each), or 27 emoji (4 bytes each).
- It carries the same immutable fields as the QR packet, and nothing else.
- Decoding checks the header, version, size, CRC, type byte, author length and strict UTF-8. It then **rebuilds the canonical QR packet text and runs the QR validator** (`decodePacketText`), so both transports accept exactly the same messages and produce identical `ValidPacket`s. Both then go through `store.importPacket`, so duplicates and conflicts behave the same across transports.
- A version other than 1 is reported as unsupported by the message decoder. Transfer dispatch also accepts `0xC2` receipts. A first nibble other than `0xC` is "not Chirrelay data".

### Local record

Received messages gain `receivedVia: 'qr' | 'audio-file' | 'microphone'` (local only). Received records from increment 3 have no `receivedVia` and are read as `'qr'`.

### Components

| File | Responsibility |
| --- | --- |
| `src/lib/acoustic-packet.ts` | Encode/decode the binary packet, size and eligibility, CRC. No audio. |
| `src/lib/sound.ts` | Lazy-loaded ggwave wrapper: `encodeSignal`, streaming `createDecoder`, bounded `decodeRecording`, log hook. |
| `src/lib/wav.ts` | WAV writer (32-bit float mono, the exact samples) and a bounded parser (8/16/24/32-bit PCM, 32-bit float, mono/stereo, 8 to 96 kHz, ≤ 12 MB, ≤ 30 s). |
| `src/lib/audio-io.ts` | `playSignal` (AudioBufferSource, closable) and `listen` (getUserMedia with echo cancellation, noise suppression and AGC off; AudioWorklet; decoder; 2-minute timeout; one `stop()` releases tracks, nodes, context, decoder and log hook). |
| `src/lib/mic-worklet.js` | AudioWorklet that copies microphone samples in 4096-sample batches. Emitted as a file (not inlined) so it is precached. |
| `src/components/SoundDialog.tsx` | "Send by sound": instructions, size and duration, Play / Cancel, status, "Save sound as WAV". |
| `src/components/SoundReceivePanel.tsx` | "Listen with microphone" and "Decode a sound file (WAV)", each with its own status. |

### Behaviour

- The signal is generated when the dialog opens. Nothing plays until "Play sound". Closing the dialog or leaving the page stops playback and closes the audio context. "Finished playing" says it does not confirm delivery.
- WAV files are parsed by our own code, not `decodeAudioData`, so the samples are exact and no browser resampling or codec is involved. ggwave resamples from the file's or microphone's rate internally.
- "Signal detected" comes from ggwave's own log line "Receiving sound data". "Failed to capture sound data" is shown as a retry hint, and listening continues.
- `App` tracks `sending` and `listening`. Play is disabled while listening, and Listen is disabled while sending.
- Imported text is rendered as React text nodes only, as for QR.

### Acceptance criteria

- AS1: A message's acoustic packet round-trips through ggwave PCM and through a WAV file to the identical validated packet the QR path produces (unit test, real library).
- AS2: Two independent offline browser contexts: A saves the WAV through the UI; B decodes it, persists the message, and re-shares it by QR; A reports a duplicate.
- AS3: Unsupported version, damaged CRC, foreign payload, oversized (library-truncated) payload, a tone, silence, a non-WAV file and a too-long file are each rejected with a reason and save nothing. An ID conflict keeps the stored record.
- AS4: Simulated microphone (Chromium fake audio input playing a generated signal): received offline; microphone and audio context released on success, Stop, and navigation; denied permission explained.
- AS5: Messages over 140 bytes show "too long", have no Send by sound button, and keep Show QR.
- AS6: Playback starts only on Play, can be cancelled, stops when the dialog closes, blocks listening, and does not claim delivery.
- AS7: The ggwave chunk and the worklet are in Cache Storage and work after an offline reload.

## Acknowledgement receipts (increment 6)

Message QR v1 and binary `0xC1` remain unchanged. A receipt is a separate immutable record. Its version-2 QR JSON is serialized with this exact key order:

`{"v":2,"id":"<receipt UUID v4>","k":"receipt","m":"<message UUID v4>","h":"<64 lowercase SHA-256 hex>","a":"<callsign>","t":"<ISO UTC milliseconds>"}`

No extra keys are accepted. UUIDs are lowercase v4. Callsign follows message-author normalization and the 1–40 code-point limit. Time follows the message packet's canonical UTC millisecond format and 2020–2100 range. QR uses the existing 900-byte UTF-8 cap and the same camera/image controls.

**Fingerprint:** serialize the original immutable message fields with the existing v1 `encodePacket` key order `v,id,k,a,b,t`, encode that exact JSON as UTF-8, calculate SHA-256, and render lowercase hexadecimal. It includes ID, type, author, body and creation time. It excludes local receive metadata and local status. No extra Unicode normalization is applied. Both source and received messages are already in the packet validator's canonical form.

Acoustic receipt v2 is big-endian: `0xC2` (1 byte), receipt UUID (16), message UUID (16), SHA-256 raw bytes (32), creation epoch milliseconds (6), callsign UTF-8 byte length (1), callsign bytes, CRC-16/CCITT-FALSE (2). Overhead is 74 bytes. The existing 140-byte ggwave cap leaves 66 bytes for a callsign. The app checks that exact binary size before rendering a sound control or encoding. Oversize receipts remain QR-shareable. CRC, UTF-8 and length checks precede the same receipt validator used by QR. `src/lib/transfer.ts` dispatches both wire versions into the independent message and receipt validators; QR, sound playback, WAV export/import and microphone listening reuse the same controls.

Database `chirrelay` version 2 adds an independently keyed `receipts` store and `by-messageId` index without rewriting version-1 messages. A receipt's ID is its deduplication key. Equal content is a duplicate; conflicting content under that ID is rejected. On each load and import the app compares stored receipt fingerprints against stored messages. Unmatched receipts remain stored for later reconciliation. Matching receipt text is displayed only for received receipts and does not mutate the message. A callsign is unverified, and a receipt does not mean a help request was resolved.

The installed Kiro 1.0.437 extension supports the active legacy hook format: a nonempty `version` string (required by its runtime validator), `when.type: "userTriggered"` and `then.type: "askAgent"`. `.kiro/hooks/verify-chirrelay.kiro.hook` uses `version: "1"` and asks Kiro to run `npm run verify` without committing or pushing. The CLI has no hook-run command, so native execution is attempted through Kiro's **Start Hook** control. README records execution evidence separately from the hook configuration.

## Future design (not built)

- **Multipart sound**: split longer packets into numbered frames. Not built; QR covers longer messages.
- **Relay limits**: a hop count would need a new packet version, because packet v1 is immutable content only. Manual QR re-sharing already lets a message travel A to B to C.


## Testing

### Product console pass (increment 7)

Board/Post/Receive/Receipts are focused destinations; Board is the default. Desktop has a side rail and wide card grids, while mobile has fixed bottom navigation and Camera/Sound choices within Receive. Draft state stays in App. Camera and microphone views receive an active flag; leaving their destination cancels sessions, releases capture and rejects late camera permission results. Transport packets and library limits are unchanged.

Charcoal, warm amber and local SVG arcs evoke a revived bulletin board and acoustic modem. Ordinary text uses system sans-serif; callsigns, timestamps and details use monospace. Exact IDs, fingerprints and sizes are disclosures. Matching acknowledgements remain unverified receipts, not resolution or identity proof. Status and activity come only from real app state.

See `docs/design.md` for rationale and reviewed synthetic screenshots. Verification checks rendered colours, layouts, keyboard navigation, drafts, capture cleanup, offline persistence, dialogs and the round trip. Basic physical checks are owner-reported passes; missing metadata and controlled reliability limits are in `docs/device-test.md`.

- Vitest unit tests: validation rules, and store behavior (persistence across reopen, order, dedup, invalid record rejection) using `fake-indexeddb`. Contrast ratios are computed from `styles.css`.
- Playwright (`e2e/`): the production build served by `vite preview`, in Chromium. Covers user journeys, offline behavior via `context.setOffline`, layout at 320 px and 1280 px, keyboard use, reduced motion, and axe-core scans.
- Evidence has three separate levels: actual generated waveform/file decoding, Chromium fake capture devices, and owner-reported physical checks. Metadata and controlled reliability limits are documented separately.
- `playwright.compat.config.ts` runs essential production journeys in Chromium, Firefox and Playwright WebKit; engine automation does not establish real Safari/iPhone compatibility.
