import { useMemo, useState } from "react";
import type { F2lPosition } from "../../../cube/f2lCases";
import { useController, useStoreValue } from "../../../app/useController";
import { drillCatalogue, drillCaseId, recognitionCasePool, type TrainingDrillContext } from "../../training/trainingDrill";
import type { TrainingPlanBlock } from "../../training/trainingPlanner";
import type { PracticeRecommendation } from "../state/practicePlan";
import "./PracticeDrill.css";

type DrillSetup = { block: TrainingPlanBlock; supportCaseId: string | null };

/** Builds only a catalogue-backed Weighted block, including valid same-group recognition support. */
export function recommendedPracticeDrill(recommendations: readonly PracticeRecommendation[], position: F2lPosition): DrillSetup | null {
  const focus = recommendations[0];
  if (!focus) return null;
  const context: TrainingDrillContext = focus.family === "f2l"
    ? { family: "f2l", library: "basic", position }
    : { family: focus.family, trainingSet: "full" };
  const catalogue = drillCatalogue(context);
  const available = new Set(catalogue.map(drillCaseId));
  if (!available.has(focus.caseId)) return null;
  const primaryIds = [...new Set(recommendations
    .filter((recommendation) => recommendation.family === focus.family && available.has(recommendation.caseId))
    .map((recommendation) => recommendation.caseId))];
  if (!primaryIds.length) return null;

  const task = focus.evidence === "recognition" ? "recognition" : "execution";
  const pool = task === "recognition" ? recognitionCasePool(catalogue, primaryIds) : null;
  const caseIds = task === "recognition" ? pool?.caseIds ?? [] : primaryIds;
  if (!caseIds.length) return null;
  const supportCaseId = pool?.supportCaseId ?? null;
  const taskLabel = task === "recognition" ? "Recognition" : "Execution";
  const contextName = focus.family === "f2l" ? "Basic F2L" : `${focus.family.toUpperCase()} Full`;
  return {
    block: {
      id: "statistics-recommendation",
      label: `${contextName} ${taskLabel.toLowerCase()} focus`,
      reason: `Focus on ${focus.label}${primaryIds.length > 1 ? ` with ${primaryIds.length - 1} other ranked ${focus.family.toUpperCase()} cases` : ""}.`,
      context,
      task,
      strategy: "weighted",
      caseIds,
    },
    supportCaseId,
  };
}

export function PracticeDrill({ recommendations }: { recommendations: readonly PracticeRecommendation[] }) {
  const controller = useController();
  const position = useStoreValue(controller.training.state, (state) => state.f2lSelection.position);
  const applying = useStoreValue(controller.trainingDrillConfigurationApplying, (value) => value);
  const [status, setStatus] = useState("");
  const setup = useMemo(() => recommendedPracticeDrill(recommendations, position), [recommendations, position]);
  if (!setup) return null;
  const { block, supportCaseId } = setup;
  const focus = recommendations[0];
  const contextName = focus.family === "f2l" ? "Basic F2L" : `${focus.family.toUpperCase()} Full`;
  const taskName = block.task === "recognition" ? "Recognition" : "Execution";

  return <div className="practice-drill">
    <div>
      <strong>Practise {focus.label}</strong>
      <p>{contextName} · {taskName} · Weighted across {block.caseIds.length} selected cases.</p>
      {supportCaseId ? <p>Recognition support case: {supportCaseId}.</p> : null}
      {focus.family !== "f2l" ? <p>Loading selects the saved {focus.family.toUpperCase()} Full training set.</p> : null}
    </div>
    <button type="button" disabled={applying} onClick={async () => {
      setStatus("");
      const loaded = await controller.applyGuidedTrainingBlock(block);
      setStatus(loaded ? "Drill loaded in Practice. Press Start drill when ready." : "Could not load this drill right now. Finish or stop the active solve, then try again.");
    }}>{applying ? "Loading drill…" : "Load weighted drill"}</button>
    {status ? <p className="practice-drill-status" role="status">{status}</p> : null}
  </div>;
}
