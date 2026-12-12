---
trigger: glob
globs: "**/src/game/**/*.js, **/src/game/**/*.ts"
---

# Phaser 4 Game Loop & Anti-Deprecation Rules

1. **Phaser 4 Only:** Use Phaser 4 APIs (e.g., built-in Cone Lights for the flashlight/vision cone and the Unified Filter System for visor fog, blur, and vignette). Do not copy outdated Phaser 3 post-FX pipeline boilerplate (`postFX.addVignette` legacy patterns) without checking `https://phaser.io/llms.txt`.
2. **60 FPS Discipline:** Read `bioState` passively inside each scene's `update(time, delta)` method. Never allocate large arrays, load textures, or register event listeners inside `update()`.
3. **Monster AI State Machine:** Implement enemies using explicit states (`PATROL` -> `INVESTIGATE` -> `CHASE` -> `ATTACK`) driven by `bioState` triggers (gasp, talking, flinch, blink).
4. **Clean Scene Transitions:** On `shutdown` / `destroy` of a gameplay scene, stop all Web Audio oscillators/loops and notify the `BioInputProvider` to pause or stop tracking.
5. **React StrictMode Safety:** Mount the `Phaser.Game` instance inside a single `<PhaserGame />` component using `useRef` + `useEffect`. Always call `game.destroy(true)` in the `useEffect` cleanup function so React StrictMode dev double-mounts never spawn duplicate canvases or audio contexts.
6. **Zero 60 FPS React Re-renders:** Never pass `bioState` mutations directly into React `useState` inside `update()`. Use a lightweight EventBus or a 100ms (10 Hz) `setInterval` in the HUD component to read `bioState` snapshots.
7. **Phaser 4.3 `World3D` Rules:**
   - Always lower `world.setAmbientColor(...)` from its default `0xffffff` white, or 3D lights will have no visible effect.
   - `World3D` has no built-in physics or 3D model loader: build geometry from `addWall`, `addBox`, `addPlane`, `addCylinder`, `addDecal`, and `addBillboard`, and resolve player X/Z collisions against a 2D map grid or AABB list in `update()`.
   - Match `world.setFog(color, near, far)` to `world.setBackgroundColor(color)` so distant corridors dissolve cleanly into darkness.
   - Keep `pixelArt: true` (or crisp low-res procedural textures) for authentic PS1/32-bit horror atmosphere.