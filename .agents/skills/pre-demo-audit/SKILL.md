---
name: pre-demo-audit
description: Runs a complete security, credit-safety, SmartSpectra SDK, and Phaser 4 performance audit before live webcam testing or demoing. Use when auditing the game before testing or shipping.
---

# Pre-Demo Audit Procedure

Execute these checks in order and report a Pass/Fail table with exact file paths and line numbers:

1. **Credit Safety Check:**
   - Call the SmartSpectra MCP tool `usage.get_plan` to report remaining monthly credits.
   - Verify `MockBioProvider` is the default provider on app launch.
   - Verify `sdk.stop()` is called on pause, game-over, scene shutdown, and window close.
   - Verify `SmartSpectraErrorCode.kCreditExhausted` triggers a clean fallback to keyboard mode.

2. **SmartSpectra Pitfall Check:**
   - Confirm NONE of `APNEA`, `BREATHING_AMPLITUDE`, `RESPIRATORY_LINE_LENGTH`, `BASELINE`, or `INHALE_EXHALE_RATIO` appear in `requestedMetrics`.
   - Confirm `decodeMetrics` is called inside `sdk.on('metrics')` and no heavy Phaser/DOM work runs inside SDK callbacks.
   - Confirm `index.html` CSP allows `worker-src 'self' blob:`.

3. **Electron Security Check:**
   - Confirm `contextIsolation: true`, `sandbox: true`, and absence of `nodeIntegration: true` or `@electron/remote`.
   - Confirm `bindSmartSpectraIpc(win)` is registered in the Electron Main process.
   - Confirm no hardcoded SmartSpectra API keys exist anywhere in tracked files.

4. **Phaser 4 Frame-Rate Check:**
   - Inspect all `update()` methods for per-frame allocations, listener leaks, or blocking calls.