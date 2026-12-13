# Hold Your Breath — Project Rules & Architecture

## Tech Stack (Locked)
- **Desktop Shell:** Electron (>= 28) + Vite (via Electron Forge)
- **Game Engine:** Phaser 4.3+ using its native `World3D` Game Object for first-person retro 32-bit stealth-horror. NEVER introduce Three.js or external 3D libraries.
- **Biometrics:** `@smartspectra/node-sdk` (Node.js >= 20). Zero LLM Insights calls during gameplay.
- **UI Layer:** React + Vite (`@vitejs/plugin-react`) for Title Screen, Calibration Overlay, Pause/Game-Over menus, and HUD only.
- **Horror UI Aesthetic & Copy:** Never use SaaS-style centered modal cards, bright cyan pill badges, or walls of text. Use stark, minimalist survival-horror typography (off-white, muted rust-red, film grain/vignette). NEVER use em dashes (`—`) or en dashes (`–`) anywhere in player-facing UI text.
- **React–Phaser Boundary:** Phaser 4 owns the 60 FPS canvas and game loop. React MUST NEVER call `setState` on every Phaser `update()` frame or SmartSpectra `metrics` event. Poll or throttle HUD updates to <= 10 Hz.

## Credit-Safe Architecture (Mandatory)
We have a strict budget of 3,000 SmartSpectra credits/month (1 credit = 30s live session).
1. **Decoupled Input Layer:** The Phaser game loop MUST NEVER import or call `@smartspectra/node-sdk` directly. All biometric inputs flow through a `BioInputProvider` interface that updates a plain `bioState` object:
   `{ breathMotion, isBlinking, isTalking, pulseBpm, excessiveMotion, warningHint, ready }`.
2. **Mock-First Default:** Default to `MockBioProvider` (keyboard controls: `Space` = hold breath, `B` = blink, `M` = gasp, `T` = talk) during development and automated testing. Only activate `SmartSpectraBioProvider` when explicitly toggled by the player.
3. **Strict Session Lifecycle:** Call `sdk.stop()` immediately on pause, title screen, game-over, or window close. Never run live tracking in menus.
4. **Credit Exhaustion Fallback:** Catch `SmartSpectraErrorCode.kCreditExhausted` and automatically switch to `MockBioProvider` with an on-screen toast instead of crashing.

## AI Workflow & Planning Gate
1. **Plan First:** For any multi-file feature or refactor, generate an implementation plan artifact BEFORE editing code. Include a **Red-Flag Check** section covering Electron security, credit safety, and frame-rate impact. Wait for user approval.
2. **Use Current Docs:** Always verify SmartSpectra APIs using the `smartspectra` MCP server (`docs.search` / `docs.read`) and the `using-smartspectra` skill. Verify Phaser 4 APIs against `https://phaser.io/llms.txt`. Verify Electron Forge + Vite config against `https://www.electronforge.io/llms.txt`.
3. **Never Hardcode Secrets:** Read `SMARTSPECTRA_API_KEY` from `.env` (gitignored) only.