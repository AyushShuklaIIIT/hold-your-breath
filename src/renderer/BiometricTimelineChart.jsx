const SVG_W = 480;
const SVG_H = 152;
const PLOT_L = 42;
const PLOT_R = 464;
const PLOT_T = 18;
const PLOT_B = 114;
const PLOT_W = PLOT_R - PLOT_L;
const PLOT_H = PLOT_B - PLOT_T;

function formatTimeSec(sec) {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(total / 60);
  const s = (total % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function getEventMarkerStyle(type) {
  switch (type) {
    case 'BREAKER':
      return { color: '#4ade80', shape: 'diamond' };
    case 'OVERRIDE':
      return { color: '#f59e0b', shape: 'diamond' };
    case 'LOCKER':
      return { color: '#94a3b8', shape: 'dot' };
    case 'FEAR':
    case 'SURPRISE':
    case 'PANIC_SPIKE':
      return { color: '#ef4444', shape: 'triangle' };
    case 'VOCAL':
      return { color: '#fbbf24', shape: 'circle' };
    case 'GLASS':
    case 'WATER':
      return { color: '#fb923c', shape: 'circle' };
    case 'BLINK':
      return { color: '#7dd3fc', shape: 'dot' };
    case 'CAUGHT':
      return { color: '#f87171', shape: 'cross' };
    case 'ESCAPED':
      return { color: '#4ade80', shape: 'cross' };
    default:
      return { color: '#cbd5e1', shape: 'dot' };
  }
}

/**
 * Retro horror-terminal inline SVG timeline plotting live BPM, resting baseline,
 * and key biometric/gameplay event markers across a run.
 */
export function BiometricTimelineChart({ runStats, accentTone = 'crimson' }) {
  const rawSamples = runStats.bpmSamples || [];
  const rawEvents = runStats.bioEvents || [];
  const sampleLimit =
    typeof runStats.bpmSampleCount === 'number'
      ? Math.min(runStats.bpmSampleCount, rawSamples.length)
      : rawSamples.length;
  const eventLimit =
    typeof runStats.bioEventCount === 'number'
      ? Math.min(runStats.bioEventCount, rawEvents.length)
      : rawEvents.length;

  const samples = rawSamples.slice(0, sampleLimit);
  const events = rawEvents.slice(0, eventLimit);

  const lastSampleT =
    samples.length > 0 ? samples[samples.length - 1].t || 0 : 0;
  const lastEventT = events.length > 0 ? events[events.length - 1].t || 0 : 0;
  const maxTimeSec = Math.max(
    5,
    Math.ceil(Number(runStats.durationSec) || 0),
    lastSampleT,
    lastEventT,
  );

  const validSamples = [];
  let minRawBpm = Infinity;
  let maxRawBpm = -Infinity;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    if (typeof s?.bpm === 'number' && s.bpm > 0) {
      validSamples.push(s);
      if (s.bpm < minRawBpm) minRawBpm = s.bpm;
      if (s.bpm > maxRawBpm) maxRawBpm = s.bpm;
    }
  }

  const restingBpm =
    typeof runStats.restingBpm === 'number' && runStats.restingBpm > 0
      ? runStats.restingBpm
      : null;

  if (restingBpm !== null && validSamples.length > 0) {
    minRawBpm = Math.min(minRawBpm, restingBpm);
    maxRawBpm = Math.max(maxRawBpm, restingBpm);
  }

  const hasLivePulse = validSamples.length > 0;
  let minBpm = 50;
  let maxBpm = 140;
  if (hasLivePulse) {
    minBpm = Math.max(40, Math.floor((minRawBpm - 8) / 10) * 10);
    maxBpm = Math.min(190, Math.ceil((maxRawBpm + 8) / 10) * 10);
    if (maxBpm - minBpm < 30) {
      maxBpm = Math.min(190, minBpm + 30);
    }
  }
  const midBpm = Math.round((minBpm + maxBpm) * 0.5);

  const xForTime = (t) =>
    PLOT_L + Math.max(0, Math.min(1, t / maxTimeSec)) * PLOT_W;
  const yForBpm = (bpm) => {
    const ratio = (bpm - minBpm) / (maxBpm - minBpm || 1);
    return PLOT_B - Math.max(0, Math.min(1, ratio)) * PLOT_H;
  };

  // Build contiguous SVG line paths and isolated 1-sample dots across valid BPM samples.
  const pulsePaths = [];
  const isolatedPoints = [];
  let activeSegment = '';
  let segmentCount = 0;
  let lastPointX = 0;
  let lastPointY = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    if (typeof s?.bpm === 'number' && s.bpm > 0) {
      const px = xForTime(s.t);
      const py = yForBpm(s.bpm);
      const cmd = activeSegment ? 'L' : 'M';
      activeSegment += `${cmd}${px.toFixed(1)},${py.toFixed(1)} `;
      segmentCount += 1;
      lastPointX = px;
      lastPointY = py;
    } else if (segmentCount > 0) {
      if (segmentCount === 1) {
        isolatedPoints.push({ x: lastPointX, y: lastPointY });
      } else {
        pulsePaths.push(activeSegment.trim());
      }
      activeSegment = '';
      segmentCount = 0;
    }
  }
  if (segmentCount > 0) {
    if (segmentCount === 1) {
      isolatedPoints.push({ x: lastPointX, y: lastPointY });
    } else {
      pulsePaths.push(activeSegment.trim());
    }
  }

  // Build subtle panic intensity trace along the lower track when no live pulse locked.
  let panicPath = '';
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    const p = Math.max(0, Math.min(1, Number(s?.panic) || 0));
    const px = xForTime(s.t).toFixed(1);
    const py = (PLOT_B - p * (PLOT_H * 0.65)).toFixed(1);
    panicPath += `${i === 0 ? 'M' : 'L'}${px},${py} `;
  }

  const lineStroke = accentTone === 'emerald' ? '#4ade80' : '#f87171';
  const restingY = restingBpm !== null ? yForBpm(restingBpm) : null;

  return (
    <section
      className={`debrief-card debrief-chart-card debrief-tone-${accentTone}`}
      aria-label="Biometric Session Timeline"
    >
      <div className="debrief-header">
        <span>BIOMETRIC TIMELINE TRACE</span>
        <span className="debrief-sector">
          {restingBpm !== null ? `REST ${restingBpm} BPM` : 'EVENT RECORD'}
        </span>
      </div>

      <svg
        className="timeline-svg"
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        role="img"
        aria-label={
          hasLivePulse
            ? 'Heart rate and biometric event timeline'
            : 'Biometric event timeline without live pulse lock'
        }
      >
        {[minBpm, midBpm, maxBpm].map((tick) => {
          const y = yForBpm(tick);
          return (
            <g key={tick}>
              <line
                x1={PLOT_L}
                y1={y}
                x2={PLOT_R}
                y2={y}
                stroke="rgba(148, 163, 184, 0.14)"
                strokeWidth="1"
              />
              <text
                x={PLOT_L - 6}
                y={y + 3}
                textAnchor="end"
                fill="rgba(168, 162, 152, 0.65)"
                fontSize="9"
              >
                {hasLivePulse ? tick : ''}
              </text>
            </g>
          );
        })}

        <line
          x1={PLOT_L}
          y1={PLOT_T}
          x2={PLOT_L}
          y2={PLOT_B}
          stroke="rgba(168, 162, 152, 0.25)"
          strokeWidth="1"
        />
        <line
          x1={PLOT_L}
          y1={PLOT_B}
          x2={PLOT_R}
          y2={PLOT_B}
          stroke="rgba(168, 162, 152, 0.35)"
          strokeWidth="1"
        />

        {hasLivePulse && restingY !== null ? (
          <g>
            <line
              x1={PLOT_L}
              y1={restingY}
              x2={PLOT_R}
              y2={restingY}
              stroke="rgba(125, 211, 252, 0.45)"
              strokeWidth="1"
              strokeDasharray="4 3"
            />
            <text
              x={PLOT_R - 2}
              y={restingY - 3}
              textAnchor="end"
              fill="rgba(125, 211, 252, 0.72)"
              fontSize="8"
            >
              REST {restingBpm}
            </text>
          </g>
        ) : null}

        {!hasLivePulse && panicPath ? (
          <path
            d={panicPath.trim()}
            fill="none"
            stroke="rgba(184, 58, 50, 0.45)"
            strokeWidth="1.3"
          />
        ) : null}

        {hasLivePulse
          ? pulsePaths.map((d, idx) => (
              <path
                key={idx}
                d={d}
                fill="none"
                stroke={lineStroke}
                strokeWidth="1.8"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))
          : null}

        {hasLivePulse
          ? isolatedPoints.map((pt, idx) => (
              <circle
                key={`iso-${idx}`}
                cx={pt.x.toFixed(1)}
                cy={pt.y.toFixed(1)}
                r="2.8"
                fill={lineStroke}
              />
            ))
          : null}

        {!hasLivePulse ? (
          <text
            x={PLOT_L + PLOT_W * 0.5}
            y={PLOT_T + PLOT_H * 0.48}
            textAnchor="middle"
            fill="rgba(168, 162, 152, 0.72)"
            fontSize="11"
            letterSpacing="2"
          >
            NO LIVE PULSE LOCKED
          </text>
        ) : null}

        {events.map((ev, idx) => {
          const ex = xForTime(ev.t);
          const style = getEventMarkerStyle(ev.type);
          const railY = PLOT_B - 8;
          return (
            <g key={`${ev.type}-${ev.t}-${idx}`}>
              <line
                x1={ex}
                y1={PLOT_T + 4}
                x2={ex}
                y2={PLOT_B}
                stroke={style.color}
                strokeOpacity="0.22"
                strokeWidth="1"
              />
              {style.shape === 'diamond' ? (
                <polygon
                  points={`${ex},${railY - 4} ${ex + 4},${railY} ${ex},${railY + 4} ${ex - 4},${railY}`}
                  fill={style.color}
                />
              ) : style.shape === 'triangle' ? (
                <polygon
                  points={`${ex},${PLOT_T + 4} ${ex + 4},${PLOT_T + 11} ${ex - 4},${PLOT_T + 11}`}
                  fill={style.color}
                />
              ) : style.shape === 'circle' ? (
                <circle cx={ex} cy={PLOT_T + 16} r="3.2" fill={style.color} />
              ) : style.shape === 'cross' ? (
                <rect
                  x={ex - 2.5}
                  y={PLOT_T + 3}
                  width="5"
                  height="5"
                  fill={style.color}
                />
              ) : (
                <circle
                  cx={ex}
                  cy={PLOT_B - 3}
                  r="2.2"
                  fill={style.color}
                  fillOpacity="0.85"
                />
              )}
            </g>
          );
        })}

        <text
          x={PLOT_L}
          y={PLOT_B + 14}
          textAnchor="start"
          fill="rgba(168, 162, 152, 0.72)"
          fontSize="9"
        >
          0:00
        </text>
        <text
          x={PLOT_L + PLOT_W * 0.5}
          y={PLOT_B + 14}
          textAnchor="middle"
          fill="rgba(168, 162, 152, 0.65)"
          fontSize="9"
        >
          {formatTimeSec(maxTimeSec * 0.5)}
        </text>
        <text
          x={PLOT_R}
          y={PLOT_B + 14}
          textAnchor="end"
          fill="rgba(168, 162, 152, 0.72)"
          fontSize="9"
        >
          {formatTimeSec(maxTimeSec)}
        </text>
      </svg>

      <div className="timeline-legend" aria-label="Timeline markers">
        <span className="legend-item">
          <span className="legend-swatch swatch-breaker" />
          BREAKER
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-panic" />
          FEAR/PANIC
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-vocal" />
          VOCAL
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-hazard" />
          HAZARD
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-blink" />
          BLINK
        </span>
      </div>
    </section>
  );
}
