/**
 * Plain mutable biometric state shared between the active BioInputProvider,
 * the Phaser 4 60 FPS game loop (passive reads), and the 10 Hz React HUD.
 */
export const bioState = {
  breathMotion: 0.4,
  isHoldingBreath: false,
  isBlinking: false,
  isTalking: false,
  pulseBpm: 75,
  excessiveMotion: false,
  warningHint: '',
  ready: true,
  mode: 'mock',
  cameraStream: null,
};

/** Reset transient biometric flags/readings while preserving mode and ready state. */
export function resetTransientBioState() {
  bioState.breathMotion = 0.4;
  bioState.isHoldingBreath = false;
  bioState.isBlinking = false;
  bioState.isTalking = false;
  bioState.pulseBpm = 75;
  bioState.excessiveMotion = false;
  bioState.warningHint = '';
}

/** Restore bioState fields to resting mock-mode defaults. */
export function resetBioState() {
  resetTransientBioState();
  bioState.ready = true;
  bioState.mode = 'mock';
}
