/**
 * Working out how the cube was held for every move of a solve, after the fact.
 *
 * Reading the gyroscope one move at a time and believing whatever it says does not
 * work. Hands move while they turn, so a reading taken the instant a move lands is
 * often caught halfway between two grips, and a solve annotated that way is full of
 * rotations that were never done — a `y` and a `y'` a move apart, cancelling out.
 *
 * Two things rule those out here. The first is that the whole solve is solved at once
 * rather than a move at a time: every move's reading is weighed against the cost of
 * having turned the cube to get there, and the best explanation of the solve as a
 * whole wins. The second is that the cost of a rotation depends on how long the solver
 * had to make it. Turning the cube takes time. A rotation across a pause is cheap; one
 * between two turns a few milliseconds apart is nearly free evidence of nothing, and is
 * priced accordingly.
 *
 * What comes out is one orientation per move, which is what lets the move stream be
 * rewritten as the solver would have written it.
 */
import {
  ALL_ORIENTATIONS,
  IDENTITY,
  describeGrip,
  gripFromDescription,
  reorientMove,
  rotationTokensBetween,
  type Orientation,
} from "./orientation";
import {
  ORIENTATION_QUATS,
  facesAtPositions,
  scoreAll,
  snapOrientation,
} from "./gyroGrip";
import type { TimedMove } from "./notation";
import type { Face } from "./moves";
import { conjugate, multiply, normalize, type Quat } from "../util/quat";

/**
 * How the tracker weighs one explanation of a solve against another.
 *
 * Exported so they can be tried against a real trace rather than argued about.
 */
export const GRIP_WEIGHTS = {
  /** Cost of a quarter turn of rotation, before the time it had to happen in. */
  rotation: 0.5,
  /**
   * A rotation is priced as though it took this long. Turns that follow each other
   * faster than this leave no room for one, and the cost rises in proportion.
   */
  regripMs: 120,
  /** Ceiling on that multiplier, so two turns in the same millisecond stay finite. */
  maxRegripFactor: 12,
  /**
   * Cost per move of holding the cube with the cross face anywhere but the bottom.
   *
   * Deliberately above 1, which is the most a reading can ever be worth — the gap
   * between a perfect fit and a hopeless one. So no reading, however confident, can
   * buy its way off the bottom on its own; only a boundary saying otherwise can.
   * Below 1 and a drift that lasts a few moves outvotes the prior and takes the whole
   * stretch with it, which is the failure this is here to prevent.
   *
   * The cost is that a genuine M slice, which really does take the centres off the
   * bottom for a move or two, is read as though it had not. That is the better way
   * round while slices are still written out as the face turns the cube reports.
   */
  offCross: 1.2,
  /**
   * An excursion that returns to the grip it left, and was over faster than the cube
   * could physically have been turned out and back, did not happen.
   */
  minExcursionMs: 250,
} as const;

export type GripTrackInput = {
  moves: readonly TimedMove[];
  /** One entry per move, in step with `moves`. */
  readings: readonly (Quat | null)[];
  /** The pose the cube was scrambled in: white on top, green in front. */
  reference: Quat;
  /**
   * The face that spends the solve underneath — the one the cross was built on.
   *
   * Worked out from the readings when it is not given, which is usually better than
   * being told: the question the tracker is really asking is which face the solver
   * kept down, and that is a thing the gyroscope saw directly.
   */
  crossFace?: Face;
  /**
   * Moves at which a CFOP step finishes, and the cross face is therefore underneath.
   *
   * These are the fixed points of the whole reconstruction. A reading can drift a
   * long way over a solve and nothing in the gyroscope itself ever notices; a step
   * boundary is somewhere the answer is known independently, from what the solver
   * actually solved. They are not used to pin the grip at that one move — the cost
   * of being the wrong way up already does that everywhere — but to measure how far
   * the reading has wandered, and re-aim it.
   */
  boundaries?: readonly number[];
};

/**
 * How the cube was held, move by move — everything needed to write a solve out as the
 * solver turned it.
 */
export type SolveGrip = {
  /** How the cube was held for each move, in step with the move stream. */
  orientations: readonly Orientation[];
  /** The turn made during inspection, before the first move, e.g. `["z2", "y"]`. */
  inspection: readonly string[];
};

export type GripTrack = SolveGrip & {
  /** Face used as the reconstruction constraint; may be a supplied prior. */
  bottomFace: Face;
  /** Unique whole-solve raw gyro vote, independently computed even with a supplied prior. */
  gyroBottomFace: Face | null;
  /** 0 when the readings settled nothing, 1 when every move was unambiguous. */
  confidence: number;
  warnings: string[];
};

