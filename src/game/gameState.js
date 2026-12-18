/**
 * Mutable gameplay telemetry written by Phaser's PlayScene at 60 FPS
 * and polled at 10 Hz by React's HudOverlay (never triggers 60 FPS setState).
 */
export const gameState = {
  oxygen: 100,
  stalkerState: 'PATROL',
  stalkerDistance: 20,
  pointerLocked: false,
  forcedGaspActive: false,
  isHiding: false,
  heardAlert: false,
  raggedBreathAlert: false,
  paused: false,
  jumpscare: false,
  caught: false,
  breakersDone: 0,
  breakersTotal: 3,
  phase: 1,
  overrideProgress: 0,
  inLocker: false,
  exitUnlocked: false,
  escaped: false,
  elapsedSeconds: 0,
  interactPrompt: '',
  interactProgress: 0,
  compassAngleDeg: 0,
  compassLabel: 'BREAKER',
  compassDist: 0,
  powerNotice: '',
  sectorCode: 'SECTOR A-04',
  panicLevel: 0,
  restingBpm: null,
  visorAlert: '',
  dominantExpression: 'NEUTRAL',
  runStats: {
    sectorCode: 'SECTOR A-04',
    durationSec: 0,
    breakersRestored: 0,
    breakersTotal: 3,
    peakBpm: null,
    restingBpm: null,
    totalBlinks: 0,
    longestHoldSec: 0,
    panicSpikes: 0,
    vocalAlerts: 0,
    bpmSampleCount: 0,
    bioEventCount: 0,
    bpmSamples: [],
    bioEvents: [],
  },
};

/** Reset gameplay telemetry to start-of-run defaults. */
export function resetGameState() {
  gameState.oxygen = 100;
  gameState.stalkerState = 'PATROL';
  gameState.stalkerDistance = 20;
  gameState.pointerLocked = false;
  gameState.forcedGaspActive = false;
  gameState.isHiding = false;
  gameState.heardAlert = false;
  gameState.raggedBreathAlert = false;
  gameState.paused = false;
  gameState.jumpscare = false;
  gameState.caught = false;
  gameState.breakersDone = 0;
  gameState.breakersTotal = 3;
  gameState.phase = 1;
  gameState.overrideProgress = 0;
  gameState.inLocker = false;
  gameState.exitUnlocked = false;
  gameState.escaped = false;
  gameState.elapsedSeconds = 0;
  gameState.interactPrompt = '';
  gameState.interactProgress = 0;
  gameState.compassAngleDeg = 0;
  gameState.compassLabel = 'BREAKER';
  gameState.compassDist = 0;
  gameState.powerNotice = '';
  gameState.sectorCode = 'SECTOR A-04';
  gameState.panicLevel = 0;
  gameState.restingBpm = null;
  gameState.visorAlert = '';
  gameState.dominantExpression = 'NEUTRAL';
  gameState.runStats.sectorCode = 'SECTOR A-04';
  gameState.runStats.durationSec = 0;
  gameState.runStats.breakersRestored = 0;
  gameState.runStats.breakersTotal = 3;
  gameState.runStats.peakBpm = null;
  gameState.runStats.restingBpm = null;
  gameState.runStats.totalBlinks = 0;
  gameState.runStats.longestHoldSec = 0;
  gameState.runStats.panicSpikes = 0;
  gameState.runStats.vocalAlerts = 0;
  gameState.runStats.bpmSampleCount = 0;
  gameState.runStats.bioEventCount = 0;
  gameState.runStats.bpmSamples.length = 0;
  gameState.runStats.bioEvents.length = 0;
}
