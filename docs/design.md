# The Chirrelay console

Chirrelay is a night-shift community radio console: charcoal surfaces, warm amber controls, quiet signal arcs and comfortable sans-serif message text. Callsigns, timestamps and technical details use system monospace. Fonts and SVG artwork are local; the signal mark lives in `src/components/SignalIcon.tsx`.

The Resurrection connection is practical. Chirrelay revives the bulletin board's readable, durable messages and the acoustic modem's audible transfer. The interface says **Store. Carry. Relay.** because messages move through explicit human actions. Decoration never implies signal strength, a broadcast, verified delivery or a network topology.

**Board is the starting destination.** Desktop uses a side rail, wide cards and a local-log summary drawn from real stored counts. Mobile shows one destination at a time with bottom navigation. Post keeps its draft while users switch screens. Receive puts camera and microphone actions first; mobile Camera/Sound choices keep both reachable. Image and WAV fallbacks are expandable secondary controls.

Content, author, type and time lead each message. Local and received origins have distinct text and markers. Matching acknowledgements have a green receipt treatment with explicit unverified-callsign wording. UUIDs, fingerprints and exact byte counts remain in expandable details. Empty states link directly to posting or receiving and contain no fabricated activity.

Network status and verified offline readiness remain separate in the sticky header. The coordination-prototype limitation is accessible in the footer. Listening, playback, successes, duplicates and failures derive from actual application state. Leaving Receive or changing mobile transport stops capture; late camera permission results are stopped before attaching to the view.

Keyboard navigation focuses the destination heading. Controls have visible focus and comfortable touch targets. Reduced motion disables animation and transition effects. Contrast is checked from CSS values and rendered foreground/background colours at 320, 390, 768 and 1600px: covered normal text meets 4.5:1 and input/focus boundaries meet 3:1.

## Captures and visual review

These are browser screenshots of **synthetic test messages created through the UI and real QR imports**. They do not document community activity or physical-device transfers. Mobile uses a 390×844 viewport; desktop uses 1600×1000. Scroll captures show the second mobile card without changing fixed navigation.

| State | Mobile | Desktop |
| --- | --- | --- |
| Empty board | [Capture](screenshots/design/mobile-empty-board.png) | [Capture](screenshots/design/desktop-empty-board.png) |
| Local and received messages | [Top](screenshots/design/mobile-populated-board.png), [scroll](screenshots/design/mobile-populated-board-scroll.png) | [Capture](screenshots/design/desktop-populated-board.png) |
| Matching acknowledgement | [Top](screenshots/design/mobile-acknowledgement.png), [scroll](screenshots/design/mobile-acknowledgement-scroll.png) | [Capture](screenshots/design/desktop-acknowledgement.png) |
| Receive | [Camera](screenshots/design/mobile-receive.png), [sound](screenshots/design/mobile-receive-sound.png) | [Capture](screenshots/design/desktop-receive.png) |
| QR dialog | [Capture](screenshots/design/mobile-qr-dialog.png) | [Capture](screenshots/design/desktop-qr-dialog.png) |
| Sound dialog | [Capture](screenshots/design/mobile-sound-dialog.png) | [Capture](screenshots/design/desktop-sound-dialog.png) |

All 15 captures were visually inspected, including contact sheets and full-size acknowledgement/receive views. Review removed persistent pointer-focus outlines and stale notices, made mobile sound reachable, and replaced awkward full-page mobile captures with actual viewport and scroll views. Final captures have no horizontal clipping or broken controls.

Verification covers 124 unit/property tests and all 54 Chromium production-browser cases: offline receipt round trip, drafts, keyboard navigation, accessibility, capture cleanup and service-worker updates. Essential release journeys also pass in Chromium, Firefox and Playwright WebKit. The owner reports basic physical sound, camera, offline reload, acknowledgement return and persistence passes with trial metadata not recorded. See [device evidence](device-test.md); controlled reliability and broader mobile compatibility remain unverified.
