# Chirrelay device test

Use the HTTPS app on two devices (A and B). Record the browser and OS versions. Wait for **Offline ready** on both. Disable internet connectivity on both devices, then reload each and confirm **Offline ready** still appears.

On A, open **Post**, create a short message and check **Short enough for sound**. It returns to **Board**. On B, open **Receive**; on mobile choose **Sound**, then **Listen with microphone** and allow access. Hold A near B, select **Send by sound → Play sound** on its Board card, then wait for B's result. On B, open **Board** and check exact author, content, type and ID (expand **Message details**). Reload offline and confirm it remains.

For QR, show the same message's QR on A. On B choose **Receive → Camera → Scan with camera** (desktop shows both transports). B should report a duplicate with the same ID. If the camera fails, expand **Use a QR image instead** and choose an image. The WAV fallback is under **Use a WAV file instead**. Record which route worked.

Repeat the sound attempt with several different short messages. Record each attempt, including failures, and vary distance and volume deliberately. Do not infer reliability from a single success.

| Device/browser (A → B) | Distance | Volume | Attempts | Successful receptions | Failure observations |
| --- | --- | --- | --- | --- | --- |
| | | | | | |
| | | | | | |
| | | | | | |

For a three-device round trip, load A, B, and C online and wait for **Offline ready** on each. Disable their internet connectivity and reload. Create a short message on A and note its ID. Transfer it to B by sound or QR. On B, open the received message and re-share it to C by either transport. Confirm C shows the exact same content and **same ID** after an offline reload.

On C's **Board**, press **Acknowledge this message**, enter a callsign, and press **Create acknowledgement**. It opens **Receipts**; expand **Receipt details** to note the ID. Share that receipt to B by QR or sound, then re-share the *same receipt* from B's Receipts to A. On A's Board, confirm **Acknowledgement received — callsign not verified.** Reload offline; confirm content, IDs and acknowledgement remain. Import the receipt again and check the duplicate result. Record return transports and failures. A receipt does not verify identity, prove delivery or resolve help.

| Devices/browsers (A → B → C → B → A) | Outbound transports | Return transports | Message ID / receipt ID | Attempts | Successful round trips | Failure observations |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |
| | | | | | | |

Sound between physical speakers and microphones, physical camera scanning, and browsers beyond desktop Chromium remain unverified until these trials are performed. Chirrelay is a prototype and must not be relied on for emergencies.

The requested nearby-device trial has not been performed by the agent, which cannot operate physical devices in this environment. Record a person's actual observations here; keep these cells blank until then.

| Device A / browser | Device B / browser | Sound result | QR result | Distance / volume | Observations |
| --- | --- | --- | --- | --- | --- |
| | | | | | |
