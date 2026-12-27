import { createTrainingAlgorithmPreference } from "../trainingAlgorithmPreferences";
import { catalogueIdentityForTarget } from "../../../app/trainingCatalogue";
import { renderToStaticMarkup } from "react-dom/server";
import { Alg } from "cubing/alg";
import * as solver from "../../../cube/solver";
import { describe, expect, it, vi } from "vitest";
import { CubeModel } from "../../../cube/model";
import { get3x3x3 } from "../../../cube/puzzle";
import { ControllerContext } from "../../../app/useController";
import { Controller } from "../../../app/Controller";
import type { TrainingResult, TrainingState } from "../TrainingRuntime";
import { type MoveGuide } from "../../../cube/moveGuide";
import { TrainingActions, TrainingAttemptResult, TrainingCubeStage, TrainingReferences, TrainingSetupPanel, TrainingWorkspace } from "./TrainingWorkspace";

vi.mock("../../../shared/ui/CubeView", () => ({ CubeView: (props: { displaySource: string; live: boolean; displayFacelets: string; physicalSyncAvailable: boolean; displayRevision: string | number; staticDisplay: boolean; guideMove?: MoveGuide | null; followTrainingGrip?: boolean; trainingFocus?: { family: string } }) =>
  <div data-source={props.displaySource} data-live={props.live} data-facelets={props.displayFacelets} data-sync={props.physicalSyncAvailable} data-revision={props.displayRevision} data-static={props.staticDisplay}
    data-follow-grip={props.followTrainingGrip} data-focus={props.trainingFocus?.family} data-guide-token={props.guideMove?.token} data-guide-axis={props.guideMove?.axis} /> }));
const kpuzzle = await get3x3x3();
function render(controller: Controller, element: React.ReactElement) {
  return renderToStaticMarkup(<ControllerContext.Provider value={controller}>{element}</ControllerContext.Provider>);
}
async function selected() {
  const controller = new Controller(new CubeModel(kpuzzle));
  controller.setArea("training");
  await controller.setTrainingMode("virtual");
  await controller.selectF2lCase("F2L 1");
  return controller;
}
const result: TrainingResult = { moves: ["R", "U", "R'"], stm: 3, caseTimeMs: null, elapsedMs: 1250, recommendedStm: 3,
  preferredAlg: null, recommendedAlg: "R U R'", matchedReferenceRank: 1, preferredStm: null, matchedPreferred: null, preferredDelta: null, delta: 0 };

