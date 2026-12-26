import type { CaseSpreadRow } from "../../../statistics/state/stats";
import { seconds, shortStep, stepColour } from "./chartParts";

const W = 500;
const ROW = 30;
const LEFT = 146;
const RIGHT = 168;

/** Compares each step with prior times for its case or labeled category. */
export function CaseSpread({ rows, loading }: { rows: CaseSpreadRow[] | null; loading: boolean }) {
  if (loading) return <div className="rc-empty small faint">Loading your history...</div>;
  if (!rows) return <div className="rc-empty small faint">No breakdown to compare.</div>;
  const height = rows.length * ROW + 22;

  return (
    <div className="rc-spread">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label="Each step against its earlier case or category times">
        <text x={LEFT} y={11} className="rc-axis">FASTER (seconds)</text>
        <text x={W - RIGHT} y={11} textAnchor="end" className="rc-axis">SLOWER</text>
        {rows.map((row, index) => {
          const cy = 30 + index * ROW;
          const values = row.skipped ? row.samples : [...row.samples, row.currentMs];
          const low = Math.min(...values), high = Math.max(...values);
          const x = (ms: number) => LEFT + (high > low ? (ms - low) / (high - low) : 0.5) * (W - LEFT - RIGHT);
          const share = row.fasterThan === null ? null : Math.round(row.fasterThan * 100);
          const delta = row.medianMs === null ? null : row.currentMs - row.medianMs;
          const deltaText = delta === null ? `n=${row.samples.length}`
            : `vs median ${delta > 0 ? "+" : delta < 0 ? "-" : ""}${seconds(Math.abs(delta))}s | n=${row.samples.length}`;
          return (
            <g key={row.name}>
              <title>{row.skipped
                ? `${row.name}: skipped`
                : `${row.name}, ${row.label}: ${seconds(row.currentMs)} seconds${row.samples.length
                  ? `, faster than ${share}% of ${row.samples.length} earlier times, median ${seconds(row.medianMs)} seconds`
                  : ", no earlier times"}`}</title>
              <text x={0} y={cy + 4} className="rc-label">{shortStep(row.name)}</text>
              <text x={38} y={cy + 4} className="rc-axis">{row.label}</text>
              <line x1={LEFT} x2={W - RIGHT} y1={cy} y2={cy} className="rc-grid" />
              {row.samples.map((ms, sampleIndex) => (
                <circle key={sampleIndex} cx={x(ms)} cy={cy + ((sampleIndex * 37) % 11) - 5} r={2.6} className="rc-sample" />
              ))}
              {row.medianMs !== null ? <line x1={x(row.medianMs)} x2={x(row.medianMs)} y1={cy - 10} y2={cy + 10} className="rc-median-tick" /> : null}
              {!row.skipped ? <circle cx={x(row.currentMs)} cy={cy} r={6.5} fill={stepColour(row.name)} className="rc-dot" /> : null}
              <text x={W - RIGHT + 8} y={cy + 4} className="rc-label mono">{row.skipped ? "skip" : `${seconds(row.currentMs)}s`}</text>
              <text x={W - RIGHT + 52} y={cy + 4} className="rc-axis">{row.skipped ? "" : deltaText}</text>
            </g>
          );
        })}
      </svg>
      <div className="rc-key small faint">Dots are earlier times for the labeled case or category; tick is their median; large dot is this solve; rows use independent scales.</div>
    </div>
  );
}
