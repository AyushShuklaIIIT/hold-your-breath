---
trigger: model_decision
description: "Apply whenever writing, editing, or debugging SmartSpectra SDK code, biometric signal processing, calibration screens, or horror mechanics tied to breathing, blinking, talking, or pulse."
---

# SmartSpectra Signal Mapping & Pitfall Guardrails

## Signal-to-Horror Mapping
- **Hold Your Breath / Gasps (`MetricType.CHEST_BREATHING` -> `upperTrace`):**
  Maintain a 2-second rolling window (~30 samples) and compute rolling standard deviation (`breathMotion`).
  - Near-zero variance = player is holding breath (stealthy, drains O2 bar).
  - Sudden spike = audible gasp that alerts the monster.
- **Weeping Angel Stalker (`MetricType.BLINKING` -> `face.blinking`):**
  When `blinking.at(-1)?.detected === true`, advance the stalker and trigger an audio sting.
- **Don't Make a Sound (`MetricType.TALKING` -> `face.talking`):**
  When `talking.at(-1)?.detected === true` while hiding, reveal the player's hiding spot.
- **Heartbeat & Panic (`MetricType.PULSE_RATE` -> `cardio.pulseRate`):**
  Modulate Web Audio heartbeat tempo and subtle camera shake.
- **Don't Flinch (`validationStatus` -> `EXCESSIVE_MOTION`):**
  Treat sudden physical flinches as noise that attracts the monster.

## Hard SDK Pitfalls (NEVER VIOLATE)
1. **Banned Unavailable Metrics:** NEVER request `BREATHING_AMPLITUDE`, `APNEA`, `RESPIRATORY_LINE_LENGTH`, `BASELINE`, or `INHALE_EXHALE_RATIO`. Requesting any of them causes `start()` to fail with `SmartSpectraErrorCode.kConfigurationFailed`.
2. **Skip `EDA_TRACE` for Short Levels:** Do not gate core gameplay on `EDA_TRACE` (it requires >35 seconds before emitting its first sample).
3. **Diegetic Lighting for `TOO_DARK`:** Dark horror rooms trigger `TOO_DARK` validation warnings. Render a bright, pale-blue "helmet visor border" around the screen edge to illuminate the player's face and upper chest, and surface `validationStatus` hints on a pre-game calibration screen.
4. **Zero Frame-Rate Blocking:** Inside `sdk.on('metrics', ...)`, ONLY decode the protobuf (`decodeMetrics(buf)`) and mutate the plain `bioState` object. Never trigger Phaser rendering, DOM manipulation, or heavy loops inside SDK callbacks.
5. **Telemetry:** Set `enableTelemetry: false` in `SmartSpectraSDK` options unless debugging.