import { useEffect, useState } from 'react';
import { bioState } from '../bio/bioState.js';
import { gameState } from '../game/gameState.js';

const HUD_POLL_MS = 100; // 10 Hz max React HUD polling rate

function readHudSnapshot() {
  return {
    mode: bioState.mode,
    breathMotion: Number(bioState.breathMotion.toFixed(2)),
    isHoldingBreath: bioState.isHoldingBreath,
    isBlinking: bioState.isBlinking,
    isTalking: bioState.isTalking,
    pulseBpm: Math.round(bioState.pulseBpm),
    excessiveMotion: bioState.excessiveMotion,
    oxygen: Math.round(gameState.oxygen),
    stalkerState: gameState.stalkerState,
    pointerLocked: gameState.pointerLocked,
    forcedGaspActive: gameState.forcedGaspActive,
    isHiding: gameState.isHiding,
    heardAlert: gameState.heardAlert,
    caught: gameState.caught,
  };
}

function isSameSnapshot(a, b) {
  return (
    a.mode === b.mode &&
    a.breathMotion === b.breathMotion &&
    a.isHoldingBreath === b.isHoldingBreath &&
    a.isBlinking === b.isBlinking &&
    a.isTalking === b.isTalking &&
    a.pulseBpm === b.pulseBpm &&
    a.excessiveMotion === b.excessiveMotion &&
    a.oxygen === b.oxygen &&
    a.stalkerState === b.stalkerState &&
    a.pointerLocked === b.pointerLocked &&
    a.forcedGaspActive === b.forcedGaspActive &&
    a.isHiding === b.isHiding &&
    a.heardAlert === b.heardAlert &&
    a.caught === b.caught
  );
}

/**
 * Diegetic helmet-visor HUD overlay polling bioState and gameState at 10 Hz.
 */
export function HudOverlay() {
  const [hud, setHud] = useState(readHudSnapshot);

  useEffect(() => {
    const intervalId = setInterval(() => {
      const next = readHudSnapshot();
      setHud((prev) => (isSameSnapshot(prev, next) ? prev : next));
    }, HUD_POLL_MS);

    return () => {
      clearInterval(intervalId);
    };
  }, []);

  const isLowOxygen = hud.oxygen < 30;
  const isGasping = hud.forcedGaspActive || hud.breathMotion >= 0.85;
  const isSilentHold = hud.isHoldingBreath && !hud.forcedGaspActive;
  const isHeard =
    !isSilentHold && (hud.heardAlert || hud.stalkerState === 'CHASE');

  const breathTag = isSilentHold
    ? 'HOLDING BREATH — SILENT'
    : isHeard
      ? 'IT HEARD YOU'
      : isGasping
        ? 'AUDIBLE GASP'
        : hud.isHiding
          ? 'ALCOVE COVER'
          : 'BREATHING';

  return (
    <div className={`visor-hud ${isLowOxygen ? 'visor-low-o2' : ''}`}>
      <div className="visor-glow-frame" aria-hidden="true" />

      <div className="visor-top-row">
        <div className="visor-o2-block">
          <div className="visor-label-row">
            <span className="visor-label">O₂ SUPPLY</span>
            <span
              className={`visor-o2-value ${isLowOxygen ? 'text-danger' : ''}`}
            >
              {hud.oxygen}%
            </span>
          </div>
          <div className="visor-o2-track">
            <div
              className={`visor-o2-fill ${
                hud.oxygen < 30
                  ? 'o2-critical'
                  : hud.oxygen < 60
                    ? 'o2-warn'
                    : ''
              }`}
              style={{ width: `${hud.oxygen}%` }}
            />
          </div>
          <div className="visor-sub-row">
            <span
              className={
                isSilentHold
                  ? 'text-calm'
                  : isHeard || isGasping
                    ? 'text-danger'
                    : ''
              }
            >
              {breathTag}
            </span>
            {hud.isBlinking ? <span className="visor-flag">BLINK</span> : null}
            {hud.isTalking ? (
              <span className="visor-flag visor-flag-danger">VOICE</span>
            ) : null}
            {hud.excessiveMotion ? (
              <span className="visor-flag visor-flag-danger">FLINCH</span>
            ) : null}
          </div>
        </div>

        <div className="visor-vitals-block">
          <span className="visor-mode-pill">{hud.mode.toUpperCase()}</span>
          <span className="visor-bpm">{hud.pulseBpm} BPM</span>
        </div>
      </div>

      {!hud.pointerLocked && !hud.caught ? (
        <div className="visor-lock-prompt">
          Click to Lock Mouse / ESC to Release
        </div>
      ) : null}

      {hud.caught ? (
        <div className="caught-overlay" role="alert">
          <div className="caught-title">SIGNAL LOST</div>
          <div className="caught-sub">IT FOUND YOU IN THE DARK</div>
          <div className="caught-retry">Press R to Retry</div>
        </div>
      ) : null}

      <div className="visor-bottom-hints">
        <span>WASD Move</span>
        <span>Mouse / Q·E Look</span>
        <span>Hold Space: Hold Breath</span>
        <span>M Gasp · B Blink · T Talk · F Flinch</span>
      </div>
    </div>
  );
}
