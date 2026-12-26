type GeometryAttribute = {
  array: ArrayLike<number>;
  count: number;
  constructor: new (array: Float32Array, itemSize: number) => GeometryAttribute;
  needsUpdate?: boolean;
};

type CubeGeometry = {
  attributes: Record<string, GeometryAttribute>;
  groups: Array<{ start: number; count: number; materialIndex: number }>;
  computeVertexNormals?: () => void;
  setAttribute: (name: string, attribute: GeometryAttribute) => void;
};

type CubeMaterial = {
  clone: () => CubeMaterial;
  color?: { setHex: (color: number) => void };
  userData?: Record<string, unknown>;
  onBeforeCompile: (shader: { vertexShader: string; fragmentShader: string }) => void;
  customProgramCacheKey?: () => string;
  needsUpdate: boolean;
};

type CubeMesh = {
  geometry?: CubeGeometry;
  material?: CubeMaterial | CubeMaterial[];
};

type CubePuzzle = {
  traverse: (callback: (object: unknown) => void) => void;
};

const cubeGeometryStyled = new WeakSet<object>();
const MATERIAL_STYLE = "cubetimer-cube-satin-v1";

function tileUVs(geometry: CubeGeometry, position: GeometryAttribute): Float32Array {
  const uvs = new Float32Array(position.count * 2);
  const positions = position.array;
  for (const group of geometry.groups) {
    if (group.materialIndex < 0 || group.materialIndex > 3) continue;
    const end = Math.min(group.start + group.count, position.count);
    // PG3D stores each square sticker as two adjacent triangles with six vertices.
    for (let start = group.start; start + 6 <= end; start += 6) {
      const minimum = [Infinity, Infinity, Infinity];
      const maximum = [-Infinity, -Infinity, -Infinity];
      for (let vertex = start; vertex < start + 6; vertex++) {
        for (let axis = 0; axis < 3; axis++) {
          const value = positions[vertex * 3 + axis];
          minimum[axis] = Math.min(minimum[axis], value);
          maximum[axis] = Math.max(maximum[axis], value);
        }
      }
      const axes = [0, 1, 2]
        .filter(axis => maximum[axis] - minimum[axis] > 1e-5)
        .sort((a, b) => (maximum[b] - minimum[b]) - (maximum[a] - minimum[a]));
      if (axes.length < 2) continue;
      const [uAxis, vAxis] = axes;
      const uRange = maximum[uAxis] - minimum[uAxis];
      const vRange = maximum[vAxis] - minimum[vAxis];
      for (let vertex = start; vertex < start + 6; vertex++) {
        const offset = vertex * 2;
        uvs[offset] = (positions[vertex * 3 + uAxis] - minimum[uAxis]) / uRange;
        uvs[offset + 1] = (positions[vertex * 3 + vAxis] - minimum[vAxis]) / vRange;
      }
    }
  }
  return uvs;
}

function prepareGeometry(geometry: CubeGeometry): void {
  if (cubeGeometryStyled.has(geometry)) return;
  const position = geometry.attributes.position;
  if (!position || geometry.groups.length === 0) return;

  geometry.setAttribute("uv", new position.constructor(tileUVs(geometry, position), 2));
  geometry.computeVertexNormals?.();
  cubeGeometryStyled.add(geometry);
}

function styleMaterial(source: CubeMaterial, role: "sticker" | "hint" | "foundation"): CubeMaterial {
  if (source.userData?.cubePresentation === role) return source;
  const material = source.clone();
  material.userData ??= {};
  material.userData.cubePresentation = role;
  if (role === "foundation") material.color?.setHex(0x171c24);

  const originalCompile = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    originalCompile.call(material, shader);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec2 vCubeTileUv;
varying vec3 vCubeNormal;
varying vec3 vCubeViewPosition;`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
vCubeTileUv = uv;
vCubeNormal = normalize(normalMatrix * normal);
vCubeViewPosition = -mvPosition.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec2 vCubeTileUv;
varying vec3 vCubeNormal;
varying vec3 vCubeViewPosition;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
${role === "foundation" ? "" : `float cubeLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
diffuseColor.rgb = (mix(vec3(cubeLuma), diffuseColor.rgb, 0.84) - 0.5) * 0.92 + 0.52;
diffuseColor.rgb *= 1.04;`}
vec3 cubeNormal = normalize(vCubeNormal);
vec3 cubeLight = normalize(vec3(-0.45, 0.78, 0.62));
vec3 cubeView = normalize(vCubeViewPosition);
vec3 cubeHalfway = normalize(cubeLight + cubeView);
float cubeDiffuse = 0.68 + 0.32 * max(dot(cubeNormal, cubeLight), 0.0);
float cubeSatin = pow(max(dot(cubeNormal, cubeHalfway), 0.0), 22.0) * 0.16;
diffuseColor.rgb = diffuseColor.rgb * cubeDiffuse + vec3(cubeSatin);${role === "foundation" ? "" : `
vec2 cubeCorner = abs(vCubeTileUv - 0.5) - vec2(0.425);
float cubeEdgeDistance = length(max(cubeCorner, vec2(0.0))) + min(max(cubeCorner.x, cubeCorner.y), 0.0) - 0.075;
if (cubeEdgeDistance > 0.0) discard;
float cubeBevel = 1.0 - smoothstep(0.0, 0.075, -cubeEdgeDistance);
float cubeBevelLight = max(dot(cubeNormal, cubeLight), 0.0);
diffuseColor.rgb += vec3(cubeBevel * (0.035 + 0.07 * cubeBevelLight));`}`,
      );
  };
  material.customProgramCacheKey = () => MATERIAL_STYLE + `-${role}`;
  material.needsUpdate = true;
  return material;
}

/** Add per-player lighting and rounded sticker edges to the packed PG3D meshes. */
export function styleCubePuzzleObject(puzzle: CubePuzzle): void {
  const materialCache = new WeakMap<CubeMaterial, Partial<Record<"sticker" | "hint" | "foundation", CubeMaterial>>>();
  puzzle.traverse(value => {
    const mesh = value as CubeMesh;
    const geometry = mesh.geometry;
    if (!geometry || !Array.isArray(mesh.material) || mesh.material.length < 8) return;
    prepareGeometry(geometry);

    const source = mesh.material;
    const styleAt = (index: number, role: "sticker" | "hint" | "foundation") => {
      const current = source[index];
      let roleCache = materialCache.get(current);
      if (!roleCache) {
        roleCache = {};
        materialCache.set(current, roleCache);
      }
      let next = roleCache[role];
      if (!next) {
        next = styleMaterial(current, role);
        roleCache[role] = next;
      }
      source[index] = next;
    };
    styleAt(0, "sticker");
    styleAt(1, "sticker");
    styleAt(2, "hint");
    styleAt(3, "hint");
    styleAt(6, "foundation");
    styleAt(7, "foundation");
  });
}
