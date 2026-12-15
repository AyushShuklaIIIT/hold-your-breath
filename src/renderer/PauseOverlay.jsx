export function PauseOverlay({
  bioMode,
  masterVolume,
  onChangeMasterVolume,
  onResume,
  onRetryCamera,
  onRestartRun,
  onQuitToTitle,
}) {
  const volumePercent = Math.round(masterVolume * 100);

  return (
    <div
      className="pause-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Pause Menu"
    >
      <div className="pause-panel">
        <div className="pause-eyebrow">SIMULATION SUSPENDED</div>
        <h2 className="pause-heading">PAUSED</h2>
        <div className="pause-status-line">
          {bioMode === 'live'
            ? 'BIOMETRIC SENSOR OFFLINE'
            : 'KEYBOARD INPUT SUSPENDED'}
        </div>

        <nav className="pause-actions" aria-label="Pause Options">
          <button
            type="button"
            className="horror-menu-item horror-menu-primary"
            onClick={onResume}
          >
            <span className="menu-marker" aria-hidden="true" />
            <span>RESUME</span>
          </button>

          {bioMode === 'mock' ? (
            <button
              type="button"
              className="horror-menu-item"
              onClick={onRetryCamera}
            >
              <span className="menu-marker" aria-hidden="true" />
              <span>RETRY CAMERA</span>
            </button>
          ) : null}

          <button
            type="button"
            className="horror-menu-item"
            onClick={onRestartRun}
          >
            <span className="menu-marker" aria-hidden="true" />
            <span>RESTART RUN</span>
          </button>

          <button
            type="button"
            className="horror-menu-item horror-menu-danger"
            onClick={onQuitToTitle}
          >
            <span className="menu-marker" aria-hidden="true" />
            <span>QUIT TO TITLE</span>
          </button>
        </nav>

        <div className="pause-volume-row">
          <label htmlFor="pause-master-volume" className="footer-label">
            VOLUME
          </label>
          <div className="horror-slider-wrap">
            <div
              className="horror-slider-fill"
              style={{ width: `${volumePercent}%` }}
              aria-hidden="true"
            />
            <input
              id="pause-master-volume"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={masterVolume}
              onChange={(e) => onChangeMasterVolume(Number(e.target.value))}
              className="horror-slider-input"
            />
          </div>
          <span className="footer-val volume-pct">{volumePercent}%</span>
        </div>
      </div>
    </div>
  );
}
