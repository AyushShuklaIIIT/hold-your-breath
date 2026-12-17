import { useEffect, useRef, useState } from 'react';
import { bioState } from '../bio/bioState.js';
import { gameState } from '../game/gameState.js';
import { CaughtOverlay } from './CaughtOverlay.jsx';
import { EscapedOverlay } from './EscapedOverlay.jsx';

const HUD_POLL_MS = 100; // 10 Hz max React HUD polling rate
const FALLBACK_BANNER_MS = 5000;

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
    pointerLocked: Boolean(
      gameState.pointerLocked || document.pointerLockElement,
    ),
    forcedGaspActive: gameState.forcedGaspActive,
    isHiding: gameState.isHiding,
    heardAlert: gameState.heardAlert,
    raggedBreathAlert: gameState.raggedBreathAlert,
    jumpscare: gameState.jumpscare,
    caught: gameState.caught,
    breakersDone: gameState.breakersDone,
    breakersTotal: gameState.breakersTotal,
    exitUnlocked: gameState.exitUnlocked,
    escaped: gameState.escaped,
    elapsedSeconds: Number(gameState.elapsedSeconds.toFixed(1)),
    interactPrompt: gameState.interactPrompt,
    interactProgress: Number(gameState.interactProgress.toFixed(2)),
    compassAngleDeg: gameState.compassAngleDeg,
    compassLabel: gameState.compassLabel,
    compassDist: gameState.compassDist,
    powerNotice: gameState.powerNotice,
    warningHint: bioState.warningHint,
    runStats: {
      durationSec: Number(gameState.runStats.durationSec.toFixed(1)),
      breakersRestored: gameState.runStats.breakersRestored,
      breakersTotal: gameState.runStats.breakersTotal,
      peakBpm: gameState.runStats.peakBpm,
      totalBlinks: gameState.runStats.totalBlinks,
      longestHoldSec: Number(gameState.runStats.longestHoldSec.toFixed(1)),
    },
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
    a.raggedBreathAlert === b.raggedBreathAlert &&
    a.jumpscare === b.jumpscare &&
    a.caught === b.caught &&
    a.breakersDone === b.breakersDone &&
    a.breakersTotal === b.breakersTotal &&
    a.exitUnlocked === b.exitUnlocked &&
    a.escaped === b.escaped &&
    a.elapsedSeconds === b.elapsedSeconds &&
    a.interactPrompt === b.interactPrompt &&
    a.interactProgress === b.interactProgress &&
    a.compassAngleDeg === b.compassAngleDeg &&
    a.compassLabel === b.compassLabel &&
    a.compassDist === b.compassDist &&
    a.powerNotice === b.powerNotice &&
    a.warningHint === b.warningHint &&
    a.runStats.durationSec === b.runStats.durationSec &&
    a.runStats.breakersRestored === b.runStats.breakersRestored &&
    a.runStats.breakersTotal === b.runStats.breakersTotal &&
    a.runStats.peakBpm === b.runStats.peakBpm &&
    a.runStats.totalBlinks === b.runStats.totalBlinks &&
    a.runStats.longestHoldSec === b.runStats.longestHoldSec
  );
}

/**
 * Diegetic helmet-visor HUD overlay polling bioState and gameState at 10 Hz.
 */
