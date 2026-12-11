import { useEffect, useState } from 'react';
import { bioState } from '../bio/bioState.js';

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
    a.excessiveMotion === b.excessiveMotion
  );
}

/**
 * Minimal React HUD overlay polling bioState at 10 Hz (never driven by Phaser's 60 FPS loop).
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

  const breathLabel = hud.isHoldingBreath
    ? 'HOLDING BREATH'
    : hud.breathMotion >= 0.85
      ? 'GASP!'
      : 'BREATHING';

  const breathTone = hud.isHoldingBreath
    ? 'status-quiet'
    : hud.breathMotion >= 0.85
      ? 'status-alert'
      : 'status-normal';

  return (
    <div className="hud-overlay">
      <div className="hud-top">
        <div className="hud-card">
          <span className="mode-badge">{hud.mode.toUpperCase()} MODE</span>
          <span className={`breath-status ${breathTone}`}>
            {breathLabel} ({hud.breathMotion.toFixed(2)})
          </span>
          <span className="pulse-readout">{hud.pulseBpm} BPM</span>
          {hud.isBlinking ? (
            <span className="flag-pill flag-warn">BLINK</span>
          ) : null}
          {hud.isTalking ? (
            <span className="flag-pill flag-alert">TALK</span>
          ) : null}
          {hud.excessiveMotion ? (
            <span className="flag-pill flag-alert">FLINCH</span>
          ) : null}
        </div>
      </div>

      <div className="hud-hints">
        <span>WASD: Move</span>
        <span>Mouse: Aim Flashlight</span>
        <span>Hold Space: Hold Breath (&gt;3s = Gasp)</span>
        <span>M: Gasp</span>
        <span>B: Blink</span>
        <span>Hold T: Talk</span>
        <span>F: Flinch</span>
      </div>
    </div>
  );
}
