# Requirements: Chirrelay

Chirrelay is an offline, store-and-forward community message board inspired by bulletin board systems and acoustic modems. It is a prototype for community coordination. It is not a replacement for emergency services.

Status key: **[Implemented]** built and covered by automated tests: full Chromium coverage and essential Firefox/Playwright WebKit production journeys. Owner-reported physical passes are documented separately with missing metadata. **[Future]** not built; nothing in this repo claims it works.

## Glossary

- **Message**: a check-in or help request with `id`, `kind`, `author`, `body`, `createdAt`, `status`.
- **Device**: one browser profile running Chirrelay.
- **Hop**: one transfer of a message from one device to another.

## R1. Local message creation [Implemented]

User story: As a community member, I want to post a short check-in or help request so that neighbours can see it.

1. Kind is exactly one of `checkin` or `help`.
2. `author` is 1 to 40 characters after trimming and whitespace collapsing.
3. `body` is 1 to 280 characters after trimming.
4. Control characters (other than newline in `body`) are removed before validation.
5. Invalid input creates no message, shows a field-level error next to each invalid field, and moves focus to the first invalid field.
6. Each new message gets a UUID v4 `id`. In a test of 200 generated messages, all IDs are distinct.
7. `createdAt` is an ISO 8601 UTC timestamp set at creation.
8. A new message has status `local`.
9. After a successful post, the body field clears and a status message is announced to assistive technology.

## R2. Persistence [Implemented]

1. Messages are stored in IndexedDB database `chirrelay`, object store `messages`, keyed by `id`.
2. After closing and reopening the store, 100% of previously saved messages are returned unchanged.
3. Messages are listed newest first by `createdAt`.
4. If storage cannot be opened or a write fails, the UI shows an error with `role="alert"` and keeps the user's typed text.
5. Malformed stored records are skipped when listing and never crash the UI.

## R3. Viewing and accessibility [Implemented]

1. Each message prioritizes content, kind, creation time and author. Origin and matching acknowledgement text remain explicit; full IDs, fingerprints and exact sizes are available in expandable details.
2. An empty board shows an empty-state message.
3. Every control is reachable and operable by keyboard alone; focus is visible with at least a 3px outline.
4. Normal text has contrast of at least 4.5:1 against its background.
5. With `prefers-reduced-motion: reduce`, no transitions or animations run.
6. The layout works at 320 px width without horizontal scrolling.
7. Board is the primary destination, with Board/Post/Receive/Receipts navigation. Desktop uses wide layouts; mobile shows one focused destination with reachable navigation.
8. Drafts survive destination changes. Network status and offline readiness remain separate and visible. The prototype limitation remains accessible.
9. Receive prioritizes live camera/microphone actions, with secondary image/WAV disclosures. Switching destinations or mobile transport releases capture, including late permission results. Decorations never imply live signal strength or delivery.

## R9. Offline app shell [Implemented, increment 2]

1. The production build includes a web app manifest and a service worker.
2. On install, the service worker caches every file the build emits (HTML, JS, CSS, manifest, icon). Install fails if any file fails.
3. After one successful online visit, the app reloads with network disabled and can create and read stored messages.
4. "Offline ready" is shown only when a service worker controls the page and every script, stylesheet, manifest and page URL the page loaded is in Cache Storage. Otherwise "Offline not ready" is shown.
5. Network status (online/offline) is shown separately from offline readiness.
6. All runtime requests are same-origin. No external fonts, scripts, styles or assets.
7. Limits: the first visit needs connectivity. The browser can clear or evict cached files and IndexedDB data.

## R4. Deduplication [Implemented for local store]

1. Adding a message whose `id` already exists changes nothing and reports that it was not added.
2. After adding the same ID twice, the store holds exactly 1 record and its content equals the first one added.
3. Deduplication also applies to messages received by QR (increment 3) and by sound (increment 4), across transports. Relay rules are future.
4. If a received message has a stored ID but different content, the stored record is kept and a conflict is reported.

