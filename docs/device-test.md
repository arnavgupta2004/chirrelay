# Chirrelay device test

Use the HTTPS app on two devices (A and B). Record the browser and OS versions. Wait for **Offline ready** on both. Disable internet connectivity on both devices, then reload each and confirm **Offline ready** still appears.

On A, create a short message with a unique phrase and check that it **fits in sound**. On B, choose **Receive by sound → Listen with microphone** and allow microphone access. Hold A near B, select **Send by sound → Play sound**, then wait for B's receive result. Check the exact author, message text, type, and ID. Reload B while offline and confirm the message remains.

For QR, show the same message's QR on A. Scan it with B's camera. B should report a duplicate with the same ID. If the camera fails, photograph the QR and use **Choose a QR image**; record which route worked.

Repeat the sound attempt with several different short messages. Record each attempt, including failures, and vary distance and volume deliberately. Do not infer reliability from a single success.

| Device/browser (A → B) | Distance | Volume | Attempts | Successful receptions | Failure observations |
| --- | --- | --- | --- | --- | --- |
| | | | | | |
| | | | | | |
| | | | | | |

For a three-device round trip, load A, B, and C online and wait for **Offline ready** on each. Disable their internet connectivity and reload. Create a short message on A and note its ID. Transfer it to B by sound or QR. On B, open the received message and re-share it to C by either transport. Confirm C shows the exact same content and **same ID** after an offline reload.

On C, press **Acknowledge this message**, enter a callsign, and press **Create acknowledgement**. Note the receipt ID. Share that receipt to B by QR or sound, then re-share the *same receipt* from B to A. On A, confirm the original card says **Acknowledgement received — callsign not verified.** Reload A while offline; confirm the original content, message ID, receipt ID, and acknowledgement remain. Try importing the same receipt again; it should report a duplicate. Record both return-trip transports and any failures. A receipt does not verify identity, prove delivery, or mean a help request was resolved.

| Devices/browsers (A → B → C → B → A) | Outbound transports | Return transports | Message ID / receipt ID | Attempts | Successful round trips | Failure observations |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |
| | | | | | | |

Sound between physical speakers and microphones, physical camera scanning, and browsers beyond desktop Chromium remain unverified until these trials are performed. Chirrelay is a prototype and must not be relied on for emergencies.
