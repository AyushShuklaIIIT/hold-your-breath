import { BiometricTimelineChart } from './BiometricTimelineChart.jsx';
import { IncidentReportTable } from './IncidentReportTable.jsx';

/**
 * Post-run debrief overlay shown when the Stalker catches the player.
 */
export function CaughtOverlay({ runStats, onRetry, onQuitToTitle }) {
  return (
    <div className="caught-overlay" role="alert">
      <div className="caught-title">SIGNAL LOST</div>
      <div className="caught-sub">IT FOUND YOU IN THE DARK</div>

      <div className="debrief-grid">
        <IncidentReportTable
          runStats={runStats}
          timeLabel="TIME SURVIVED"
          accentTone="crimson"
        />
        <BiometricTimelineChart runStats={runStats} accentTone="crimson" />
      </div>

      <div className="debrief-actions">
        <button type="button" className="debrief-btn" onClick={onRetry}>
          <span className="debrief-btn-dash" aria-hidden="true">
            -
          </span>
          RETRY RUN [R]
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
