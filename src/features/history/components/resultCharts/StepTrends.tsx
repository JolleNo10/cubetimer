import type { SolveStep } from "../../../../cube/analysis";
import type { SolveComparison } from "../../../statistics/state/stats";
import { percentile } from "../../../statistics/state/stats";
import { deltaClass, seconds, shortStep, signedSeconds, stepColour } from "./chartParts";

const W = 300;
const H = 30;

/** Each step shows non-skipped history and this solve on its own scale. */
export function StepTrends({ steps, comparison }: { steps: readonly SolveStep[]; comparison: SolveComparison | null }) {
  if (!comparison) return <div className="rc-empty small faint">Your trend appears after 3 comparable solves.</div>;
  return (
    <div className="rc-trends">
      {steps.map((step, index) => {
        const usual = comparison.steps[index];
        const series = [...usual.series, step.timeMs];
        const skipped = [...(usual.skippedSeries ?? usual.series.map(() => false)), step.skipped];
        const validHistory = usual.series.filter((value, sampleIndex) => !skipped[sampleIndex] && value > 0);
        const baseline = percentile(validHistory, 0.5);
        const p25 = percentile(validHistory, 0.25);
        const p75 = percentile(validHistory, 0.75);
        const plottedValues = [...validHistory, ...(step.skipped ? [] : [step.timeMs])];
        const low = Math.min(...plottedValues, 0);
        const high = Math.max(...plottedValues, 1);
        const y = (ms: number) => 3 + (high > low ? 1 - (ms - low) / (high - low) : 0.5) * (H - 6);
        const x = (sampleIndex: number) => 2 + (sampleIndex / (series.length - 1)) * (W - 10);
        const delta = baseline === undefined ? null : step.timeMs - baseline;
        return (
          <div className="rc-trend-row" key={step.name}>
            <span className="rc-trend-label">{shortStep(step.name)}</span>
            <span className="rc-trend-plot">
              <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
                aria-label={`${step.name}: the last ${series.length - 1} comparable solves, then this one`}>
                <title>{`${step.name}: ${step.skipped ? "skipped" : `${seconds(step.timeMs)}s`}${baseline === undefined ? "; no comparable non-skipped history" : `; median ${seconds(baseline)}s, middle half ${seconds(p25)} to ${seconds(p75)} across ${validHistory.length} non-skipped solves`}`}</title>
                {baseline !== undefined && p25 !== undefined && p75 !== undefined ? <>
                  <rect x={0} y={Math.min(y(p75), y(p25))} width={W} height={Math.max(1, Math.abs(y(p25) - y(p75)))} className="rc-trend-band" />
                  <line x1={0} x2={W} y1={y(baseline)} y2={y(baseline)} className="rc-trend-median" />
                </> : null}
                {contiguousRuns(series, skipped).map((run, runIndex) => run.length > 1 ? (
                  <polyline key={runIndex} points={run.map((sampleIndex) => `${x(sampleIndex).toFixed(1)},${y(series[sampleIndex]).toFixed(1)}`).join(" ")} className="rc-trend-line" />
                ) : run.map((sampleIndex) => <circle key={`${runIndex}-${sampleIndex}`} cx={x(sampleIndex)} cy={y(series[sampleIndex])} r={2} className="rc-trend-point" />))}
                {skipped.map((isSkipped, sampleIndex) => isSkipped ? (
                  <text key={`skip-${sampleIndex}`} x={x(sampleIndex)} y={H - 4} textAnchor="middle" className="rc-trend-skip">x</text>
                ) : null)}
              </svg>
              {!step.skipped ? (
                <span className="rc-trend-now" style={{ left: `${(x(series.length - 1) / W) * 100}%`, top: `${(y(step.timeMs) / H) * 100}%`, background: stepColour(step.name) }} />
              ) : null}
            </span>
            <span className={`rc-trend-delta mono small ${step.skipped || delta === null ? "same" : deltaClass(delta)}`}>
              {step.skipped ? "skip" : delta === null ? "no history" : signedSeconds(delta)}
            </span>
          </div>
        );
      })}
      <div className="rc-key small faint">Older to this solve; x marks a skipped step; shaded is the middle half; dashed is the median; each step uses its own scale.</div>
    </div>
  );
}

function contiguousRuns(values: readonly number[], skipped: readonly boolean[]): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  values.forEach((_value, index) => {
    if (skipped[index]) {
      if (run.length) runs.push(run);
      run = [];
    } else {
      run.push(index);
    }
  });
  if (run.length) runs.push(run);
  return runs;
}
