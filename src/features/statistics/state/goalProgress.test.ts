import { describe, expect, it } from "vitest";
import type { Solve } from "../../../app/types";
import {
  DEFAULT_SOLVE_GOAL_MS,
  deriveGoalProgress,
  defaultSolveGoal,
  goalStorageKey,
  readSolveGoal,
  validSolveGoal,
  writeSolveGoal,
} from "./goalProgress";

const makeSolve = (index: number, rawMs: number, penalty: Solve["penalty"] = "none"): Solve => ({
  id: `solve-${index}`, sessionId: "session", createdAt: index,
  rawMs, penalty, source: "keyboard", scramble: "R U", moves: [],
});

describe("solve goal progress", () => {
  it("counts penalties in the goal, keeps DNFs as misses, and builds the current streak", () => {
    const solves = [
      makeSolve(1, 9000),
      makeSolve(2, 9000, "+2"),
      makeSolve(3, 12_000, "DNF"),
      makeSolve(4, 7000),
      { ...makeSolve(5, 8000), practice: true },
    ];
    expect(deriveGoalProgress(solves, 10_000)).toMatchObject({
      sampleSize: 4, hits: 2, hitRate: 0.5, medianMs: 9000, medianGapMs: -1000, currentStreak: 1,
      previousHits: null, previousHitRate: null,
    });
  });

  it("compares only equal-sized windows and leaves the comparison unavailable until both exist", () => {
    const firstTwenty = Array.from({ length: 20 }, (_, index) => makeSolve(index + 1, 11_000));
    const withOneRecent = [...firstTwenty, makeSolve(21, 9000)];
    expect(deriveGoalProgress(withOneRecent, 10_000).previousHitRate).toBeNull();

    const withFullWindow = [
      ...Array.from({ length: 20 }, (_, index) => makeSolve(index + 1, 11_000)),
      ...Array.from({ length: 20 }, (_, index) => makeSolve(index + 21, 9000)),
    ];
    expect(deriveGoalProgress(withFullWindow, 10_000)).toMatchObject({
      sampleSize: 20, hits: 20, hitRate: 1, previousHits: 0, previousHitRate: 0,
    });
  });

  it("handles empty and exact-goal values", () => {
    expect(deriveGoalProgress([], 20_000)).toMatchObject({ sampleSize: 0, hitRate: null, medianMs: null, currentStreak: 0 });
    expect(deriveGoalProgress([makeSolve(1, 10_000)], 10_000)).toMatchObject({ hits: 0, medianGapMs: 0, currentStreak: 0 });
  });

  it("validates goals and chooses a reachable starting target", () => {
    expect(validSolveGoal(1000)).toBe(true);
    expect(validSolveGoal(600_000)).toBe(true);
    expect(validSolveGoal(999)).toBe(false);
    expect(validSolveGoal(Infinity)).toBe(false);
    expect(defaultSolveGoal(20_401)).toBe(21_000);
    expect(defaultSolveGoal(undefined)).toBe(DEFAULT_SOLVE_GOAL_MS);
  });

  it("stores goals independently by event and ignores invalid or unavailable storage", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    expect(writeSolveGoal("333", 18_400, storage)).toBe(true);
    expect(readSolveGoal("333", storage)).toBe(18_400);
    expect(readSolveGoal("222", storage)).toBeNull();
    expect(goalStorageKey("222")).not.toBe(goalStorageKey("333"));
    expect(writeSolveGoal("333", 500, storage)).toBe(false);
    expect(writeSolveGoal("333", 18_000, { setItem: () => { throw new Error("storage disabled"); } })).toBe(false);
    expect(readSolveGoal("333", { getItem: () => { throw new Error("storage disabled"); } })).toBeNull();
  });
});