/**
 * Which face the solver kept underneath, by asking every reading and counting.
 *
 * A vote rather than a glance: individual readings wobble, but a solve is dozens of
 * them and the cross face is down for nearly all of it.
 */
function steadiestBottom(
  readings: readonly (Quat | null)[],
  reference: Quat,
): Face | null {
  const tally = new Map<Face, number>();
  for (const pose of readings) {
    if (!pose) continue;
    const bottom = facesAtPositions(snapOrientation(pose, reference).orientation).D;
    tally.set(bottom, (tally.get(bottom) ?? 0) + 1);
  }
  const top = Math.max(0, ...tally.values());
  const winners = [...tally].filter(([, count]) => count === top);
  return winners.length === 1 ? winners[0][0] : null;
}

/** Small pose differences are sensor noise, not a calibration change. */
const DRIFT_DEADBAND_RADIANS = (12 * Math.PI) / 180;
const DRIFT_CORROBORATION_RADIUS = 2;

function dot(a: Quat, b: Quat): number {
  return a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
}

function angularDistance(a: Quat, b: Quat): number {
  return 2 * Math.acos(Math.min(1, Math.abs(dot(a, b))));
}

/**
 * The first boundary with a corroborated change in the gyro reference.
 *
 * The boundary supplies the known bottom face. The path supplies a likely full grip,
 * while nearby residuals establish whether a changed reference is sustained.
 */
function firstDrift(
  readings: readonly (Quat | null)[],
  references: readonly Quat[],
  anchors: ReadonlySet<number>,
  path: readonly number[],
): { index: number; correction: Quat } | null {
  for (const index of [...anchors].sort((a, b) => a - b)) {
    // A single boundary sample can be caught mid-turn or be a bad sensor read. Check
    // nearby samples against the selected path and only re-aim when at least two
    // agree on a substantial reference change.
    const residuals: { index: number; pose: Quat }[] = [];
    for (let i = Math.max(0, index - DRIFT_CORROBORATION_RADIUS); i <= Math.min(path.length - 1, index + DRIFT_CORROBORATION_RADIUS); i++) {
      const pose = readings[i];
      if (pose) residuals.push({ index: i, pose: normalize(multiply(pose, conjugate(ORIENTATION_QUATS[path[i]]))) });
    }
    if (residuals.length < 2) continue;
    const current = references[index];
    // Cluster all residuals so a genuine step change at the boundary can win by
    // having the larger side of the neighborhood. Resolve equal clusters by fit,
    // then by choosing the cluster closest to the boundary.
    const candidates = residuals.map(({ index: candidateIndex, pose }) => {
      const members = residuals.filter(({ pose: other }) => angularDistance(pose, other) <= (20 * Math.PI) / 180);
      return {
        pose,
        count: members.length,
        distance: members.reduce((sum, { pose: other }) => sum + angularDistance(pose, other), 0),
        boundaryDistance: Math.abs(candidateIndex - index),
      };
    }).sort((a, b) => b.count - a.count || a.distance - b.distance || a.boundaryDistance - b.boundaryDistance);
    const { pose: best, count: bestCount } = candidates[0];
    const majority = bestCount > residuals.length / 2;
    const changed = angularDistance(best, current) >= DRIFT_DEADBAND_RADIANS;
    if (bestCount >= 2 && majority && changed) return { index, correction: best };
  }
  return null;
}

/** How many quarter turns of rotation separate two grips. */
function turnsBetween(from: Orientation, to: Orientation): number {
  let turns = 0;
  for (const token of rotationTokensBetween(from, to)) {
    turns += token.endsWith("2") ? 2 : 1;
  }
  return turns;
}

const TURN_COSTS: number[][] = ALL_ORIENTATIONS.map((from) =>
  ALL_ORIENTATIONS.map((to) => turnsBetween(from.orientation, to.orientation)),
);

/**
 * How dearly a rotation is priced, given how long there was to make it.
 *
 * Longer than a regrip takes and it is priced plainly; shorter and it climbs, because
 * the turns either side of it leave no room for the cube to have moved.
 */
function regripFactor(gapMs: number): number {
  if (gapMs >= GRIP_WEIGHTS.regripMs) return 1;
  return Math.min(
    GRIP_WEIGHTS.maxRegripFactor,
    GRIP_WEIGHTS.regripMs / Math.max(gapMs, 1),
  );
}

