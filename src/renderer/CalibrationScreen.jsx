import { useEffect, useRef, useState } from 'react';
import { bioProviderManager } from '../bio/BioProviderManager.js';
import { bioState } from '../bio/bioState.js';

const POLL_MS = 100;
const HINT_DEBOUNCE_MS = 250;

export function CalibrationScreen({
  bioMode,
  onEnterFacility,
  onSwitchToMock,
  onRetryCamera,
  onBackToTitle,
}) {
  const isLive = bioMode === 'live';
  const [ready, setReady] = useState(bioState.ready);
  const [hasStream, setHasStream] = useState(Boolean(bioState.cameraStream));
  const [cameras, setCameras] = useState([]);
  const [selectedCameraIndex, setSelectedCameraIndex] = useState(0);
  const [warmupPct, setWarmupPct] = useState(isLive ? 12 : 35);
  const [keyStatus, setKeyStatus] = useState({
    checked: false,
    configured: false,
    source: 'none',
    encryptionAvailable: true,
  });
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [keyError, setKeyError] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [liveTelemetry, setLiveTelemetry] = useState(() => ({
    holding: Boolean(bioState.isHoldingBreath),
    blinking: Boolean(bioState.isBlinking),
    pulseBpm: Math.round(bioState.pulseBpm || 0),
    restingBpm: bioState.restingBpm,
  }));
  const [hintBanner, setHintBanner] = useState(
    bioState.warningHint ||
      (isLive
        ? 'Initializing biometric calibration...'
        : 'Visor calibration preview active.'),
  );

  const pendingHintRef = useRef({ text: '', since: 0 });
  const streamSeenAtRef = useRef(0);
  const videoRef = useRef(null);

  useEffect(() => {
    let active = true;
    const loadStatus = async () => {
      try {
        const status = await window.bioKeyApi?.getApiKeyStatus?.();
        if (!active || !status) return;
        setKeyStatus({
          checked: true,
          configured: Boolean(status.configured),
          source: status.source || 'none',
          encryptionAvailable: status.encryptionAvailable !== false,
        });
      } catch {
        if (!active) return;
        setKeyStatus({
          checked: true,
          configured: false,
          source: 'none',
          encryptionAvailable: false,
        });
      }
    };
    void loadStatus();
    return () => {
      active = false;
    };
  }, [isLive]);

  useEffect(() => {
    const startTime = performance.now();
    pendingHintRef.current = { text: '', since: startTime };
    streamSeenAtRef.current = bioState.cameraStream ? startTime : 0;
    setWarmupPct(isLive ? 12 : 35);

    const timer = window.setInterval(() => {
      const now = performance.now();
      const videoEl = videoRef.current;
      const nextStream = isLive ? bioState.cameraStream : null;
      if (videoEl && videoEl.srcObject !== nextStream) {
        videoEl.srcObject = nextStream;
        if (nextStream) {
          videoEl.play().catch(() => {});
        }
      }
      const streamActive = Boolean(nextStream);
      setHasStream(streamActive);
      if (streamActive && streamSeenAtRef.current === 0) {
        streamSeenAtRef.current = now;
      } else if (!streamActive) {
        streamSeenAtRef.current = 0;
      }

      const currentReady = Boolean(bioState.ready);
      setReady(currentReady);

      const nextHolding = Boolean(bioState.isHoldingBreath);
      const nextBlinking = Boolean(bioState.isBlinking);
      const nextPulse = Math.round(bioState.pulseBpm || 0);
      const nextResting = bioState.restingBpm ?? null;
      setLiveTelemetry((prev) =>
        prev.holding === nextHolding &&
        prev.blinking === nextBlinking &&
        prev.pulseBpm === nextPulse &&
        prev.restingBpm === nextResting
          ? prev
          : {
              holding: nextHolding,
              blinking: nextBlinking,
              pulseBpm: nextPulse,
              restingBpm: nextResting,
            },
      );

      if (isLive) {
        if (currentReady) {
          setWarmupPct(100);
        } else if (streamActive && streamSeenAtRef.current > 0) {
          const streamElapsed = now - streamSeenAtRef.current;
          setWarmupPct(
            Math.min(
              92,
              Math.max(28, Math.round(28 + (streamElapsed / 2000) * 64)),
            ),
          );
        } else {
          setWarmupPct(12);
        }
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
          ? 'Center face and upper chest. Bright frontal light keeps tracking at 30 FPS.'
          : 'Visor illumination active. Hold Space to hold breath, or enter facility.');

      if (rawHint !== pendingHintRef.current.text) {
        pendingHintRef.current = { text: rawHint, since: now };
      } else if (now - pendingHintRef.current.since >= HINT_DEBOUNCE_MS) {
        setHintBanner((prev) => (prev === rawHint ? prev : rawHint));
      }
    }, POLL_MS);

    return () => {
      window.clearInterval(timer);
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [isLive]);

  const showKeyPrompt = isLive && keyStatus.checked && !keyStatus.configured;
  const canEnter = !isLive || (keyStatus.configured && hasStream && ready);

  const handleSaveApiKey = async (event) => {
    event?.preventDefault();
    const cleaned = apiKeyInput.trim();
    if (!cleaned) {
      setKeyError('Enter a valid SmartSpectra API key.');
      return;
    }
    setSavingKey(true);
    setKeyError('');
    try {
      const res = await window.bioKeyApi?.saveApiKey?.(cleaned);
      if (!res?.ok) {
        setKeyError(res?.error || 'Could not save API key.');
        return;
      }
      setApiKeyInput('');
      setKeyStatus((prev) => ({
        ...prev,
        checked: true,
        configured: true,
        source: 'saved',
      }));
      void bioProviderManager.start();
    } catch {
      setKeyError('Could not save API key.');
    } finally {
      setSavingKey(false);
    }
  };

  const handleClearApiKey = async () => {
    setKeyError('');
    try {
      await bioProviderManager.stop();
      await window.bioKeyApi?.clearApiKey?.();
      setKeyStatus((prev) => ({
        ...prev,
        checked: true,
        configured: false,
        source: 'none',
      }));
    } catch {
      setKeyError('Could not clear saved API key.');
    }
  };

  const handleOpenPortal = () => {
    void window.bioKeyApi?.openPortal?.();
  };

  useEffect(() => {
    let active = true;
    const refreshCameras = async () => {
      if (!navigator?.mediaDevices?.enumerateDevices) return;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!active) return;
        const videoInputs = devices.filter((d) => d.kind === 'videoinput');
        setCameras(videoInputs);
        setSelectedCameraIndex((prev) =>
          videoInputs.length > 0 ? Math.min(prev, videoInputs.length - 1) : 0,
        );
      } catch {
        // Ignore device enumeration failures
      }
    };

    void refreshCameras();
    const mediaDevices = navigator?.mediaDevices;
    mediaDevices?.addEventListener?.('devicechange', refreshCameras);

    return () => {
      active = false;
      mediaDevices?.removeEventListener?.('devicechange', refreshCameras);
    };
  }, [hasStream]);

  const handleSwitchCamera = () => {
    if (cameras.length <= 1) return;
    const nextIdx = (selectedCameraIndex + 1) % cameras.length;
    const nextCam = cameras[nextIdx];
    setSelectedCameraIndex(nextIdx);
    if (nextCam?.deviceId) {
      void bioProviderManager.setCameraDeviceId(nextCam.deviceId);
    }
  };

  const currentCamLabel =
    cameras[selectedCameraIndex]?.label
      ?.replaceAll('—', '-')
      .replaceAll('–', '-')
      .trim() || `CAMERA ${selectedCameraIndex + 1}`;

  return (
    <div className="screen-shell calibration-screen">
      <div className="calib-scanlines" aria-hidden="true" />
      {/* Flat pale-blue visor perimeter light kept active in live mode to preserve 30 FPS */}
      {isLive ? (
        <div className="calibration-visor-light" aria-hidden="true" />
      ) : null}

      <div className="calibration-panel">
        <div className="calib-header-row">
          <div>
            <div className="screen-eyebrow">
              FACILITY SECTOR 04 / BIOMETRIC ALIGNMENT
            </div>
            <h2 className="calib-heading">
              {isLive ? 'BIOMETRIC SENSOR CALIBRATION' : 'VISOR CALIBRATION'}
            </h2>
          </div>
          <div
            className={`calib-status-badge ${
              isLive ? (ready ? 'is-locked' : 'is-calibrating') : 'is-keyboard'
            }`}
          >
            {isLive
              ? ready
                ? 'SENSOR LOCKED: READY'
                : 'SENSOR ACTIVE: CALIBRATING'
              : 'KEYBOARD INPUT ACTIVE'}
          </div>
        </div>

        <div className="calib-camera-stage">
          <video
            ref={videoRef}
            className={`calib-video${isLive && hasStream ? ' is-live' : ' is-hidden'}`}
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
            viewBox="0 0 320 240"
            aria-hidden="true"
          >
            <ellipse
              cx="160"
              cy="76"
              rx="42"
              ry="50"
              fill="none"
              stroke="rgba(186, 230, 253, 0.72)"
              strokeWidth="2"
              strokeDasharray="6 4"
            />
            <path
              d="M 48 232 C 60 156, 102 138, 160 138 C 218 138, 260 156, 272 232"
              fill="none"
              stroke="rgba(186, 230, 253, 0.65)"
              strokeWidth="2"
              strokeDasharray="6 4"
            />
            <line
              x1="100"
              y1="184"
              x2="220"
              y2="184"
              stroke="rgba(125, 211, 252, 0.48)"
              strokeWidth="1.5"
            />
          </svg>

          <div className="calib-guide-caption">CENTER FACE AND COLLARBONES</div>
        </div>

        <div className="calib-readout-grid" aria-label="Live sensor test bar">
          <div className="calib-readout-cell">
            <span className="calib-cell-label">BREATH</span>
            <span
              className={`calib-cell-value ${
                liveTelemetry.holding ? 'text-calm' : ''
              }`}
            >
              {liveTelemetry.holding ? 'HOLDING' : 'BREATHING'}
            </span>
          </div>
          <div className="calib-readout-cell">
            <span className="calib-cell-label">BLINK</span>
            <span
              className={`calib-cell-value ${
                liveTelemetry.blinking ? 'text-warn' : ''
              }`}
            >
              {liveTelemetry.blinking ? 'DETECTED' : 'READY'}
            </span>
          </div>
          <div className="calib-readout-cell">
            <span className="calib-cell-label">PULSE</span>
            <span className="calib-cell-value">
              {liveTelemetry.pulseBpm > 0
                ? `${liveTelemetry.pulseBpm} BPM${
                    liveTelemetry.restingBpm
                      ? ` (BASE ${liveTelemetry.restingBpm})`
                      : ''
                  }`
                : '--'}
            </span>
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

        {showKeyPrompt ? (
          <form className="calib-byok-panel" onSubmit={handleSaveApiKey}>
            <div className="calib-byok-title">
              SMARTSPECTRA API KEY REQUIRED
            </div>
            <p className="calib-byok-copy">
              Live webcam tracking requires a free Presage SmartSpectra key.
              Keys are encrypted locally on this device and never bundled in the
              app.
            </p>
            <div className="calib-byok-row">
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Paste SmartSpectra API key"
                autoComplete="off"
                spellCheck={false}
                className="calib-byok-input"
                disabled={savingKey || !keyStatus.encryptionAvailable}
              />
              <button
                type="submit"
                className="calib-byok-save-btn"
                disabled={savingKey || !keyStatus.encryptionAvailable}
              >
                {savingKey ? 'SAVING...' : 'SAVE KEY'}
              </button>
            </div>
            {keyError ? (
              <div className="calib-byok-error" role="alert">
                {keyError}
              </div>
            ) : !keyStatus.encryptionAvailable ? (
              <div className="calib-byok-error" role="alert">
                OS encryption unavailable. Place SMARTSPECTRA_API_KEY in a .env
                file next to the app executable, or use Keyboard Mode.
              </div>
            ) : null}
            <div className="calib-byok-links">
              <button
                type="button"
                className="calib-byok-link-btn"
                onClick={handleOpenPortal}
              >
                GET FREE KEY: https://physiology.presagetech.com/auth/register
              </button>
              <button
                type="button"
                className="calib-byok-fallback-btn"
                onClick={onSwitchToMock}
              >
                - PLAY KEYBOARD MODE
              </button>
            </div>
          </form>
        ) : null}

        <div className="calib-actions">
          <button
            type="button"
            className="horror-menu-item horror-menu-primary calib-action-btn"
            disabled={!canEnter}
            onClick={onEnterFacility}
          >
            <span className="calib-action-dash" aria-hidden="true">
              -
            </span>
            <span>
              {canEnter
                ? 'ENTER FACILITY'
                : showKeyPrompt
                  ? 'API KEY REQUIRED'
                  : hasStream
                    ? 'CALIBRATING SENSOR...'
                    : 'SENSOR UNAVAILABLE'}
            </span>
          </button>

          {!isLive ? (
            <button
              type="button"
              className="horror-menu-item calib-action-btn"
              onClick={onRetryCamera}
            >
              <span className="calib-action-dash" aria-hidden="true">
                -
              </span>
              <span>RETRY CAMERA</span>
            </button>
          ) : null}

          {cameras.length > 1 ? (
            <button
              type="button"
              className="horror-menu-item calib-action-btn"
              onClick={handleSwitchCamera}
            >
              <span className="calib-action-dash" aria-hidden="true">
                -
              </span>
              <span>SWITCH CAMERA: {currentCamLabel}</span>
            </button>
          ) : null}

          {isLive && keyStatus.configured && keyStatus.source === 'saved' ? (
            <button
              type="button"
              className="horror-menu-item calib-action-btn"
              onClick={handleClearApiKey}
            >
              <span className="calib-action-dash" aria-hidden="true">
                -
              </span>
              <span>CLEAR SAVED KEY</span>
            </button>
          ) : null}

          {isLive ? (
            <button
              type="button"
              className="horror-menu-item calib-action-btn"
              onClick={onSwitchToMock}
            >
              <span className="calib-action-dash" aria-hidden="true">
                -
              </span>
              <span>USE KEYBOARD INPUT</span>
            </button>
          ) : null}

          <button
            type="button"
            className="horror-menu-item calib-action-btn"
            onClick={onBackToTitle}
          >
            <span className="calib-action-dash" aria-hidden="true">
              -
            </span>
            <span>RETURN TO TITLE</span>
          </button>
        </div>
      </div>
    </div>
  );
}
