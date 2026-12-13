export function PauseOverlay({
  bioMode,
  masterVolume,
  onChangeMasterVolume,
  onResume,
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
      <div className="screen-panel pause-panel">
        <div className="screen-eyebrow">SIMULATION SUSPENDED</div>
        <h2 className="pause-heading">PAUSED</h2>
        <div className="pause-credit-pill">
          {bioMode === 'live'
            ? 'SMARTSPECTRA SESSION STOPPED — 0 CREDITS BURNING'
            : 'MOCK BIO INPUT SUSPENDED — 0 CREDITS'}
        </div>

        <div className="panel-section volume-row">
          <div className="volume-label-group">
            <label htmlFor="pause-master-volume" className="section-label">
              MASTER VOLUME
            </label>
            <span className="volume-value">{volumePercent}%</span>
          </div>
          <input
            id="pause-master-volume"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={masterVolume}
            onChange={(e) => onChangeMasterVolume(Number(e.target.value))}
            className="visor-slider"
          />
        </div>

        <div className="pause-actions">
          <button type="button" className="btn-primary" onClick={onResume}>
            RESUME (P / ESC)
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={onRestartRun}
          >
            RESTART RUN
          </button>
          <button type="button" className="btn-danger" onClick={onQuitToTitle}>
            QUIT TO TITLE
          </button>
        </div>
      </div>
    </div>
  );
}
