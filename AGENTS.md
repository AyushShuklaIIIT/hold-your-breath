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

## Hard Biometric & Camera Rules (DO NOT BREAK)
- Keep `getUserMedia` capture at `640x480` @ 30 FPS in `src/bio/SmartSpectraBioProvider.js`. Never downscale to non-standard resolutions like `480x360` (causes webcam driver FPS drops and `kSustainedLowFrameRate`).
- Keep the tuned two-tier breath-hold detection thresholds intact (`stdDev <= 0.12 && windowRange <= 0.36` for 200 ms latch; instant breakout at `stdDev >= 0.28 || windowRange >= 0.75`; debounced unlatch at `stdDev >= 0.18 || windowRange >= 0.50` for 220 ms).
- Never import root `@smartspectra/node-sdk` in renderer code (pulls native `koffi` into the browser bundle). Use `@smartspectra/node-sdk/renderer` and `@smartspectra/node-sdk/messages` only; pass numeric `logLevel: 3` (`kError`) if `SmartSpectraLogLevel` is not re-exported by `/renderer`.
- Never request unavailable SmartSpectra metrics (`BREATHING_AMPLITUDE`, `APNEA`, `RESPIRATORY_LINE_LENGTH`, `BASELINE`, `INHALE_EXHALE_RATIO`), as `start()` throws `kConfigurationFailed`.
- Credit safety: `bioProviderManager.stop()` must run immediately on `'run-ended'`, `CAUGHT`, `ESCAPED`, returning to Title, and app shutdown so zero credits burn on menus or end screens.

## Rendering & Performance Rules (Integrated GPU Target)
- Keep Phaser configured at `640x360` PS1 internal resolution with `pixelArt: true`, `antialias: false`, `powerPreference: 'high-performance'`, and NO artificial `fps: { limit: 30 }` cap.
- Keep `.visor-glow-frame` as a flat CSS border (`box-sizing: border-box`, `24px solid` pale blue in live mode) with zero `box-shadow` or `backdrop-filter` blur over the WebGL canvas. Screen-space lighting keeps webcam auto-exposure steady at 30 FPS in dark corridors.
- Respect Phaser 4.3 `World3D` limits: no `.glb`/`.gltf` loader and no skeletal animation. Use primitive hierarchies (`parent.add(child)`) or manually parsed plain-text triangulated `.obj` files (`<= 65,535` unique vertices per geometry).
- Keep `World3D` active point lights conservative (`maxLights` in the 8 to 16 range) and match `fogColor` to `backgroundColor`.
- React HUD and debrief polling must stay at `<= 10 Hz` (100 ms). Never call React `setState` inside Phaser `update()`.

## Audio & UI Rules
- `HorrorAudio` lives at `src/game/audio/HorrorAudio.js`. Keep routing `#compressor -> #masterGain -> ctx.destination`, with the heartbeat bypassing `#visorFilter` so muffling ambience never hides the player's pulse.
- Stop and silence heartbeat, footsteps, and looping ambience cleanly on Pause, `CAUGHT`, `ESCAPED`, and `destroy()`. Clear any added DOM listeners, timers, emitters, and audio nodes on `resetRun()` / shutdown.
- Keep all HUD/vignette overlays above the canvas set to `pointer-events: none` (only interactive menus and end screens use `pointer-events: auto`).
- Use zero em dashes or en dashes in player-facing UI text.

## Electron Security & Asset Rules
- Preserve `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, and `webSecurity: true` in `src/main.js`. Do not weaken CSP (`worker-src 'self' blob:` is required for the SDK Web Worker) or commit `.env` / API keys.
- Only permit `'media'`, `'pointerLock'`, and `'fullscreen'` strictly for the active local app window.
- Store external textures/audio under `public/assets/` using relative paths (`./assets/...`) so packaged Electron `file://` builds resolve them without network calls.
- Downscale textures to `128x128` or `256x256` PNG and compress large SFX WAVs to `.ogg` or `.mp3` before committing.

## Verification Before Finishing Any Task
- Plan first for multi-file edits.
- Run formatting (`npx oxfmt --check ...`), `npx oxlint`, and `npx vite build --config vite.renderer.config.mjs`.
- Run a read-only `@horror-code-reviewer` check after major gameplay/audio/AI changes.