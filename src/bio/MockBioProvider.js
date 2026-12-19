import { bioState, resetBioState } from './bioState.js';

const RESTING_BREATH_MOTION = 0.4;
const HOLDING_BREATH_MOTION = 0.02;
const GASP_BREATH_MOTION = 1.0;
const MOCK_BASE_BPM = 75;
const MOCK_PANIC_BPM = 118;
const GASP_HOLD_THRESHOLD_MS = 3000;
const GASP_DURATION_MS = 600;
const BLINK_DURATION_MS = 250;
const FLINCH_DURATION_MS = 400;

function isEditableTarget(target) {
  if (!target || typeof target.tagName !== 'string') return false;
  const tag = target.tagName.toUpperCase();
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    Boolean(target.isContentEditable)
  );
}

/**
 * Keyboard-driven mock BioInputProvider for 0-credit development and testing.
 * Controls: Space (hold breath; >3s release = gasp), M (gasp), B (blink), T (talk), F (flinch), G (panic spike).
 */
export class MockBioProvider {
  #running = false;
  #holdStartMs = null;
  #gaspTimer = null;
  #blinkTimer = null;
  #flinchTimer = null;

  start() {
    if (this.#running) return;
    this.#running = true;
    resetBioState();
    window.addEventListener('keydown', this.#onKeyDown);
    window.addEventListener('keyup', this.#onKeyUp);
    window.addEventListener('blur', this.#onBlur);
  }

  stop() {
    if (!this.#running) return;
    this.#running = false;
    window.removeEventListener('keydown', this.#onKeyDown);
    window.removeEventListener('keyup', this.#onKeyUp);
    window.removeEventListener('blur', this.#onBlur);
    this.#clearTransientState();
  }

  #clearTimers() {
    if (this.#gaspTimer !== null) {
      clearTimeout(this.#gaspTimer);
      this.#gaspTimer = null;
    }
    if (this.#blinkTimer !== null) {
      clearTimeout(this.#blinkTimer);
      this.#blinkTimer = null;
    }
    if (this.#flinchTimer !== null) {
      clearTimeout(this.#flinchTimer);
      this.#flinchTimer = null;
    }
  }

  #clearTransientState() {
    this.#clearTimers();
    this.#holdStartMs = null;
    bioState.isHoldingBreath = false;
    bioState.isBlinking = false;
    bioState.blinkCount = 0;
    bioState.isTalking = false;
    bioState.excessiveMotion = false;
    bioState.mockPanicSpike = false;
    bioState.pulseBpm = MOCK_BASE_BPM;
    bioState.breathMotion = RESTING_BREATH_MOTION;
  }

  #triggerGasp() {
    if (this.#gaspTimer !== null) {
      clearTimeout(this.#gaspTimer);
    }
    bioState.breathMotion = GASP_BREATH_MOTION;
    this.#gaspTimer = setTimeout(() => {
      this.#gaspTimer = null;
      if (!bioState.isHoldingBreath) {
        bioState.breathMotion = RESTING_BREATH_MOTION;
      }
    }, GASP_DURATION_MS);
  }

  #triggerBlink() {
    if (this.#blinkTimer !== null) {
      clearTimeout(this.#blinkTimer);
    }
    bioState.blinkCount += 1;
    bioState.isBlinking = true;
    this.#blinkTimer = setTimeout(() => {
      this.#blinkTimer = null;
      bioState.isBlinking = false;
    }, BLINK_DURATION_MS);
  }

  #triggerFlinch() {
    if (this.#flinchTimer !== null) {
      clearTimeout(this.#flinchTimer);
    }
    bioState.excessiveMotion = true;
    this.#flinchTimer = setTimeout(() => {
      this.#flinchTimer = null;
      bioState.excessiveMotion = false;
    }, FLINCH_DURATION_MS);
  }

  #onBlur = () => {
    this.#clearTransientState();
  };

  #onKeyDown = (event) => {
    if (isEditableTarget(event.target)) return;

    if (event.code === 'Space') {
      event.preventDefault();
      if (event.repeat) return;
      if (this.#gaspTimer !== null) {
        clearTimeout(this.#gaspTimer);
        this.#gaspTimer = null;
      }
      this.#holdStartMs = performance.now();
      bioState.isHoldingBreath = true;
      bioState.breathMotion = HOLDING_BREATH_MOTION;
      return;
    }

    if (event.repeat) return;
    if (!import.meta.env.DEV) return;

    switch (event.code) {
      case 'KeyM':
        bioState.isHoldingBreath = false;
        this.#holdStartMs = null;
        this.#triggerGasp();
        break;
      case 'KeyB':
        this.#triggerBlink();
        break;
      case 'KeyT':
        bioState.isTalking = true;
        break;
      case 'KeyF':
        this.#triggerFlinch();
        break;
      case 'KeyG':
        if (bioState.mode !== 'live') {
          bioState.mockPanicSpike = !bioState.mockPanicSpike;
          bioState.pulseBpm = bioState.mockPanicSpike
            ? MOCK_PANIC_BPM
            : MOCK_BASE_BPM;
        }
        break;
      default:
        break;
    }
  };

  #onKeyUp = (event) => {
    if (event.code === 'Space') {
      if (this.#holdStartMs === null) return;
      const heldMs = performance.now() - this.#holdStartMs;
      this.#holdStartMs = null;
      bioState.isHoldingBreath = false;
      if (heldMs > GASP_HOLD_THRESHOLD_MS) {
        this.#triggerGasp();
      } else {
        bioState.breathMotion = RESTING_BREATH_MOTION;
      }
      return;
    }

    if (import.meta.env.DEV && event.code === 'KeyT') {
      bioState.isTalking = false;
    }
  };
}
