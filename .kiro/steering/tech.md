# Technical conventions

- Stack: Vite, React, TypeScript (strict). Storage: IndexedDB through `idb`. Tests: Vitest with `fake-indexeddb`.
- No backend and no runtime network calls. No external fonts or CDNs.
- Domain logic lives in `src/lib` and must not import React. UI lives in `src/`.
- Validate all message input with `validateInput` / `isMessage` before storing, including future received data.
- Message IDs are UUIDs and are the dedup key. Never overwrite an existing record.
- Render user text as React text nodes only. Never use `dangerouslySetInnerHTML`.
- Commands: `npm run dev`, `npm test`, `npm run test:e2e`, `npm run build`. All must pass before commit, along with `git diff --check`.
- Browser tests run against the production build, not the dev server. In tests, find saved messages by their board card (`listitem`), not `getByText`, because React mirrors the textarea value into its text.
- Offline shell: `public/sw.js` gets its precache list injected at build time. If you add a runtime asset, it must be emitted into `dist/` so it is precached. Lazy-loaded chunks (the QR libraries) are included automatically.
- QR packets: change the format only by adding a new version (`v`). Decoding must stay strict; any new transport must go through `decodePacketBytes` and `store.importPacket`.
- Camera browser tests (`e2e/camera.spec.ts`) use the full Chromium channel with a fake capture device. The default headless shell rejects `getUserMedia`.
- Keep `.kiro/` tracked in Git. Do not commit `node_modules/` or `dist/`.
- Specs in `.kiro/specs/chirrelay/` are the source of truth. Update them with the code.
- Small commits, imperative messages.
