# Native Kiro verification

On December 3, 2026, **Verify Chirrelay** was actually triggered through the installed Kiro 1.0.437 IDE's native **Start Hook** button in the Chirrelay workspace. Windows UI Automation invoked the button and inspected the resulting **Verify Chirrelay Hook Execution** session. This was a native user-triggered hook invocation, not a direct shell run presented as hook usage.

The active legacy `.kiro.hook` format requires `name`, a nonempty `version` string, `when.type: "userTriggered"`, and `then.type: "askAgent"`. The bundled `extension-resources/hook.json` omits the version requirement, so the installed runtime validator in `dist/extension.js` was also checked. Adding `version: "1"` made the hook appear in the native Hooks view. No migration or second hook was created.

Kiro read `scripts/verify.mjs` and ran `npm run verify; "VERIFY_EXIT=$LASTEXITCODE"`. The execution session reported `npm run verify` **exit code 0**, with all four verification steps completed:

| Step | Result |
| --- | --- |
| `npm test` | 7 files, 124 tests passed; includes four fixed-seed fast-check properties, 60 runs each |
| `npm run test:e2e` | All 46 production-browser tests passed |
| `npm run build` | Type-check and production build passed |
| `git diff --check` | Passed without whitespace errors |

[Captured execution UI evidence](kiro-verification-evidence.txt) contains the native session's labels and result summaries, with surrounding whitespace removed. It is not a full stdout transcript. Kiro's session explicitly stated it did not commit or push.

Receipt microphone reception used Chromium's fake capture device playing a generated waveform. It verified persistence, duplicates, and cleanup; no physical speaker, microphone, camera, or room trial was performed.

To reproduce the native hook run, open this repository as a Kiro workspace, select **Kiro → Agent Hooks → Verify Chirrelay**, and press **Start Hook**. The hook requests verification only. It must not commit or push.
