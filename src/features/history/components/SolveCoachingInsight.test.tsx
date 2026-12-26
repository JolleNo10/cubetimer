import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SolveStep } from "../../../cube/analysis";
import type { SolveComparison } from "../../statistics/state/stats";
import { SolveCoachingInsight } from "./SolveCoachingInsight";

const step = (name: string, timeMs: number, recognitionMs = 300, executionMs = 900, skipped = false) => ({
  name, timeMs, recognitionMs, executionMs, skipped, fromMove: 0, toMove: 2,
  slot: name.startsWith("F2L") ? "FR" : null, case: name.startsWith("F2L") ? "F2L 12" : null,
}) as SolveStep;
const baseline = (name: SolveComparison["steps"][number]["name"], deltaMs: number, medianRecognitionMs: number | null = 300, medianExecutionMs: number | null = 900, skipped = false) => ({
  name, currentMs: 1400 + deltaMs, baselineMs: 1400, deltaMs, skipped,
  p25Ms: 1300, p75Ms: 1500, series: [1300, 1400, 1500], medianRecognitionMs, medianExecutionMs,
  medianMoves: 4, medianTps: 3,
});
const comparison = (rows: SolveComparison["steps"]): SolveComparison => ({ sampleSize: 6, scope: "session", steps: rows });

describe("Solve coaching insight", () => {
  it("selects the largest meaningful non-skipped step and offers its existing practice action", () => {
    const onPracticeStep = vi.fn();
    const steps = [step("Cross", 1500), step("F2L Slot 1", 1900, 800, 1100), step("F2L Slot 2", 2500, 900, 1600, true)];
    const history = comparison([
      baseline("Cross", 100), baseline("F2L Slot 1", 500, 300, 900), baseline("F2L Slot 2", 900, 300, 900, true),
    ]);
    const html = renderToStaticMarkup(<SolveCoachingInsight steps={steps} comparison={history} onPracticeStep={onPracticeStep} />);
    expect(html).toContain("Try this next · F2L Slot 1");
    expect(html).toContain("Recognition took");
    expect(html).toContain("Practise this step");
    expect(onPracticeStep).not.toHaveBeenCalled();
  });

  it("reports recognition as the larger supported opportunity", () => {
    const html = renderToStaticMarkup(<SolveCoachingInsight
      steps={[step("PLL", 1900, 1000, 900)]}
      comparison={comparison([baseline("PLL", 500, 400, 900)])} />);
    expect(html).toContain("Recognition took");
    expect(html).toContain("Practise spotting the case");
    expect(html).not.toContain("Practise this step");
  });

  it("does not invent a weakness without a comparison or a meaningful gap", () => {
    const steps = [step("Cross", 1500)];
    expect(renderToStaticMarkup(<SolveCoachingInsight steps={steps} comparison={null} />))
      .toContain("appears after three comparable, usable solves");
    expect(renderToStaticMarkup(<SolveCoachingInsight steps={steps} comparison={comparison([baseline("Cross", 100)])} />))
      .toContain("No clear step-time gap");
  });

  it("keeps event comparisons in a loading state until the history arrives", () => {
    const html = renderToStaticMarkup(<SolveCoachingInsight steps={[step("Cross", 1500)]} comparison={null} loading />);
    expect(html).toContain("Loading your comparable solves");
    expect(html).not.toContain("appears after three");
  });
});
