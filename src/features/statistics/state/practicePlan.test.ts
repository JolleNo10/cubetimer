import { describe, expect, it } from "vitest";
import { F2L_CASES } from "../../../cube/f2lCases";
import type { StatisticsViewModel, CasePerformance } from "./statistics";
import { practiceDataStatus, practiceMinutes, practiceRecommendations } from "./practicePlan";

function row(caseId: string, medianMs: number, count = 4, recognitionMs = 200, executionMs = 500): CasePerformance {
  return { caseId, label: caseId, count, medianMs, recognitionMs, executionMs, solveIds: Array.from({ length: count }, (_, index) => `solve-${index}`), skipCount: 0, samples: [] };
}

function model(f2lCases: CasePerformance[], ollCases: CasePerformance[] = []): StatisticsViewModel {
  return { event: "333", f2lCases, ollCases, pllCases: [] } as unknown as StatisticsViewModel;
}

describe("practice plan recommendations", () => {
  it("ranks repeated valid cases by excess time weighted by repeat evidence", () => {
    const ids = F2L_CASES.slice(0, 4).map(item => item.name);
    const candidates = practiceRecommendations(model([row(ids[0], 1200), row(ids[1], 1150, 16), row(ids[2], 700), row(ids[3], 900)]));
    expect(candidates[0].caseId).toBe(ids[1]);
    expect(candidates[0].score).toBeGreaterThan(candidates[1].score);
    expect(candidates.every(item => item.count >= 3 && item.excessMs > 0)).toBe(true);
  });

  it("ignores under-sampled, invalid-catalogue and baseline cases", () => {
    const valid = F2L_CASES.slice(0, 2).map(item => item.name);
    const result = practiceRecommendations(model([
      row(valid[0], 600), row(valid[1], 600), row("unknown case", 600), row(F2L_CASES[2].name, 1500, 2),
    ]));
    expect(result).toEqual([]);
  });

  it("distinguishes missing case evidence from a genuinely balanced case set", () => {
    const ids = F2L_CASES.slice(0, 2).map(item => item.name);
    expect(practiceDataStatus(model([row(ids[0], 600, 2), row(ids[1], 600)]))).toBe("insufficient");
    expect(practiceDataStatus(model([row(ids[0], 600), row(ids[1], 600)]))).toBe("no-distinct-weakness");
    expect(practiceDataStatus({ event: "222", f2lCases: [], ollCases: [], pllCases: [] } as unknown as StatisticsViewModel)).toBe("unsupported-event");
  });

  it("allocates every selected time budget to warm-up, focus and benchmark", () => {
    for (const minutes of [10, 20, 30] as const) {
      const schedule = practiceMinutes(minutes);
      expect(schedule.warmup + schedule.focus + schedule.benchmark).toBe(minutes);
      expect(schedule.warmup).toBeGreaterThan(0);
      expect(schedule.focus).toBeGreaterThan(0);
      expect(schedule.benchmark).toBeGreaterThan(0);
    }
  });
});
