import type { StatisticsViewModel, CasePerformance } from "./statistics";
import { F2L_CASES } from "../../../cube/f2lCases";
import { OLL_ALGORITHMS, PLL_ALGORITHMS } from "../../../cube/lastLayerCases";
import { eventInfo } from "../../../cube/scramble";

export type PracticeFamily = "f2l" | "oll" | "pll";
export type PracticeRecommendation = {
  family: PracticeFamily;
  caseId: string;
  label: string;
  count: number;
  medianMs: number;
  familyMedianMs: number;
  excessMs: number;
  score: number;
  recognitionMs?: number;
  executionMs?: number;
  exampleSolveId?: string;
  evidence: "recognition" | "execution" | "mixed" | "repeat";
};

const MIN_CASE_SAMPLES = 3;
const families: { key: PracticeFamily; rows: (model: StatisticsViewModel) => CasePerformance[] }[] = [
  { key: "f2l", rows: model => model.f2lCases },
  { key: "oll", rows: model => model.ollCases },
  { key: "pll", rows: model => model.pllCases },
];
const catalogueIds: Record<PracticeFamily, ReadonlySet<string>> = {
  f2l: new Set(F2L_CASES.map(row => row.name)),
  oll: new Set(Object.keys(OLL_ALGORITHMS)),
  pll: new Set(Object.keys(PLL_ALGORITHMS)),
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function recommendation(family: PracticeFamily, row: CasePerformance, familyMedianMs: number, recogMedian: number | undefined, execMedian: number | undefined): PracticeRecommendation | null {
  if (row.medianMs === undefined || row.count < MIN_CASE_SAMPLES || !catalogueIds[family].has(row.caseId)) return null;
  const excessMs = Math.max(0, row.medianMs - familyMedianMs);
  // sqrt count rewards repeat evidence without letting common cases dominate entirely.
  const score = excessMs * Math.sqrt(row.count);
  const recognitionMs = row.recognitionMs;
  const executionMs = row.executionMs;
  return {
    family, caseId: row.caseId, label: row.label, count: row.count,
    medianMs: row.medianMs, familyMedianMs, excessMs, score,
    recognitionMs, executionMs, exampleSolveId: row.solveIds.at(-1),
    evidence: recognitionMs === undefined || executionMs === undefined ? "repeat"
      : Math.max(0, recognitionMs - (recogMedian ?? recognitionMs)) > Math.max(0, executionMs - (execMedian ?? executionMs)) * 1.15 ? "recognition" :
        Math.max(0, executionMs - (execMedian ?? executionMs)) > Math.max(0, recognitionMs - (recogMedian ?? recognitionMs)) * 1.15 ? "execution" : "mixed",
  };
}

export function practiceRecommendations(model: StatisticsViewModel): PracticeRecommendation[] {
  const result: PracticeRecommendation[] = [];
  for (const { key, rows: getRows } of families) {
    const rows = getRows(model).filter(row => catalogueIds[key].has(row.caseId) && row.count >= MIN_CASE_SAMPLES && row.medianMs !== undefined);
    if (rows.length < 2) continue;
    const typical = median(rows.map(row => row.medianMs!));
    const recogPeers = rows.map(item => item.recognitionMs).filter((value): value is number => value !== undefined);
    const execPeers = rows.map(item => item.executionMs).filter((value): value is number => value !== undefined);
    const recogMedian = recogPeers.length ? median(recogPeers) : undefined;
    const execMedian = execPeers.length ? median(execPeers) : undefined;
    for (const row of rows) {
      const current = recommendation(key, row, typical, recogMedian, execMedian);
      if (current && current.excessMs >= 100) result.push(current);
    }
  }
  return result.sort((a, b) => b.score - a.score || b.excessMs - a.excessMs || a.label.localeCompare(b.label)).slice(0, 3);
}

export function practiceDataStatus(model: StatisticsViewModel): "unsupported-event" | "insufficient" | "no-distinct-weakness" {
  if (eventInfo(model.event).puzzle !== "3x3x3") return "unsupported-event";
  const eligibleFamilies = families.map(({ key, rows: getRows }) => getRows(model).filter(row =>
    catalogueIds[key].has(row.caseId) && row.count >= MIN_CASE_SAMPLES && row.medianMs !== undefined,
  ).length);
  return eligibleFamilies.some(count => count >= 2) ? "no-distinct-weakness" : "insufficient";
}

export function practiceMinutes(minutes: 10 | 20 | 30): { warmup: number; focus: number; benchmark: number } {
  if (minutes === 10) return { warmup: 2, focus: 6, benchmark: 2 };
  if (minutes === 20) return { warmup: 3, focus: 13, benchmark: 4 };
  return { warmup: 5, focus: 19, benchmark: 6 };
}
