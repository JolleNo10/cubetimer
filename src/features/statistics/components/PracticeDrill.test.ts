import { describe, expect, it } from "vitest";
import { drillCatalogue, drillCaseId } from "../../training/trainingDrill";
import type { PracticeRecommendation } from "../state/practicePlan";
import { recommendedPracticeDrill } from "./PracticeDrill";

const recommendation = (family: PracticeRecommendation["family"], caseId: string, evidence: PracticeRecommendation["evidence"] = "execution"): PracticeRecommendation => ({
  family, caseId, label: caseId, count: 4, medianMs: 5000, familyMedianMs: 4000,
  excessMs: 1000, score: 2000, evidence,
});

describe("statistics recommended practice drill", () => {
  it("loads ranked same-family recommendations as a weighted execution drill", () => {
    const catalogue = drillCatalogue({ family: "pll", trainingSet: "full" });
    const ids = catalogue.slice(0, 2).map(drillCaseId);
    const setup = recommendedPracticeDrill([
      recommendation("pll", ids[0]), recommendation("pll", ids[1]),
      recommendation("oll", drillCaseId(drillCatalogue({ family: "oll", trainingSet: "full" })[0])),
    ], "FR");
    expect(setup?.block).toMatchObject({ context: { family: "pll", trainingSet: "full" }, task: "execution", strategy: "weighted", caseIds: ids });
    expect(setup?.supportCaseId).toBeNull();
  });

  it("adds an honest same-catalogue support case for a single recognition focus", () => {
    const catalogue = drillCatalogue({ family: "oll", trainingSet: "full" });
    const focus = drillCaseId(catalogue[0]);
    const setup = recommendedPracticeDrill([recommendation("oll", focus, "recognition")], "FR");
    expect(setup?.block).toMatchObject({ context: { family: "oll", trainingSet: "full" }, task: "recognition", strategy: "weighted" });
    expect(setup?.block.caseIds).toContain(focus);
    expect(setup?.supportCaseId).not.toBeNull();
    expect(setup?.block.caseIds).toContain(setup?.supportCaseId);
  });

  it("uses current F2L position and ignores cases outside the selected family catalogue", () => {
    const catalogue = drillCatalogue({ family: "f2l", library: "basic", position: "BL" });
    const focus = drillCaseId(catalogue[0]);
    const setup = recommendedPracticeDrill([recommendation("f2l", focus), recommendation("oll", "bad")], "BL");
    expect(setup?.block.context).toEqual({ family: "f2l", library: "basic", position: "BL" });
    expect(setup?.block.caseIds).toEqual([focus]);
    expect(recommendedPracticeDrill([recommendation("f2l", "bad-case")], "BL")).toBeNull();
  });
});
