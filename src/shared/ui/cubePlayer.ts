import { TwistyPlayer, type TwistyPlayerConfig } from "cubing/twisty";
import { styleCubePuzzleObject } from "./cube3DPresentation";
import { DEFAULT_GUIDE_CAMERA } from "./cubeOverlayCamera";

export const DEFAULT_CUBE_PLAYER_CONFIG: TwistyPlayerConfig = {
  puzzle: "3x3x3",
  visualization: "PG3D",
  background: "none",
  controlPanel: "none",
  hintFacelets: "floating",
  backView: "none",
  experimentalSetupAnchor: "start",
  experimentalFaceletScale: 0.93,
  cameraLatitude: DEFAULT_GUIDE_CAMERA.latitude,
  cameraLongitude: DEFAULT_GUIDE_CAMERA.longitude,
  tempoScale: 5,
  alg: "",
};

export type CubePlayerScene = {
  puzzle: Awaited<ReturnType<TwistyPlayer["experimentalCurrentThreeJSPuzzleObject"]>>;
  vantages: Awaited<ReturnType<TwistyPlayer["experimentalCurrentVantages"]>> extends Iterable<infer Vantage>
    ? Vantage[]
    : never;
};

export type CubePlayerAppearance = {
  ready: Promise<void>;
  refresh: () => Promise<void>;
  dispose: () => void;
};

export type StyledCubePlayer = CubePlayerAppearance & { player: TwistyPlayer };

/** Construct the shared PG3D player and attach it to its existing presentation host. */
export function createStyledCubePlayer(
  host: HTMLElement,
  overrides: Partial<TwistyPlayerConfig> = {},
  onScene?: (scene: CubePlayerScene) => void,
  bindOnCreate = true,
): StyledCubePlayer {
  const player = new TwistyPlayer({ ...DEFAULT_CUBE_PLAYER_CONFIG, ...overrides });
  host.appendChild(player);
  let disposed = false;
  let generation = 0;

  const refresh = async () => {
    const current = ++generation;
    try {
      const puzzle = await player.experimentalCurrentThreeJSPuzzleObject();
      if (disposed || current !== generation) return;
      const vantages = Array.from(await player.experimentalCurrentVantages());
      if (disposed || current !== generation) return;
      try {
        styleCubePuzzleObject(puzzle);
      } catch {
        // Scene rebinding and mode-specific rendering still work if styling fails.
      }
      for (const vantage of vantages) vantage.scheduleRender();
      onScene?.({ puzzle, vantages });
    } catch {
      // Keep the renderer's default appearance if its scene is not available yet.
    }
  };

  return {
    player,
    ready: bindOnCreate ? refresh() : Promise.resolve(),
    refresh,
    dispose: () => {
      disposed = true;
      generation++;
      player.remove();
    },
  };
}
