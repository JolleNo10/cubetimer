import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_EVENT_ID } from "../../cube/scramble";
import { mergeSettings, migrateSession, migrateSolve, normalizeTrainingAttempt, normalizeTrainingDrillPreset, normalizeTrainingAlgorithmPreference, normalizeTrainingRecognitionAttempt } from "./db";
import { DEFAULT_SETTINGS, type Settings, type Session, type Solve, type TrainingAttempt, type TrainingDrillPreset, type TrainingAlgorithmPreference, type TrainingRecognitionAttempt } from "../../app/types";

import { f2lTrainingCatalogue } from "../../cube/f2lTrainingCases";
import { lastLayerCaseIds } from "../../cube/lastLayerTraining";
import { analyseSolve } from "../../cube/analysis";
import { get3x3x3 } from "../../cube/puzzle";
import { Alg } from "cubing/alg";

const base = {
  id: "1",
  sessionId: "s",
  createdAt: 0,
  rawMs: 1000,
  penalty: "none",
  scramble: "R U",
  event: "333",
  source: "smartcube",
  moves: [{ move: "R", t: 10 }],
} as unknown as Solve;

/** Focused key-only adapter double: staged writes commit together, requests run in active tasks. */
function historyDatabase(sessions: Session[], solves: Solve[], settings?: Settings) {
  const sessionStore = new Map(sessions.map(row => [row.id, row]));
  const solveStore = new Map(solves.map(row => [row.id, row]));
  const settingsStore = new Map(settings ? [["settings", settings]] : []);
  const requests: Array<() => void> = [];
  let active = true;
  let started!: () => void;
  const transactionStarted = new Promise<void>(resolve => { started = resolve; });
  const tx = {
    error: null as Error | null,
    oncomplete: null as null | (() => void),
    onerror: null as null | (() => void),
    onabort: null as null | (() => void),
    objectStore: (name: string) => name === "sessions" ? sessionObjectStore : name === "settings" ? settingsObjectStore : solveObjectStore,
  };
  const stagedSessions = new Map(sessionStore);
  const stagedSolves = new Map(solveStore);
  const stagedSettings = new Map(settingsStore);
  let readError: Error | null = null;
  const request = <T>(read: () => T) => {
    const req = { result: undefined as T | undefined, error: null as Error | null,
      onsuccess: null as null | (() => void), onerror: null as null | (() => void) };
    requests.push(() => {
      try { req.result = read(); req.onsuccess?.(); }
      catch (error) { req.error = error as Error; req.onerror?.(); }
    });
    return req;
  };
  const deletesSucceeded = vi.fn();
  const remove = (name: string, id: string) => {
    expect(active).toBe(true);
    return request(() => {
      (name === "sessions" ? stagedSessions : stagedSolves).delete(id);
      deletesSucceeded(name, id);
      return undefined;
    });
  };
  const sessionObjectStore = {
    delete: vi.fn((id: string) => remove("sessions", id)),
    put: vi.fn((row: Session) => { expect(active).toBe(true); return request(() => stagedSessions.set(row.id, row)); }),
  };
  const settingsObjectStore = {
    get: vi.fn((key: string) => request(() => { if (readError) throw readError; return settingsStore.get(key); })),
    put: vi.fn((row: Settings, key: string) => { expect(active).toBe(true); return request(() => stagedSettings.set(key, row)); }),
  };
  const openKeyCursor = vi.fn((query: string | null = null, direction?: string) => {
    let keys = [...stagedSolves.values()]
      .filter(row => query === null || row.sessionId === query)
      .map(row => ({ key: row.sessionId, primaryKey: row.id }))
      .sort((a, b) => a.key.localeCompare(b.key) || a.primaryKey.localeCompare(b.primaryKey));
    if (direction === "nextunique") keys = keys.filter((row, i) => i === 0 || keys[i - 1].key !== row.key);
    let position = 0;
    const req = { result: null as null | { key: string; primaryKey: string; continue: () => void }, onsuccess: null as null | (() => void) };
    const next = () => {
      expect(active).toBe(true);
      requests.push(() => {
        const key = keys[position++];
        req.result = key ? { ...key, continue: next } : null;
        req.onsuccess?.();
      });
    };
    next();
    return req;
  });
  const solveObjectStore = {
    delete: vi.fn((id: string) => remove("solves", id)),
    get: vi.fn((id: string) => request(() => solveStore.get(id))),
    put: vi.fn((row: Solve) => { expect(active).toBe(true); return request(() => stagedSolves.set(row.id, row)); }),
    // A record scan, value cursor or getAllKeys is intentionally unsupported.
    index: vi.fn((name: string) => { expect(name).toBe("sessionId"); return { openKeyCursor }; }),
  };
  const transaction = vi.fn((_names: string | string[], _mode: string) => { started(); return tx; });
  const open = vi.fn(() => {
    const req = { result: { transaction }, onsuccess: null as null | (() => void) };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  });
  vi.stubGlobal("indexedDB", { open });
  vi.resetModules();
  return {
    sessionStore, solveStore, settingsStore, transactionStarted, transaction, openKeyCursor, solveObjectStore, deletesSucceeded,
    failReads(error: Error) { readError = error; },
    drain(limit = Infinity) {
      active = false;
      while (requests.length && limit-- > 0) {
        active = true;
        requests.shift()!();
        active = false;
      }
    },
    complete() {
      expect(requests).toHaveLength(0);
      sessionStore.clear(); stagedSessions.forEach((value, key) => sessionStore.set(key, value));
      solveStore.clear(); stagedSolves.forEach((value, key) => solveStore.set(key, value));
      settingsStore.clear(); stagedSettings.forEach((value, key) => settingsStore.set(key, value));
      tx.oncomplete?.();
    },
    abort(error: Error | null = null, emitError = false) {
      requests.length = 0;
      tx.error = error;
      if (emitError) tx.onerror?.();
      tx.onabort?.();
    },
  };
}

