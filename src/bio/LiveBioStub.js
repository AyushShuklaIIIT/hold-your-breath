import { bioState, resetTransientBioState } from './bioState.js';

const LIVE_STUB_HINT = 'Camera sensor unavailable. Switch to Keyboard input.';

/**
 * Day 4 0-credit stub for Live Camera Biometrics mode.
 * Exposes start()/stop() so the Calibration and Pause flows can be verified before Day 5 SDK wiring.
 */
export class LiveBioStub {
  #running = false;

  start() {
    if (this.#running) return;
    this.#running = true;
    resetTransientBioState();
    bioState.mode = 'live';
    bioState.ready = false;
    bioState.warningHint = LIVE_STUB_HINT;
  }

  stop() {
    if (!this.#running) return;
    this.#running = false;
    resetTransientBioState();
    bioState.ready = false;
    bioState.warningHint = '';
  }
}
