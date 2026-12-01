# Technical conventions

- Stack: Vite, React, TypeScript (strict). Storage: IndexedDB through `idb`. Tests: Vitest with `fake-indexeddb`.
- No backend and no runtime network calls. No external fonts or CDNs.
- Domain logic lives in `src/lib` and must not import React. UI lives in `src/`.
- Validate all message input with `validateInput` / `isMessage` before storing, including future received data.
- Message IDs are UUIDs and are the dedup key. Never overwrite an existing record.
- Render user text as React text nodes only. Never use `dangerouslySetInnerHTML`.
- Commands: `npm run dev`, `npm test`, `npm run test:e2e`, `npm run build`. All must pass before commit, along with `git diff --check`.
- Browser tests run against the production build, not the dev server. In tests, find saved messages by their board card (`listitem`), not `getByText`, because React mirrors the textarea value into its text.
- Offline shell: `public/sw.js` gets its precache list injected at build time. If you add a runtime asset, it must be emitted into `dist/` so it is precached.
- Keep `.kiro/` tracked in Git. Do not commit `node_modules/` or `dist/`.
- Specs in `.kiro/specs/chirrelay/` are the source of truth. Update them with the code.
- Small commits, imperative messages.