describe("Session and Solve IndexedDB operations", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  const sessions: Session[] = [
    { id: "s", name: "Target", event: "333", createdAt: 0 },
    { id: "other", name: "Other", event: "222", createdAt: 1 },
  ];
  const solves = [base, { ...base, id: "2" }, { ...base, id: "3", sessionId: "other" }];

  const writeKinds = ["Session", "Solve", "deletion", "Settings"] as const;
  function write(adapter: typeof import("./db"), kind: typeof writeKinds[number]) {
    if (kind === "Session") return adapter.saveSession({ ...sessions[0], name: "Updated" });
    if (kind === "Solve") return adapter.saveSolve({ ...base, rawMs: 2000,
      statisticsOutlier: { action: "exclude", baselineMs: 1000, multiplier: 3 } });
    if (kind === "deletion") return adapter.deleteSolve(base.id);
    return adapter.saveSettings({ ...DEFAULT_SETTINGS, inspection: !DEFAULT_SETTINGS.inspection });
  }

  it.each(writeKinds)("%s write waits for commit after request success and leaves unrelated history intact", async kind => {
    const database = historyDatabase(sessions, solves, DEFAULT_SETTINGS);
    const adapter = await import("./db");
    const acknowledged = vi.fn();
    const saving = write(adapter, kind).then(acknowledged);
    await database.transactionStarted;
    database.drain(); await Promise.resolve();
    expect(acknowledged).not.toHaveBeenCalled();
    expect([...database.sessionStore.values()]).toEqual(sessions);
    expect([...database.solveStore.values()]).toEqual(solves);
    expect(database.settingsStore.get("settings")).toEqual(DEFAULT_SETTINGS);
    database.complete(); await saving;
    expect(acknowledged).toHaveBeenCalledOnce();
    expect(database.sessionStore.get("other")).toEqual(sessions[1]);
    expect(database.solveStore.get("3")).toEqual(solves[2]);
    expect(database.solveStore.get("2")).toEqual(solves[1]);
    if (kind === "Session") expect(database.sessionStore.get("s")?.name).toBe("Updated");
    if (kind === "Solve") {
      expect(database.solveStore.get("1")?.rawMs).toBe(2000);
      expect(database.solveStore.get("1")).not.toHaveProperty("statisticsOutlier");
    }
    if (kind === "deletion") expect(database.solveStore.has("1")).toBe(false);
    if (kind === "Settings") expect(database.settingsStore.get("settings")?.inspection).toBe(!DEFAULT_SETTINGS.inspection);
  });

  it.each(writeKinds)("%s write rejects late transaction abort/error without reporting committed data", async kind => {
    for (const emitError of [false, true]) {
      const database = historyDatabase(sessions, solves, DEFAULT_SETTINGS);
      const adapter = await import("./db");
      const acknowledged = vi.fn();
      const saving = write(adapter, kind).then(acknowledged);
      await database.transactionStarted; database.drain(); await Promise.resolve();
      expect(acknowledged).not.toHaveBeenCalled();
      const error = new Error("Late transaction failure");
      const rejected = expect(saving).rejects.toBe(error);
      database.abort(error, emitError); await rejected;
      expect(acknowledged).not.toHaveBeenCalled();
      expect([...database.sessionStore.values()]).toEqual(sessions);
      expect([...database.solveStore.values()]).toEqual(solves);
      expect(database.settingsStore.get("settings")).toEqual(DEFAULT_SETTINGS);
    }
  });

  it("returns normalized defaults only for absent Settings", async () => {
    const database = historyDatabase(sessions, solves);
    const adapter = await import("./db");
    const loading = adapter.loadSettings();
    await database.transactionStarted; await Promise.resolve(); database.drain();
    expect(await loading).toEqual(mergeSettings(undefined));
    expect(database.settingsStore.size).toBe(0);
  });

  it("propagates Settings read failures instead of returning defaults", async () => {
    const stored = { ...DEFAULT_SETTINGS, slowSolve: true };
    const database = historyDatabase(sessions, solves, stored);
    const error = new Error("Settings read failed"); database.failReads(error);
    const adapter = await import("./db");
    const loading = adapter.loadSettings();
    const rejected = expect(loading).rejects.toBe(error);
    await database.transactionStarted; await Promise.resolve(); database.drain(); await rejected;
    expect(database.settingsStore.get("settings")).toEqual(stored);
  });

  it("propagates database open failures when loading Settings", async () => {
    vi.resetModules();
    const error = new Error("Cannot open browser storage");
    vi.stubGlobal("indexedDB", { open: () => {
      const request = { error, onerror: null as null | (() => void) };
      queueMicrotask(() => request.onerror?.()); return request;
    } });
    const adapter = await import("./db");
    await expect(adapter.loadSettings()).rejects.toBe(error);
  });

  it("looks up only incoming Solve owners through index keys, without loading records", async () => {
    const database = historyDatabase(sessions, solves);
    const adapter = await import("./db");
    const loading = adapter.loadExistingSolveOwners(new Set(["1", "3", "missing"]));
    await database.transactionStarted; database.drain(); database.complete();
    expect(await loading).toEqual(new Map([["1", "s"], ["3", "other"]]));
    expect(database.openKeyCursor).toHaveBeenCalledExactlyOnceWith();
    expect(database.solveObjectStore.get).not.toHaveBeenCalled();
    expect(database.solveObjectStore.put).not.toHaveBeenCalled();
    expect(database.solveObjectStore.delete).not.toHaveBeenCalled();
  });

  it("rejects an aborted ownership lookup and skips empty lookups", async () => {
    const database = historyDatabase(sessions, solves);
    const adapter = await import("./db");
    expect(await adapter.loadExistingSolveOwners(new Set())).toEqual(new Map());
    expect(database.transaction).not.toHaveBeenCalled();
    const loading = adapter.loadExistingSolveOwners(new Set(["1"]));
    await database.transactionStarted; database.drain();
    const rejected = expect(loading).rejects.toThrow("Solve ownership lookup aborted.");
    database.abort(); await rejected;
  });

  it("deletes a Session and its indexed solves only when the entire transaction commits", async () => {
    const database = historyDatabase(sessions, solves);
    const adapter = await import("./db");
    let completed = false;
    const deleting = adapter.deleteSession("s").then(() => { completed = true; });
    await database.transactionStarted;
    database.drain();
    await Promise.resolve();
    expect(database.transaction).toHaveBeenCalledExactlyOnceWith(["sessions", "solves"], "readwrite");
    expect(database.openKeyCursor).toHaveBeenCalledExactlyOnceWith("s");
    expect(database.deletesSucceeded.mock.calls).toEqual([["solves", "1"], ["solves", "2"], ["sessions", "s"]]);
    expect(completed).toBe(false);
    expect([...database.sessionStore.values()]).toEqual(sessions);
    expect([...database.solveStore.values()]).toEqual(solves);
    database.complete();
    await deleting;
    expect([...database.sessionStore.values()]).toEqual([sessions[1]]);
    expect([...database.solveStore.values()]).toEqual([solves[2]]);
    expect(database.solveObjectStore.get).not.toHaveBeenCalled();
  });

  it("deletes an empty Session successfully without touching other history", async () => {
    const database = historyDatabase(sessions, [solves[2]]);
    const adapter = await import("./db");
    const deleting = adapter.deleteSession("s");
    await database.transactionStarted;
    database.drain(); database.complete(); await deleting;
    expect([...database.sessionStore.values()]).toEqual([sessions[1]]);
    expect([...database.solveStore.values()]).toEqual([solves[2]]);
    expect(database.solveObjectStore.delete).not.toHaveBeenCalled();
  });

  it.each(["abort", "error", "partial"])("rejects transaction %s after successful deletes without committing partial history", async kind => {
    const database = historyDatabase(sessions, solves);
    const adapter = await import("./db");
    const deleting = adapter.deleteSession("s");
    await database.transactionStarted;
    database.drain(kind === "partial" ? 2 : Infinity);
    expect(database.deletesSucceeded).toHaveBeenCalledTimes(kind === "partial" ? 1 : 3);
    const error = kind === "abort" ? null : new Error("Delete failed");
    const rejected = error ? expect(deleting).rejects.toBe(error) : expect(deleting).rejects.toThrow("Session deletion aborted.");
    database.abort(error, kind !== "abort");
    await rejected;
    expect([...database.sessionStore.values()]).toEqual(sessions);
    expect([...database.solveStore.values()]).toEqual(solves);
  });

  it.each([true, false])("loads one primary key with migration, present: %s", async present => {
    const legacy = { ...base, moves: undefined, analysis: { cross: "obsolete" } } as unknown as Solve;
    const database = historyDatabase(sessions, present ? [legacy, solves[2]] : [solves[2]]);
    const adapter = await import("./db");
    const loading = adapter.loadSolve("1");
    await database.transactionStarted;
    // store() returns across one microtask before get() is enqueued.
    await Promise.resolve();
    database.drain();
    expect(await loading).toEqual(present ? migrateSolve(legacy) : undefined);
    expect(database.transaction).toHaveBeenCalledExactlyOnceWith("solves", "readonly");
    expect(database.solveObjectStore.get).toHaveBeenCalledExactlyOnceWith("1");
    expect(database.solveObjectStore.index).not.toHaveBeenCalled();
    expect([...database.solveStore.values()]).toEqual(present ? [legacy, solves[2]] : [solves[2]]);
  });

  it.each([{ rows: solves }, { rows: [] }])("reads only distinct Session index keys: %j", async ({ rows }) => {
    const database = historyDatabase(sessions, rows);
    const adapter = await import("./db");
    const loading = adapter.loadSessionIdsWithSolves();
    await database.transactionStarted;
    database.drain(); database.complete();
    expect(await loading).toEqual(new Set(rows.length ? ["s", "other"] : []));
    expect(database.transaction).toHaveBeenCalledExactlyOnceWith("solves", "readonly");
    expect(database.openKeyCursor).toHaveBeenCalledExactlyOnceWith(null, "nextunique");
    expect(database.solveObjectStore.get).not.toHaveBeenCalled();
    expect(database.solveObjectStore.delete).not.toHaveBeenCalled();
  });
});

