import { BiometricTimelineChart } from './BiometricTimelineChart.jsx';
import { IncidentReportTable } from './IncidentReportTable.jsx';

/**
 * Post-run debrief overlay shown when power is restored and the player exits Sector 04.
 */
export function EscapedOverlay({ runStats, onRetry, onQuitToTitle }) {
  return (
    <div className="escaped-overlay" role="status">
      <div className="escaped-title">ESCAPED</div>
      <div className="escaped-sub">POWER RESTORED. AIRLOCK SEALED.</div>

      <div className="debrief-grid">
        <IncidentReportTable
          runStats={runStats}
          timeLabel="ESCAPE TIME"
          accentTone="emerald"
        />
        <BiometricTimelineChart runStats={runStats} accentTone="emerald" />
      </div>

      <div className="debrief-actions">
        <button
          type="button"
          className="debrief-btn debrief-btn-emerald"
          onClick={onRetry}
        >
          <span className="debrief-btn-dash" aria-hidden="true">
            -
          </span>
          PLAY AGAIN [R]
        </button>
        {onQuitToTitle ? (
          <button
            type="button"
            className="debrief-btn debrief-btn-secondary"
            onClick={onQuitToTitle}
          >
            <span className="debrief-btn-dash" aria-hidden="true">
              -
            </span>
            RETURN TO TITLE
          </button>
        ) : null}
      </div>
    </div>
  );
}
