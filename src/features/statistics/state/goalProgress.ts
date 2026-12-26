import { effectiveMs, type Solve } from "../../../app/types";
import { countedSolves } from "./stats";

export const DEFAULT_SOLVE_GOAL_MS = 20_000;
export const MIN_SOLVE_GOAL_MS = 1_000;
export const MAX_SOLVE_GOAL_MS = 600_000;
export const GOAL_WINDOW_SIZE = 20;
const STORAGE_PREFIX = "cubetimer.statistics.solveGoal.v1";

export type GoalProgress = {
  goalMs: number;
  sampleSize: number;
  hits: number;
  hitRate: number | null;
  previousHits: number | null;
  previousHitRate: number | null;
  medianMs: number | null;
  medianGapMs: number | null;
  currentStreak: number;
};

export function validSolveGoal(value: number): boolean {
  return Number.isFinite(value) && value >= MIN_SOLVE_GOAL_MS && value <= MAX_SOLVE_GOAL_MS;
}

export function goalStorageKey(event: string): string {
  return `${STORAGE_PREFIX}.${encodeURIComponent(event)}`;
}

export function readSolveGoal(event: string, storage: Pick<Storage, "getItem"> | undefined = browserStorage()): number | null {
  if (!storage) return null;
  try {
    const value = Number(storage.getItem(goalStorageKey(event)));
    return validSolveGoal(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeSolveGoal(event: string, goalMs: number, storage: Pick<Storage, "setItem"> | undefined = browserStorage()): boolean {
  if (!storage || !validSolveGoal(goalMs)) return false;
  try {
    storage.setItem(goalStorageKey(event), String(Math.round(goalMs)));
    return true;
  } catch {
    return false;
  }
}

function browserStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function isGoalHit(solve: Solve, goalMs: number): boolean {
  const time = effectiveMs(solve);
  return time !== null && time < goalMs;
}

/** Uses the supplied statistics scope, keeping DNF attempts in the hit-rate denominator. */
export function deriveGoalProgress(solves: readonly Solve[], goalMs: number): GoalProgress {
  const counted = countedSolves(solves).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const recent = counted.slice(-GOAL_WINDOW_SIZE);
  const previous = recent.length && counted.length >= recent.length * 2
    ? counted.slice(-recent.length * 2, -recent.length)
    : [];
  const recentHits = recent.filter((solve) => isGoalHit(solve, goalMs)).length;
  const previousHits = previous.length ? previous.filter((solve) => isGoalHit(solve, goalMs)).length : null;
  const finishedTimes = recent.map(effectiveMs).filter((time): time is number => time !== null);
  const medianMs = median(finishedTimes);
  let currentStreak = 0;
  for (let index = counted.length - 1; index >= 0 && isGoalHit(counted[index], goalMs); index--) currentStreak++;
  return {
    goalMs,
    sampleSize: recent.length,
    hits: recentHits,
    hitRate: recent.length ? recentHits / recent.length : null,
    previousHits,
    previousHitRate: previous.length ? previousHits! / previous.length : null,
    medianMs,
    medianGapMs: medianMs === null ? null : medianMs - goalMs,
    currentStreak,
  };
}

/** Round the current median up to a whole second, or use a familiar 20s goal without history. */
export function defaultSolveGoal(medianMs: number | undefined): number {
  if (medianMs === undefined || !Number.isFinite(medianMs) || medianMs <= 0) return DEFAULT_SOLVE_GOAL_MS;
  return Math.min(MAX_SOLVE_GOAL_MS, Math.max(MIN_SOLVE_GOAL_MS, Math.ceil(medianMs / 1000) * 1000));
}