describe("migrateSolve", () => {
  it("drops the legacy event while preserving canonical solve facts", () => {
    const migrated = migrateSolve(base);
    expect(migrated).not.toHaveProperty("event");
    expect(migrated.moves).toEqual(base.moves);
  });

  it("drops an analysis written before the solve model had steps", () => {
    const legacy = {
      ...base,
      // The old shape: phases, with none of the per-step detail the UI now reads.
      analysis: { crossFace: "D", phases: [{ name: "Cross", durationMs: 500 }] },
    } as unknown as Solve;
    expect(migrateSolve(legacy).analysis).toBeNull();
  });

  it("leaves a current analysis alone", () => {
    const current = { ...base, analysis: { steps: [{ name: "Cross" }] } } as unknown as Solve;
    expect(migrateSolve(current).analysis).toEqual({ steps: [{ name: "Cross" }] });
  });

  it("leaves solves with no analysis alone", () => {
    expect(migrateSolve(base).analysis).toBeUndefined();
    expect(migrateSolve({ ...base, analysis: null }).analysis).toBeNull();
  });

  it("gives a solve with no move stream an empty one", () => {
    const noMoves = { ...base, moves: undefined } as unknown as Solve;
    expect(migrateSolve(noMoves).moves).toEqual([]);
  });
});

describe("correction migration", async () => {
  const kpuzzle = await get3x3x3();
  const solution = new Alg("R U R' U R U2 R'");
  const moves = Array.from(solution.childAlgNodes()).map((node, i) => ({ move: node.toString(), t: (i + 1) * 200 }));
  const analysis = analyseSolve(kpuzzle.defaultPattern().applyAlg(solution.invert()), moves)!;
  const correction = { mode: "state-only" as const, acceptedAt: 123, analysis };
  it("preserves readable correction snapshots independently of obsolete base analysis", () => {
    const migrated = migrateSolve({ ...base, analysis: { cross: "legacy" }, cfopAnalysisCorrection: correction } as unknown as Solve);
    expect(migrated.analysis).toBeNull();
    expect(migrated.cfopAnalysisCorrection).toEqual(correction);
    expect(migrated.moves).toBe(base.moves);
    const legacy = { ...correction, analysis: { ...analysis, analysisVersion: 1, quality: undefined } };
    expect(migrateSolve({ ...base, cfopAnalysisCorrection: legacy }).cfopAnalysisCorrection).toEqual(legacy);
  });
  it.each([null, [], "state-only", {}, { ...correction, mode: "unknown" }, { ...correction, acceptedAt: -1 },
    { ...correction, acceptedAt: NaN }, { ...correction, acceptedAt: Infinity }, { ...correction, acceptedAt: "123" },
    { ...correction, analysis: null }, { ...correction, analysis: { steps: [] } },
    { ...correction, analysis: { ...analysis, steps: [null] } },
    { ...correction, analysis: { ...analysis, quality: { status: "trusted", issues: [null] } } },
    { ...correction, analysis: { ...analysis, pauses: [null] } },
  ])("drops malformed or unknown corrections %j without modifying base analysis", malformed => {
    const migrated = migrateSolve({ ...base, analysis, cfopAnalysisCorrection: malformed } as unknown as Solve);
    expect(migrated).not.toHaveProperty("cfopAnalysisCorrection");
    expect(migrated.analysis).toBe(analysis);
  });
});