export function HudOverlay({ paused = false, onRestartRun, onQuitToTitle }) {
  const [hud, setHud] = useState(readHudSnapshot);
  const [fallbackBannerActive, setFallbackBannerActive] = useState(false);
  const prevModeRef = useRef(bioState.mode);
  const fallbackTimerRef = useRef(null);

  useEffect(() => {
    const intervalId = setInterval(() => {
      const next = readHudSnapshot();
      if (prevModeRef.current === 'live' && next.mode === 'mock') {
        setFallbackBannerActive(true);
        if (fallbackTimerRef.current !== null) {
          window.clearTimeout(fallbackTimerRef.current);
        }
        fallbackTimerRef.current = window.setTimeout(() => {
          fallbackTimerRef.current = null;
          setFallbackBannerActive(false);
        }, FALLBACK_BANNER_MS);
      } else if (prevModeRef.current !== 'live' && next.mode === 'live') {
        if (fallbackTimerRef.current !== null) {
          window.clearTimeout(fallbackTimerRef.current);
          fallbackTimerRef.current = null;
        }
        setFallbackBannerActive(false);
      }
      prevModeRef.current = next.mode;

      setHud((prev) => (isSameSnapshot(prev, next) ? prev : next));
    }, HUD_POLL_MS);

    return () => {
      clearInterval(intervalId);
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
    };
  }, []);

  const isLowOxygen = hud.oxygen < 30;
  const isGasping = hud.forcedGaspActive || hud.breathMotion >= 0.85;
  const isSilentHold =
    hud.isHoldingBreath && !hud.forcedGaspActive && !hud.raggedBreathAlert;
  const isHeard =
    hud.raggedBreathAlert ||
    (!isSilentHold && (hud.heardAlert || hud.stalkerState === 'CHASE'));

  const breathTag = hud.raggedBreathAlert
    ? 'RAGGED BREATH: IT HEARD YOU'
    : isSilentHold
      ? 'HOLDING BREATH: SILENT'
      : isHeard
        ? 'IT HEARD YOU'
        : isGasping
          ? 'AUDIBLE GASP'
          : hud.isHiding
            ? 'ALCOVE COVER'
            : 'BREATHING';

  const endScreenActive = hud.caught || hud.escaped;
  const hideHudDuringJumpscare = hud.jumpscare && !endScreenActive;
  const hypoxiaOpacity =
    !endScreenActive && hud.oxygen < 35
      ? Number((((35 - hud.oxygen) / 35) * 0.85).toFixed(3))
      : 0;

  return (
    <div
      className={`visor-hud${isLowOxygen ? ' visor-low-o2' : ''}${
        hud.mode === 'live' ? ' visor-live-mode' : ''
      }`}
    >
      <div
        className="visor-hypoxia-vignette"
        style={{ opacity: hypoxiaOpacity }}
        aria-hidden="true"
      />
      <div className="visor-glow-frame" aria-hidden="true" />

      {!hideHudDuringJumpscare ? (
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
              {hud.isBlinking ? (
                <span className="visor-flag">BLINK</span>
              ) : null}
              {hud.isTalking ? (
                <span className="visor-flag visor-flag-danger">VOICE</span>
              ) : null}
              {hud.excessiveMotion ? (
                <span className="visor-flag visor-flag-danger">FLINCH</span>
              ) : null}
            </div>
          </div>

          <div className="visor-center-stack">
            <div className="visor-compass">
              <span
                className={`compass-arrow ${hud.exitUnlocked ? 'text-ready' : ''}`}
                style={{ transform: `rotate(${hud.compassAngleDeg}deg)` }}
                aria-hidden="true"
              >
                ▲
              </span>
              <span
                className={`compass-target ${hud.exitUnlocked ? 'text-ready' : ''}`}
              >
                {hud.compassLabel} · {hud.compassDist}m
              </span>
            </div>
            <div
              className={`visor-objective ${hud.exitUnlocked ? 'objective-unlocked' : ''}`}
            >
              {hud.exitUnlocked
                ? 'AIRLOCK UNLOCKED: REACH NORTH EXIT'
                : `POWER RESTORED: ${hud.breakersDone} / ${hud.breakersTotal}`}
            </div>
          </div>

          <div className="visor-vitals-block">
            <span className="visor-mode-pill">
              {hud.mode === 'live' ? 'BIOMETRIC' : 'SIMULATED'}
            </span>
            <span className="visor-bpm">
              {hud.pulseBpm > 0 ? `${hud.pulseBpm} BPM` : '-- BPM'}
            </span>
          </div>
        </div>
      ) : null}

      {!hideHudDuringJumpscare ? (
        <div className="visor-mid-stack">
          {!paused && !endScreenActive && hud.powerNotice ? (
            <div className="visor-power-notice" role="status">
              {hud.powerNotice}
            </div>
          ) : null}

          {!paused && !endScreenActive && fallbackBannerActive ? (
            <div className="visor-fallback-banner" role="alert">
              CAMERA SIGNAL LOST: KEYBOARD OVERRIDE ACTIVE [HOLD SPACE = HOLD
              BREATH]
            </div>
          ) : !paused && !endScreenActive && hud.warningHint ? (
            <div className="visor-toast" role="status">
              {hud.warningHint}
            </div>
          ) : null}

          {!paused && !endScreenActive && hud.interactPrompt ? (
            <div className="visor-interact-box">
              <div className="visor-interact-text">{hud.interactPrompt}</div>
              {hud.interactProgress > 0 ? (
                <div className="visor-interact-track">
                  <div
                    className="visor-interact-fill"
                    style={{
                      width: `${Math.round(hud.interactProgress * 100)}%`,
                    }}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {!paused && !endScreenActive && !hud.pointerLocked ? (
            <div className="visor-lock-prompt">
              Click to Lock Mouse / ESC to Release
            </div>
          ) : null}
        </div>
      ) : null}

      {hud.caught ? (
        <CaughtOverlay
          runStats={hud.runStats}
          onRetry={onRestartRun}
          onQuitToTitle={onQuitToTitle}
        />
      ) : null}

      {hud.escaped ? (
        <EscapedOverlay
          runStats={hud.runStats}
          onRetry={onRestartRun}
          onQuitToTitle={onQuitToTitle}
        />
      ) : null}

      {!hideHudDuringJumpscare ? (
        <div className="visor-bottom-hints">
          <span>WASD Move</span>
          <span>Mouse / ←·→ Look</span>
          <span>Hold Space: Hold Breath</span>
          <span>Hold E: Breaker</span>
          <span>P Pause</span>
          <span>M Gasp · B Blink · T Talk · F Flinch</span>
        </div>
      ) : null}
    </div>
  );
}
