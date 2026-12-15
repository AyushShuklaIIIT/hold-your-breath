import { useEffect, useState } from 'react';
import { TitleBackdrop } from './TitleBackdrop.jsx';

export function TitleScreen({
  bioMode,
  onChangeBioMode,
  masterVolume,
  onChangeMasterVolume,
  onEnterFacility,
  onPreviewCalibration,
}) {
  const [showControls, setShowControls] = useState(false);
  const volumePercent = Math.round(masterVolume * 100);
  const isCamera = bioMode === 'live';

  useEffect(() => {
    if (!showControls) return undefined;

    const handleKeyDown = (event) => {
      if (event.code === 'Escape') {
        event.preventDefault();
        setShowControls(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showControls]);

  const handleToggleInputMode = () => {
    onChangeBioMode(isCamera ? 'mock' : 'live');
  };

  return (
    <div className="title-shell">
      <TitleBackdrop />
      <div className="title-vignette-frame" aria-hidden="true" />

      <div className="title-content">
        <header className="title-header">
          <div className="title-sector">FACILITY SECTOR 04</div>
          <h1 className="title-main" data-text="HOLD YOUR BREATH">
            HOLD YOUR BREATH
          </h1>
          <p className="title-subtitle">
            Restore power. Stay quiet. Do not blink.
          </p>
        </header>

        <nav className="title-menu" aria-label="Main Menu">
          <button
            type="button"
            className="horror-menu-item horror-menu-primary"
            onClick={onEnterFacility}
          >
            <span className="menu-marker" aria-hidden="true" />
            <span>ENTER FACILITY</span>
          </button>

          <button
            type="button"
            className="horror-menu-item"
            onClick={onPreviewCalibration}
          >
            <span className="menu-marker" aria-hidden="true" />
            <span>CALIBRATION</span>
          </button>

          <button
            type="button"
            className="horror-menu-item"
            aria-expanded={showControls}
            onClick={() => setShowControls((prev) => !prev)}
          >
            <span className="menu-marker" aria-hidden="true" />
            <span>CONTROLS</span>
          </button>
        </nav>

        <footer className="title-footer-controls">
          <div className="title-footer-left">
            <button
              type="button"
              className="title-inline-toggle"
              onClick={handleToggleInputMode}
            >
              <span className="footer-label">INPUT:</span>{' '}
              <span className={isCamera ? 'footer-val-alert' : 'footer-val'}>
                {isCamera ? 'CAMERA' : 'KEYBOARD'}
              </span>
            </button>

            <div className="title-volume-control">
              <label htmlFor="title-master-volume" className="footer-label">
                VOLUME
              </label>
              <div className="horror-slider-wrap">
                <div
                  className="horror-slider-fill"
                  style={{ width: `${volumePercent}%` }}
                  aria-hidden="true"
                />
                <input
                  id="title-master-volume"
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

          <span className="title-footer-hint">F11 FULLSCREEN</span>
        </footer>
      </div>

      {showControls ? (
        <div
          className="controls-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Controls"
          onClick={() => setShowControls(false)}
        >
          <div className="controls-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="controls-header">
              <span className="controls-title">FIELD CONTROLS</span>
              <button
                type="button"
                className="controls-close-btn"
                onClick={() => setShowControls(false)}
              >
                CLOSE [ESC]
              </button>
            </div>

            <dl className="controls-list">
              <div className="controls-row">
                <dt>WASD</dt>
                <dd>Move through the dark corridor</dd>
              </div>
              <div className="controls-row">
                <dt>MOUSE / ARROWS</dt>
                <dd>Look and aim flashlight beam</dd>
              </div>
              <div className="controls-row">
                <dt>HOLD E</dt>
                <dd>
                  Restore 3 Circuit Breakers, then reach the North Airlock
                </dd>
              </div>
              <div className="controls-row">
                <dt>HOLD SPACE</dt>
                <dd>
                  Hold breath to stay silent. Break line of sight or duck into
                  alcoves. Avoid rapid toggle spamming.
                </dd>
              </div>
              <div className="controls-row">
                <dt>M / B / T / F</dt>
                <dd>Simulated Gasp / Blink / Voice / Flinch triggers</dd>
              </div>
              <div className="controls-row">
                <dt>P / ESC</dt>
                <dd>Pause simulation (once pointer lock is released)</dd>
              </div>
            </dl>
          </div>
        </div>
      ) : null}
    </div>
  );
}