describe("mergeSettings", () => {
  it("defaults the result charts and drops unknown choices", () => {
    expect(mergeSettings({})).toMatchObject({ resultChart: "timeline", resultScatter: "recexec" });
    expect(mergeSettings({ resultChart: "dial", resultScatter: "speed" })).toMatchObject({ resultChart: "dial", resultScatter: "speed" });
    expect(mergeSettings({ resultChart: "pie" as never, resultScatter: "3d" as never })).toMatchObject({ resultChart: "timeline", resultScatter: "recexec" });
    // Bullets moved into the step table; a stored choice falls back to the default view.
    expect(mergeSettings({ resultChart: "bullets" as never }).resultChart).toBe("timeline");
  });

  it.each([undefined, {}])("defaults old last-layer settings to Full/Full", (stored) => {
    expect(mergeSettings(stored)).toMatchObject({ ollTrainingSet: "full", pllTrainingSet: "full" });
  });

  it.each(["full", "2look"] as const)("preserves valid %s settings independently", (value) => {
    expect(mergeSettings({ ollTrainingSet: value })).toMatchObject({ ollTrainingSet: value, pllTrainingSet: "full" });
    expect(mergeSettings({ pllTrainingSet: value })).toMatchObject({ ollTrainingSet: "full", pllTrainingSet: value });
    expect(mergeSettings({ ollTrainingSet: value, pllTrainingSet: value })).toMatchObject({ ollTrainingSet: value, pllTrainingSet: value });
  });

  it.each([undefined, null, "2-look", "", 2, true, {}, []])("rejects malformed persisted Training sets: %s", (value) => {
    expect(mergeSettings({ ollTrainingSet: value, pllTrainingSet: value } as never)).toMatchObject({ ollTrainingSet: "full", pllTrainingSet: "full" });
  });

  it("discards a legacy active event", () => {
    const settings = mergeSettings({ event: "222" } as never);
    expect(settings).not.toHaveProperty("event");
  });

  it("uses the default white-cross length for older settings", () => {
    expect(mergeSettings({}).whiteCrossMoves).toBe(5);
  });

  it("rejects persisted white-cross lengths outside 1 through 7", () => {
    expect(mergeSettings({ whiteCrossMoves: 0 as never }).whiteCrossMoves).toBe(5);
    expect(mergeSettings({ whiteCrossMoves: 8 as never }).whiteCrossMoves).toBe(5);
  });
});

describe("migrateSession", () => {
  it("normalizes missing or invalid events to the canonical default", () => {
    expect(migrateSession({ id: "s", name: "Session 1", createdAt: 0 })).toMatchObject({
      event: DEFAULT_EVENT_ID,
    });
    expect(
      migrateSession({ id: "s", name: "Session 1", createdAt: 0, event: "not-an-event" }),
    ).toMatchObject({ event: DEFAULT_EVENT_ID });
  });

  it("keeps the persisted Session event when legacy solve data conflicts", () => {
    const session = migrateSession({
      id: "s",
      name: "Session 1",
      createdAt: 0,
      event: "222",
    });
    const solve = migrateSolve({ ...base, event: "333" });
    expect(session.event).toBe("222");
    expect(solve).not.toHaveProperty("event");
  });

  it("compares with the session's own solves unless it chose the whole event", () => {
    expect(migrateSession({ id: "s", name: "S", createdAt: 0, event: "333" }).compareScope).toBe("session");
    expect(migrateSession({ id: "s", name: "S", createdAt: 0, event: "333", compareScope: "event" }).compareScope).toBe("event");
    expect(migrateSession({ id: "s", name: "S", createdAt: 0, event: "333", compareScope: "everything" }).compareScope).toBe("session");
  });
});

const trainingAttempt = (values: Partial<TrainingAttempt> = {}): TrainingAttempt => ({
  id: "attempt", createdAt: 10, mode: "virtual", activity: "single", drillRunId: null, drillRound: null, caseTimeMs: null,
  target: { family: "f2l", origin: "catalog", library: "basic", caseName: "F2L 1", position: "FR" },
  moves: ["R", "U"], stm: 2, elapsedMs: 500, recommendedStm: 2, matchedReferenceRank: 1, preferredStm: null, matchedPreferred: null, preferredDelta: null, delta: 0, ...values,
});

describe("TrainingAttempt current-record normalization", () => {
  it("preserves old history as Single/null and accepts current Drill facts", () => {
    const { activity: _activity, caseTimeMs: _caseTime, ...old } = trainingAttempt();
    expect(normalizeTrainingAttempt(old)).toEqual(trainingAttempt());
    const drill = trainingAttempt({ activity: "drill", drillRunId: null, drillRound: null, caseTimeMs: 2400 });
    expect(normalizeTrainingAttempt(drill)).toEqual(drill);
  });
  it.each([
    { activity: "invalid" }, { caseTimeMs: -1 }, { caseTimeMs: Infinity }, { caseTimeMs: NaN },
    { activity: "drill", drillRunId: null, drillRound: null, caseTimeMs: null }, { activity: "drill", drillRunId: null, drillRound: null, caseTimeMs: 2000, mode: "setup" },
    { activity: "single", drillRunId: null, drillRound: null, caseTimeMs: 2000 },
  ])("rejects malformed activity/case timing %j", values => {
    expect(normalizeTrainingAttempt({ ...trainingAttempt(), ...values })).toBeNull();
  });
  it("keeps current facts and strips fields outside the historical contract", () => {
    const row = trainingAttempt();
    expect(normalizeTrainingAttempt({ ...row, sessionId: "timer", recommendedAlg: "R U" })).toEqual(row);
  });
  it.each([
    null, {}, { id: "" }, { createdAt: -1 }, { createdAt: Infinity }, { mode: "timer" },
    { moves: [1] }, { moves: [""] }, { moves: "R U" }, { stm: -1 }, { stm: 2.5 },
    { elapsedMs: NaN }, { elapsedMs: -1 }, { recommendedStm: "2" }, { matchedReferenceRank: 0 }, { delta: NaN },
  ])("rejects malformed fact %j", invalid => {
    const row = invalid === null ? invalid : { ...trainingAttempt(), ...invalid };
    // Empty object has no shape when imported on its own.
    expect(normalizeTrainingAttempt(invalid && !Object.keys(invalid).length ? invalid : row)).toBeNull();
  });
  it.each([
    { family: "f2l", origin: "catalog", library: "full", caseName: "F2L 1", position: "FR" },
    { family: "f2l", origin: "catalog", library: "basic", caseName: "missing", position: "FR" },
    { family: "f2l", origin: "catalog", library: "basic", caseName: "F2L 1", position: "UF" },
    { family: "oll", origin: "catalog", trainingSet: "basic", caseId: "27", auf: 0 },
    { family: "oll", origin: "catalog", trainingSet: "2look", caseId: "27", auf: 0 },
    { family: "pll", origin: "catalog", trainingSet: "full", caseId: "T", auf: 4 },
    { family: "pll", origin: "solve-step", trainingSet: "2look", caseId: "Headlights", auf: 0, solveId: "s", stepName: "PLL" },
    { family: "pll", origin: "solve-step", trainingSet: "full", caseId: "T", auf: 0, solveId: "s", stepName: "OLL" },
  ])("rejects invalid target combination %j", target => {
    expect(normalizeTrainingAttempt({ ...trainingAttempt(), target })).toBeNull();
  });
  it.each([
    { family: "oll", origin: "catalog", trainingSet: "2look", caseId: "L-Shape", auf: 1 },
    { family: "pll", origin: "catalog", trainingSet: "2look", caseId: "Headlights", auf: 3 },
    { family: "pll", origin: "solve-step", trainingSet: "full", caseId: "T", auf: 0, solveId: "absent", stepName: "PLL" },
    { family: "f2l", origin: "solve-step", position: "FL", solveId: "absent", stepName: "F2L Slot 2" },
  ])("accepts current target %j independently of source Solve presence", target => {
    expect(normalizeTrainingAttempt({ ...trainingAttempt(), target, elapsedMs: 0, delta: null })?.target).toEqual(target);
  });
});

