import { useEffect, useRef, useState } from 'react';
import { bioState } from '../bio/bioState.js';

const POLL_MS = 100;
const HINT_DEBOUNCE_MS = 250;

export function CalibrationScreen({
  bioMode,
  onEnterFacility,
  onSwitchToMock,
  onBackToTitle,
}) {
  const isLive = bioMode === 'live';
  const [ready, setReady] = useState(bioState.ready);
  const [warmupPct, setWarmupPct] = useState(isLive ? 15 : 35);
  const [hintBanner, setHintBanner] = useState(
    isLive
      ? 'Initializing biometric calibration...'
      : 'Visor calibration preview active.',
  );

  const pendingHintRef = useRef({ text: '', since: 0 });
  const videoRef = useRef(null);

  useEffect(() => {
    const startTime = performance.now();
    pendingHintRef.current = { text: '', since: startTime };
    setWarmupPct(isLive ? 15 : 35);

    const timer = window.setInterval(() => {
      const now = performance.now();
      const currentReady = Boolean(bioState.ready);
      setReady(currentReady);

      if (isLive) {
        setWarmupPct(currentReady ? 100 : 25);
      } else {
        const elapsed = now - startTime;
        const pct = currentReady
          ? Math.min(100, Math.round(35 + (elapsed / 800) * 65))
          : 35;
        setWarmupPct(pct);
      }

      const rawHint =
        bioState.warningHint ||
        (isLive
          ? 'Center face and upper chest inside the guide.'
          : 'Visor illumination active. Press Space, B, M, T, or F in-game, or enter facility.');

      if (rawHint !== pendingHintRef.current.text) {
        pendingHintRef.current = { text: rawHint, since: now };
      } else if (now - pendingHintRef.current.since >= HINT_DEBOUNCE_MS) {
        setHintBanner((prev) => (prev === rawHint ? prev : rawHint));
      }
    }, POLL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [isLive]);

  const canEnter = !isLive || ready;

  return (
    <div className="screen-shell calibration-screen">
      {/* Pale-blue visor illumination frame for low-light webcam face lighting */}
      <div className="calibration-visor-light" aria-hidden="true" />

      <div className="calibration-panel">
        <div className="screen-eyebrow">
          HELMET VISOR ILLUMINATION / BIOMETRIC ALIGNMENT
        </div>
        <h2 className="calib-heading">
          {isLive ? 'BIOMETRIC SENSOR CALIBRATION' : 'VISOR CALIBRATION'}
        </h2>

        <div className="calib-camera-stage">
          <video
            ref={videoRef}
            className={`calib-video${isLive ? ' is-live' : ' is-hidden'}`}
            autoPlay
            playsInline
            muted
          />

          <div className="calib-camera-placeholder">
            <div className="calib-placeholder-label">
              {isLive
                ? 'AWAITING CAMERA SIGNAL'
                : 'CAMERA FEED INACTIVE: KEYBOARD INPUT'}
            </div>
          </div>

          <svg
            className="calib-silhouette-guide"
            viewBox="0 0 320 220"
            aria-hidden="true"
          >
            <ellipse
              cx="160"
              cy="78"
              rx="38"
              ry="48"
              fill="none"
              stroke="rgba(186, 230, 253, 0.72)"
              strokeWidth="2"
              strokeDasharray="6 4"
            />
            <path
              d="M 86 212 C 92 152, 122 136, 160 136 C 198 136, 228 152, 234 212"
              fill="none"
              stroke="rgba(186, 230, 253, 0.65)"
              strokeWidth="2"
              strokeDasharray="6 4"
            />
            <line
              x1="115"
              y1="176"
              x2="205"
              y2="176"
              stroke="rgba(125, 211, 252, 0.45)"
              strokeWidth="1.5"
            />
          </svg>

          <div className="calib-guide-caption">
            ALIGN FACE &amp; UPPER CHEST FOR BREATH TRACKING
          </div>
        </div>

        <div
          className={`calib-hint-banner${ready ? ' is-ready' : ' is-warn'}`}
          role="status"
        >
          {hintBanner}
        </div>

        <div className="calib-warmup-box">
          <div className="calib-warmup-header">
            <span>SIGNAL WARM-UP</span>
            <span className={ready ? 'text-ready' : 'text-warn'}>
              {ready && warmupPct >= 100 ? 'READY' : `${warmupPct}%`}
            </span>
          </div>
          <div className="calib-warmup-track">
            <div
              className="calib-warmup-fill"
              style={{ width: `${warmupPct}%` }}
            />
          </div>
        </div>

        <div className="calib-actions">
          <button
            type="button"
            className="horror-menu-item horror-menu-primary"
            disabled={!canEnter}
            onClick={onEnterFacility}
          >
            <span className="menu-marker" aria-hidden="true" />
            <span>{canEnter ? 'ENTER FACILITY' : 'SENSOR UNAVAILABLE'}</span>
          </button>

          {isLive ? (
            <button
              type="button"
              className="horror-menu-item"
              onClick={onSwitchToMock}
            >
              <span className="menu-marker" aria-hidden="true" />
              <span>USE KEYBOARD INPUT</span>
            </button>
          ) : null}

          <button
            type="button"
            className="horror-menu-item"
            onClick={onBackToTitle}
          >
            <span className="menu-marker" aria-hidden="true" />
            <span>RETURN TO TITLE</span>
          </button>
        </div>
      </div>
    </div>
  );
}
