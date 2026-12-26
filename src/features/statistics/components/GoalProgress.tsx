import { useEffect, useMemo, useState } from "react";
import { eventInfo } from "../../../cube/scramble";
import { formatTime } from "../../../shared/time";
import type { StatisticsViewModel } from "../state/statistics";
import { defaultSolveGoal, deriveGoalProgress, readSolveGoal, validSolveGoal, writeSolveGoal } from "../state/goalProgress";
import "./GoalProgress.css";

export function GoalProgress({ model }: { model: StatisticsViewModel }) {
  const [goalMs, setGoalMs] = useState<number | null>(null);
  const [input, setInput] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const goal = readSolveGoal(model.event) ?? defaultSolveGoal(model.medianMs);
    setGoalMs(goal);
    setInput((goal / 1000).toFixed(1));
    setMessage("");
  }, [model.event]);

  const progress = useMemo(
    () => goalMs === null ? null : deriveGoalProgress(model.scopeSolves, goalMs),
    [goalMs, model.scopeSolves],
  );

  const save = () => {
    const seconds = Number(input);
    const milliseconds = Math.round(seconds * 1000);
    if (!Number.isFinite(seconds) || !validSolveGoal(milliseconds)) {
      setMessage("Enter a goal from 1 to 600 seconds.");
      return;
    }
    const stored = writeSolveGoal(model.event, milliseconds);
    setGoalMs(milliseconds);
    setInput((milliseconds / 1000).toFixed(1));
    setMessage(stored ? "Goal saved for this event." : "Goal updated for this view. Browser storage is unavailable.");
  };

  if (!progress || goalMs === null) return null;
  const delta = progress.previousHitRate === null || progress.hitRate === null
    ? null
    : Math.round((progress.hitRate - progress.previousHitRate) * 100);
  const eventName = eventInfo(model.event).name;

  return <section className="goal-progress" aria-labelledby="goal-progress-title">
    <div className="goal-progress-head">
      <div>
        <h3 id="goal-progress-title">Solve goal</h3>
        <p>{eventName}{model.sessionId ? " · current session filter" : " · all sessions"}</p>
      </div>
      <form className="goal-progress-editor" onSubmit={(event) => { event.preventDefault(); save(); }}>
        <label htmlFor="solve-goal-seconds">New target</label>
        <input id="solve-goal-seconds" type="number" min="1" max="600" step="0.1" inputMode="decimal" value={input}
          onChange={(event) => { setInput(event.target.value); setMessage(""); }} aria-describedby="solve-goal-help" />
        <span>seconds</span>
        <button type="submit" className="ghost">Set goal</button>
      </form>
    </div>
    <p id="solve-goal-help" className="goal-progress-help">Active target is under {(goalMs / 1000).toFixed(1)} seconds. The field is a draft until you set it. Goals save separately for each event. Penalties count and DNFs are misses.</p>
    <div className="goal-progress-metrics" aria-live="polite">
      <div><span>Recent hits</span><strong>{progress.hitRate === null ? "—" : `${progress.hits} / ${progress.sampleSize}`}</strong><small>{progress.sampleSize ? `latest ${progress.sampleSize} counted solves` : "No counted solves yet"}</small></div>
      <div><span>Hit rate</span><strong>{progress.hitRate === null ? "—" : `${Math.round(progress.hitRate * 100)}%`}</strong><small>{delta === null ? "Need another equal-sized window to compare" : `${delta > 0 ? "+" : ""}${delta} percentage points vs previous ${progress.sampleSize}`}</small></div>
      <div><span>Recent median</span><strong>{progress.medianMs === null ? "—" : formatTime(progress.medianMs)}</strong><small>{progress.medianGapMs === null ? "No finished solves yet" : progress.medianGapMs < 0 ? `${formatTime(Math.abs(progress.medianGapMs))} under goal` : progress.medianGapMs > 0 ? `${formatTime(progress.medianGapMs)} above goal` : "At the goal"}</small></div>
      <div><span>Current streak</span><strong>{progress.currentStreak}</strong><small>consecutive counted solves under goal</small></div>
    </div>
    {message ? <p className="goal-progress-message" role="status">{message}</p> : null}
  </section>;
}
