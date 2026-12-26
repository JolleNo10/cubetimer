import { describe, expect, it, vi } from "vitest";
import { createStyledCubePlayer, DEFAULT_CUBE_PLAYER_CONFIG } from "./cubePlayer";

vi.mock("cubing/twisty", () => ({
  TwistyPlayer: class {
    remove = vi.fn();
    experimentalCurrentThreeJSPuzzleObject = vi.fn(async () => ({ traverse: vi.fn() }));
    experimentalCurrentVantages = vi.fn(async () => []);
    constructor(public options: Record<string, unknown>) {}
  },
}));

describe("shared styled cube player", () => {
  it("applies common PG3D appearance defaults and binds its scene on creation", async () => {
    const host = { appendChild: vi.fn() } as unknown as HTMLElement;
    const player = createStyledCubePlayer(host);
    const instance = player.player as unknown as { options: Record<string, unknown>; remove: ReturnType<typeof vi.fn>; experimentalCurrentThreeJSPuzzleObject: ReturnType<typeof vi.fn>; experimentalCurrentVantages: ReturnType<typeof vi.fn> };
    await player.ready;
    expect(instance.options).toEqual(DEFAULT_CUBE_PLAYER_CONFIG);
    expect(host.appendChild).toHaveBeenCalledWith(player.player);
    expect(instance.experimentalCurrentThreeJSPuzzleObject).toHaveBeenCalledOnce();
    expect(instance.experimentalCurrentVantages).toHaveBeenCalledOnce();
    player.dispose();
    expect(instance.remove).toHaveBeenCalledOnce();
  });

  it("keeps mode options as overrides over the shared defaults", () => {
    const host = { appendChild: vi.fn() } as unknown as HTMLElement;
    const player = createStyledCubePlayer(host, { backView: "top-right", tempoScale: 6 });
    expect((player.player as unknown as { options: Record<string, unknown> }).options).toMatchObject({
      ...DEFAULT_CUBE_PLAYER_CONFIG,
      backView: "top-right",
      tempoScale: 6,
    });
    player.dispose();
  });
});