/**
 * The likeliest way the cube was held through a solve.
 *
 * A Viterbi pass over the twenty-four grips: every move contributes how well each grip
 * matches the gyroscope, every step between moves contributes what it would have cost
 * to turn the cube, and the cheapest path through the whole solve is the answer.
 */
export function trackGrip(input: GripTrackInput): GripTrack {
  const { moves, readings, reference } = input;
  const states = ALL_ORIENTATIONS.length;
  const warnings: string[] = [];

  const gyroBottomFace = steadiestBottom(readings, reference);
  const crossFace = input.crossFace ?? gyroBottomFace ?? "D";
  if (moves.length === 0) {
    return { orientations: [], inspection: [], bottomFace: crossFace, gyroBottomFace, confidence: 0, warnings };
  }

  const anchors = new Set(
    (input.boundaries ?? []).filter((i) => i >= 0 && i < moves.length),
  );

  /** How badly each grip fits the reading at each move, given what to measure from. */
  const emissionFor = (references: readonly Quat[]): number[][] =>
    moves.map((_, i) => {
      const pose = readings[i] ?? null;
      const scores = pose ? scoreAll(pose, references[i]) : null;
      return ALL_ORIENTATIONS.map((candidate, s) => {
        const fit = scores ? 1 - scores[s] : 0;
        const offCross =
          candidate.orientation[crossFace] === "D" ? 0 : GRIP_WEIGHTS.offCross;
        return fit + offCross;
      });
    });

  const solve = (emission: number[][]): number[] => {
    const cost = emission[0].slice();
    const from: number[][] = [];
    for (let i = 1; i < moves.length; i++) {
      const gap = Math.max(0, moves[i].t - moves[i - 1].t);
      const factor = regripFactor(gap) * GRIP_WEIGHTS.rotation;
      const next = new Array<number>(states).fill(Number.POSITIVE_INFINITY);
      const back = new Array<number>(states).fill(0);
      for (let to = 0; to < states; to++) {
        for (let prev = 0; prev < states; prev++) {
          const total = cost[prev] + TURN_COSTS[prev][to] * factor;
          if (total < next[to]) {
            next[to] = total;
            back[to] = prev;
          }
        }
        next[to] += emission[i][to];
      }
      from.push(back);
      for (let s = 0; s < states; s++) cost[s] = next[s];
    }
    // Walk the cheapest path back to the first move.
    let best = 0;
    for (let s = 1; s < states; s++) if (cost[s] < cost[best]) best = s;
    const path = new Array<number>(moves.length);
    path[moves.length - 1] = best;
    for (let i = moves.length - 1; i > 0; i--) path[i - 1] = from[i - 1][path[i]];
    return path;
  };

  // Holding the cross face down keeps the cube the right way up, but it says nothing
  // about which way it is facing. Nearby residual consensus lets sustained yaw drift
  // move the reference while leaving one bad boundary sample alone.
  //
  // Apply one corroborated correction at a time, earliest first. Re-solving after
  // each update lets later boundaries be interpreted in the corrected reference.
  let references: Quat[] = moves.map(() => reference);
  let emission = emissionFor(references);
  let path = solve(emission);
  for (let fixes = 0; fixes <= anchors.size; fixes++) {
    const drift = firstDrift(readings, references, anchors, path);
    if (!drift) break;
    // Carry the reference forward from the confirmed change, then solve again so
    // later real cube rotations remain visible in the reconstructed path.
    references = references.map((was, i) => (i >= drift.index ? drift.correction : was));
    emission = emissionFor(references);
    path = solve(emission);
  }

  let orientations = path.map((s) => ALL_ORIENTATIONS[s].orientation);
  orientations = dropBriefExcursions(orientations, moves, warnings);

  // Say where the solve was believed over the gyroscope. This is the interesting
  // failure: a reading that drifted far enough to put the wrong face underneath was
  // overruled at a step boundary, and everything leading up to it was re-read.
  for (const i of [...anchors].sort((a, b) => a - b)) {
    const pose = readings[i];
    if (!pose) continue;
    const measured = snapOrientation(pose, reference).orientation;
    if (measured === orientations[i]) continue;
    warnings.push(
      `move ${i} ends a step, so ${crossFace} was underneath; the gyroscope said ` +
        `${describeGrip(measured)} and was overruled`,
    );
  }


  return {
    orientations,
    bottomFace: crossFace,
    gyroBottomFace,
    inspection: rotationTokensBetween(IDENTITY, orientations[0]),
    confidence: confidenceOf(emission, path),
    warnings,
  };
}