describe("Training IndexedDB adapter", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  it("reports a transaction abort even after the put request succeeds", async () => {
    const error = new Error("Transaction aborted after put");
    const database = {
      transaction: () => {
        const transaction = { error, onabort: null as null | (() => void), objectStore: () => ({
          put: () => {
            queueMicrotask(() => transaction.onabort?.());
            return { result: "attempt" };
          },
        }) };
        return transaction;
      },
    };
    vi.stubGlobal("indexedDB", { open: () => {
      const request = { result: database, onsuccess: null as null | (() => void) };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    } });
    vi.resetModules();
    const adapter = await import("./db");
    await expect(adapter.saveTrainingAttempt(trainingAttempt())).rejects.toBe(error);
  });
  it("upgrades v1 without replacing old stores, sorts loads, and upserts stable IDs with put", async () => {
    const stores = new Map<string, Map<string, unknown>>([
      ["sessions", new Map([["old-session", { id: "old-session" }]])],
      ["solves", new Map([["old-solve", { id: "old-solve" }]])],
      ["settings", new Map([["settings", { theme: "light" }]])],
    ]);
    const existing = [...stores.values()];
    const request = <T>(result: T) => {
      const req = { result, onsuccess: null as null | (() => void) };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    };
    const put = vi.fn();
    const createObjectStore = vi.fn((name: string, options: unknown) => {
      expect(options).toEqual({ keyPath: name === "trainingAlgorithmPreferences" ? "key" : "id" }); stores.set(name, new Map());
    });
    const database = {
      objectStoreNames: { contains: (name: string) => stores.has(name) }, createObjectStore,
      transaction: (name: string) => {
        const tx = { oncomplete: null as null | (() => void), objectStore: () => ({
          getAll: () => request([...stores.get(name)!.values()]),
          put: (row: TrainingAttempt) => {
            put(name, row); stores.get(name)!.set(row.id, row);
            queueMicrotask(() => tx.oncomplete?.()); return request(row.id);
          },
        }) };
        return tx;
      },
    };
    const open = vi.fn(() => {
      const req = { result: database, onupgradeneeded: null as null | (() => void), onsuccess: null as null | (() => void) };
      queueMicrotask(() => { req.onupgradeneeded?.(); req.onsuccess?.(); }); return req;
    });
    vi.stubGlobal("indexedDB", { open });
    vi.resetModules();
    const adapter = await import("./db");
    expect(await adapter.loadTrainingAttempts()).toEqual([]);
    expect(open).toHaveBeenCalledExactlyOnceWith("cubetimer", 5);
    expect(createObjectStore).toHaveBeenCalledWith("trainingAttempts", { keyPath: "id" });
    expect(createObjectStore).toHaveBeenCalledWith("trainingDrillPresets", { keyPath: "id" });
    expect(createObjectStore).toHaveBeenCalledWith("trainingAlgorithmPreferences", { keyPath: "key" });
    expect(createObjectStore).toHaveBeenCalledTimes(4);
    expect([...stores.values()].slice(0, 3)).toEqual(existing);
    const a = trainingAttempt({ id: "a", createdAt: 20 });
    const b = trainingAttempt({ id: "b", createdAt: 20 });
    const earlier = trainingAttempt({ id: "early", createdAt: 5 });
    await adapter.saveTrainingAttempt(b); await adapter.saveTrainingAttempt(a); await adapter.saveTrainingAttempt(earlier);
    await adapter.saveTrainingAttempt({ ...a, elapsedMs: 200 });
    expect(stores.get("trainingAttempts")!.size).toBe(3);
    expect(await adapter.loadTrainingAttempts()).toEqual([earlier, { ...a, elapsedMs: 200 }, b]);
    expect(put).toHaveBeenLastCalledWith("trainingAttempts", { ...a, elapsedMs: 200 });
  });
});

const drillPreset = (values: Partial<TrainingDrillPreset> = {}): TrainingDrillPreset => ({
  id: "preset", name: "Cases", createdAt: 10, updatedAt: 20,
  context: { family: "f2l", library: "basic", position: "FR" }, caseIds: ["F2L 4", "F2L 5"], task: "execution", strategy: "sequence", ...values,
});

describe("TrainingDrillPreset normalization", () => {
  it.each(["sequence", "random", "weighted"] as const)("accepts %s in Basic FR and Advanced BL", strategy => {
    for (const library of ["basic", "advanced"] as const) {
      const ids = f2lTrainingCatalogue(library).cases.slice(0, 3).map(c => c.name);
      const preset = drillPreset({ strategy, context: { family: "f2l", library, position: library === "basic" ? "FR" : "BL" }, caseIds: ids });
      expect(normalizeTrainingDrillPreset(preset)).toEqual(preset);
    }
  });
  it.each(["oll", "pll"] as const)("accepts Full and 2-Look %s and normalizes catalogue order/duplicates", family => {
    for (const trainingSet of ["full", "2look"] as const) {
      const ids = lastLayerCaseIds(family, trainingSet).slice(0, 3);
      const preset = drillPreset({ context: { family, trainingSet }, caseIds: [ids[2], ids[0], ids[2], ids[1]] });
      expect(normalizeTrainingDrillPreset({ ...preset, name: "  Cases  ", outcomes: [] })).toEqual({ ...preset, caseIds: ids });
    }
  });
  it("normalizes F2L order and rejects the whole list when any ID is unknown", () => {
    expect(normalizeTrainingDrillPreset(drillPreset({ caseIds: ["F2L 5", "F2L 4", "F2L 5"] }))?.caseIds).toEqual(["F2L 4", "F2L 5"]);
    expect(normalizeTrainingDrillPreset(drillPreset({ caseIds: ["F2L 4", "missing", "F2L 4"] }))).toBeNull();
  });
  it.each([
    { id: "" }, { id: " " }, { name: " " }, { name: "a".repeat(81) },
    { createdAt: -1 }, { createdAt: NaN }, { updatedAt: Infinity }, { updatedAt: 9 },
    { strategy: "bad" }, { strategy: null }, { caseIds: [] }, { caseIds: [3] },
    { context: { family: "bad" } }, { context: { family: "f2l", library: "full", position: "FR" } },
    { context: { family: "f2l", library: "basic", position: "UF" } },
    { context: { family: "f2l", library: "basic", position: "FR", trainingSet: "full" } },
    { context: { family: "oll", trainingSet: "bad" } },
    { context: { family: "pll", trainingSet: "full", library: "basic" }, caseIds: ["T"] },
    { context: { family: "oll", trainingSet: "full" }, caseIds: ["missing"] },
    { context: { family: "pll", trainingSet: "2look" }, caseIds: ["T"] },
  ])("rejects malformed preset %j", invalid => {
    expect(normalizeTrainingDrillPreset({ ...drillPreset(), ...invalid })).toBeNull();
  });
});

