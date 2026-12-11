---
trigger: glob
globs: "**/main*.js, **/main*.ts, **/main*.mjs, **/main*.cjs, **/preload*.js, **/preload*.ts, **/preload*.mjs, **/preload*.cjs, **/index*.html, **/index*.js, **/index*.jsx, **/index*.ts, **/index*.tsx, **/index*.mjs, **/index*.cjs, **/renderer*.js, **/renderer*.jsx, **/renderer*.ts, **/renderer*.tsx, **/renderer*.mjs, **/renderer*.cjs, **/forge.config*.js, **/forge.config*.ts, **/forge.config*.mjs, **/forge.config*.cjs"
---

# Electron Security, Stability & SmartSpectra IPC Rules

1. **Banned Insecure Settings:** NEVER set `nodeIntegration: true`, `contextIsolation: false`, or `webSecurity: false`. NEVER import `@electron/remote` (deprecated and unsafe).
2. **Mandatory SmartSpectra Wiring:**
   - **Main Process:** Call `bindSmartSpectraIpc(win)` from `@smartspectra/node-sdk/main` so the SDK cleans up automatically on window close.
   - **Preload:** Point `webPreferences.preload` to `require.resolve('@smartspectra/node-sdk/preload')` (or chain it cleanly) with `contextIsolation: true` and `sandbox: true`.
   - **Renderer:** Import `SmartSpectraSDK`, `MetricType`, and `SmartSpectraErrorCode` from `@smartspectra/node-sdk/renderer`, and `decodeMetrics` from `@smartspectra/node-sdk/messages`.
3. **CSP Requirement (`index.html`):** The renderer SDK spawns a Web Worker from a `blob:` URL. Any Content-Security-Policy meta tag MUST include `worker-src 'self' blob:`. Note for Vite + React dev mode: `@vitejs/plugin-react` Fast Refresh injects inline preamble scripts during `npm start`, so apply strict `script-src 'self'` in production builds while always keeping `worker-src 'self' blob:` enabled for SmartSpectra.
4. **Main Thread Hygiene:** Keep the Electron Main process lightweight—handle window lifecycle and IPC only. Never run game loops or heavy synchronous file I/O in Main.
5. In `forge.config.js` / `forge.config.mjs`, remember to include `packagerConfig.extraResource` for `node_modules/@smartspectra/node-sdk-${process.platform}-${process.arch}/` when preparing production builds.