export function TitleScreen({
  bioMode,
  onChangeBioMode,
  masterVolume,
  onChangeMasterVolume,
  onEnterFacility,
  onPreviewCalibration,
}) {
  const volumePercent = Math.round(masterVolume * 100);

  return (
    <div className="screen-shell title-screen">
      <div className="visor-glow-frame" />
      <div className="screen-panel title-panel">
        <div className="screen-eyebrow">
          SECTOR 04 CONTAINMENT BREACH · BIOMETRIC STEALTH HORROR
        </div>
        <h1 className="title-heading">HOLD YOUR BREATH</h1>
        <p className="title-tagline">
          Restore the 3 emergency circuit breakers and reach the airlock. It
          hunts what it hears—and moves when you blink.
        </p>

        <div className="panel-section">
          <div className="section-label">BIOMETRIC INPUT SOURCE</div>
          <div
            className="mode-grid"
            role="radiogroup"
            aria-label="Biometric input source"
          >
            <button
              type="button"
              role="radio"
              aria-checked={bioMode === 'mock'}
              className={`mode-card${bioMode === 'mock' ? ' is-selected' : ''}`}
              onClick={() => onChangeBioMode('mock')}
            >
              <div className="mode-card-header">
                <span className="mode-card-title">Keyboard Mock Mode</span>
                <span className="mode-badge mode-badge-safe">0 CREDITS</span>
              </div>
              <p className="mode-card-desc">
                Simulate breath-holds, gasps, blinks, speech, and flinches with
                keyboard controls. Default for safe development &amp; testing.
              </p>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={bioMode === 'live'}
              className={`mode-card${bioMode === 'live' ? ' is-selected' : ''}`}
              onClick={() => onChangeBioMode('live')}
            >
              <div className="mode-card-header">
                <span className="mode-card-title">
                  Live Camera (SmartSpectra)
                </span>
                <span className="mode-badge mode-badge-stub">DAY 5 STUB</span>
              </div>
              <p className="mode-card-desc">
                Enters the visor Calibration Overlay first. Live webcam tracking
                connects on Day 5 (currently stubbed at 0 credits).
              </p>
            </button>
          </div>
        </div>

        <div className="panel-section volume-row">
          <div className="volume-label-group">
            <label htmlFor="title-master-volume" className="section-label">
              MASTER VOLUME
            </label>
            <span className="volume-value">{volumePercent}%</span>
          </div>
          <input
            id="title-master-volume"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={masterVolume}
            onChange={(e) => onChangeMasterVolume(Number(e.target.value))}
            className="visor-slider"
          />
        </div>

        <div className="action-row">
          <button
            type="button"
            className="btn-primary"
            onClick={onEnterFacility}
          >
            {bioMode === 'live' ? 'CALIBRATE & ENTER' : 'ENTER FACILITY'}
          </button>

          {bioMode === 'mock' ? (
            <button
              type="button"
              className="btn-secondary"
              onClick={onPreviewCalibration}
            >
              PREVIEW CALIBRATION
            </button>
          ) : null}
        </div>

        <div className="panel-section how-to-play">
          <div className="section-label">SURVIVAL PROTOCOL</div>
          <ul className="protocol-list">
            <li>
              <strong>Navigate &amp; Power Up:</strong> Move with{' '}
              <code>WASD</code>, look with <code>Mouse</code> (click view to
              lock) or <code>← / →</code>, and hold <code>E</code> for 2s on 3
              Circuit Breakers before heading to the green Exit Airlock.
            </li>
            <li>
              <strong>Hold Your Breath:</strong> Hold <code>Space</code> to
              silence breathing (~8s O₂ reserve). Break line of sight or duck
              into hazard-lit alcoves—rapid toggle spamming triggers ragged
              breathing noise.
            </li>
            <li>
              <strong>Avoid Bio-Triggers:</strong> Running out of O₂ or pressing{' '}
              <code>M</code> triggers a loud gasp; <code>B</code> (blink) lets
              it lunge forward; <code>T</code> (talk) and <code>F</code>{' '}
              (flinch) draw it toward your wing.
            </li>
            <li>
              <strong>Credit-Safe Pause:</strong> Press <code>P</code> (or{' '}
              <code>ESC</code> once cursor is unlocked) to pause gameplay and
              stop biometric tracking immediately.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