describe("Saved Drill IndexedDB adapter", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  it("preserves all v2 stores, adds Training configuration stores, upserts/deletes after commit and skips malformed rows in deterministic order", async () => {
    const stores = new Map<string, Map<string, unknown>>(["sessions", "solves", "settings", "trainingAttempts"].map(name => [name, new Map([["old", { id: "old" }]])]));
    const originals = [...stores.values()];
    const request = <T>(result: T) => {
      const req = { result, onsuccess: null as null | (() => void) };
      queueMicrotask(() => req.onsuccess?.()); return req;
    };
    const createObjectStore = vi.fn((name: string, options: unknown) => {
      expect(options).toEqual({ keyPath: name === "trainingAlgorithmPreferences" ? "key" : "id" }); stores.set(name, new Map());
    });
    let complete: (() => void) | undefined;
    const database = {
      objectStoreNames: { contains: (name: string) => stores.has(name) }, createObjectStore,
      transaction: (name: string) => {
        const tx = { oncomplete: null as null | (() => void), objectStore: () => ({
          getAll: () => request([...stores.get(name)!.values()]),
          put: (row: TrainingDrillPreset) => { stores.get(name)!.set(row.id, row); complete = () => tx.oncomplete?.(); },
          delete: (id: string) => { stores.get(name)!.delete(id); complete = () => tx.oncomplete?.(); },
        }) }; return tx;
      },
    };
    const open = vi.fn(() => {
      const req = { result: database, onupgradeneeded: null as null | (() => void), onsuccess: null as null | (() => void) };
      queueMicrotask(() => { req.onupgradeneeded?.(); req.onsuccess?.(); }); return req;
    });
    vi.stubGlobal("indexedDB", { open }); vi.resetModules();
    const adapter = await import("./db");
    expect(await adapter.loadTrainingDrillPresets()).toEqual([]);
    expect(open).toHaveBeenCalledExactlyOnceWith("cubetimer", 5);
    expect(createObjectStore).toHaveBeenCalledWith("trainingDrillPresets", { keyPath: "id" });
    expect(createObjectStore).toHaveBeenCalledWith("trainingAlgorithmPreferences", { keyPath: "key" });
    expect(createObjectStore).toHaveBeenCalledTimes(3);
    expect([...stores.values()].slice(0, 4)).toEqual(originals);
    async function commit(write: Promise<void>) {
      let resolved = false; void write.then(() => { resolved = true; });
      await Promise.resolve(); await Promise.resolve();
      expect(resolved).toBe(false); complete!(); await write;
    }
    const a = drillPreset({ id: "a" }), b = drillPreset({ id: "b" }), latest = drillPreset({ id: "latest", updatedAt: 30 });
    await commit(adapter.saveTrainingDrillPreset(b)); await commit(adapter.saveTrainingDrillPreset(a));
    await commit(adapter.saveTrainingDrillPreset(latest)); await commit(adapter.saveTrainingDrillPreset({ ...a, name: "Edited" }));
    stores.get("trainingDrillPresets")!.set("bad", { ...a, id: "bad", caseIds: ["unknown"] });
    expect(await adapter.loadTrainingDrillPresets()).toEqual([latest, { ...a, name: "Edited" }, b]);
    expect(stores.get("trainingDrillPresets")!.size).toBe(4);
    await commit(adapter.deleteTrainingDrillPreset("a"));
    expect(await adapter.loadTrainingDrillPresets()).toEqual([latest, b]);
  });
  it.each(["save", "delete"])("reports %s transaction abort after a successful request", async action => {
    const error = new Error("aborted");
    const database = { transaction: () => {
      const tx = { error, onabort: null as null | (() => void), objectStore: () => ({
        put: () => queueMicrotask(() => tx.onabort?.()), delete: () => queueMicrotask(() => tx.onabort?.()),
      }) }; return tx;
    } };
    vi.stubGlobal("indexedDB", { open: () => {
      const req = { result: database, onsuccess: null as null | (() => void) };
      queueMicrotask(() => req.onsuccess?.()); return req;
    } }); vi.resetModules();
    const adapter = await import("./db");
    await expect(action === "save" ? adapter.saveTrainingDrillPreset(drillPreset()) : adapter.deleteTrainingDrillPreset("preset")).rejects.toBe(error);
  });
});


