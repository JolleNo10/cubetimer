import { describe, expect, it } from "vitest";
import { styleCubePuzzleObject } from "./cube3DPresentation";

class FakeAttribute {
  constructor(public array: Float32Array, public itemSize: number) {}
  get count() { return this.array.length / this.itemSize; }
}

class FakeMaterial {
  userData: Record<string, unknown> = {};
  needsUpdate = false;
  color = { value: 0, setHex: (value: number) => { this.color.value = value; } };
  onBeforeCompile(_shader: { vertexShader: string; fragmentShader: string }) {}
  constructor(public readonly id: string) {}
  clone() { return new FakeMaterial(`${this.id}-clone`); }
}

function square(z: number): number[] {
  return [
    -1, -1, z, 1, -1, z, 1, 1, z,
    -1, -1, z, 1, 1, z, -1, 1, z,
  ];
}

describe("3D cube presentation", () => {
  it("rounds sticker corners and styles both fixed and moving material groups", () => {
    const positions = new Float32Array([...square(0), ...square(1), ...square(2)]);
    let normalsComputed = 0;
    const attributes: Record<string, FakeAttribute> = { position: new FakeAttribute(positions, 3) };
    const geometry = {
      attributes,
      groups: [
        { start: 0, count: 6, materialIndex: 0 },
        { start: 6, count: 6, materialIndex: 1 },
        { start: 12, count: 6, materialIndex: 2 },
        { start: 18, count: 6, materialIndex: 3 },
        { start: 24, count: 6, materialIndex: 6 },
        { start: 30, count: 6, materialIndex: 7 },
      ],
      computeVertexNormals: () => { normalsComputed++; },
      setAttribute(name: string, attribute: FakeAttribute) { geometry.attributes[name] = attribute; },
    };
    const baseMaterials = Array.from({ length: 8 }, (_, index) => new FakeMaterial(`slot-${index}`));
    const mesh = { geometry, material: [...baseMaterials] };
    styleCubePuzzleObject({ traverse: callback => callback(mesh) });

    expect(normalsComputed).toBe(1);
    const uv = geometry.attributes.uv.array;
    expect(uv.slice(0, 12)).toEqual(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]));
    expect(uv.slice(12, 24)).toEqual(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]));

    for (const index of [0, 1, 2, 3, 6, 7]) expect(mesh.material[index]).not.toBe(baseMaterials[index]);
    expect(mesh.material[0]).not.toBe(mesh.material[1]);
    expect(mesh.material[2]).not.toBe(mesh.material[3]);
    expect(mesh.material[6]).not.toBe(mesh.material[7]);
    expect(mesh.material[4]).toBe(baseMaterials[4]);
    expect(mesh.material[5]).toBe(baseMaterials[5]);
    expect(mesh.material[6].color.value).toBe(0x171c24);

    const stickerShader = { vertexShader: "#include <common>\nvoid main() {\n#include <project_vertex>\n}", fragmentShader: "#include <common>\nvoid main() {\n#include <color_fragment>\n}" };
    mesh.material[0].onBeforeCompile(stickerShader);
    expect(stickerShader.vertexShader).toContain("vCubeNormal");
    expect(stickerShader.fragmentShader).toContain("cubeEdgeDistance");
    expect(stickerShader.fragmentShader).toContain("discard");

    const foundationShader = { vertexShader: "#include <common>\nvoid main() {\n#include <project_vertex>\n}", fragmentShader: "#include <common>\nvoid main() {\n#include <color_fragment>\n}" };
    mesh.material[6].onBeforeCompile(foundationShader);
    expect(foundationShader.fragmentShader).toContain("cubeSatin");
    expect(foundationShader.fragmentShader).not.toContain("cubeEdgeDistance");
  });
});
