# Chirrelay

An offline, store-and-forward community message board that revives the bulletin board system and the acoustic modem. Built for Kiroween 2026, Resurrection category.

> **Prototype disclaimer.** Chirrelay is an experiment in community coordination. It is not a replacement for emergency services. In an emergency, call your local emergency number. Do not rely on this software for safety.

## Current capabilities (increment 1)

- Post a check-in or help request (name 1-40 characters, message 1-280 characters).
- Input validation with field-level errors.
- Each message has a UUID, a creation time, and a status.
- Messages are stored in your browser's IndexedDB and are kept after refresh.
- Empty, success, and error states.
- Keyboard operable, visible focus, high-contrast colors, reduced-motion support.

Messages stay on the device that created them. Nothing is sent anywhere.

## Planned (not built yet)

- QR code transfer between devices
- Acoustic (sound) transfer between devices
- Relaying messages across devices
- Acknowledgements

The target demo is three disconnected devices relaying a short message. None of the planned features exist yet. See `.kiro/specs/chirrelay/` for requirements, design, and tasks.

## Run locally

Requires Node.js 20 or newer.

```sh
git clone https://github.com/arnavgupta2004/chirrelay.git
cd chirrelay
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173).

```sh
npm test         # unit tests (validation and persistence)
npm run build    # type-check and production build into dist/
npm run preview  # serve the production build
```

## Project layout

- `src/lib/message.ts`: message type and validation
- `src/lib/store.ts`: IndexedDB storage
- `src/App.tsx`, `src/styles.css`: interface
- `.kiro/specs/chirrelay/`: spec (requirements, design, tasks)
- `.kiro/steering/`: product and technical steering

## License

MIT. See `LICENSE`.