/**
 * Throw away rotations that the solver had no time to make.
 *
 * The path is already priced to avoid these, but a gyroscope that reads the same wrong
 * grip for several moves running can still buy one. The test is physical rather than
 * statistical: the cube left a grip and came back to it faster than two turns of the
 * wrist, so it never left.
 */
function dropBriefExcursions(
  orientations: readonly Orientation[],
  moves: readonly TimedMove[],
  warnings: string[],
): Orientation[] {
  const result = [...orientations];
  let start = 0;
  while (start < result.length) {
    let end = start;
    while (end + 1 < result.length && result[end + 1] === result[start]) end++;

    const before = start > 0 ? result[start - 1] : null;
    const after = end + 1 < result.length ? result[end + 1] : null;
    const isExcursion = before !== null && before === after && before !== result[start];
    if (isExcursion) {
      const span = moves[Math.min(end + 1, moves.length - 1)].t - moves[start - 1].t;
      if (span < GRIP_WEIGHTS.minExcursionMs) {
        for (let i = start; i <= end; i++) result[i] = before;
        warnings.push(
          `ignored a ${end - start + 1}-move turn away and back at move ${start} (${Math.round(span)}ms)`,
        );
        // The run just merged into its neighbours, so look again from there.
        start = 0;
        continue;
      }
    }
    start = end + 1;
  }
  return result;
}

/**
 * The widest a reading can separate two grips.
 *
 * Neighbouring grips are a quarter turn apart and score 0.5 against each other, so a
 * perfect reading beats its nearest rival by exactly that much and no more.
 */
const CLEAREST_READING = 0.5;

/**
 * How clearly the readings picked one grip over the rest, averaged over the solve.
 *
 * 1 means every move's reading landed squarely on one grip; 0 means they were all
 * balanced between two and the answer came from the timing alone.
 */
function confidenceOf(emission: readonly number[][], path: readonly number[]): number {
  if (emission.length === 0) return 0;
  let total = 0;
  for (const [i, row] of emission.entries()) {
    const chosen = row[path[i]];
    let runnerUp = Number.POSITIVE_INFINITY;
    for (const [s, value] of row.entries()) {
      if (s !== path[i] && value < runnerUp) runnerUp = value;
    }
    total += Math.max(0, Math.min(1, (runnerUp - chosen) / CLEAREST_READING));
  }
  return total / emission.length;
}

/**
 * Write the solve out as the solver did it, rotations and all.
 *
 * Wherever the grip changes, the rotation that changed it goes in before the move, and
 * every turn is named for the face it was from where the solver was sitting.
 */
export function rewriteWithRotations(
  moves: readonly TimedMove[],
  orientations: readonly Orientation[],
  /**
   * The grip the cube was already in. Steps are written out one at a time, so a
   * rotation made between the last move of one and the first of the next belongs to
   * the step it starts, and would otherwise go unwritten.
   */
  heldBefore: Orientation | null = null,
): TimedMove[] {
  const out: TimedMove[] = [];
  let held: Orientation | null = heldBefore;
  for (const [i, { move, t }] of moves.entries()) {
    const orientation: Orientation = orientations[i] ?? held ?? IDENTITY;
    if (held && orientation !== held) {
      for (const token of rotationTokensBetween(held, orientation)) {
        out.push({ move: token, t });
      }
    }
    held = orientation;
    out.push({ move: reorientMove(move, orientation), t });
  }
  return out;
}

/**
 * Write a track down small enough to keep with the solve.
 *
 * The readings themselves are not worth storing — thousands of quaternions whose only
 * purpose was to produce this — but what they were taken to mean has to survive, or a
 * rebuilt breakdown would silently lose every rotation the solver made.
 *
 * Two letters per move, the faces at the bottom and the back, after the turn made
 * during inspection. `z2 y|UBUBUR` and so on.
 */
export function encodeGripTrack(track: SolveGrip & Partial<GripTrack>): string {
  return `${track.inspection.join(" ")}|${track.orientations.map(describeGrip).join("")}`;
}

/** Read one back. `null` for anything that is not one. */
export function decodeGripTrack(encoded: string): SolveGrip | null {
  const split = encoded.indexOf("|");
  if (split < 0) return null;
  const codes = encoded.slice(split + 1);
  if (codes.length % 2 !== 0) return null;
  const orientations: Orientation[] = [];
  for (let i = 0; i < codes.length; i += 2) {
    const orientation = gripFromDescription(codes.slice(i, i + 2));
    if (!orientation) return null;
    orientations.push(orientation);
  }
  const inspection = encoded.slice(0, split).split(" ").filter(Boolean);
  return { orientations, inspection };
}