## R5. QR transfer [Implemented, increment 3]

1. Every message the composer accepts encodes into a single QR code that another device decodes into an identical message (same `id`, `createdAt`, `body`, `author`, `kind`). Packet format and limits are in design.md.
2. The composer refuses a message whose UTF-8 packet is over 900 bytes and says so.
3. Received packets are validated strictly (version, field types and bounds, UUID, timestamp, type, size) and deduplicated by R4 before saving.
4. Received messages are marked as received, with no claim that the author is verified, and can be shared again by QR.
5. Receiving works by camera where the browser supports it, and by choosing an image file otherwise. Decoding happens on the device.
6. [Unverified] Target: transfer of a maximum-size message in 5 seconds or less in a recorded manual test with two phones.

## R6. Acoustic transfer [Implemented, increment 4: single-part, short messages]

1. A message whose acoustic packet is at most 140 bytes (ggwave's real payload limit) is encoded to an audible signal and decoded on another device into the identical message (same `id`, `createdAt`, `body`, `author`, `kind`).
2. Sound imports use the same strict validator and the same store import as QR, so a message received by sound and by QR is a duplicate, and different content under one ID is a conflict.
3. Each message and the composer explain sound eligibility in plain language, with exact byte counts in expandable details. Longer messages stay transferable by QR. Multipart sound is out of scope.
4. Audio plays only after an explicit "Play sound" action. Playback shows status and can be cancelled. Finishing playback is not reported as delivery.
5. Listening starts only after an explicit action and asks for microphone permission. The app shows listening, signal detected, received, duplicate, conflict and error states, and releases the microphone, audio context and decoder on stop, success, timeout (2 minutes) and leaving the page.
6. A device cannot send and listen by sound at the same time.
7. The exact generated signal can be saved as a WAV file, and a WAV file can be decoded instead of using the microphone. File import is labelled separately from live listening. Files are limited to 12 MB and 30 seconds, and decoding stops after 20 seconds of processing.
8. A 16-bit CRC rejects damaged or truncated packets, in addition to ggwave's own error correction.
9. [Unverified] Target: at least 18 of 20 recorded real speaker-to-microphone trials succeed at 10 to 30 cm in a quiet room.
10. A visible, non-audio alternative (R5) remains available.

## R7. Relaying [Manual sharing implemented; automatic hop rules future]

1. A device can forward stored messages it did not author to another device.
2. [Future] A hop-count protocol and automatic forwarding limits are not implemented.
3. Demo goal: a message created on device A appears on device C via device B with all three devices offline, with no duplicates on any device.

## R8. Acknowledgement receipts [Implemented; owner-reported return/persistence passes]

1. A receiving device can explicitly create a receipt with its own UUID v4 ID, the message ID, SHA-256 of canonical immutable message content, acknowledging callsign and creation time.
2. Receipts use a version-2 QR packet or, when the encoded binary packet fits 140 bytes, sound playback, WAV export, microphone or WAV import. Version-1 messages remain readable.
3. Receipts live in a separate IndexedDB store. Creating or importing one never changes immutable message content or its local status.
4. The origin shows “Acknowledgement received — callsign not verified.” only when both message ID and fingerprint match. The UI must not imply verified identity, resolved help, or guaranteed delivery.
5. Same-ID same-content receipts are duplicates; same-ID different-content receipts are conflicts and the stored receipt wins. Receipts without their original message are retained and reconciled on later message import. Wrong fingerprints never acknowledge.
6. The offline browser journey A → B → C → B → A preserves IDs across generated WAV and QR transfers. The owner reports basic physical sound, camera, acknowledgement return and persistence passes; devices, browsers, attempts and return transport were not recorded. Controlled reliability remains unverified.

## Non-goals for increment 1

No accounts, servers, network sync, encryption, moderation, or emergency-service integration.
