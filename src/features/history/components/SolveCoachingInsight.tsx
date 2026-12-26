import type { SolveStep } from "../../../cube/analysis";
import { formatTime } from "../../../shared/time";
import type { SolveComparison } from "../../statistics/state/stats";
import { canPracticeTrainingStep } from "./StepBreakdown";
import "./SolveCoachingInsight.css";

const MIN_EXTRA_TIME_MS = 250;

/** A single, evidence-backed next step from the existing personal comparison. */
export function SolveCoachingInsight({ steps, comparison, loading = false, onPracticeStep }: {
  steps: readonly SolveStep[];
  comparison: SolveComparison | null;
  loading?: boolean;
  onPracticeStep?: (step: SolveStep) => void;
}) {
  if (loading) return <aside className="solve-coach solve-coach-muted" aria-label="Practice insight">
    <strong>Practice insight</strong>
    <p>Loading your comparable solves…</p>
  </aside>;
  if (!comparison) return <aside className="solve-coach solve-coach-muted" aria-label="Practice insight">
    <strong>Practice insight</strong>
    <p>Your personal step comparison appears after three comparable, usable solves.</p>
  </aside>;

  const candidates = comparison.steps
    .map((baseline, index) => ({ baseline, step: steps[index] }))
    .filter((item): item is { baseline: typeof comparison.steps[number]; step: SolveStep } =>
      item.step !== undefined && !item.step.skipped && !item.baseline.skipped
      && item.baseline.baselineMs > 0 && item.baseline.series.filter((time) => time > 0).length >= 3,
    );
  const largest = candidates.sort((a, b) => b.baseline.deltaMs - a.baseline.deltaMs)[0];
  if (!largest || largest.baseline.deltaMs < MIN_EXTRA_TIME_MS) return <aside className="solve-coach solve-coach-muted" aria-label="Practice insight">
    <strong>Practice insight</strong>
    <p>No clear step-time gap in this solve compared with your last {comparison.sampleSize} comparable solves.</p>
  </aside>;

  const { step } = largest;
  const { baseline } = largest;
  const recognitionDelta = baseline.medianRecognitionMs === null ? null : step.recognitionMs - baseline.medianRecognitionMs;
  const executionDelta = baseline.medianExecutionMs === null ? null : step.executionMs - baseline.medianExecutionMs;
  const dominant = recognitionDelta !== null && executionDelta !== null
    && Math.max(recognitionDelta, executionDelta) > 0
    ? recognitionDelta > executionDelta ? "recognition" : "execution"
    : null;
  const evidence = dominant === "recognition"
    ? `Recognition took ${formatTime(step.recognitionMs)}s, compared with your ${formatTime(baseline.medianRecognitionMs!)}s typical time.`
    : dominant === "execution"
      ? `Turning took ${formatTime(step.executionMs)}s, compared with your ${formatTime(baseline.medianExecutionMs!)}s typical time.`
      : "This step ran longer than your usual time. Replay it to see where the pause or turning time went.";

  return <aside className="solve-coach" aria-label="Practice insight">
    <div className="solve-coach-copy">
      <strong>Try this next · {step.name}</strong>
      <p>{formatTime(step.timeMs)}s here vs {formatTime(baseline.baselineMs)}s typical across {comparison.sampleSize} comparable solves. {evidence}</p>
      <p className="solve-coach-action">{dominant === "recognition" ? "Practise spotting the case before you turn." : dominant === "execution" ? "Practise a smooth, controlled execution." : "Replay this step and focus on its longest pause."}</p>
    </div>
    {onPracticeStep && canPracticeTrainingStep(step) ? <button type="button" className="solve-coach-button" onClick={() => onPracticeStep(step)}>Practise this step</button> : null}
  </aside>;
}
