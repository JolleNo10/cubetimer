import { useState } from "react";
import { formatTime } from "../../../shared/time";
import type { TrainingFamily } from "../../training/TrainingRuntime";
import type { StatisticsViewModel } from "../state/statistics";
import { practiceDataStatus, practiceMinutes, practiceRecommendations, type PracticeRecommendation } from "../state/practicePlan";
import { PracticeDrill } from "./PracticeDrill";
import "./PracticePlan.css";

const BUDGET_KEY = "cubetimer.statistics.practiceMinutes";
function readBudget(): 10 | 20 | 30 {
  try {
    const value = window.sessionStorage.getItem(BUDGET_KEY);
    return value === "10" || value === "30" ? Number(value) as 10 | 30 : 20;
  } catch { return 20; }
}

function focusText(item: PracticeRecommendation): string {
  if (item.evidence === "recognition") return "Recognition takes longer than your other cases in this group.";
  if (item.evidence === "execution") return "Execution takes longer than your other cases in this group.";
  if (item.evidence === "mixed") return "Review both recognition and execution before choosing a focus.";
  return "The measured split is incomplete, so use repeat practice and review the solves.";
}

export function PracticePlan({ model, onTrainCase, onOpenSolve }: {
  model: StatisticsViewModel;
  onTrainCase: (family: TrainingFamily, caseId: string) => void;
  onOpenSolve: (solveId: string) => void;
}) {
  const [minutes, setMinutes] = useState<10 | 20 | 30>(readBudget);
  const schedule = practiceMinutes(minutes);
  const recommendations = practiceRecommendations(model);
  const dataStatus = practiceDataStatus(model);
  const saveBudget = (next: 10 | 20 | 30) => {
    setMinutes(next);
    try { window.sessionStorage.setItem(BUDGET_KEY, String(next)); } catch { /* Storage can be disabled. */ }
  };

  return <section className="practice-plan" aria-labelledby="practice-plan-title">
    <div className="practice-plan-head">
      <div><p className="eyebrow">Practice from your solve data</p><h2 id="practice-plan-title">Practice plan</h2>
        <p>Plan uses cases with at least three measured samples, compared with your median for that case family.</p></div>
      <div className="practice-budget" role="group" aria-label="Practice time budget">
        {[10, 20, 30].map(value => <button key={value} type="button" className={minutes === value ? "selected" : ""} aria-pressed={minutes === value} onClick={() => saveBudget(value as 10 | 20 | 30)}>{value} min</button>)}
      </div>
    </div>
    {recommendations.length ? <>
      <ol className="practice-plan-list">{recommendations.map((item, index) => <li key={`${item.family}:${item.caseId}`}>
        <div className="practice-plan-rank" aria-label={`Priority ${index + 1}`}>{index + 1}</div>
        <div className="practice-plan-copy"><h3>{item.label}</h3>
          <p>{focusText(item)}</p>
          <small>Median {formatTime(item.medianMs)} vs {formatTime(item.familyMedianMs)} typical · {item.count} samples · {formatTime(item.excessMs)} above typical</small>
        </div>
        <div className="practice-plan-actions">
          <button type="button" onClick={() => onTrainCase(item.family, item.caseId)}>Train case</button>
          {item.exampleSolveId ? <button type="button" className="ghost" onClick={() => onOpenSolve(item.exampleSolveId!)}>Review solve</button> : null}
        </div>
      </li>)}</ol>
      <div className="practice-plan-schedule" aria-label={`${minutes} minute practice schedule`}>
        <span><strong>{schedule.warmup} min</strong> warm-up</span><span><strong>{schedule.focus} min</strong> focused case practice</span><span><strong>{schedule.benchmark} min</strong> timed benchmark</span>
      </div>
      <p className="practice-plan-note">Treat this as a practice cue, not a prediction of time saved. Compare a fresh set of solves after training.</p>
      <PracticeDrill recommendations={recommendations} />
    </> : <div className="practice-plan-empty">
      <h3>{dataStatus === "unsupported-event" ? "Case practice uses 3×3 CFOP data" : dataStatus === "no-distinct-weakness" ? "No case stands out right now" : "Build a clearer case baseline"}</h3>
      <p>{dataStatus === "unsupported-event" ? "Case recommendations use analysed 3×3 CFOP solves. This event has no eligible case data, so use the session overview and goal progress to guide practice."
        : dataStatus === "no-distinct-weakness"
        ? "At least two cases have enough samples in the same family, and no case is 0.1 seconds above that family baseline. Keep practising across the full case set and check your recent solve trend below."
        : "A case ranking needs at least three measured samples for each of two valid cases in one family. Keep recording analysed 3×3 solves, then check again when you have enough repeated cases."}</p>
      {model.recentForm ? <p>Recent median {formatTime(model.recentForm.recentMedianMs)} vs {formatTime(model.recentForm.baselineMedianMs)} in the previous {model.recentForm.sampleSize} solves. Recent DNFs {model.recentForm.recentDnfCount} of {model.recentForm.sampleSize}.</p>
        : model.consistency.medianMs !== undefined ? <p>Current solve median {formatTime(model.consistency.medianMs)}. A trend comparison needs at least ten counted solves with three finished results in each half.</p> : null}
      <div className="practice-plan-schedule" aria-label={`${minutes} minute practice schedule`}>
        <span><strong>{schedule.warmup} min</strong> warm-up</span><span><strong>{schedule.focus} min</strong> deliberate full solves</span><span><strong>{schedule.benchmark} min</strong> timed benchmark</span>
      </div>
    </div>}
  </section>;
}
