import { useEffect, useRef, useState } from 'react';
import { bioState } from '../bio/bioState.js';
import { gameState } from '../game/gameState.js';
import { CaughtOverlay } from './CaughtOverlay.jsx';
import { EscapedOverlay } from './EscapedOverlay.jsx';

const HUD_POLL_MS = 100;
const FALLBACK_BANNER_MS = 5000;
const EMPTY_TIMELINE = [];

function readHudSnapshot() {
  const runEnded = Boolean(gameState.caught || gameState.escaped);
  const sampleCount = runEnded
    ? Math.min(
        gameState.runStats.bpmSampleCount,
        gameState.runStats.bpmSamples.length,
      )
    : 0;
  const eventCount = runEnded
    ? Math.min(
        gameState.runStats.bioEventCount,
        gameState.runStats.bioEvents.length,
      )
    : 0;

  return {
    mode: bioState.mode,
    breathMotion: Number(bioState.breathMotion.toFixed(2)),
    isHoldingBreath: bioState.isHoldingBreath,
    isBlinking: bioState.isBlinking,
    isTalking: bioState.isTalking,
    pulseBpm: Math.round(bioState.pulseBpm),
    restingBpm: gameState.restingBpm,
    panicPct: Math.round((gameState.panicLevel || 0) * 100),
    dominantExpression: gameState.dominantExpression,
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
    phase: gameState.phase,
    overrideProgress: Number((gameState.overrideProgress || 0).toFixed(2)),
    inLocker: Boolean(gameState.inLocker),
    exitUnlocked: gameState.exitUnlocked,
    escaped: gameState.escaped,
    elapsedSeconds: Number(gameState.elapsedSeconds.toFixed(1)),
    interactPrompt: gameState.interactPrompt,
    interactProgress: Number(gameState.interactProgress.toFixed(2)),
    compassAngleDeg: gameState.compassAngleDeg,
    compassLabel: gameState.compassLabel,
    compassDist: gameState.compassDist,
    powerNotice: gameState.powerNotice,
    sectorCode: gameState.sectorCode,
    visorAlert: gameState.visorAlert,
    warningHint: bioState.warningHint,
    runStats: {
      sectorCode: gameState.runStats.sectorCode,
      durationSec: Number(gameState.runStats.durationSec.toFixed(1)),
      breakersRestored: gameState.runStats.breakersRestored,
      breakersTotal: gameState.runStats.breakersTotal,
      peakBpm: gameState.runStats.peakBpm,
      restingBpm: gameState.runStats.restingBpm,
      totalBlinks: gameState.runStats.totalBlinks,
      longestHoldSec: Number(gameState.runStats.longestHoldSec.toFixed(1)),
      panicSpikes: gameState.runStats.panicSpikes,
      vocalAlerts: gameState.runStats.vocalAlerts,
      bpmSampleCount: sampleCount,
      bioEventCount: eventCount,
      bpmSamples: runEnded
        ? gameState.runStats.bpmSamples.slice(0, sampleCount).map((s) => ({
            t: s.t,
            bpm: s.bpm,
            panic: s.panic,
          }))
        : EMPTY_TIMELINE,
      bioEvents: runEnded
        ? gameState.runStats.bioEvents.slice(0, eventCount).map((e) => ({
            t: e.t,
            type: e.type,
            label: e.label,
          }))
        : EMPTY_TIMELINE,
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
    a.restingBpm === b.restingBpm &&
    a.panicPct === b.panicPct &&
    a.dominantExpression === b.dominantExpression &&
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
    a.phase === b.phase &&
    a.overrideProgress === b.overrideProgress &&
    a.inLocker === b.inLocker &&
    a.exitUnlocked === b.exitUnlocked &&
    a.escaped === b.escaped &&
    a.elapsedSeconds === b.elapsedSeconds &&
    a.interactPrompt === b.interactPrompt &&
    a.interactProgress === b.interactProgress &&
    a.compassAngleDeg === b.compassAngleDeg &&
    a.compassLabel === b.compassLabel &&
    a.compassDist === b.compassDist &&
    a.powerNotice === b.powerNotice &&
    a.sectorCode === b.sectorCode &&
    a.visorAlert === b.visorAlert &&
    a.warningHint === b.warningHint &&
    a.runStats.sectorCode === b.runStats.sectorCode &&
    a.runStats.durationSec === b.runStats.durationSec &&
    a.runStats.breakersRestored === b.runStats.breakersRestored &&
    a.runStats.breakersTotal === b.runStats.breakersTotal &&
    a.runStats.peakBpm === b.runStats.peakBpm &&
    a.runStats.restingBpm === b.runStats.restingBpm &&
    a.runStats.totalBlinks === b.runStats.totalBlinks &&
    a.runStats.longestHoldSec === b.runStats.longestHoldSec &&
    a.runStats.panicSpikes === b.runStats.panicSpikes &&
    a.runStats.vocalAlerts === b.runStats.vocalAlerts &&
    a.runStats.bpmSampleCount === b.runStats.bpmSampleCount &&
    a.runStats.bioEventCount === b.runStats.bioEventCount &&
    a.runStats.bpmSamples.length === b.runStats.bpmSamples.length &&
    a.runStats.bioEvents.length === b.runStats.bioEvents.length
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
          : hud.inLocker
            ? 'INSIDE LOCKER'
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
                className={`compass-arrow ${
                  hud.exitUnlocked
                    ? 'text-ready'
                    : hud.phase === 2
                      ? 'text-override'
                      : ''
                }`}
                style={{ transform: `rotate(${hud.compassAngleDeg}deg)` }}
                aria-hidden="true"
              >
                <svg
                  className="compass-arrow-svg"
                  width="16"
                  height="18"
                  viewBox="0 0 16 18"
                >
                  <path
                    d="M8 1 L14.5 16 L8 12.2 L1.5 16 Z"
                    fill="currentColor"
                    stroke="rgba(5, 9, 16, 0.92)"
                    strokeWidth="1.1"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <span
                className={`compass-target ${
                  hud.exitUnlocked
                    ? 'text-ready'
                    : hud.phase === 2
                      ? 'text-override'
                      : ''
                }`}
              >
                {hud.compassLabel} · {hud.compassDist}m
              </span>
            </div>
            <div
              className={`visor-objective ${
                hud.phase === 3 || hud.exitUnlocked
                  ? 'objective-red-alert'
                  : hud.phase === 2
                    ? 'objective-override'
                    : ''
              }`}
            >
              {hud.phase === 3 || hud.exitUnlocked
                ? `${hud.sectorCode} · PHASE 3: RED ALERT - EVACUATE`
                : hud.phase === 2
                  ? `${hud.sectorCode} · PHASE 2: SECURITY OVERRIDE`
                  : `${hud.sectorCode} · PHASE 1: RESTORE BREAKERS (${hud.breakersDone} / ${hud.breakersTotal})`}
            </div>
          </div>

          <div className="visor-vitals-block">
            <div className="visor-vitals-top">
              <span className="visor-mode-pill">
                {hud.mode === 'live' ? 'BIOMETRIC' : 'SIMULATED'}
              </span>
              <span className="visor-bpm">
                {hud.pulseBpm > 0 ? `${hud.pulseBpm} BPM` : '-- BPM'}
              </span>
            </div>
            <div className="visor-panic-row">
              <span className="visor-panic-label">
                {hud.restingBpm ? `REST ${hud.restingBpm}` : 'PANIC'}
              </span>
              <div className="visor-panic-track">
                <div
                  className={`visor-panic-fill${hud.panicPct >= 65 ? ' is-high' : ''}`}
                  style={{ width: `${hud.panicPct}%` }}
                />
              </div>
              <span className="visor-panic-pct">{hud.panicPct}%</span>
            </div>
          </div>
        </div>
      ) : null}

      {!hideHudDuringJumpscare ? (
        <div className="visor-mid-stack">
          {!paused && !endScreenActive && hud.visorAlert ? (
            <div className="visor-panic-alert" role="alert">
              {hud.visorAlert}
            </div>
          ) : null}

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
          <span>E: Interact / Hide</span>
          <span>P Pause</span>
          <span>
            {hud.mode === 'live'
              ? 'M Gasp · B Blink · T Talk · F Flinch'
              : 'M Gasp · B Blink · T Talk · F Flinch · G Panic'}
          </span>
        </div>
      ) : null}
    </div>
  );
}
