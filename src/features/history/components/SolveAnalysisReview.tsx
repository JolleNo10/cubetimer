import { effectiveCfopAnalysis, isUsableCfopAnalysis } from "../../../app/solveAnalysis";
import { CfopAnalysisWarning } from "./CfopAnalysisQuality";
import { formatTime } from "../../../shared/time";
import { type SolveAnalysis, type SolveStep } from "../../../cube/analysis";
import { RECOGNITION_NOTE } from "../../statistics/state/statistics";
import type { CompareScope, Solve } from "../../../app/types";
import { DetailedStepBreakdown } from "./StepBreakdown";
import { ResultCharts } from "./resultCharts/ResultCharts";
import { useResultHistory } from "./resultCharts/useResultHistory";
import { SolveCoachingInsight } from "./SolveCoachingInsight";

/** Shared analytical presentation; callers own navigation and mutation actions. */
export function SolveAnalysisReview({ solve, solves, analysis: suppliedAnalysis, onPracticeStep }: {
  solve: Solve; solves: readonly Solve[]; analysis: SolveAnalysis;
  onPracticeStep?: (step: SolveStep) => void;
}) {
  const analysis = effectiveCfopAnalysis(solve) ?? suppliedAnalysis;
  const pauseMs = analysis.pauses.reduce((sum, pause) => sum + pause.durationMs, 0);
  const history = useResultHistory(solve, solves);
  const breakdown = <DetailedStepBreakdown analysis={analysis} onPracticeStep={isUsableCfopAnalysis(solve) ? onPracticeStep : undefined}
    comparison={history.comparison} caseSpread={history.spread} slim />;
  return <>
    <CfopAnalysisWarning solve={solve} />
    <div className="result-metrics">
      <ReviewMetric label="Measured recognition" value={formatTime(analysis.totalRecognitionMs)} />
      <ReviewMetric label="Execution" value={formatTime(analysis.totalExecutionMs)} />
      <ReviewMetric label="Moves / STM" value={String(analysis.sliceTurns)} />
      <ReviewMetric label="Whole-solve TPS" value={analysis.tps.toFixed(2)} />
      <ReviewMetric label={"Pauses ≥250\u00a0ms"} value={String(analysis.pauses.length)} detail={`${formatTime(pauseMs)}s total`} />
      <ReviewMetric label="Longest pause" value={formatTime(analysis.pauses.length ? Math.max(...analysis.pauses.map((pause) => pause.durationMs)) : undefined)} />
    </div>
    <label className="result-history-scope small">
      <span className="faint">Compare with</span>
      <select value={history.scope} onChange={(event) => history.setScope(event.target.value as CompareScope)}
        title="Changes the comparison history used by the chart and step table. Saved for this session.">
        <option value="session">This session</option>
        <option value="event">All sessions for this event</option>
      </select>
    </label>
    {isUsableCfopAnalysis(solve) ? <SolveCoachingInsight steps={analysis.steps} comparison={history.comparison} loading={history.loading}
      onPracticeStep={onPracticeStep} /> : null}
    {analysis.stepsSkipped > 0 ? <div className="result-badge">{analysis.stepsSkipped} {analysis.stepsSkipped === 1 ? "step" : "steps"} skipped</div> : null}
    {analysis.turnsAfterSolution > 0 ? <div className="result-badge">{analysis.turnsAfterSolution} turns after the cube was solved</div> : null}
    {/* Alternate charts sit beside the detail table; Step times uses the full row and tucks the detail table below. */}
    <div className="result-analysis">
      <div className={`result-analysis-body${history.resultChart === "timeline" ? " step-times-layout" : ""}`}>
        <ResultCharts analysis={analysis} comparison={history.comparison} spread={history.spread} loading={history.loading} />
        {history.resultChart === "timeline" ? (
          <details className="result-step-details">
            <summary>Detailed step breakdown</summary>
            {breakdown}
          </details>
        ) : breakdown}
      </div>
    </div>
    <p className="result-note">{RECOGNITION_NOTE}</p>
  </>;
}

function ReviewMetric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <div className="result-metric">
    <span className="result-metric-label">{label}</span>
    <strong className="mono">{value}</strong>
    {detail ? <span className="result-metric-detail">{detail}</span> : null}
  </div>;
}
