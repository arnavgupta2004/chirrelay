# Requirements: Chirrelay

Chirrelay is an offline, store-and-forward community message board inspired by bulletin board systems and acoustic modems. It is a prototype for community coordination. It is not a replacement for emergency services.

Status key: **[Implemented]** built and covered by automated tests (unit tests, and since increment 2, Playwright browser tests against the production build in Chromium). **[Future]** not built; nothing in this repo claims it works.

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

1. Each message shows its kind, creation time (in a `<time>` element), author, status, and ID.
2. An empty board shows an empty-state message.
3. Every control is reachable and operable by keyboard alone; focus is visible with at least a 3px outline.
4. Normal text has contrast of at least 4.5:1 against its background.
5. With `prefers-reduced-motion: reduce`, no transitions or animations run.
6. The layout works at 320 px width without horizontal scrolling.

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
3. Deduplication also applies to messages received by QR (increment 3). Sound and relay are future.
4. If a received message has a stored ID but different content, the stored record is kept and a conflict is reported.

## R5. QR transfer [Implemented, increment 3]

1. Every message the composer accepts encodes into a single QR code that another device decodes into an identical message (same `id`, `createdAt`, `body`, `author`, `kind`). Packet format and limits are in design.md.
2. The composer refuses a message whose UTF-8 packet is over 900 bytes and says so.
3. Received packets are validated strictly (version, field types and bounds, UUID, timestamp, type, size) and deduplicated by R4 before saving.
4. Received messages are marked as received, with no claim that the author is verified, and can be shared again by QR.
5. Receiving works by camera where the browser supports it, and by choosing an image file otherwise. Decoding happens on the device.
6. [Untested] Target: transfer of a maximum-size message in 5 seconds or less in a manual test with two phones.

## R6. Acoustic transfer [Future]

1. A message is encoded to audio and decoded on a second device with matching content.
2. A checksum rejects corrupted payloads; 0 corrupted messages are saved in a 20-trial test.
3. Target: at least 18 of 20 trials succeed at 1 m in a quiet room. This target is untested.
4. A visible, non-audio alternative (R5) remains available.

## R7. Relaying [Future]

1. A device can forward stored messages it did not author to another device.
2. A message stores a hop count; messages with a hop count above a fixed limit (to be set in design) are not forwarded.
3. Demo goal: a message created on device A appears on device C via device B with all three devices offline, with no duplicates on any device.

## R8. Acknowledgement [Future]

1. A receiving device can create an acknowledgement referencing the original `id`.
2. When the acknowledgement reaches the origin, the original message status changes from `local` or `relayed` to `acknowledged`.
3. Duplicate acknowledgements leave the status unchanged.

## Non-goals for increment 1

No accounts, servers, network sync, encryption, moderation, or emergency-service integration.