const algorithmPreference = (values: Partial<TrainingAlgorithmPreference> = {}): TrainingAlgorithmPreference => ({
  key: '["f2l","basic","F2L 1","FR"]', target: { family: "f2l", library: "basic", caseName: "F2L 1", position: "FR" },
  algorithm: "R U R'", source: "custom", note: null, createdAt: 10, updatedAt: 20, ...values,
});
describe("personal algorithm record normalization", () => {
  it("rebuilds trimmed records with a verified durable key", () => {
    expect(normalizeTrainingAlgorithmPreference({ ...algorithmPreference(), algorithm: " R U R' ", note: "  grip  " }))
      .toEqual(algorithmPreference({ note: "grip" }));
  });
  it.each([
    { key: "wrong" }, { algorithm: " " }, { algorithm: "R".repeat(1001) }, { source: "rank" },
    { note: 3 }, { note: "x".repeat(241) }, { createdAt: -1 }, { updatedAt: Infinity }, { updatedAt: 9 },
    { target: { family: "f2l", library: "basic", caseName: "missing", position: "FR" } },
    { target: { family: "f2l", library: "full", caseName: "F2L 1", position: "FR" } },
    { target: { family: "f2l", library: "basic", caseName: "F2L 1", position: "UF" } },
    { target: { family: "pll", trainingSet: "2look", caseId: "T" } },
    { target: { family: "oll", trainingSet: "full", caseId: "27", library: "basic" } },
  ])("rejects malformed preference %j", fields => {
    expect(normalizeTrainingAlgorithmPreference({ ...algorithmPreference(), ...fields })).toBeNull();
  });
  it("normalizes legacy attempts to nullable personal facts and validates the complete combination", () => {
    const { preferredStm: _stm, matchedPreferred: _match, preferredDelta: _delta, ...legacy } = trainingAttempt();
    expect(normalizeTrainingAttempt(legacy)).toEqual(trainingAttempt());
    const current = trainingAttempt({ preferredStm: 4, matchedPreferred: false, preferredDelta: -2 });
    expect(normalizeTrainingAttempt(current)).toEqual(current);
    for (const fields of [{ matchedPreferred: true }, { preferredStm: 4 }, { preferredStm: 4, matchedPreferred: true, preferredDelta: Infinity }])
      expect(normalizeTrainingAttempt({ ...trainingAttempt(), ...fields })).toBeNull();
  });
});
describe("personal algorithm IndexedDB v4 migration", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  it("preserves v3 stores, adds only the key store, waits for commits, upserts and skips malformed rows", async () => {
    const stores = new Map<string, Map<string, unknown>>(["sessions", "solves", "settings", "trainingAttempts", "trainingDrillPresets"].map(name => [name, new Map([["old", { id: "old" }]])]));
    const originals = [...stores.values()];
    const createObjectStore = vi.fn((name: string, options: unknown) => { expect(options).toEqual({ keyPath: name === "trainingAlgorithmPreferences" ? "key" : "id" }); stores.set(name, new Map()); });
    let complete: (() => void) | undefined;
    const database = { objectStoreNames: { contains: (name: string) => stores.has(name) }, createObjectStore,
      transaction: (name: string) => {
        const tx = { oncomplete: null as null | (() => void), objectStore: () => ({
          getAll: () => { const req = { result: [...stores.get(name)!.values()], onsuccess: null as null | (() => void) }; queueMicrotask(() => req.onsuccess?.()); return req; },
          put: (row: TrainingAlgorithmPreference) => { stores.get(name)!.set(row.key, row); complete = () => tx.oncomplete?.(); },
          delete: (key: string) => { stores.get(name)!.delete(key); complete = () => tx.oncomplete?.(); },
        }) }; return tx;
      },
    };
    const open = vi.fn(() => { const req = { result: database, onupgradeneeded: null as null | (() => void), onsuccess: null as null | (() => void) };
      queueMicrotask(() => { req.onupgradeneeded?.(); req.onsuccess?.(); }); return req; });
    vi.stubGlobal("indexedDB", { open }); vi.resetModules(); const adapter = await import("./db");
    expect(await adapter.loadTrainingAlgorithmPreferences()).toEqual([]);
    expect(open).toHaveBeenCalledExactlyOnceWith("cubetimer", 5);
    expect(createObjectStore).toHaveBeenCalledWith("trainingAlgorithmPreferences", { keyPath: "key" });
    expect(createObjectStore).toHaveBeenCalledWith("trainingRecognitionAttempts", { keyPath: "id" });
    expect(createObjectStore).toHaveBeenCalledTimes(2);
    expect([...stores.values()].slice(0, 5)).toEqual(originals);
    async function commit(write: Promise<void>) { let resolved = false; void write.then(() => { resolved = true; });
      await Promise.resolve(); await Promise.resolve(); expect(resolved).toBe(false); complete!(); await write; }
    const original = algorithmPreference();
    await commit(adapter.saveTrainingAlgorithmPreference(original));
    await commit(adapter.saveTrainingAlgorithmPreference({ ...original, note: "edited", updatedAt: 30 }));
    stores.get("trainingAlgorithmPreferences")!.set("bad", { ...original, key: "bad" });
    expect(await adapter.loadTrainingAlgorithmPreferences()).toEqual([{ ...original, note: "edited", updatedAt: 30 }]);
    expect(stores.get("trainingAlgorithmPreferences")!.size).toBe(2);
    await commit(adapter.deleteTrainingAlgorithmPreference(original.key));
    expect(await adapter.loadTrainingAlgorithmPreferences()).toEqual([]);
  });
});

const recognitionAttempt = (fields: Partial<TrainingRecognitionAttempt> = {}): TrainingRecognitionAttempt => ({
  id: "answer", createdAt: 10, drillRunId: "run", drillRound: 2,
  target: { family: "pll", trainingSet: "full", caseId: "T" }, answerCaseId: "Ua", responseMs: 1200, ...fields,
});
describe("Recognition/current Drill record normalization", () => {
  it("rebuilds a valid answer without persisting correctness or unknown runtime fields", () => {
    expect(normalizeTrainingRecognitionAttempt({ ...recognitionAttempt(), isCorrect: true, round: 99, sessionId: "bad" })).toEqual(recognitionAttempt());
    expect(normalizeTrainingRecognitionAttempt(recognitionAttempt({ target: { family: "f2l", library: "advanced", caseName: "AF2L 1", position: "BL" }, answerCaseId: "AF2L 2" }))).not.toBeNull();
    expect(normalizeTrainingRecognitionAttempt(recognitionAttempt({ target: { family: "oll", trainingSet: "2look", caseId: "Sune" }, answerCaseId: "Antisune" }))).not.toBeNull();
  });
  it.each([{ id: " " }, { createdAt: -1 }, { createdAt: Infinity }, { drillRunId: "" }, { drillRound: 0 }, { drillRound: 1.5 },
    { drillRound: Number.MAX_SAFE_INTEGER + 1 }, { responseMs: NaN }, { responseMs: -1 }, { answerCaseId: "Sune" },
    { target: { family: "pll", trainingSet: "2look", caseId: "T" } },
    { target: { family: "f2l", library: "basic", position: "FR", caseName: "F2L 4" }, answerCaseId: "AF2L 4" }])("rejects malformed answer %j", fields => {
    expect(normalizeTrainingRecognitionAttempt({ ...recognitionAttempt(), ...fields })).toBeNull();
  });
  it("keeps old Drill attempts and validates complete run metadata without weakening personal benchmark rules", () => {
    const { drillRunId: _id, drillRound: _round, ...legacy } = trainingAttempt({ activity: "drill", caseTimeMs: 2000 });
    expect(normalizeTrainingAttempt(legacy)).toMatchObject({ drillRunId: null, drillRound: null });
    const current = trainingAttempt({ activity: "drill", drillRunId: "run", drillRound: 3, caseTimeMs: 2000,
      preferredStm: 3, matchedPreferred: false, preferredDelta: -1 });
    expect(normalizeTrainingAttempt(current)).toEqual(current);
    for (const fields of [{ drillRunId: null }, { drillRound: null }, { drillRound: 0 }, { drillRunId: " " }, { matchedPreferred: null }])
      expect(normalizeTrainingAttempt({ ...current, ...fields })).toBeNull();
    expect(normalizeTrainingAttempt({ ...current, activity: "single", caseTimeMs: null })).toBeNull();
  });
  it("defaults legacy presets to Execution and requires two distinct Recognition cases", () => {
    const { task: _task, ...legacy } = drillPreset({ caseIds: ["F2L 4"] });
    expect(normalizeTrainingDrillPreset(legacy)).toEqual({ ...legacy, task: "execution" });
    expect(normalizeTrainingDrillPreset(drillPreset({ task: "recognition" }))).not.toBeNull();
    expect(normalizeTrainingDrillPreset(drillPreset({ task: "recognition", caseIds: ["F2L 4", "F2L 4"] }))).toBeNull();
    expect(normalizeTrainingDrillPreset({ ...legacy, task: "unknown" })).toBeNull();
  });
});

