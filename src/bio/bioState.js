/**
 * Plain mutable biometric state shared between the active BioInputProvider,
 * the Phaser 4 60 FPS game loop (passive reads), and the 10 Hz React HUD.
 */
export const bioState = {
  breathMotion: 0.4,
  isHoldingBreath: false,
  isBlinking: false,
  blinkCount: 0,
  isTalking: false,
  pulseBpm: 75,
  excessiveMotion: false,
  rawBreathStd: 0,
  restingBreathStd: 0,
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
  bioState.blinkCount = 0;
  bioState.isTalking = false;
  bioState.pulseBpm = 75;
  bioState.excessiveMotion = false;
  bioState.rawBreathStd = 0;
  bioState.restingBreathStd = 0;
  bioState.warningHint = '';
}

/** Restore bioState fields to resting mock-mode defaults. */
export function resetBioState() {
  resetTransientBioState();
  bioState.ready = true;
  bioState.mode = 'mock';
}