describe("shared Training presentation", () => {
  it("distinguishes a pending setup search from an already matched target", async () => {
    let finish!: (alg: Alg) => void;
    const search = vi.spyOn(solver, "algBetween").mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    try {
      const controller = new Controller(new CubeModel(kpuzzle));
      controller.setArea("training");
      const pending = controller.selectLastLayerCase("oll", "27", "full");
      const html = render(controller, <TrainingSetupPanel />);
      expect(html).toContain("Calculating setup");
      expect(html).not.toContain("Already at the target");
      finish(new Alg("R"));
      await pending;
      expect(render(controller, <TrainingSetupPanel />)).not.toContain("Calculating setup");
    } finally { search.mockRestore(); }
  });

  it("offers explicit recovery when a setup search fails", async () => {
    const search = vi.spyOn(solver, "algBetween").mockRejectedValue(new Error("Search unavailable"));
    try {
      const controller = new Controller(new CubeModel(kpuzzle));
      controller.setArea("training");
      await controller.selectLastLayerCase("pll", "T", "full");
      const html = render(controller, <TrainingSetupPanel />);
      expect(html).toContain("Setup unavailable");
      expect(html).toContain("Retry case");
      expect(html).not.toContain("Already at the target");
      expect(html).not.toContain("<strong>Ready</strong>");
    } finally { search.mockRestore(); }
  });

  it("leads with the case library and leaves smart cube controls to the header", async () => {
    const controller = await selected();
    const html = render(controller, <TrainingWorkspace library={<button>Choose a Training case</button>} details={<div />} emptyMessage="Choose a case" />);
    expect(html).toMatch(/^<div class="app-body[^"]*"><div class="column left training-library-column"><button>Choose a Training case<\/button><\/div>/);
    expect(html).not.toContain("connection-panel");
  });

  it("centers exact Review F2L guidance beneath the usable cube and removes it from the sidebar", async () => {
    const controller = await selected();
    const target = controller.training.state.get().target!;
    if (target.family !== "f2l") throw new Error("Expected an F2L target");
    controller.training.state.update(state => ({ ...state, phase: "ready", target: { ...target,
      origin: { kind: "solve-step", solveId: "reviewed", stepName: "F2L Slot 1", slot: "FR", performedAlg: "R U R'" } } }));
    const html = render(controller, <TrainingWorkspace library={<div />} details={<div>Secondary details</div>} emptyMessage="Choose" />);
    expect(html.indexOf('class="focused-f2l-reference"')).toBeGreaterThan(html.indexOf('class="stage f2l-stage"'));
    expect(html.indexOf('class="focused-f2l-reference"')).toBeLessThan(html.indexOf('class="training-input-controls"'));
    expect(html.indexOf('class="focused-f2l-reference"')).toBeLessThan(html.indexOf('class="column right training-target-column"'));
    expect(html).toContain("YOUR SOLVE"); expect(html).toContain("R U R&#x27;");
    expect(html.match(/YOUR SOLVE/g)?.length).toBe(1);
    expect(html).toContain("Show"); expect(html).toContain("alternatives");
  });

  it("limits grip following to F2L and freezes recognition/result cube input", async () => {
    const controller = await selected();
    expect(render(controller, <TrainingCubeStage />)).toContain('data-follow-grip="true"');
    expect(render(controller, <TrainingCubeStage />)).toContain('data-focus="f2l"');
    controller.training.state.update(s => ({ ...s, activity: "drill", drill: { ...s.drill, running: true, task: "recognition" } }));
    expect(render(controller, <TrainingCubeStage />)).toContain('data-static="true"');
    for (const family of ["oll", "pll"] as const) {
      controller.training.state.update(s => ({ ...s, family }));
      expect(render(controller, <TrainingCubeStage />)).toContain('data-follow-grip="false"');
    }
  });

  it("uses live state by default, and binds each preview move to its checkpoint and reset key", async () => {
    const controller = await selected();
    const training = controller.training.state.get(), guide = training.guide!;
    const live = render(controller, <TrainingCubeStage />);
    expect(live).toContain(`data-facelets="${training.displayFacelets}"`);
    expect(live).toContain(`data-guide-axis="${guide.currentMove!.axis}"`);
    expect(live).toContain(`data-revision="${training.displayRevision}:live"`);
    expect(live).toContain('data-static="false"');
    for (const index of [1, 2]) {
      const preview = { index, move: guide.guideMoves[index], facelets: guide.checkpointFacelets[index] };
      const html = render(controller, <TrainingCubeStage preview={preview} />);
      expect(html).toContain(`data-guide-token="${preview.move.token.replaceAll("'", "&#x27;")}"`);
      expect(html).toContain(`data-guide-axis="${preview.move.axis}"`);
      expect(html).toContain(`data-facelets="${preview.facelets}"`);
      expect(html).toContain(`data-revision="${training.displayRevision}:preview:${index}"`);
      expect(html).toContain('data-static="true"');
    }
    expect(guide.checkpointFacelets[2]).not.toBe(guide.checkpointFacelets[1]);
    expect(render(controller, <TrainingCubeStage />)).toBe(live);
    controller.training.state.update(state => ({ ...state, displayRevision: state.displayRevision + 1 }));
    expect(render(controller, <TrainingCubeStage />)).toContain(`data-revision="${training.displayRevision + 1}:live"`);
  });

  it.each(["preparing", "result", "ready"] as const)("cannot revive an inactive guide or hypothetical cube with a preview (%s)", async phase => {
    const controller = await selected();
    const guide = controller.training.state.get().guide!;
    const preview = { index: 1, move: guide.guideMoves[1], facelets: guide.checkpointFacelets[1] };
    controller.training.state.update(state => ({ ...state, phase, result: phase === "ready" ? result : null }));
    const html = render(controller, <TrainingCubeStage preview={preview} />);
    expect(html).not.toContain("data-guide-token");
    expect(html).toContain(`data-static="${phase === "result"}"`);
    expect(html).toContain(`data-facelets="${controller.training.state.get().displayFacelets}"`);
  });

  it.each([
    ["setup", "ready", "Ready"], ["virtual", "ready", "Ready"],
    ["setup", "solving", "Solving"], ["virtual", "solving", "Solving"],
    ["setup", "result", "Complete"], ["virtual", "result", "Complete"],
  ] as const)("renders %s %s setup status", async (mode, phase, label) => {
    const controller = await selected();
    controller.training.state.update(state => ({ ...state, mode, phase, liveMoves: ["R", "U"] }));
    const html = render(controller, <TrainingSetupPanel />);
    expect(html).toContain(`<strong>${label}</strong>`);
    if (phase === "solving") expect(html).toContain("2 turns");
    expect(html).toContain('aria-label="Training mode"');
  });

  it("renders setup progress, off-track recovery and re-read action", async () => {
    const controller = await selected();
    const progress = { index: 1, total: 3, partial: false, onTrack: true, done: false, nextMove: "U" };
    controller.training.state.update(state => ({ ...state, mode: "setup", phase: "preparing", setup: "R U R'", setupProgress: progress }));
    const tracked = render(controller, <TrainingSetupPanel />);
    expect(tracked).toContain('class="scramble-move done">R</span>');
    expect(tracked).toContain('class="scramble-move next">U</span>');
    controller.training.state.update(state => ({ ...state, setupProgress: { ...progress, onTrack: false }, recoveryPending: true }));
    expect(render(controller, <TrainingSetupPanel />)).toContain("Working out a way back");
    controller.training.state.update(state => ({ ...state, recoveryPending: false, recovery: { alg: "F U F'", resumeAt: 1 } }));
    const offTrack = render(controller, <TrainingSetupPanel />);
    expect(offTrack).toContain("F U F&#x27;");
    expect(offTrack).toContain("Re-read cube");
    expect(offTrack).not.toContain('class="scramble-move next"');
  });

  it.each(["setup", "virtual"] as const)("uses the %s cube display source without losing physical sync", async mode => {
    const controller = await selected();
    controller.physical.state.update((state) => ({ ...state, cubeStatus: "connected" }));
    controller.training.state.update(state => ({ ...state, mode, displayFacelets: "target-facelets" }));
    const html = render(controller, <TrainingCubeStage />);
    expect(html).toContain(`data-source="${mode === "setup" ? "physical" : "virtual"}"`);
    expect(html).toContain('data-live="true"');
    expect(html).toContain('data-facelets="target-facelets"');
    expect(html).toContain('data-sync="true"');
  });

  it("shows the current setup model and subscribes to touch turns while disconnected", async () => {
    const controller = new Controller(new CubeModel(kpuzzle));
    controller.setArea("training");
    await controller.selectF2lCase("F2L 4");
    const html = render(controller, <TrainingCubeStage />);
    expect(html).toContain('data-live="true"');
    expect(html).toContain('data-source="physical"');
    expect(html).toContain('data-sync="false"');
    expect(html).toContain(`data-facelets="${controller.physical.model!.facelets}"`);
    expect(controller.training.state.get().setupProgress?.onTrack).toBe(true);
  });

  it.each([
    [1, 0, "Recommended solution", "Same STM as recommended"],
    [2, 2, "Known alternative #2", "+2 STM vs recommended"],
    [null, -1, "Valid custom solution", "1 STM fewer than recommended"],
  ] as const)("preserves result classification for reference %s", (rank, delta, classification, difference) => {
    const html = renderToStaticMarkup(<TrainingAttemptResult result={{ ...result, matchedReferenceRank: rank, delta }} phase="result" liveMoveCount={0} elapsed={0} />);
    expect(html).toContain(classification);
    expect(html).toContain(difference);
    expect(html).toContain("R U R&#x27;");
    expect(html).toContain("Move span 1.25");
  });

  it.each(["f2l", "oll", "pll"] as const)("shows shared result actions for %s", async family => {
    const controller = await selected();
    controller.training.state.update((state): TrainingState => ({ ...state, family, phase: "result", result }));
    const html = render(controller, <TrainingActions />);
    expect(html).toContain("Again");
    expect(html).toContain("Clear case");
  });
});

