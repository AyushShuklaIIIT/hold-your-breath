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
  caught: false,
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
  gameState.caught = false;
}
