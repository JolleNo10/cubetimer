import type { SolveAnalysis } from "../../../../cube/analysis";
import { formatTime } from "../../../../shared/time";
import type { StepComparison, SolveComparison } from "../../../statistics/state/stats";
import { percentile } from "../../../statistics/state/stats";
import { formatScaleSeconds, stepTimeScale } from "../StepBreakdown";
import { shortStep } from "./chartParts";

type StepTimesRow = {
  name: SolveAnalysis["steps"][number]["name"];
  timeMs: number;
  recognitionMs: number;
  executionMs: number;
  skipped: boolean;
  recognitionMeasured: boolean;
  typicalMs?: number;
  p25Ms?: number;
  p75Ms?: number;
  sampleCount: number;
  typicalRecognitionMs: number | null;
  typicalExecutionMs: number | null;
};

/** Compact phase timing comparison on one shared zero-based duration scale. */
export function StepTimes({ analysis, comparison, loading }: {
  analysis: SolveAnalysis;
  comparison: SolveComparison | null;
  loading: boolean;
}) {
  const rows = analysis.steps.map((step, index) => makeRow(step, comparison?.steps[index]));
  const comparisonValues = rows.flatMap((row) => row.typicalMs === undefined ? [] : [row.typicalMs, row.p25Ms!, row.p75Ms!]);
  const splitValues = rows.flatMap((row) => [row.recognitionMs, row.executionMs]);
  const scale = stepTimeScale(analysis.steps, [...comparisonValues, ...splitValues]);
  const candidates = rows.map((row) => ({ row, delta: displayDelta(row) }))
    .filter((candidate): candidate is { row: StepTimesRow; delta: number } => candidate.delta !== null && !candidate.row.skipped);
  const best = [...candidates].sort((a, b) => a.delta - b.delta)[0];
  const slowest = [...candidates].sort((a, b) => b.delta - a.delta)[0];

  return (
    <div className="step-times">
      {loading ? <p className="small faint step-times-empty">Loading comparison history...</p>
        : !comparison ? <p className="small faint step-times-empty">Your typical step times appear after 3 comparable solves.</p>
          : candidates.length === 0 ? <p className="small faint step-times-empty">No non-skipped history is available for these steps yet.</p>
            : candidates.every(({ delta }) => delta === 0) ? <p className="small faint step-times-empty">All measured steps match their typical times within 0.01s.</p> : (
              <div className="step-times-highlights" aria-label="Largest step differences from typical">
                {best && best.delta < 0 ? <Highlight row={best.row} delta={best.delta} direction="faster" /> : null}
                {slowest && slowest.delta > 0 ? <Highlight row={slowest.row} delta={slowest.delta} direction="slower" /> : null}
              </div>
            )}

      <div className="step-times-axis" aria-hidden="true">
        {[0, ...scale.ticks].map((tick) => <span key={tick} style={{ left: `${position(tick, scale.maxMs)}%` }}>{formatScaleSeconds(tick)}</span>)}
      </div>
      <div className="step-times-rows">
        {rows.map((row) => <StepTimesRow key={row.name} row={row} scaleMaxMs={scale.maxMs} scaleTicks={scale.ticks} loading={loading} comparisonReady={comparison !== null} />)}
      </div>
      <div className="step-times-legend small faint">
        <span><i className="step-times-key-recognition" />Recognition</span>
        <span><i className="step-times-key-execution" />Execution</span>
        <span><i className="step-times-key-total" />Total time</span>
        {comparison ? <span><i className="step-times-key-typical" />Typical middle half and median</span> : null}
        <span>Bars start at zero; every row uses the same seconds scale.</span>
      </div>
    </div>
  );
}

function makeRow(step: SolveAnalysis["steps"][number], comparison?: StepComparison): StepTimesRow {
  const skippedSeries = comparison?.skippedSeries ?? comparison?.series.map(() => false) ?? [];
  const validHistory = comparison?.series.filter((timeMs, index) => !skippedSeries[index] && timeMs > 0) ?? [];
  return {
    name: step.name,
    timeMs: step.timeMs,
    recognitionMs: step.recognitionMs,
    executionMs: step.executionMs,
    skipped: step.skipped,
    recognitionMeasured: step.name !== "Cross",
    typicalMs: percentile(validHistory, 0.5),
    p25Ms: percentile(validHistory, 0.25),
    p75Ms: percentile(validHistory, 0.75),
    sampleCount: validHistory.length,
    typicalRecognitionMs: comparison?.medianRecognitionMs ?? null,
    typicalExecutionMs: comparison?.medianExecutionMs ?? null,
  };
}

