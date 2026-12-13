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
      : 'Previewing helmet visor calibration in Keyboard Mock Mode.',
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
          : 'Mock visor illumination active — press Space/B/M/T/F in-game or Enter Facility.');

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
      {/* Bright pale-blue visor illumination frame for low-light webcam face lighting */}
      <div className="calibration-visor-light" aria-hidden="true" />

      <div className="screen-panel calibration-panel">
        <div className="screen-eyebrow">
          HELMET VISOR ILLUMINATION &amp; BIOMETRIC ALIGNMENT
        </div>
        <h2 className="calib-heading">
          {isLive ? 'LIVE BIOMETRIC CALIBRATION' : 'CALIBRATION PREVIEW (MOCK)'}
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
                ? 'AWAITING WEBCAM STREAM (DAY 5 SMARTSPECTRA)'
                : 'CAMERA FEED INACTIVE — MOCK KEYBOARD MODE'}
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

        <div className="action-row">
          <button
            type="button"
            className="btn-primary"
            disabled={!canEnter}
            onClick={onEnterFacility}
          >
            {canEnter ? 'ENTER FACILITY' : 'LIVE CAMERA CONNECTS DAY 5'}
          </button>

          {isLive ? (
            <button
              type="button"
              className="btn-secondary"
              onClick={onSwitchToMock}
            >
              SWITCH TO KEYBOARD MODE (0 CREDITS)
            </button>
          ) : null}

          <button type="button" className="btn-ghost" onClick={onBackToTitle}>
            BACK TO TITLE
          </button>
        </div>
      </div>
    </div>
  );
}