describe("family result presentation", () => {
  it.each(["f2l", "oll", "pll"] as const)("explains that %s virtual reload is ready while retaining the previous result", async family => {
    const controller = await selected();
    controller.training.state.update(state => ({ ...state, family, phase: "ready", result }));
    const html = render(controller, <TrainingSetupPanel />);
    expect(html).toContain("<strong>Next attempt ready</strong>");
    expect(html).toContain("Make one turn to start. Your previous result stays visible until then.");
    expect(html).not.toContain("Choose Again");
    expect(render(controller, <TrainingActions />)).toContain("Another variation");
  });

  it("keeps F2L alternatives available when showing a completed attempt", async () => {
    const controller = await selected();
    const target = controller.training.state.get().target!;
    expect(target.references.length).toBeGreaterThan(1);
    controller.training.state.update(state => ({ ...state, phase: "result", result }));
    const html = render(controller, <TrainingReferences />);
    expect(html).toContain(`Show ${target.references.length - 1} alternatives`);
    expect(html).not.toContain('aria-current="step"');
  });
});


describe("personal and canonical Training presentation", () => {
  it("keeps My algorithm, note and Recommended separate, and hides editing while solving/exact/Drill", async () => {
    const controller = await selected(), target = controller.training.state.get().target!;
    if (target.family !== "f2l") throw new Error("Expected F2L fixture");
    const preference = createTrainingAlgorithmPreference(kpuzzle, catalogueIdentityForTarget(target)!, target.references[1].sourceAlg, "catalog", "My grip");
    controller.trainingAlgorithmPreferences.set([preference]); controller.training.refreshPreferredAlgorithm();
    const html = render(controller, <TrainingReferences />);
    expect(html).toContain("MY ALGORITHM"); expect(html).toContain("RECOMMENDED"); expect(html).toContain("My grip");
    expect(html).toContain(">Edit</button>"); expect(html).toContain(">Remove</button>"); expect(html).toContain("Use as mine");
    controller.training.state.update(s => ({ ...s, phase: "solving" }));
    expect(render(controller, <TrainingReferences />)).not.toContain(">Edit</button>");
    controller.training.state.update(s => ({ ...s, phase: "ready", result: null, target: { ...target, origin: { kind: "solve-step", solveId: "history", stepName: "F2L Slot 1", slot: "FR", performedAlg: "R U R'" } } }));
    const exact = render(controller, <TrainingReferences />);
    expect(exact).toContain("YOUR SOLVE"); expect(exact).toContain("R U R&#x27;");
    expect(exact).toContain("Show"); expect(exact).toContain("alternatives");
    controller.training.state.update(s => ({ ...s, target: { ...target, origin: { kind: "solve-step", solveId: "history", stepName: "F2L Slot 1", slot: "FR", performedAlg: target.references[0].alg } } }));
    expect(render(controller, <TrainingReferences />)).toContain("YOUR SOLVE · RECOMMENDED");
    expect(render(controller, <TrainingReferences />)).not.toContain("Use as mine");
    expect(render(controller, <TrainingReferences />)).not.toContain("Set custom algorithm");
    controller.training.state.update(s => ({ ...s, activity: "drill", phase: "ready", target, drill: { ...s.drill, running: true, status: "running" } }));
    expect(render(controller, <TrainingReferences />)).toBe("");
    controller.training.state.update(s => ({ ...s, phase: "result", result: { ...result, preferredAlg: preference.algorithm, preferredStm: 4, matchedPreferred: true, preferredDelta: 0 } }));
    const revealed = render(controller, <TrainingReferences />);
    expect(revealed).toContain("MY ALGORITHM"); expect(revealed).not.toContain(">Edit</button>"); expect(revealed).not.toContain("Use as mine");
  });
  it.each([[true, 0, "Matched my algorithm", "Same STM as my algorithm"],
    [false, 2, "Known alternative #2", "+2 STM vs my algorithm"],
    [false, -1, "Valid custom solution", "1 STM fewer than my algorithm"]] as const)
    ("renders the attempt's personal snapshot %s %s", (matchedPreferred, preferredDelta, classification, comparison) => {
      const personal = { ...result, preferredAlg: "R U", preferredStm: 4, matchedPreferred, preferredDelta,
        matchedReferenceRank: classification.includes("alternative") ? 2 : null };
      const html = renderToStaticMarkup(<TrainingAttemptResult result={personal} phase="result" liveMoveCount={0} elapsed={0} />);
      expect(html).toContain(classification); expect(html).toContain(comparison);
      expect(html).toContain("My algorithm 4 STM");
    });
});