function StepTimesRow({ row, scaleMaxMs, scaleTicks, loading, comparisonReady }: { row: StepTimesRow; scaleMaxMs: number; scaleTicks: readonly number[]; loading: boolean; comparisonReady: boolean }) {
  const delta = displayDelta(row);
  const difference = differenceText(row, delta, loading, comparisonReady);
  const aria = row.skipped
    ? `${row.name}, skipped this solve${row.typicalMs === undefined ? ", no non-skipped history" : `, usual duration ${formatTime(row.typicalMs)}`}`
    : `${row.name}, total ${formatTime(row.timeMs)}, recognition ${row.recognitionMeasured ? formatTime(row.recognitionMs) : "not measured"}, execution ${formatTime(row.executionMs)}, ${difference}`;
  const width = (value: number) => `${position(value, scaleMaxMs)}%`;

  return (
    <div className={`step-times-row${row.skipped ? " skipped" : ""}`}>
      <div className="step-times-row-head">
        <strong>{shortStep(row.name)}</strong>
        <span className="step-times-total mono">{row.skipped ? "Skipped" : `${formatTime(row.timeMs)}s`}</span>
        <span className={`step-times-delta small${delta === null || row.skipped || delta === 0 ? " same" : delta < 0 ? " faster" : " slower"}`}>{difference}</span>
      </div>
      {!row.skipped ? <>
        <div className="step-times-split small">
          <span>Recognition {row.recognitionMeasured ? `${formatTime(row.recognitionMs)}s` : "not measured"}</span>
          <span>Execution {formatTime(row.executionMs)}s</span>
        </div>
        <div className="step-times-bar" role="img" aria-label={aria}>
          {scaleTicks.map((tick) => <span key={tick} className="step-times-guide" aria-hidden="true" style={{ left: width(tick) }} />)}
          {row.typicalMs !== undefined && row.p25Ms !== undefined && row.p75Ms !== undefined ? <>
            <span className="step-times-typical-range" style={{ left: width(row.p25Ms), width: width(row.p75Ms - row.p25Ms) }} />
            <span className="step-times-typical-median" style={{ left: width(row.typicalMs) }} />
          </> : null}
          {row.recognitionMeasured && row.recognitionMs > 0 ? <span className="step-times-recognition" style={{ width: width(row.recognitionMs) }} /> : null}
          {row.executionMs > 0 ? <span className="step-times-execution" style={{ width: width(row.executionMs) }} /> : null}
          <span className="step-times-total-marker" style={{ left: width(row.timeMs) }} />
        </div>
      </> : null}
    </div>
  );
}

function differenceText(row: StepTimesRow, delta: number | null, loading: boolean, comparisonReady: boolean): string {
  if (loading || !comparisonReady) return "";
  if (row.skipped) {
    if (row.typicalMs !== undefined) return `Skipped this solve; typical ${formatTime(row.typicalMs)}s (n=${row.sampleCount})`;
    return row.sampleCount === 0 ? "Skipped this solve; no non-skipped history" : "Skipped this solve";
  }
  if (delta === null) return "No typical time yet";
  if (delta === 0) return "Matched typical time";
  return `${delta > 0 ? "+" : "-"}${formatTime(Math.abs(delta))}s ${delta < 0 ? "faster" : "slower"} than typical (n=${row.sampleCount})`;
}

function Highlight({ row, delta, direction }: { row: StepTimesRow; delta: number; direction: "faster" | "slower" }) {
  const context = [
    row.recognitionMeasured && row.typicalRecognitionMs !== null
      ? `Recognition was ${splitDifference(row.recognitionMs, row.typicalRecognitionMs)}` : null,
    row.typicalExecutionMs !== null ? `execution was ${splitDifference(row.executionMs, row.typicalExecutionMs)}` : null,
  ].filter(Boolean).join("; ");
  return (
    <p className={`step-times-highlight ${direction} small`}>
      <strong>{direction === "faster" ? "Biggest gain" : "Biggest loss"}</strong>{" "}
      {shortStep(row.name)} was {delta > 0 ? "+" : "-"}{formatTime(Math.abs(delta))}s {direction} than its typical {formatTime(row.typicalMs!)}s (n={row.sampleCount}).
      {context ? <span className="faint"> {context}.</span> : null}
    </p>
  );
}

function splitDifference(currentMs: number, typicalMs: number): string {
  const delta = displayDelta({ timeMs: currentMs, typicalMs });
  if (delta === 0) return "within 0.01s of its median";
  return `${delta! > 0 ? "+" : "-"}${formatTime(Math.abs(delta!))}s ${delta! < 0 ? "faster" : "slower"} than its median`;
}

function displayDelta(row: Pick<StepTimesRow, "timeMs" | "typicalMs">): number | null {
  if (row.typicalMs === undefined) return null;
  const delta = row.timeMs - row.typicalMs;
  return Math.abs(delta) < 5 ? 0 : Math.sign(delta) * Math.round(Math.abs(delta) / 10) * 10;
}

function position(value: number, scaleMaxMs: number): number {
  return Math.min(100, (Math.max(0, value) / scaleMaxMs) * 100);
}
