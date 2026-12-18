function formatDuration(seconds) {
  const totalTenths = Math.max(0, Math.round((Number(seconds) || 0) * 10));
  const mins = Math.floor(totalTenths / 600);
  const remTenths = totalTenths % 600;
  const secs = Math.floor(remTenths / 10)
    .toString()
    .padStart(2, '0');
  const tenth = remTenths % 10;
  return `${mins}:${secs}.${tenth}`;
}

/**
 * Horror-terminal biometric incident debrief table shared by end-of-run overlays.
 */
export function IncidentReportTable({
  runStats,
  timeLabel,
  accentTone = 'crimson',
}) {
  const peakText =
    typeof runStats.peakBpm === 'number' && runStats.peakBpm > 0
      ? `${runStats.peakBpm} BPM`
      : 'UNAVAILABLE';
  const restingText =
    typeof runStats.restingBpm === 'number' && runStats.restingBpm > 0
      ? `${runStats.restingBpm} BPM`
      : 'UNAVAILABLE';

  const rows = [
    { label: timeLabel, value: formatDuration(runStats.durationSec) },
    {
      label: 'BREAKERS RESTORED',
      value: `${runStats.breakersRestored} / ${runStats.breakersTotal}`,
    },
    { label: 'PEAK HEART RATE', value: peakText },
    { label: 'RESTING BASELINE', value: restingText },
    { label: 'PANIC SPIKES', value: String(runStats.panicSpikes || 0) },
    { label: 'VOCAL ALERTS', value: String(runStats.vocalAlerts || 0) },
    { label: 'BLINKS LOGGED', value: String(runStats.totalBlinks) },
    {
      label: 'LONGEST BREATH HOLD',
      value: `${(Number(runStats.longestHoldSec) || 0).toFixed(1)}s`,
    },
  ];

  return (
    <section
      className={`debrief-card debrief-tone-${accentTone}`}
      aria-label="Subject Telemetry Log"
    >
      <div className="debrief-header">
        <span>SUBJECT TELEMETRY LOG</span>
        <span className="debrief-sector">
          {runStats.sectorCode || 'SECTOR A-04'}
        </span>
      </div>
      <div className="debrief-table" role="table">
        {rows.map((row) => (
          <div className="debrief-row" role="row" key={row.label}>
            <span className="debrief-key" role="rowheader">
              {row.label}
            </span>
            <span className="debrief-val" role="cell">
              {row.value}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
