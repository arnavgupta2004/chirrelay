# Judge walkthrough

Open **https://arnavgupta2004.github.io/chirrelay/**. No login, account, backend or subscription is needed. The board starts empty unless this browser already has locally stored messages.

## Reproducible file round trip

Use **two independent normal browser profiles**, A and B, or two different browsers. Two tabs in the same profile share storage and are not independent participants. This test can run on one computer; it does not test physical speakers, microphones or cameras.

1. Load the HTTPS app in both profiles and wait for **Offline ready** on each. Disconnect internet, then reload both to confirm the cached app opens. Keep both profiles open.
2. In A, open **Post**, enter callsign `Ada` and a short message such as `Water at library`, then **Post to board**. Confirm **Short enough for sound** on its Board card.
3. Open **Send by sound → Save sound as WAV**. This exports the actual generated waveform. Nothing plays until **Play sound** is pressed.
4. In B, open **Receive**. On a narrow screen choose **Sound**. Expand **Use a WAV file instead**, select A's downloaded WAV, and wait for the saved-message result. Open **Board** and check exact content; expand **Message details** to compare IDs.
5. On B's received card choose **Acknowledge this message**, enter callsign `Cam`, and **Create acknowledgement**. In **Receipts**, choose **Show QR → Save QR image** on that receipt.
6. In A, open **Receive** (mobile: **Camera**), expand **Use a QR image instead**, and select B's receipt PNG. Return to **Board**. The original card should say **Acknowledgement received — callsign not verified.**
7. Reload A while offline. Confirm the original message and acknowledgement remain. Importing the same receipt again reports a duplicate and leaves one copy.

These steps verify a message WAV out and a receipt QR back between separate storage profiles. They do not establish physical acoustic reliability or verify anyone's identity.

## Physical microphone transfer

Use two nearby physical devices, A and B, with the app loaded and **Offline ready**. Disconnect internet. On B choose **Receive → Sound → Listen with microphone** and allow microphone access. On A open a short message's **Send by sound**, bring its speaker close to B's microphone, keep the room quiet and press **Play sound**. Check B's received content and ID on Board, then reload offline.

Changing destinations or mobile transport stops capture. Listen on B before playing on A; the app prevents simultaneous sending/listening on one device. A receipt that fits sound can use the same controls.

## Physical camera transfer

On A show a message or receipt's **QR**. On B choose **Receive → Camera → Scan with camera** and allow camera access. Keep the whole code visible and steady. Check the result, then Board or Receipts. A received message can be re-shared; a received receipt can be carried back to the original sender.

## Troubleshooting and limits

- **Offline not ready:** the first visit needs internet and enough local storage. Wait for readiness before disconnecting. Use a normal profile that permits service workers; blocked/private storage may prevent readiness or persistence. Close older Chirrelay tabs if a storage upgrade is waiting.
- **No sound button:** this message is too large for the library's 140-byte payload limit. Shorten it or use QR; exact byte counts are in the details.
- **Capture permission denied or unavailable:** use the clearly labelled QR-image or WAV fallback. HTTPS is required for capture. Check browser and OS permissions and close another app using the camera/microphone.
- **Sound not received:** keep the room quiet, move the speaker nearer the microphone, adjust volume and retry. No delivery is claimed by the playback screen.
- **QR not received:** reduce glare, keep the whole code sharp and steady, or import the original saved PNG through the image fallback.
- **Missing messages after profile closure:** private browsing, eviction or clearing site data can remove local records. There is no server backup.

The owner reports physical sound, camera QR, offline reload, acknowledgement return and persistence passes, with device/browser versions, attempts, distance, volume and return transport **not recorded**. See [device evidence](device-test.md). Do not infer a success rate or comprehensive field reliability. Playwright WebKit coverage is engine automation, not a real Safari/iPhone test.

Receipts acknowledge message content. Callsigns are not verified; receipts do not resolve help requests or prove identity. This coordination prototype is not for emergencies.

## Submission evidence

- [Design and reviewed synthetic screenshots](design.md)
- [Kiro specs](../.kiro/specs/chirrelay/), [steering](../.kiro/steering/) and [native verification hook](../.kiro/hooks/verify-chirrelay.kiro.hook)
- [Actual native hook execution record](kiro-verification.md)
- [Property-based tests](../src/lib/properties.test.ts)
- [Submission audit](submission-audit.md) and [incorporated-library notices](../public/THIRD-PARTY-NOTICES.txt)