describe("Recognition IndexedDB v5 migration", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  it("preserves all six v4 stores, adds only Recognition, waits for commit and normalizes ordered stable-ID upserts", async () => {
    const names = ["sessions", "solves", "settings", "trainingAttempts", "trainingDrillPresets", "trainingAlgorithmPreferences"];
    const stores = new Map(names.map(name => [name, new Map<string, unknown>([["old", { id: "old" }]])]));
    const originals = [...stores.values()]; let complete: (() => void) | undefined;
    const createObjectStore = vi.fn((name: string, options: unknown) => { expect(options).toEqual({ keyPath: "id" }); stores.set(name, new Map()); });
    const database = { objectStoreNames: { contains: (name: string) => stores.has(name) }, createObjectStore,
      transaction: (name: string) => {
        const tx = { oncomplete: null as null | (() => void), objectStore: () => ({
          getAll: () => { const request = { result: [...stores.get(name)!.values()], onsuccess: null as null | (() => void) }; queueMicrotask(() => request.onsuccess?.()); return request; },
          put: (row: TrainingRecognitionAttempt) => { stores.get(name)!.set(row.id, row); complete = () => tx.oncomplete?.(); },
        }) }; return tx;
      } };
    const open = vi.fn(() => { const request = { result: database, onupgradeneeded: null as null | (() => void), onsuccess: null as null | (() => void) };
      queueMicrotask(() => { request.onupgradeneeded?.(); request.onsuccess?.(); }); return request; });
    vi.stubGlobal("indexedDB", { open }); vi.resetModules(); const adapter = await import("./db");
    expect(await adapter.loadTrainingRecognitionAttempts()).toEqual([]); expect(open).toHaveBeenCalledExactlyOnceWith("cubetimer", 5);
    expect(createObjectStore).toHaveBeenCalledExactlyOnceWith("trainingRecognitionAttempts", { keyPath: "id" });
    expect([...stores.values()].slice(0, 6)).toEqual(originals);
    async function commit(write: Promise<void>) { let done = false; void write.then(() => { done = true; });
      await Promise.resolve(); await Promise.resolve(); expect(done).toBe(false); complete!(); await write; }
    const a = recognitionAttempt({ id: "a" }), b = recognitionAttempt({ id: "b" });
    await commit(adapter.saveTrainingRecognitionAttempt(b)); await commit(adapter.saveTrainingRecognitionAttempt(a));
    await commit(adapter.saveTrainingRecognitionAttempt({ ...b, responseMs: 500 }));
    stores.get("trainingRecognitionAttempts")!.set("bad", { ...a, id: "bad", answerCaseId: "Sune" });
    expect(await adapter.loadTrainingRecognitionAttempts()).toEqual([a, { ...b, responseMs: 500 }]);
    await expect(adapter.saveTrainingRecognitionAttempt({ ...a, responseMs: -1 })).rejects.toThrow("Invalid Recognition");
  });
});

it("loads calendar preferences and safely defaults old or invalid records", () => {
  expect(mergeSettings({})).toMatchObject({ dateFormat: "locale", timeFormat: "locale" });
  expect(mergeSettings({ dateFormat: "dd.mm.yyyy", timeFormat: "24h" })).toMatchObject({ dateFormat: "dd.mm.yyyy", timeFormat: "24h" });
  expect(mergeSettings({ dateFormat: "invalid", timeFormat: null } as never)).toMatchObject({ dateFormat: "locale", timeFormat: "locale" });
});

it("preserves a saved display zone and auto-detects for older or invalid settings", () => {
  expect(mergeSettings({ timeZone: "Europe/Oslo" }).timeZone).toBe("Europe/Oslo");
  expect(mergeSettings({ timeZone: "UTC" }).timeZone).toBe("UTC");
  expect(mergeSettings({}).timeZone).toBe("");
  expect(mergeSettings({ timeZone: "Unknown/Zone" }).timeZone).toBe("");
});

it("loads and validates automatic slow-solve policy without persisting derived classification", () => {
  expect(mergeSettings({})).toMatchObject({ slowSolveThreshold: 3, slowSolveHandling: "exclude" });
  expect(mergeSettings({ slowSolveThreshold: 2.5, slowSolveHandling: "dnf" })).toMatchObject({ slowSolveThreshold: 2.5, slowSolveHandling: "dnf" });
  expect(mergeSettings({ slowSolveThreshold: NaN, slowSolveHandling: "invalid" } as never)).toMatchObject({ slowSolveThreshold: 3, slowSolveHandling: "exclude" });
  const solve = { id: "outlier", sessionId: "A", createdAt: 1, rawMs: 40000, penalty: "none", source: "keyboard", moves: [], scramble: "",
    statisticsOutlier: { action: "dnf", baselineMs: 10000, multiplier: 3 } } as const;
  const restored = migrateSolve(solve as unknown as Parameters<typeof migrateSolve>[0]);
  expect(restored.statisticsOutlier).toBeUndefined(); expect(restored.rawMs).toBe(40000); expect(restored.penalty).toBe("none");
});


describe("solve-start bottom observation", () => {
  it.each(["U", "R", "F", "D", "L", "B"] as const)("retains valid %s raw evidence", face => {
    expect(migrateSolve({ ...base, solveStartBottomFace: face }).solveStartBottomFace).toBe(face);
  });
  it.each([undefined, null, "bad", "d", 0])("drops invalid imported evidence %s", face => {
    expect(migrateSolve({ ...base, solveStartBottomFace: face } as unknown as Solve).solveStartBottomFace).toBeUndefined();
  });
});


it.each([true, false, undefined, null, "true", 1])("strictly normalizes manual CFOP veto %s", value => {
  expect(migrateSolve({ ...base, cfopAnalysisExcluded: value } as unknown as Solve).cfopAnalysisExcluded).toBe(value === true ? true : undefined);
});

describe("gyro view settings migration", () => {
  it.each([true, false])("preserves legacy preference %s and drops its field", value => {
    const migrated = mergeSettings({ showBackView: value } as Partial<Settings>);
    expect(migrated.showGyroView).toBe(value);
    expect(migrated).not.toHaveProperty("showBackView");
    expect(mergeSettings(JSON.parse(JSON.stringify(migrated))).showGyroView).toBe(value);
    expect(mergeSettings({ showBackView: !value, showGyroView: value } as Partial<Settings>).showGyroView).toBe(value);
  });
  it("defaults to enabled independently of stabilization", () => {
    expect(mergeSettings({ useGyroscope: false }).showGyroView).toBe(true);
  });
});
