import type { SolveAnalysis } from "../../../../cube/analysis";
import { useController, useSettings } from "../../../../app/useController";
import type { ResultChart, ResultScatter } from "../../../../app/types";
import type { CaseSpreadRow, SolveComparison } from "../../../statistics/state/stats";
import { CaseSpread } from "./CaseSpread";
import { SolveDial } from "./SolveDial";
import { StepScatter } from "./StepScatter";
import { StepTrends } from "./StepTrends";
import { StepTimes } from "./StepTimes";
import { seconds } from "./chartParts";

const CHARTS: [ResultChart, string][] = [["timeline", "Step times"], ["dial", "Dial"], ["spread", "Case comparison"], ["trend", "Recent trend"], ["scatter", "Scatter"]];
const SCATTERS: [ResultScatter, string, string][] = [
  ["recexec", "Recog vs exec", "Recognition against execution time"],
  ["speed", "Speed vs time", "Turning speed against execution time, with equal-move curves"],
  ["thinkturn", "Think vs turn", "Turning speed against recognition time"],
];

/** The chart beside the step breakdown, as the solver last chose it. */
export function ResultCharts({ analysis, comparison, spread, loading }: {
  analysis: SolveAnalysis;
  comparison: SolveComparison | null;
  spread: CaseSpreadRow[] | null;
  loading: boolean;
}) {
  const controller = useController();
  const { resultChart: chart, resultScatter: scatter } = useSettings();
  const visibleComparison = loading ? null : comparison;
  const note = chart === "trend"
    ? "Trend baselines use non-skipped steps from the comparison history."
    : visibleComparison ? `Usual values use your last ${visibleComparison.sampleSize} comparable solves.` : "";
  const takeaway = loading ? "" : chart === "dial"
    ? `Inner ring = recognition (${Math.round(analysis.totalRecognitionMs / Math.max(1, analysis.solvingMs) * 100)}%) · outer ring = execution (${Math.round(analysis.totalExecutionMs / Math.max(1, analysis.solvingMs) * 100)}%).`
    : chart === "timeline" || chart === "scatter" ? ""
      : chart === "spread" ? spreadTakeaway(spread) : "";

  return (
    <section className="result-charts" aria-label="Step charts">
      <div className="result-charts-head">
        <div className="result-charts-tabs" role="group" aria-label="Chart">
          {CHARTS.map(([value, label]) => (
            <button key={value} type="button" className="ghost small" aria-pressed={chart === value}
              onClick={() => void controller.updateSettings({ resultChart: value })}>{label}</button>
          ))}
        </div>
      </div>
      {chart === "scatter" ? (
        <div className="result-charts-tabs secondary" role="group" aria-label="Scatter view">
          {SCATTERS.map(([value, label, title]) => (
            <button key={value} type="button" className="ghost small" aria-pressed={scatter === value} title={title}
              onClick={() => void controller.updateSettings({ resultScatter: value })}>{label}</button>
          ))}
        </div>
      ) : null}
      {takeaway ? <p className="result-chart-takeaway" aria-live="polite">{takeaway}</p> : null}
      {chart === "timeline" ? <StepTimes analysis={analysis} comparison={visibleComparison} loading={loading} />
        : chart === "dial" ? <SolveDial analysis={analysis} />
        : chart === "scatter" ? <StepScatter steps={analysis.steps} comparison={visibleComparison} mode={scatter} />
          : chart === "trend" ? loading ? <div className="rc-empty small faint">Loading your history…</div> : <StepTrends steps={analysis.steps} comparison={visibleComparison} />
            : <CaseSpread rows={spread} loading={loading} />}
      {note && (chart === "scatter" || chart === "trend") ? <div className="result-charts-note small faint">{note}</div> : null}
    </section>
  );
}

function spreadTakeaway(rows: CaseSpreadRow[] | null): string {
  if (!rows?.length) return "";
  const rowsWithHistory = rows?.filter((row) => !row.skipped && row.samples.filter((ms) => ms > 0).length >= 3 && row.medianMs !== null && row.medianMs > 0) ?? [];
  const chosen = rowsWithHistory.sort((a, b) => Math.abs(b.currentMs - b.medianMs!) - Math.abs(a.currentMs - a.medianMs!))[0];
  if (!chosen) return "";
  const delta = chosen.currentMs - chosen.medianMs!;
  if (delta === 0) return `${chosen.name} (${chosen.label}) matched its case median across ${chosen.samples.length} earlier times.`;
  return `${chosen.name} (${chosen.label}) was ${seconds(Math.abs(delta))}s ${delta > 0 ? "slower" : "faster"} than its median of ${chosen.samples.length} earlier times.`;
}
