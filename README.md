# Hold Your Breath

A first-person PS1-style biometric survival-horror game built with **Electron**, **React**, **Phaser 4.3 (`World3D`)**, and the **Presage SmartSpectra SDK**.

Trapped inside a dark, shuffled industrial sector with a relentless Stalker, you must restore power, override central security, and reach the Exit Airlock alive. In **Camera Mode**, your webcam turns your own body into the controller: your real breathing, blinking, voice, heart rate, and facial expressions directly drive the horror.

---

## Biometric Horror Mechanics (Camera Mode)

Powered by contactless computer-vision vitals from the SmartSpectra SDK (no wearables required):

* **Real Breath-Holding & O2 Management:** Holding your actual breath silences you inside dark alcoves and steel lockers while the Stalker sweeps past. Hold too long and your O2 drops, triggering hypoxia audio muffling, tunnel vision, and an involuntary gasp at `0%` that gives away your position.
* **Blink Detection:** Blinking while the Stalker is in view lets it surge closer.
* **Vocal / Speech Trap:** Speaking or yelping triggers a `VOCAL SIGNATURE DETECTED` alert, pulling the Stalker urgently toward your exact location even if you are hidden.
* **Heart Rate & Expression "Panic Director":** Once your resting BPM baseline locks during calm play, heart-rate spikes above baseline and detected `FEAR` / `SURPRISE` facial expressions dynamically intensify the facility, tightening fog, adding flashlight tremor, and heightening Stalker awareness.
* **Post-Run Biometric Timeline:** Every run ends with a retro terminal SVG debrief plotting your live BPM curve against your resting baseline, pinned with key moments (`BREAKER`, `OVERRIDE`, `LOCKER`, `FEAR`, `VOCAL`, `BLINK`, `GLASS`/`WATER`, and `CAUGHT`/`ESCAPED`).

> **Keyboard Mode:** Don't have a webcam or API key? Play fully offline in **Keyboard Mode** (`Hold Space` to hold your breath) with zero API key and zero SmartSpectra credits.

---

## Gameplay Loop: 3-Phase Escalation

1. **Phase 1 - Power Restoration:** Navigate a freshly shuffled `18x18` sector to locate and repair **3 Circuit Breakers** (progress is saved if you have to break off and hide).
2. **Phase 2 - Security Override:** Restoring power brings the **Central Hub Override Terminal** online. Hold `E` to complete the override while sparks and system pings draw the Stalker toward the hub.
3. **Phase 3 - Red-Alert Evacuation:** Completing the override unlocks the **Exit Airlock**. Corridor lights pulse crimson red, the evacuation siren sounds, and the Stalker moves to intercept you on the way out.

### World, Stealth & Audio Features

* **Shuffled Sector Layouts:** 4 handcrafted sector blueprints with mirroring (8 distinct route variants), randomized breaker/locker/Stalker spawns, and deterministic BFS reachability checks every run.
* **Interactive Steel Lockers:** Slip inside unseen to break line of sight, peek through the ventilation slits, and hold your breath if the Stalker pauses outside your door. Climb in while spotted, and it will rip the door open.
* **Floor Noise Hazards:** Broken glass shards emit loud crunch alerts; standing water puddles splash and slow your movement (`0.85x`). Freeze completely still on either hazard to stay silent.
* **3D Spatial Audio & Micro-Scares:** True directional Web Audio (`HRTF` `PannerNode`) lets you track Stalker footsteps on headphones, layered with atmospheric micro-scares including distant metal bangs, ceiling water drips, fluorescent ballast pops/blackouts, and distorted radio static.

---

## Controls

| Input | Action |
| :--- | :--- |
| `WASD` | Move through the facility |
| `Mouse` / `Left` / `Right` Arrows | Look around and aim flashlight |
| `Hold Space` | Hold breath in Keyboard Mode (stay silent in alcoves and lockers) |
| `E` | Hold to repair Breakers (Phase 1) & Override Terminal (Phase 2); press to enter/exit Hiding Lockers |
| `P` / `Esc` | Pause game (immediately pauses camera tracking) |
| `R` | Retry with a freshly shuffled sector on Caught / Escaped screens |
| `F11` | Toggle fullscreen |

---

## Live Biometric Setup (Bring Your Own Key)

No API key is bundled in this repository or in packaged builds. Get a free SmartSpectra API key at the [Presage Developer Portal](https://physiology.presagetech.com/auth/register).

The Electron Main process resolves your key in this priority order (plaintext keys never enter the renderer bundle or packaged `.asar`):

1. **`SMARTSPECTRA_API_KEY` environment variable**, or a local `.env` file placed in the project root (during development) or beside the packaged executable.
2. **In-app encrypted key entry** on the **Calibration** screen, stored locally using Electron's OS-level `safeStorage` (`userData/smartspectra-key.bin`).

### Tips for Reliable Live Readings
* Use even front lighting (avoid strong backlighting behind your chair).
* Keep your face and upper chest centered and unobstructed in the frame.
* Stay relatively still during Calibration and the initial ~12-second pulse warm-up window.

---

## Tech Stack & Architecture

* **Desktop & Bundling:** Electron, Electron Forge, Vite
* **3D Engine:** Phaser 4.3 (`World3D` at native `640x360` PS1 resolution with nearest-neighbor textures, procedural industrial props, and tiled lighting)
* **UI & Telemetry:** React (polled at `<= 10 Hz` to protect frame pacing) + inline SVG Biometric Timeline
* **Audio:** Web Audio API (`HRTF` `PannerNode` 3D spatialization + breath-hold hypoxia lowpass filter)
* **Biometrics:** `@smartspectra/node-sdk` (native runtime closure unpacked outside `app.asar`)
* **Security & Credit Hygiene:** Strict Electron isolation (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`), zero renderer secrets, and automatic biometric session teardown on Pause, Caught, Escaped, Title, and window close.

---

## Development

```bash
npm install
node scripts/generate-icon.mjs   # regenerates build/icon.png & build/icon.ico
npm start                        # launches Electron Forge dev server
```
**`npm start` starts the game quickly using your key in the `.env` file. If there is no key, then a key will be asked during camera calibration. For keyboard mode, no key is required.**

## Verification & Packaging
```bash
npx ofxmt --check src/
npx oxlint
npx vite build --config vite.renderer.config.mjs
npm run package                   # outputs packaged app to out/
```
Packaged builds automatically exclude `.env*` files, ship only the target platform's SmartSpectra native closure (`graph/` models + DLLs unpacked on disk), and bundle all transitive dependencies. **The `.exe` file of the game is also found in `out/` folder after running `npm run package`.**

## Disclaimer & Credits
Biometric readings from the SmartSpectra SDK are used strictly for gameplay and entertainment purposes here, not for medical diagnosis, monitoring, or treatment

See [CREDITS.md](./CREDITS.md) for all texture, audio, and SDK attributions.
