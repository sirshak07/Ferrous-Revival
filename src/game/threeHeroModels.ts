import * as THREE from 'three';
import {
  createCanvas,
  generateCorrosionLayersForSilhouette,
  mulberry32,
} from './objectTextures';
import {
  getRelicDifficultyConfig,
  isTriangleFrontHemisphere,
  type Vec3Like,
} from './restorationLogic';
import type { ObjectId } from './types';

export const ATLAS_SIZE = 1024;
export const ATLAS_GRID_W = 128;
export const ATLAS_GRID_H = 128;

const BRUSH_ROW_WAVES = new Float32Array(ATLAS_SIZE);
for (let y = 0; y < ATLAS_SIZE; y++) {
  BRUSH_ROW_WAVES[y] = Math.sin(y * 1.45) * 9 + Math.sin(y * 3.7) * 5;
}

export interface HeroModelPack {
  id: ObjectId;
  group: THREE.Group;
  raycastTargets: THREE.Mesh[];
  material: THREE.MeshPhysicalMaterial;
  albedoTexture: THREE.CanvasTexture;
  roughnessTexture: THREE.CanvasTexture;
  metalnessTexture: THREE.CanvasTexture;
  bumpTexture: THREE.CanvasTexture;
  silhouetteCanvas: HTMLCanvasElement;
  cleanMetalCanvas: HTMLCanvasElement;
  polishSheenCanvas: HTMLCanvasElement;
  blackDotsCanvas: HTMLCanvasElement;
  tarnishCanvas: HTMLCanvasElement;
  mediumRustCanvas: HTMLCanvasElement;
  heavyCrustCanvas: HTMLCanvasElement;
  softenedCrustCanvas: HTMLCanvasElement;
  softenMaskCanvas: HTMLCanvasElement;
  polishMaskCanvas: HTMLCanvasElement;
  wetGlowCanvas: HTMLCanvasElement;
  crustCompCanvas: HTMLCanvasElement;
  polishCompCanvas: HTMLCanvasElement;
  albedoCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  metalnessCanvas: HTMLCanvasElement;
  bumpCanvas: HTMLCanvasElement;
  silCtx: CanvasRenderingContext2D;
  dotsCtx: CanvasRenderingContext2D;
  tarnishCtx: CanvasRenderingContext2D;
  medCtx: CanvasRenderingContext2D;
  crustCtx: CanvasRenderingContext2D;
  softLayerCtx: CanvasRenderingContext2D;
  softenCtx: CanvasRenderingContext2D;
  polishCtx: CanvasRenderingContext2D;
  wetCtx: CanvasRenderingContext2D;
  silAlpha: Uint8Array;
  /** 1 = broad exterior surface (full heavy crust + black dots); 0 = edge, thickness width, or inner portion (easy clean) */
  heavySurfaceMask: Uint8Array;
  /** Per-pixel structural UV island ID (0 = empty space, >=1 = isolated part group) */
  partOwnerMask: Uint8Array;
  mask: Uint8Array;
  initialCrust: Float32Array;
  initialRust: Float32Array;
  initialTarnish: Float32Array;
  initialBlackDots: Float32Array;
  initialCrustAlpha: Uint8Array;
  initialRustAlpha: Uint8Array;
  initialTarnishAlpha: Uint8Array;
  initialBlackDotsAlpha: Uint8Array;
  gleamOverlayAlpha: number;
  baseCenterY: number;
  baseTiltX: number;
  colliderPoints: Vec3Like[];
  updateDirtyRect: (
    x0: number,
    y0: number,
    w: number,
    h: number,
    opts?: { skipPbr?: boolean; skipBump?: boolean; skipPolish?: boolean },
  ) => void;
  updateWetGlowRect: (x0: number, y0: number, w: number, h: number) => void;
  composeAll: () => void;
  dispose: () => void;
}

interface PreparedGeometryPart {
  geom: THREE.BufferGeometry;
  /** Per-triangle flag: 1 = primary broad exterior surface, 0 = edge/width/inner portion */
  heavyTriMask: Uint8Array;
  /** Per-triangle structural island ID (>= 1) so cleaning never bleeds across parts */
  groupTriIds: Uint8Array;
}

/**
 * Unwraps a BufferGeometry part into dual-hemisphere UVs (front -> top half, back -> bottom half),
 * unfolds thin side-wall width triangles so they never collapse to zero UV area,
 * and classifies each triangle into primary heavy surface vs easy-clean edge/width/inner zone.
 */
function prepareHeroPartGeometry(
  sourceGeom: THREE.BufferGeometry,
  options: {
    boundsX: [number, number];
    boundsY: [number, number];
    boundsZ?: [number, number];
    project?: 'xy' | 'xz';
    frontSideByNormalY?: boolean;
    uRange: [number, number];
    vRange?: [number, number];
    easyURange?: [number, number];
    easyVRange?: [number, number];
    easyBoundsX?: [number, number];
    easyBoundsY?: [number, number];
    groupId: number;
    easyGroupId?: number;
    classify: (
      cx: number,
      cy: number,
      cz: number,
      fnx: number,
      fny: number,
      fnz: number,
    ) => 'surface' | 'width-unfold' | 'easy-column';
  },
): PreparedGeometryPart {
  const geom = sourceGeom.index ? sourceGeom.toNonIndexed() : sourceGeom.clone();
  sourceGeom.dispose();
  geom.computeVertexNormals();

  const pos = geom.attributes.position;
  const triCount = Math.floor(pos.count / 3);
  const uvs = new Float32Array(pos.count * 2);
  const heavyTriMask = new Uint8Array(triCount);
  const groupTriIds = new Uint8Array(triCount);

  const projectMode = options.project ?? 'xy';
  const minX = options.boundsX[0];
  const spanX = Math.max(0.001, options.boundsX[1] - options.boundsX[0]);
  const baseSecondBounds =
    projectMode === 'xz' ? (options.boundsZ ?? options.boundsY) : options.boundsY;
  const minY = baseSecondBounds[0];
  const spanY = Math.max(0.001, baseSecondBounds[1] - baseSecondBounds[0]);

  const easyBX = options.easyBoundsX ?? options.boundsX;
  const easyBY = options.easyBoundsY ?? baseSecondBounds;
  const eMinX = easyBX[0];
  const eSpanX = Math.max(0.001, easyBX[1] - easyBX[0]);
  const eMinY = easyBY[0];
  const eSpanY = Math.max(0.001, easyBY[1] - easyBY[0]);

  const [uMin, uMax] = options.uRange;
  const [vMin, vMax] = options.vRange ?? [0.04, 0.45];
  const [euMin, euMax] = options.easyURange ?? [uMin, uMax];
  const [evMin, evMax] = options.easyVRange ?? [vMin, vMax];
  const easyGrpId = options.easyGroupId ?? options.groupId;

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fNorm = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i = t * 3;
    v0.fromBufferAttribute(pos, i);
    v1.fromBufferAttribute(pos, i + 1);
    v2.fromBufferAttribute(pos, i + 2);

    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    fNorm.crossVectors(e1, e2);
    const len = fNorm.length();
    const fnx = len > 1e-6 ? fNorm.x / len : 0;
    const fny = len > 1e-6 ? fNorm.y / len : 0;
    const fnz = len > 1e-6 ? fNorm.z / len : 0;

    const cx = (v0.x + v1.x + v2.x) / 3;
    const cy = (v0.y + v1.y + v2.y) / 3;
    const cz = (v0.z + v1.z + v2.z) / 3;

    const zone = options.classify(cx, cy, cz, fnx, fny, fnz);
    heavyTriMask[t] = zone === 'surface' ? 1 : 0;
    groupTriIds[t] = zone === 'easy-column' ? easyGrpId : options.groupId;

    // Width/side walls stay unified on front half so sawtooth thickness triangles never split across atlas halves
    const isFront =
      zone === 'width-unfold'
        ? true
        : options.frontSideByNormalY
          ? fny >= -0.05
          : isTriangleFrontHemisphere(cz, fnz);

    const planeLen =
      projectMode === 'xz' ? Math.hypot(fnx, fnz) : Math.hypot(fnx, fny);
    const unX = planeLen > 1e-4 ? fnx / planeLen : 0;
    const unSecond =
      planeLen > 1e-4 ? (projectMode === 'xz' ? fnz : fny) / planeLen : 0;

    const isEasyCol = zone === 'easy-column';
    const activeUMin = isEasyCol ? euMin : uMin;
    const activeUMax = isEasyCol ? euMax : uMax;
    const activeUSpan = activeUMax - activeUMin;
    const activeVMin = isEasyCol ? evMin : vMin;
    const activeVMax = isEasyCol ? evMax : vMax;
    const activeVSpan = activeVMax - activeVMin;
    const activeMinX = isEasyCol ? eMinX : minX;
    const activeSpanX = isEasyCol ? eSpanX : spanX;
    const activeMinY = isEasyCol ? eMinY : minY;
    const activeSpanY = isEasyCol ? eSpanY : spanY;

    const uClampMin = Math.max(0.015, activeUMin - 0.005);
    const uClampMax = Math.min(0.985, activeUMax + 0.005);
    const vClampMin = Math.max(0.018, activeVMin - 0.005);
    const vClampMax = Math.min(0.478, activeVMax + 0.005);

    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      const rawX = pos.getX(idx);
      const rawY = pos.getY(idx);
      const rawZ = pos.getZ(idx);

      let vx = rawX;
      let vSecond = projectMode === 'xz' ? rawZ : rawY;
      if (zone === 'width-unfold') {
        const depthRef = projectMode === 'xz' ? rawY + 0.8 : rawZ;
        const push = 0.012 + Math.max(0, Math.min(0.24, 0.12 - depthRef)) * 0.07;
        vx = rawX + unX * push;
        vSecond = vSecond + unSecond * push;
      }

      const normX = Math.max(0, Math.min(1, (vx - activeMinX) / activeSpanX));
      const normY = Math.max(0, Math.min(1, (vSecond - activeMinY) / activeSpanY));
      const u = Math.max(
        uClampMin,
        Math.min(uClampMax, activeUMin + normX * activeUSpan),
      );
      const localV = Math.max(
        vClampMin,
        Math.min(vClampMax, activeVMin + normY * activeVSpan),
      );
      const v = isFront ? 0.5 + localV : localV;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return { geom, heavyTriMask, groupTriIds };
}

function buildWrenchGeometries(): PreparedGeometryPart[] {
  const prepared: PreparedGeometryPart[] = [];

  // 1. Main forged I-beam wrench body with open jaws + tail eyelet + worm-gear cutout
  const shape = new THREE.Shape();
  shape.moveTo(-1.54, 0.34);
  shape.quadraticCurveTo(-1.32, 0.54, -0.84, 0.50);
  shape.quadraticCurveTo(-0.56, 0.47, -0.40, 0.25);
  shape.quadraticCurveTo(-0.24, 0.14, -0.04, 0.13);
  shape.lineTo(1.16, 0.15);
  shape.quadraticCurveTo(1.48, 0.21, 1.60, 0.06);
  shape.quadraticCurveTo(1.65, 0.0, 1.60, -0.06);
  shape.quadraticCurveTo(1.48, -0.21, 1.16, -0.15);
  shape.lineTo(-0.04, -0.13);
  shape.quadraticCurveTo(-0.25, -0.16, -0.40, -0.32);
  shape.quadraticCurveTo(-0.56, -0.52, -0.90, -0.52);
  shape.quadraticCurveTo(-1.30, -0.50, -1.52, -0.28);
  shape.lineTo(-1.52, -0.11);
  shape.lineTo(-1.08, -0.11);
  shape.quadraticCurveTo(-0.98, -0.11, -0.98, 0.0);
  shape.quadraticCurveTo(-0.98, 0.12, -1.09, 0.12);
  shape.lineTo(-1.54, 0.12);
  shape.closePath();

  // Tail eyelet hole
  const eyeHole = new THREE.Path();
  eyeHole.absarc(1.38, 0, 0.095, 0, Math.PI * 2, true);
  shape.holes.push(eyeHole);

  // Worm-gear window slot hole
  const gx0 = -1.01;
  const gx1 = -0.66;
  const gy0 = -0.31;
  const gy1 = -0.13;
  const rSlot = 0.03;
  const slotHole = new THREE.Path();
  slotHole.moveTo(gx0 + rSlot, gy0);
  slotHole.lineTo(gx1 - rSlot, gy0);
  slotHole.quadraticCurveTo(gx1, gy0, gx1, gy0 + rSlot);
  slotHole.lineTo(gx1, gy1 - rSlot);
  slotHole.quadraticCurveTo(gx1, gy1, gx1 - rSlot, gy1);
  slotHole.lineTo(gx0 + rSlot, gy1);
  slotHole.quadraticCurveTo(gx0, gy1, gx0, gy1 - rSlot);
  slotHole.lineTo(gx0, gy0 + rSlot);
  slotHole.quadraticCurveTo(gx0, gy0, gx0 + rSlot, gy0);
  shape.holes.push(slotHole);

  const mainBody = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.025,
    bevelSegments: 3,
    curveSegments: 18,
  });
  mainBody.translate(0, 0, -0.07);
  prepared.push(
    prepareHeroPartGeometry(mainBody, {
      boundsX: [-1.74, 1.76],
      boundsY: [-0.66, 0.66],
      uRange: [0.03, 0.78],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.55 ? 'surface' : 'width-unfold',
    }),
  );

  // 2. Raised forged beam handle frame rails on front & back for tactile 3D pocket relief
  const railShape = new THREE.Shape();
  railShape.moveTo(-0.02, 0.11);
  railShape.lineTo(1.12, 0.12);
  railShape.lineTo(1.12, -0.12);
  railShape.lineTo(-0.02, -0.11);
  railShape.closePath();

  const innerRecess = new THREE.Path();
  innerRecess.moveTo(0.06, 0.065);
  innerRecess.lineTo(1.04, 0.075);
  innerRecess.lineTo(1.04, -0.075);
  innerRecess.lineTo(0.06, -0.065);
  innerRecess.closePath();
  railShape.holes.push(innerRecess);

  const beamRim = new THREE.ExtrudeGeometry(railShape, {
    depth: 0.195,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.014,
    bevelSegments: 2,
  });
  beamRim.translate(0, 0, -0.0975);
  prepared.push(
    prepareHeroPartGeometry(beamRim, {
      boundsX: [-1.74, 1.76],
      boundsY: [-0.66, 0.66],
      uRange: [0.03, 0.78],
      vRange: [0.04, 0.45],
      easyURange: [0.805, 0.975],
      easyVRange: [0.26, 0.46],
      easyBoundsX: [-0.08, 1.18],
      easyBoundsY: [-0.18, 0.18],
      groupId: 1,
      easyGroupId: 2,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.62 ? 'surface' : 'easy-column',
    }),
  );

  // 3. Machined adjustable jaw cheek plates (unfold with jaw edges so they never collide with worm gear UV slot)
  const jawPlate = new THREE.BoxGeometry(0.46, 0.21, 0.19);
  jawPlate.translate(-1.26, 0.24, 0);
  prepared.push(
    prepareHeroPartGeometry(jawPlate, {
      boundsX: [-1.74, 1.76],
      boundsY: [-0.66, 0.66],
      uRange: [0.03, 0.78],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.65 ? 'surface' : 'width-unfold',
    }),
  );

  const lowerJawPlate = new THREE.BoxGeometry(0.44, 0.17, 0.19);
  lowerJawPlate.translate(-1.25, -0.22, 0);
  prepared.push(
    prepareHeroPartGeometry(lowerJawPlate, {
      boundsX: [-1.74, 1.76],
      boundsY: [-0.66, 0.66],
      uRange: [0.03, 0.78],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.65 ? 'surface' : 'width-unfold',
    }),
  );

  // 4. Inner knurled worm gear (group 3) & hanging eyelet bore collar (group 4) in separate non-overlapping UV islands
  const wormGearParts: THREE.BufferGeometry[] = [];
  const screwAxis = new THREE.CylinderGeometry(0.075, 0.075, 0.30, 18);
  screwAxis.rotateZ(Math.PI / 2);
  screwAxis.translate(-0.835, -0.22, 0);
  wormGearParts.push(screwAxis);

  for (let k = 0; k < 5; k++) {
    const knurlRing = new THREE.CylinderGeometry(0.098, 0.098, 0.026, 18);
    knurlRing.rotateZ(Math.PI / 2);
    knurlRing.translate(-0.94 + k * 0.052, -0.22, 0);
    wormGearParts.push(knurlRing);
  }

  for (const gearGeom of wormGearParts) {
    prepared.push(
      prepareHeroPartGeometry(gearGeom, {
        boundsX: [-1.02, -0.65],
        boundsY: [-0.35, -0.09],
        uRange: [0.805, 0.895],
        vRange: [0.035, 0.22],
        groupId: 3,
        classify: () => 'easy-column',
      }),
    );
  }

  const eyeCollar = new THREE.TorusGeometry(0.115, 0.026, 12, 24);
  eyeCollar.scale(1, 1, 2.2);
  eyeCollar.translate(1.38, 0, 0);
  prepared.push(
    prepareHeroPartGeometry(eyeCollar, {
      boundsX: [1.22, 1.54],
      boundsY: [-0.16, 0.16],
      uRange: [0.915, 0.975],
      vRange: [0.035, 0.22],
      groupId: 4,
      classify: () => 'easy-column',
    }),
  );

  return prepared;
}

function buildBellGeometries(): PreparedGeometryPart[] {
  const prepared: PreparedGeometryPart[] = [];

  // 1. Cast bronze foundry bell body (outer skirt -> group 1, inner concave cavity -> group 2)
  const lathePts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.60),
    new THREE.Vector2(0.20, 0.58),
    new THREE.Vector2(0.39, 0.42),
    new THREE.Vector2(0.45, 0.04),
    new THREE.Vector2(0.55, -0.38),
    new THREE.Vector2(0.75, -0.82),
    new THREE.Vector2(0.81, -0.96),
    new THREE.Vector2(0.92, -0.96),
    new THREE.Vector2(0.95, -0.88),
    new THREE.Vector2(0.84, -0.74),
    new THREE.Vector2(0.64, -0.34),
    new THREE.Vector2(0.55, 0.04),
    new THREE.Vector2(0.51, 0.34),
    new THREE.Vector2(0.46, 0.54),
    new THREE.Vector2(0.28, 0.65),
    new THREE.Vector2(0.22, 0.76),
    new THREE.Vector2(0.0, 0.78),
  ];
  const bellSkirt = new THREE.LatheGeometry(lathePts, 40);
  prepared.push(
    prepareHeroPartGeometry(bellSkirt, {
      boundsX: [-1.02, 1.02],
      boundsY: [-1.02, 0.84],
      uRange: [0.03, 0.59],
      vRange: [0.04, 0.45],
      easyURange: [0.62, 0.80],
      easyVRange: [0.25, 0.465],
      easyBoundsX: [-0.90, 0.90],
      easyBoundsY: [-0.98, 0.64],
      groupId: 1,
      easyGroupId: 2,
      classify: (cx, cy, cz, fnx, fny, fnz) => {
        const rHoriz = Math.hypot(cx, cz);
        const radialDot =
          rHoriz > 1e-4 ? (cx * fnx + cz * fnz) / rHoriz : fny;
        // Inner concave cavity gets its own dedicated island (group 2)
        if (radialDot < -0.15) return 'easy-column';
        // Bottom lip rim stays easy-clean with outer rim without overlapping inner cavity
        if (cy < -0.78 && fny < -0.18) return 'width-unfold';
        return 'surface';
      },
    }),
  );

  // 2. Turned decorative exterior ribs (group 3)
  const ribSpecs: [number, number, number][] = [
    [0.505, 0.34, 0.026],
    [0.562, -0.05, 0.025],
    [0.822, -0.72, 0.030],
  ];
  for (const [radius, yPos, tube] of ribSpecs) {
    const rib = new THREE.TorusGeometry(radius, tube, 12, 36);
    rib.rotateX(Math.PI / 2);
    rib.translate(0, yPos, 0);
    prepared.push(
      prepareHeroPartGeometry(rib, {
        boundsX: [-0.90, 0.90],
        boundsY: [-0.78, 0.40],
        uRange: [0.825, 0.975],
        vRange: [0.25, 0.465],
        groupId: 3,
        classify: () => 'easy-column',
      }),
    );
  }

  // 3. Top hex nut & crown yoke (group 4)
  const hexNut = new THREE.CylinderGeometry(0.18, 0.21, 0.14, 6);
  hexNut.translate(0, 0.83, 0);
  const crownLoop = new THREE.TorusGeometry(0.18, 0.055, 14, 28);
  crownLoop.translate(0, 1.03, 0);
  for (const g of [hexNut, crownLoop]) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-0.26, 0.26],
        boundsY: [0.72, 1.26],
        uRange: [0.62, 0.80],
        vRange: [0.035, 0.215],
        groupId: 4,
        classify: () => 'easy-column',
      }),
    );
  }

  // 4. Interior hanging clapper rod & strike ball (group 5)
  const clapperRod = new THREE.CylinderGeometry(0.032, 0.04, 1.18, 12);
  clapperRod.translate(0, -0.08, 0);
  const clapperBall = new THREE.SphereGeometry(0.155, 20, 16);
  clapperBall.translate(0, -0.72, 0);
  for (const g of [clapperRod, clapperBall]) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-0.20, 0.20],
        boundsY: [-0.92, 0.56],
        uRange: [0.825, 0.975],
        vRange: [0.035, 0.215],
        groupId: 5,
        classify: () => 'easy-column',
      }),
    );
  }

  return prepared;
}

function createStrutGeometry(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radius: number,
  radialSegments = 12,
): THREE.BufferGeometry {
  const start = new THREE.Vector3(ax, ay, az);
  const end = new THREE.Vector3(bx, by, bz);
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = Math.max(0.001, dir.length());
  const geom = new THREE.CylinderGeometry(radius, radius, len, radialSegments);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize(),
  );
  geom.applyQuaternion(quat);
  geom.translate(
    (ax + bx) * 0.5,
    (ay + by) * 0.5,
    (az + bz) * 0.5,
  );
  return geom;
}

function buildBoltGeometries(): PreparedGeometryPart[] {
  const prepared: PreparedGeometryPart[] = [];
  const boundsX: [number, number] = [-1.62, 1.62];
  const boundsY: [number, number] = [-0.68, 0.68];

  // 1. Heavy chamfered 6-sided hex head on the left (group 1)
  const hexShape = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + Math.PI / 6;
    const x = Math.cos(a) * 0.52;
    const y = Math.sin(a) * 0.52;
    if (i === 0) hexShape.moveTo(x, y);
    else hexShape.lineTo(x, y);
  }
  hexShape.closePath();

  const hexHead = new THREE.ExtrudeGeometry(hexShape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  hexHead.translate(0, 0, -0.21);
  hexHead.rotateY(Math.PI / 2);
  hexHead.translate(-1.24, 0, 0);
  prepared.push(
    prepareHeroPartGeometry(hexHead, {
      boundsX,
      boundsY,
      uRange: [0.03, 0.72],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.42 ? 'surface' : 'width-unfold',
    }),
  );

  // 2. Machined bearing washer collar + smooth forged shank (group 1) + 13 V-threads (group 2)
  const lathePts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.99),
    new THREE.Vector2(0.58, -0.99),
    new THREE.Vector2(0.60, -0.93),
    new THREE.Vector2(0.58, -0.87),
    new THREE.Vector2(0.30, -0.87),
    new THREE.Vector2(0.275, -0.84),
    new THREE.Vector2(0.275, -0.14),
  ];
  const threadCount = 13;
  const threadStart = -0.12;
  const pitch = 0.115;
  for (let t = 0; t < threadCount; t++) {
    const x0 = threadStart + t * pitch;
    lathePts.push(new THREE.Vector2(0.225, x0));
    lathePts.push(new THREE.Vector2(0.298, x0 + pitch * 0.48));
    lathePts.push(new THREE.Vector2(0.225, x0 + pitch * 0.96));
  }
  const threadEnd = threadStart + threadCount * pitch;
  lathePts.push(new THREE.Vector2(0.255, threadEnd + 0.03));
  lathePts.push(new THREE.Vector2(0.165, threadEnd + 0.13));
  lathePts.push(new THREE.Vector2(0.0, threadEnd + 0.13));

  const boltShaft = new THREE.LatheGeometry(lathePts, 34);
  boltShaft.rotateZ(-Math.PI / 2);
  prepared.push(
    prepareHeroPartGeometry(boltShaft, {
      boundsX,
      boundsY,
      uRange: [0.03, 0.72],
      vRange: [0.04, 0.45],
      easyURange: [0.745, 0.975],
      easyVRange: [0.25, 0.465],
      easyBoundsX: [-0.20, 1.60],
      easyBoundsY: [-0.36, 0.36],
      groupId: 1,
      easyGroupId: 2,
      classify: (cx, _cy, _cz, _fnx, _fny, fnz) => {
        if (cx >= -0.15) return 'easy-column';
        return Math.abs(fnz) >= 0.45 ? 'surface' : 'width-unfold';
      },
    }),
  );

  // 3. Spun-on chamfered hex lock nut in its own isolated UV island (group 3)
  const nutShape = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + Math.PI / 6;
    const x = Math.cos(a) * 0.45;
    const y = Math.sin(a) * 0.45;
    if (i === 0) nutShape.moveTo(x, y);
    else nutShape.lineTo(x, y);
  }
  nutShape.closePath();
  const nutBore = new THREE.Path();
  nutBore.absarc(0, 0, 0.255, 0, Math.PI * 2, true);
  nutShape.holes.push(nutBore);

  const hexNut = new THREE.ExtrudeGeometry(nutShape, {
    depth: 0.23,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.028,
    bevelSegments: 2,
  });
  hexNut.translate(0, 0, -0.115);
  hexNut.rotateY(Math.PI / 2);
  hexNut.translate(0.68, 0, 0);
  prepared.push(
    prepareHeroPartGeometry(hexNut, {
      boundsX: [0.50, 0.86],
      boundsY: [-0.52, 0.52],
      uRange: [0.745, 0.86],
      vRange: [0.035, 0.215],
      groupId: 3,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.45 ? 'surface' : 'width-unfold',
    }),
  );

  // 4. Forged head grade-8 boss cap (group 4)
  const headBoss = new THREE.CylinderGeometry(0.35, 0.39, 0.045, 24);
  headBoss.rotateZ(Math.PI / 2);
  headBoss.translate(-1.50, 0, 0);
  prepared.push(
    prepareHeroPartGeometry(headBoss, {
      boundsX: [-1.56, -1.44],
      boundsY: [-0.44, 0.44],
      uRange: [0.885, 0.975],
      vRange: [0.035, 0.215],
      groupId: 4,
      classify: () => 'easy-column',
    }),
  );

  return prepared;
}

function buildHandpumpGeometries(): PreparedGeometryPart[] {
  const prepared: PreparedGeometryPart[] = [];

  // 1. Heavy cast-iron foot stirrup baseplate (horizontal XZ -> project XZ so top & underside never collapse)
  const baseShape = new THREE.Shape();
  const bw = 0.66;
  const bd = 0.27;
  const br = 0.16;
  baseShape.moveTo(-bw + br, -bd);
  baseShape.lineTo(bw - br, -bd);
  baseShape.quadraticCurveTo(bw, -bd, bw, 0);
  baseShape.quadraticCurveTo(bw, bd, bw - br, bd);
  baseShape.lineTo(-bw + br, bd);
  baseShape.quadraticCurveTo(-bw, bd, -bw, 0);
  baseShape.quadraticCurveTo(-bw, -bd, -bw + br, -bd);
  baseShape.closePath();

  const footBase = new THREE.ExtrudeGeometry(baseShape, {
    depth: 0.075,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
    curveSegments: 14,
  });
  footBase.rotateX(Math.PI / 2);
  footBase.translate(0, -0.78, 0);
  prepared.push(
    prepareHeroPartGeometry(footBase, {
      boundsX: [-0.72, 0.72],
      boundsY: [-0.34, 0.34],
      boundsZ: [-0.34, 0.34],
      project: 'xz',
      frontSideByNormalY: true,
      uRange: [0.635, 0.80],
      vRange: [0.035, 0.215],
      groupId: 3,
      classify: (_cx, _cy, _cz, _fnx, fny) =>
        Math.abs(fny) >= 0.4 ? 'surface' : 'width-unfold',
    }),
  );

  // 2. Main turned brass pump cylinder barrel (group 1) + manifold/gland flanges (group 2)
  const barrelPts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.79),
    new THREE.Vector2(0.28, -0.79),
    new THREE.Vector2(0.28, -0.68),
    new THREE.Vector2(0.21, -0.62),
    new THREE.Vector2(0.195, -0.35),
    new THREE.Vector2(0.212, -0.33),
    new THREE.Vector2(0.195, -0.31),
    new THREE.Vector2(0.195, 0.04),
    new THREE.Vector2(0.212, 0.06),
    new THREE.Vector2(0.195, 0.08),
    new THREE.Vector2(0.195, 0.34),
    new THREE.Vector2(0.245, 0.36),
    new THREE.Vector2(0.245, 0.44),
    new THREE.Vector2(0.14, 0.46),
    new THREE.Vector2(0.0, 0.46),
  ];
  const barrel = new THREE.LatheGeometry(barrelPts, 32);
  prepared.push(
    prepareHeroPartGeometry(barrel, {
      boundsX: [-0.32, 0.32],
      boundsY: [-0.72, 0.38],
      uRange: [0.03, 0.42],
      vRange: [0.04, 0.45],
      easyURange: [0.445, 0.61],
      easyVRange: [0.04, 0.45],
      easyBoundsX: [-0.32, 0.32],
      easyBoundsY: [-0.82, 0.50],
      groupId: 1,
      easyGroupId: 2,
      classify: (_cx, cy) => (cy > 0.33 || cy < -0.67 ? 'easy-column' : 'surface'),
    }),
  );

  // 3. Ergonomic turned T-handle grips (group 4)
  const handlePts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.66),
    new THREE.Vector2(0.075, -0.64),
    new THREE.Vector2(0.105, -0.48),
    new THREE.Vector2(0.102, -0.22),
    new THREE.Vector2(0.082, -0.10),
    new THREE.Vector2(0.115, -0.06),
    new THREE.Vector2(0.115, 0.06),
    new THREE.Vector2(0.082, 0.10),
    new THREE.Vector2(0.102, 0.22),
    new THREE.Vector2(0.105, 0.48),
    new THREE.Vector2(0.075, 0.64),
    new THREE.Vector2(0.0, 0.66),
  ];
  const tHandle = new THREE.LatheGeometry(handlePts, 24);
  tHandle.rotateZ(-Math.PI / 2);
  tHandle.translate(0, 0.92, 0);
  prepared.push(
    prepareHeroPartGeometry(tHandle, {
      boundsX: [-0.70, 0.70],
      boundsY: [0.77, 1.07],
      uRange: [0.635, 0.975],
      vRange: [0.24, 0.33],
      groupId: 4,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.42 ? 'surface' : 'width-unfold',
    }),
  );

  // 4. Steel plunger rod (group 5)
  const rod = new THREE.CylinderGeometry(0.056, 0.056, 0.50, 18);
  rod.translate(0, 0.67, 0);
  prepared.push(
    prepareHeroPartGeometry(rod, {
      boundsX: [-0.10, 0.10],
      boundsY: [0.40, 0.95],
      uRange: [0.825, 0.89],
      vRange: [0.035, 0.215],
      groupId: 5,
      classify: () => 'easy-column',
    }),
  );

  // 5. Pressure gauge body, bezel & connecting strut (group 6)
  const gaugeParts: THREE.BufferGeometry[] = [];
  gaugeParts.push(createStrutGeometry(-0.18, -0.64, 0.02, -0.37, -0.45, 0.09, 0.042, 12));

  const gaugeBody = new THREE.CylinderGeometry(0.185, 0.185, 0.09, 26);
  gaugeBody.rotateX(Math.PI / 2);
  gaugeBody.translate(-0.38, -0.43, 0.10);
  gaugeParts.push(gaugeBody);

  const gaugeBezel = new THREE.TorusGeometry(0.175, 0.024, 10, 26);
  gaugeBezel.translate(-0.38, -0.43, 0.145);
  gaugeParts.push(gaugeBezel);

  for (const g of gaugeParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-0.60, -0.14],
        boundsY: [-0.68, -0.22],
        uRange: [0.91, 0.975],
        vRange: [0.035, 0.215],
        groupId: 6,
        classify: () => 'easy-column',
      }),
    );
  }

  // 6. Check-valve elbow, air hose, brass chuck nozzle & clip (group 7)
  const hoseParts: THREE.BufferGeometry[] = [];
  const outletElbow = new THREE.CylinderGeometry(0.058, 0.058, 0.18, 14);
  outletElbow.rotateZ(Math.PI / 2);
  outletElbow.translate(0.24, -0.69, 0);
  hoseParts.push(outletElbow);

  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.31, -0.69, 0.0),
    new THREE.Vector3(0.60, -0.62, 0.04),
    new THREE.Vector3(0.69, -0.18, 0.05),
    new THREE.Vector3(0.58, 0.22, 0.04),
    new THREE.Vector3(0.45, 0.09, 0.02),
  ]);
  hoseParts.push(new THREE.TubeGeometry(hoseCurve, 28, 0.040, 12, false));

  const chuckNozzle = new THREE.CylinderGeometry(0.058, 0.048, 0.19, 16);
  chuckNozzle.rotateZ(0.32);
  chuckNozzle.translate(0.42, -0.02, 0.02);
  hoseParts.push(chuckNozzle);

  hoseParts.push(createStrutGeometry(0.19, 0.07, 0.02, 0.43, 0.07, 0.02, 0.032, 10));

  for (const g of hoseParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [0.15, 0.76],
        boundsY: [-0.76, 0.28],
        uRange: [0.635, 0.975],
        vRange: [0.355, 0.465],
        groupId: 7,
        classify: () => 'easy-column',
      }),
    );
  }

  return prepared;
}

function buildBicycleGeometries(): PreparedGeometryPart[] {
  const prepared: PreparedGeometryPart[] = [];

  const rearX = -0.96;
  const frontX = 0.96;
  const wheelY = -0.34;

  // 1. Classic diamond frame main tubes, seatpost & contoured saddle (group 1)
  const frameSurfaceParts: THREE.BufferGeometry[] = [];
  frameSurfaceParts.push(createStrutGeometry(-0.14, -0.34, 0, -0.34, 0.30, 0, 0.042, 14)); // Seat tube
  frameSurfaceParts.push(createStrutGeometry(-0.33, 0.28, 0, 0.54, 0.30, 0, 0.038, 14)); // Top tube
  frameSurfaceParts.push(createStrutGeometry(-0.14, -0.34, 0, 0.60, 0.12, 0, 0.044, 14)); // Down tube
  frameSurfaceParts.push(createStrutGeometry(0.51, 0.36, 0, 0.62, 0.06, 0, 0.048, 14)); // Head tube

  const saddleShape = new THREE.Shape();
  saddleShape.moveTo(-0.20, 0.02);
  saddleShape.quadraticCurveTo(-0.18, 0.08, -0.05, 0.06);
  saddleShape.quadraticCurveTo(0.10, 0.04, 0.19, 0.025);
  saddleShape.quadraticCurveTo(0.21, -0.015, 0.15, -0.025);
  saddleShape.lineTo(-0.16, -0.03);
  saddleShape.quadraticCurveTo(-0.21, -0.02, -0.20, 0.02);
  saddleShape.closePath();

  const saddle = new THREE.ExtrudeGeometry(saddleShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.018,
    bevelSegments: 2,
  });
  saddle.translate(-0.40, 0.52, -0.07);
  frameSurfaceParts.push(saddle);

  for (const g of frameSurfaceParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-0.65, 0.68],
        boundsY: [-0.42, 0.66],
        uRange: [0.03, 0.36],
        vRange: [0.035, 0.465],
        groupId: 1,
        classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
          Math.abs(fnz) >= 0.42 ? 'surface' : 'width-unfold',
      }),
    );
  }

  // Seatpost shares group 1 easy-clean within the same frame UV box above seat tube
  prepared.push(
    prepareHeroPartGeometry(
      createStrutGeometry(-0.34, 0.29, 0, -0.39, 0.49, 0, 0.026, 12),
      {
        boundsX: [-0.65, 0.68],
        boundsY: [-0.42, 0.66],
        uRange: [0.03, 0.36],
        vRange: [0.035, 0.465],
        groupId: 1,
        classify: () => 'easy-column',
      },
    ),
  );

  // 2. Rear tire (group 2) & rear fender (group 3)
  const rearTire = new THREE.TorusGeometry(0.50, 0.056, 14, 38);
  rearTire.translate(rearX, wheelY, 0);
  prepared.push(
    prepareHeroPartGeometry(rearTire, {
      boundsX: [-1.56, -0.36],
      boundsY: [-0.92, 0.26],
      uRange: [0.385, 0.56],
      vRange: [0.25, 0.465],
      groupId: 2,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.42 ? 'surface' : 'width-unfold',
    }),
  );

  const rearFender = new THREE.TorusGeometry(0.575, 0.042, 10, 26, Math.PI * 0.78);
  rearFender.rotateZ(Math.PI * 0.18);
  rearFender.translate(rearX, wheelY, 0);
  prepared.push(
    prepareHeroPartGeometry(rearFender, {
      boundsX: [-1.62, -0.30],
      boundsY: [-0.96, 0.32],
      uRange: [0.385, 0.56],
      vRange: [0.035, 0.22],
      groupId: 3,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.42 ? 'surface' : 'width-unfold',
    }),
  );

  // 3. Front tire (group 4) & front fender (group 5)
  const frontTire = new THREE.TorusGeometry(0.50, 0.056, 14, 38);
  frontTire.translate(frontX, wheelY, 0);
  prepared.push(
    prepareHeroPartGeometry(frontTire, {
      boundsX: [0.36, 1.56],
      boundsY: [-0.92, 0.26],
      uRange: [0.585, 0.76],
      vRange: [0.25, 0.465],
      groupId: 4,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.42 ? 'surface' : 'width-unfold',
    }),
  );

  const frontFender = new THREE.TorusGeometry(0.575, 0.042, 10, 26, Math.PI * 0.78);
  frontFender.rotateZ(Math.PI * 0.06);
  frontFender.translate(frontX, wheelY, 0);
  prepared.push(
    prepareHeroPartGeometry(frontFender, {
      boundsX: [0.30, 1.62],
      boundsY: [-0.96, 0.32],
      uRange: [0.585, 0.76],
      vRange: [0.035, 0.22],
      groupId: 5,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.42 ? 'surface' : 'width-unfold',
    }),
  );

  // 4. Chainring, bottom bracket, cranks, chain, rear sprocket & pedals (group 6 — isolated from frame tubes!)
  const chainring = new THREE.CylinderGeometry(0.175, 0.175, 0.024, 24);
  chainring.rotateX(Math.PI / 2);
  chainring.translate(-0.14, -0.34, 0.062);
  prepared.push(
    prepareHeroPartGeometry(chainring, {
      boundsX: [-1.10, 0.12],
      boundsY: [-0.66, -0.04],
      uRange: [0.785, 0.975],
      vRange: [0.33, 0.465],
      groupId: 6,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.42 ? 'surface' : 'width-unfold',
    }),
  );

  const drivetrainEasy: THREE.BufferGeometry[] = [];
  const bbShell = new THREE.CylinderGeometry(0.066, 0.066, 0.14, 16);
  bbShell.rotateX(Math.PI / 2);
  bbShell.translate(-0.14, -0.34, 0);
  drivetrainEasy.push(bbShell);

  const rearSprocket = new THREE.CylinderGeometry(0.08, 0.08, 0.022, 16);
  rearSprocket.rotateX(Math.PI / 2);
  rearSprocket.translate(rearX, wheelY, 0.062);
  drivetrainEasy.push(rearSprocket);

  drivetrainEasy.push(createStrutGeometry(rearX, wheelY + 0.075, 0.062, -0.14, -0.175, 0.062, 0.014, 6));
  drivetrainEasy.push(createStrutGeometry(rearX, wheelY - 0.075, 0.062, -0.14, -0.505, 0.062, 0.014, 6));
  drivetrainEasy.push(createStrutGeometry(-0.14, -0.34, 0.08, -0.02, -0.56, 0.08, 0.020, 8));
  drivetrainEasy.push(createStrutGeometry(-0.14, -0.34, -0.08, -0.26, -0.12, -0.08, 0.020, 8));

  const pedalFront = new THREE.BoxGeometry(0.13, 0.04, 0.08);
  pedalFront.translate(-0.02, -0.56, 0.12);
  drivetrainEasy.push(pedalFront);
  const pedalBack = new THREE.BoxGeometry(0.13, 0.04, 0.08);
  pedalBack.translate(-0.26, -0.12, -0.12);
  drivetrainEasy.push(pedalBack);

  for (const g of drivetrainEasy) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-1.10, 0.12],
        boundsY: [-0.66, -0.04],
        uRange: [0.785, 0.975],
        vRange: [0.33, 0.465],
        groupId: 6,
        classify: () => 'easy-column',
      }),
    );
  }

  // 5. Rear wheel rim, hub & spokes (group 7) + Front wheel rim, hub & spokes (group 8)
  for (const [idx, wx] of [rearX, frontX].entries()) {
    const wheelParts: THREE.BufferGeometry[] = [];
    const rim = new THREE.TorusGeometry(0.435, 0.022, 10, 32);
    rim.translate(wx, wheelY, 0);
    wheelParts.push(rim);

    const hub = new THREE.CylinderGeometry(0.062, 0.062, 0.14, 14);
    hub.rotateX(Math.PI / 2);
    hub.translate(wx, wheelY, 0);
    wheelParts.push(hub);

    for (let s = 0; s < 6; s++) {
      const ang = (s * Math.PI) / 6;
      const sx = Math.cos(ang) * 0.435;
      const sy = Math.sin(ang) * 0.435;
      const zOff = s % 2 === 0 ? 0.015 : -0.015;
      wheelParts.push(
        createStrutGeometry(
          wx - sx,
          wheelY - sy,
          zOff,
          wx + sx,
          wheelY + sy,
          -zOff,
          0.012,
          6,
        ),
      );
    }

    const isRear = idx === 0;
    for (const g of wheelParts) {
      prepared.push(
        prepareHeroPartGeometry(g, {
          boundsX: isRear ? [-1.45, -0.47] : [0.47, 1.45],
          boundsY: [-0.82, 0.14],
          uRange: isRear ? [0.785, 0.875] : [0.895, 0.975],
          vRange: [0.18, 0.305],
          groupId: isRear ? 7 : 8,
          classify: () => 'easy-column',
        }),
      );
    }
  }

  // 6. Rear stays & front fork blades (group 9; +Z front half vs -Z back half separated automatically)
  const stayForkParts: THREE.BufferGeometry[] = [];
  for (const sz of [-1, 1]) {
    stayForkParts.push(
      createStrutGeometry(-0.14, -0.34, sz * 0.035, rearX, wheelY, sz * 0.065, 0.024, 10),
    );
    stayForkParts.push(
      createStrutGeometry(-0.34, 0.27, sz * 0.025, rearX, wheelY, sz * 0.065, 0.020, 10),
    );
    stayForkParts.push(
      createStrutGeometry(0.62, 0.08, sz * 0.035, frontX, wheelY, sz * 0.065, 0.026, 10),
    );
  }
  for (const g of stayForkParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-1.08, 1.08],
        boundsY: [-0.45, 0.36],
        uRange: [0.785, 0.875],
        vRange: [0.035, 0.155],
        groupId: 9,
        classify: () => 'easy-column',
      }),
    );
  }

  // 7. Handlebar stem, swept roadster bars & headlamp (group 10)
  const cockpitParts: THREE.BufferGeometry[] = [];
  cockpitParts.push(createStrutGeometry(0.51, 0.35, 0, 0.47, 0.56, 0, 0.026, 10));
  const barCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.38, 0.53, -0.32),
    new THREE.Vector3(0.52, 0.56, -0.18),
    new THREE.Vector3(0.56, 0.56, 0.0),
    new THREE.Vector3(0.52, 0.56, 0.18),
    new THREE.Vector3(0.38, 0.53, 0.32),
  ]);
  cockpitParts.push(new THREE.TubeGeometry(barCurve, 26, 0.025, 10, false));

  const headlamp = new THREE.CylinderGeometry(0.072, 0.052, 0.12, 16);
  headlamp.rotateZ(Math.PI / 2);
  headlamp.translate(0.71, 0.28, 0);
  cockpitParts.push(headlamp);
  cockpitParts.push(createStrutGeometry(0.58, 0.27, 0, 0.69, 0.28, 0, 0.018, 8));

  for (const g of cockpitParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [0.34, 0.82],
        boundsY: [0.20, 0.64],
        uRange: [0.895, 0.975],
        vRange: [0.035, 0.155],
        groupId: 10,
        classify: () => 'easy-column',
      }),
    );
  }

  return prepared;
}

function buildPadlockGeometries(): PreparedGeometryPart[] {
  const prepared: PreparedGeometryPart[] = [];

  // 1. Heavy cast-iron warded shield padlock body & raised bevel rim (group 1)
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-0.56, 0.14);
  bodyShape.quadraticCurveTo(0, 0.22, 0.56, 0.14);
  bodyShape.quadraticCurveTo(0.62, -0.34, 0.46, -0.56);
  bodyShape.quadraticCurveTo(0.18, -0.74, 0, -0.75);
  bodyShape.quadraticCurveTo(-0.18, -0.74, -0.46, -0.56);
  bodyShape.quadraticCurveTo(-0.62, -0.34, -0.56, 0.14);
  bodyShape.closePath();

  const body = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.032,
    bevelSegments: 3,
    curveSegments: 20,
  });
  body.translate(0, 0, -0.12);
  prepared.push(
    prepareHeroPartGeometry(body, {
      boundsX: [-0.66, 0.66],
      boundsY: [-0.80, 0.24],
      uRange: [0.03, 0.50],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.48 ? 'surface' : 'width-unfold',
    }),
  );

  // Raised perimeter shield rib frame
  const rimOuter = new THREE.Shape();
  rimOuter.moveTo(-0.49, 0.08);
  rimOuter.quadraticCurveTo(0, 0.15, 0.49, 0.08);
  rimOuter.quadraticCurveTo(0.54, -0.32, 0.40, -0.51);
  rimOuter.quadraticCurveTo(0.16, -0.66, 0, -0.67);
  rimOuter.quadraticCurveTo(-0.16, -0.66, -0.40, -0.51);
  rimOuter.quadraticCurveTo(-0.54, -0.32, -0.49, 0.08);
  rimOuter.closePath();

  const rimInner = new THREE.Path();
  rimInner.moveTo(-0.40, 0.01);
  rimInner.quadraticCurveTo(0, 0.07, 0.40, 0.01);
  rimInner.quadraticCurveTo(0.44, -0.29, 0.33, -0.44);
  rimInner.quadraticCurveTo(0.13, -0.56, 0, -0.57);
  rimInner.quadraticCurveTo(-0.13, -0.56, -0.33, -0.44);
  rimInner.quadraticCurveTo(-0.44, -0.29, -0.40, 0.01);
  rimInner.closePath();
  rimOuter.holes.push(rimInner);

  const rimBezel = new THREE.ExtrudeGeometry(rimOuter, {
    depth: 0.31,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  rimBezel.translate(0, 0, -0.155);
  prepared.push(
    prepareHeroPartGeometry(rimBezel, {
      boundsX: [-0.66, 0.66],
      boundsY: [-0.80, 0.24],
      uRange: [0.03, 0.50],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.55 ? 'surface' : 'width-unfold',
    }),
  );

  // 2. Hardened steel arched U-shackle (group 2)
  const shacklePts: THREE.Vector3[] = [];
  shacklePts.push(new THREE.Vector3(-0.34, 0.10, 0));
  for (let i = 0; i <= 18; i++) {
    const a = Math.PI - (i / 18) * Math.PI;
    const x = Math.cos(a) * 0.34;
    const y = 0.50 + Math.sin(a) * 0.36;
    shacklePts.push(new THREE.Vector3(x, y, 0));
  }
  shacklePts.push(new THREE.Vector3(0.34, 0.10, 0));
  const shackleCurve = new THREE.CatmullRomCurve3(shacklePts);
  const shackle = new THREE.TubeGeometry(shackleCurve, 36, 0.088, 16, false);
  prepared.push(
    prepareHeroPartGeometry(shackle, {
      boundsX: [-0.46, 0.46],
      boundsY: [0.06, 0.94],
      uRange: [0.53, 0.77],
      vRange: [0.04, 0.45],
      groupId: 2,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.42 ? 'surface' : 'width-unfold',
    }),
  );

  // 3. Brass keyhole escutcheon shield + 4 corner rivets (group 3)
  const escShape = new THREE.Shape();
  escShape.moveTo(-0.14, -0.11);
  escShape.quadraticCurveTo(0, -0.07, 0.14, -0.11);
  escShape.lineTo(0.11, -0.44);
  escShape.quadraticCurveTo(0, -0.51, -0.11, -0.44);
  escShape.closePath();

  const keyholeSlot = new THREE.Path();
  keyholeSlot.absarc(0, -0.22, 0.048, Math.PI * 0.65, Math.PI * 0.35, true);
  keyholeSlot.lineTo(0.032, -0.41);
  keyholeSlot.lineTo(-0.032, -0.41);
  keyholeSlot.closePath();
  escShape.holes.push(keyholeSlot);

  const escParts: THREE.BufferGeometry[] = [];
  const esc = new THREE.ExtrudeGeometry(escShape, {
    depth: 0.33,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  esc.translate(0, 0, -0.165);
  escParts.push(esc);

  for (const [rx, ry] of [
    [-0.33, -0.04],
    [0.33, -0.04],
    [-0.27, -0.42],
    [0.27, -0.42],
  ] as const) {
    const rivet = new THREE.CylinderGeometry(0.038, 0.038, 0.34, 14);
    rivet.rotateX(Math.PI / 2);
    rivet.translate(rx, ry, 0);
    escParts.push(rivet);
  }
  for (const g of escParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-0.42, 0.42],
        boundsY: [-0.56, 0.04],
        uRange: [0.80, 0.97],
        vRange: [0.255, 0.455],
        groupId: 3,
        classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
          Math.abs(fnz) >= 0.45 ? 'surface' : 'width-unfold',
      }),
    );
  }

  // 4. Brass shackle entry collars & bottom warded lock cap (group 4)
  const collarParts: THREE.BufferGeometry[] = [];
  for (const sx of [-0.34, 0.34]) {
    const collar = new THREE.CylinderGeometry(0.125, 0.132, 0.11, 20);
    collar.translate(sx, 0.19, 0);
    collarParts.push(collar);
  }
  const bottomBoss = new THREE.CylinderGeometry(0.11, 0.095, 0.09, 18);
  bottomBoss.translate(0, -0.75, 0);
  collarParts.push(bottomBoss);

  for (const g of collarParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-0.50, 0.50],
        boundsY: [-0.82, 0.28],
        uRange: [0.80, 0.97],
        vRange: [0.04, 0.225],
        groupId: 4,
        classify: () => 'easy-column',
      }),
    );
  }

  return prepared;
}

function buildSawGeometries(): PreparedGeometryPart[] {
  const prepared: PreparedGeometryPart[] = [];

  // 1. Tempered steel crosscut blade with 20 individually sculpted teeth (group 1)
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-1.42, 0.26);
  bladeShape.lineTo(0.82, 0.34);
  bladeShape.lineTo(0.86, -0.34);

  const toothCount = 20;
  const toothStartX = 0.72;
  const toothEndX = -1.36;
  const toothStep = (toothStartX - toothEndX) / toothCount;
  for (let i = 0; i < toothCount; i++) {
    const tx0 = toothStartX - i * toothStep;
    const tFrac = i / toothCount;
    const baseEdgeY = -0.32 + tFrac * 0.14;
    const tipX = tx0 - toothStep * 0.62;
    const tipY = baseEdgeY - 0.085;
    const nextX = tx0 - toothStep;
    const nextBaseY = -0.32 + ((i + 1) / toothCount) * 0.14;
    bladeShape.lineTo(tx0, baseEdgeY);
    bladeShape.lineTo(tipX, tipY);
    bladeShape.lineTo(nextX, nextBaseY);
  }
  bladeShape.lineTo(-1.42, -0.14);
  bladeShape.closePath();

  const blade = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.007,
    bevelSegments: 2,
  });
  blade.translate(0, 0, -0.021);
  prepared.push(
    prepareHeroPartGeometry(blade, {
      boundsX: [-1.48, 0.88],
      boundsY: [-0.46, 0.38],
      uRange: [0.03, 0.59],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.52 ? 'surface' : 'width-unfold',
    }),
  );

  // 2. Folded brass/steel reinforcement back spine bar (group 2)
  const spineShape = new THREE.Shape();
  spineShape.moveTo(-1.43, 0.23);
  spineShape.lineTo(0.82, 0.31);
  spineShape.lineTo(0.82, 0.40);
  spineShape.lineTo(-1.43, 0.32);
  spineShape.closePath();
  const spine = new THREE.ExtrudeGeometry(spineShape, {
    depth: 0.082,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  spine.translate(0, 0, -0.041);
  prepared.push(
    prepareHeroPartGeometry(spine, {
      boundsX: [-1.48, 0.86],
      boundsY: [0.20, 0.44],
      uRange: [0.62, 0.97],
      vRange: [0.04, 0.16],
      groupId: 2,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.45 ? 'surface' : 'width-unfold',
    }),
  );

  // 3. Contoured closed-grip D-handle with ergonomic palm horn & finger hole (group 3)
  const handleShape = new THREE.Shape();
  handleShape.moveTo(0.68, 0.36);
  handleShape.quadraticCurveTo(0.95, 0.46, 1.38, 0.44);
  handleShape.quadraticCurveTo(1.56, 0.42, 1.54, 0.24);
  handleShape.quadraticCurveTo(1.48, -0.04, 1.50, -0.32);
  handleShape.quadraticCurveTo(1.48, -0.47, 1.24, -0.45);
  handleShape.quadraticCurveTo(0.86, -0.42, 0.72, -0.34);
  handleShape.lineTo(0.68, 0.36);
  handleShape.closePath();

  const gripHole = new THREE.Path();
  gripHole.moveTo(1.06, 0.25);
  gripHole.quadraticCurveTo(1.27, 0.26, 1.28, 0.12);
  gripHole.quadraticCurveTo(1.24, -0.08, 1.27, -0.21);
  gripHole.quadraticCurveTo(1.25, -0.29, 1.05, -0.28);
  gripHole.quadraticCurveTo(0.98, -0.26, 0.99, -0.10);
  gripHole.quadraticCurveTo(1.00, 0.12, 1.00, 0.20);
  gripHole.quadraticCurveTo(1.01, 0.25, 1.06, 0.25);
  gripHole.closePath();
  handleShape.holes.push(gripHole);

  const handle = new THREE.ExtrudeGeometry(handleShape, {
    depth: 0.15,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.022,
    bevelSegments: 3,
    curveSegments: 16,
  });
  handle.translate(0, 0, -0.075);
  prepared.push(
    prepareHeroPartGeometry(handle, {
      boundsX: [0.64, 1.58],
      boundsY: [-0.50, 0.50],
      uRange: [0.62, 0.84],
      vRange: [0.20, 0.455],
      groupId: 3,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.48 ? 'surface' : 'width-unfold',
    }),
  );

  // 4. Four brass split-nut medallions clamping heel to blade (group 4)
  for (const [bx, by] of [
    [0.82, 0.24],
    [0.84, 0.04],
    [0.83, -0.16],
    [0.95, 0.32],
  ] as const) {
    const rivet = new THREE.CylinderGeometry(0.044, 0.044, 0.21, 16);
    rivet.rotateX(Math.PI / 2);
    rivet.translate(bx, by, 0);
    prepared.push(
      prepareHeroPartGeometry(rivet, {
        boundsX: [0.74, 1.04],
        boundsY: [-0.26, 0.42],
        uRange: [0.87, 0.97],
        vRange: [0.20, 0.455],
        groupId: 4,
        classify: () => 'easy-column',
      }),
    );
  }

  return prepared;
}

function createSpurGearShape(
  teeth: number,
  pitchR: number,
  addendum: number,
  dedendum: number,
  boreR: number,
  spokes = 0,
): THREE.Shape {
  const shape = new THREE.Shape();
  const rootR = pitchR - dedendum;
  const tipR = pitchR + addendum;
  const step = (Math.PI * 2) / teeth;

  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.16;
    const a2 = a0 + step * 0.28;
    const a3 = a0 + step * 0.52;
    const a4 = a0 + step * 0.64;
    const a5 = a0 + step * 0.92;

    const pts: [number, number][] = [
      [Math.cos(a0) * rootR, Math.sin(a0) * rootR],
      [Math.cos(a1) * rootR, Math.sin(a1) * rootR],
      [Math.cos(a2) * tipR, Math.sin(a2) * tipR],
      [Math.cos(a3) * tipR, Math.sin(a3) * tipR],
      [Math.cos(a4) * rootR, Math.sin(a4) * rootR],
      [Math.cos(a5) * rootR, Math.sin(a5) * rootR],
    ];
    for (let j = 0; j < pts.length; j++) {
      if (i === 0 && j === 0) shape.moveTo(pts[j][0], pts[j][1]);
      else shape.lineTo(pts[j][0], pts[j][1]);
    }
  }
  shape.closePath();

  const bore = new THREE.Path();
  bore.absarc(0, 0, boreR, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  if (spokes >= 3) {
    const innerHoleR = boreR + 0.11;
    const outerHoleR = rootR - 0.12;
    const spokeGap = (Math.PI * 2) / spokes;
    for (let s = 0; s < spokes; s++) {
      const sa0 = s * spokeGap + 0.18;
      const sa1 = (s + 1) * spokeGap - 0.18;
      if (sa1 <= sa0 || outerHoleR <= innerHoleR + 0.04) continue;
      const win = new THREE.Path();
      win.absarc(0, 0, outerHoleR, sa0, sa1, false);
      win.absarc(0, 0, innerHoleR, sa1, sa0, true);
      win.closePath();
      shape.holes.push(win);
    }
  }

  return shape;
}

function buildGearboxGeometries(): PreparedGeometryPart[] {
  const prepared: PreparedGeometryPart[] = [];

  // 1. 16-tooth spoked cast-iron bull spur gear on left (group 1)
  const bullShape = createSpurGearShape(16, 0.67, 0.075, 0.075, 0.12, 5);
  const bullGear = new THREE.ExtrudeGeometry(bullShape, {
    depth: 0.15,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 14,
  });
  bullGear.translate(-0.36, 0.0, -0.075);
  prepared.push(
    prepareHeroPartGeometry(bullGear, {
      boundsX: [-1.18, 0.46],
      boundsY: [-0.82, 0.82],
      uRange: [0.03, 0.47],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.48 ? 'surface' : 'width-unfold',
    }),
  );

  // 2. Meshed 10-tooth bronze drive pinion gear on right (group 2)
  const pinionShape = createSpurGearShape(10, 0.42, 0.072, 0.072, 0.095, 0);
  const pinionGear = new THREE.ExtrudeGeometry(pinionShape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 14,
  });
  pinionGear.rotateZ(0.18);
  pinionGear.translate(0.74, 0.18, -0.08);
  prepared.push(
    prepareHeroPartGeometry(pinionGear, {
      boundsX: [0.22, 1.28],
      boundsY: [-0.34, 0.70],
      uRange: [0.50, 0.76],
      vRange: [0.24, 0.455],
      groupId: 2,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.48 ? 'surface' : 'width-unfold',
    }),
  );

  // 3. Rear cast mounting yoke bracket & axle hubs (group 3)
  const yokeParts: THREE.BufferGeometry[] = [];
  const yokeShape = new THREE.Shape();
  yokeShape.moveTo(-0.46, 0.20);
  yokeShape.lineTo(0.84, 0.36);
  yokeShape.quadraticCurveTo(0.98, 0.34, 0.94, 0.14);
  yokeShape.quadraticCurveTo(0.88, -0.04, 0.68, -0.02);
  yokeShape.lineTo(-0.34, -0.22);
  yokeShape.quadraticCurveTo(-0.56, -0.20, -0.58, 0.0);
  yokeShape.quadraticCurveTo(-0.58, 0.16, -0.46, 0.20);
  yokeShape.closePath();

  const yokePlate = new THREE.ExtrudeGeometry(yokeShape, {
    depth: 0.075,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  yokePlate.translate(0, 0, -0.17);
  yokeParts.push(yokePlate);

  const bullAxle = new THREE.CylinderGeometry(0.115, 0.115, 0.36, 20);
  bullAxle.rotateX(Math.PI / 2);
  bullAxle.translate(-0.36, 0.0, -0.02);
  yokeParts.push(bullAxle);

  const pinionAxle = new THREE.CylinderGeometry(0.095, 0.095, 0.36, 18);
  pinionAxle.rotateX(Math.PI / 2);
  pinionAxle.translate(0.74, 0.18, -0.02);
  yokeParts.push(pinionAxle);

  for (const g of yokeParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-0.66, 1.04],
        boundsY: [-0.30, 0.44],
        uRange: [0.50, 0.76],
        vRange: [0.04, 0.205],
        groupId: 3,
        classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
          Math.abs(fnz) >= 0.48 ? 'surface' : 'width-unfold',
      }),
    );
  }

  // 4. Forged crank lever arm & turned handle grip on front of pinion (group 4)
  const crankParts: THREE.BufferGeometry[] = [];
  crankParts.push(
    createStrutGeometry(0.74, 0.18, 0.145, 1.24, -0.46, 0.145, 0.056, 14),
  );
  const crankBoss = new THREE.CylinderGeometry(0.105, 0.105, 0.09, 18);
  crankBoss.rotateX(Math.PI / 2);
  crankBoss.translate(0.74, 0.18, 0.15);
  crankParts.push(crankBoss);

  const gripKnob = new THREE.CylinderGeometry(0.068, 0.058, 0.26, 16);
  gripKnob.rotateX(Math.PI / 2);
  gripKnob.translate(1.24, -0.46, 0.25);
  crankParts.push(gripKnob);

  for (const g of crankParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [0.62, 1.38],
        boundsY: [-0.56, 0.30],
        uRange: [0.79, 0.97],
        vRange: [0.04, 0.455],
        groupId: 4,
        classify: () => 'easy-column',
      }),
    );
  }

  return prepared;
}

function buildLanternGeometries(): PreparedGeometryPart[] {
  const prepared: PreparedGeometryPart[] = [];

  // 1. Stepped copper & brass fuel fount tank + filler cap (group 1)
  const fountPts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.82),
    new THREE.Vector2(0.49, -0.82),
    new THREE.Vector2(0.51, -0.74),
    new THREE.Vector2(0.47, -0.68),
    new THREE.Vector2(0.50, -0.52),
    new THREE.Vector2(0.45, -0.40),
    new THREE.Vector2(0.32, -0.32),
    new THREE.Vector2(0.28, -0.25),
    new THREE.Vector2(0.0, -0.25),
  ];
  const fount = new THREE.LatheGeometry(fountPts, 36);
  prepared.push(
    prepareHeroPartGeometry(fount, {
      boundsX: [-0.58, 0.58],
      boundsY: [-0.86, -0.22],
      uRange: [0.03, 0.35],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.40 ? 'surface' : 'width-unfold',
    }),
  );

  const fillerCap = new THREE.CylinderGeometry(0.068, 0.072, 0.08, 16);
  fillerCap.rotateZ(-0.35);
  fillerCap.translate(0.36, -0.35, 0.14);
  prepared.push(
    prepareHeroPartGeometry(fillerCap, {
      boundsX: [-0.58, 0.58],
      boundsY: [-0.86, -0.22],
      uRange: [0.03, 0.35],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: () => 'easy-column',
    }),
  );

  // 2. Vented upper chimney cone, smoke bell & hanging ring (group 2)
  const chimneyPts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.29),
    new THREE.Vector2(0.34, 0.29),
    new THREE.Vector2(0.36, 0.35),
    new THREE.Vector2(0.26, 0.42),
    new THREE.Vector2(0.22, 0.62),
    new THREE.Vector2(0.30, 0.68),
    new THREE.Vector2(0.24, 0.78),
    new THREE.Vector2(0.11, 0.85),
    new THREE.Vector2(0.0, 0.86),
  ];
  const chimney = new THREE.LatheGeometry(chimneyPts, 34);
  prepared.push(
    prepareHeroPartGeometry(chimney, {
      boundsX: [-0.46, 0.46],
      boundsY: [0.24, 1.02],
      uRange: [0.38, 0.62],
      vRange: [0.24, 0.455],
      groupId: 2,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.40 ? 'surface' : 'width-unfold',
    }),
  );

  const crownLoop = new THREE.TorusGeometry(0.095, 0.025, 10, 22);
  crownLoop.translate(0, 0.94, 0);
  prepared.push(
    prepareHeroPartGeometry(crownLoop, {
      boundsX: [-0.46, 0.46],
      boundsY: [0.24, 1.02],
      uRange: [0.38, 0.62],
      vRange: [0.24, 0.455],
      groupId: 2,
      classify: () => 'easy-column',
    }),
  );

  // 3. Central storm-lantern globe body & wick thumbwheel (group 3)
  const globePts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.26),
    new THREE.Vector2(0.26, -0.26),
    new THREE.Vector2(0.35, -0.08),
    new THREE.Vector2(0.36, 0.08),
    new THREE.Vector2(0.31, 0.24),
    new THREE.Vector2(0.28, 0.30),
    new THREE.Vector2(0.0, 0.30),
  ];
  const globe = new THREE.LatheGeometry(globePts, 32);
  prepared.push(
    prepareHeroPartGeometry(globe, {
      boundsX: [-0.46, 0.46],
      boundsY: [-0.30, 0.34],
      uRange: [0.38, 0.62],
      vRange: [0.04, 0.205],
      groupId: 3,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.42 ? 'surface' : 'width-unfold',
    }),
  );

  const wickStem = createStrutGeometry(0.24, -0.26, 0.06, 0.42, -0.26, 0.06, 0.024, 10);
  const wickWheel = new THREE.CylinderGeometry(0.065, 0.065, 0.022, 16);
  wickWheel.rotateZ(Math.PI / 2);
  wickWheel.translate(0.42, -0.26, 0.06);
  for (const g of [wickStem, wickWheel]) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-0.46, 0.50],
        boundsY: [-0.34, 0.34],
        uRange: [0.38, 0.62],
        vRange: [0.04, 0.205],
        groupId: 3,
        classify: () => 'easy-column',
      }),
    );
  }

  // 4. Twin curved air-draft side circulation tubes (group 4)
  for (const sx of [-1, 1]) {
    const tubeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.45, -0.46, 0),
      new THREE.Vector3(sx * 0.57, -0.24, 0),
      new THREE.Vector3(sx * 0.56, 0.24, 0),
      new THREE.Vector3(sx * 0.46, 0.52, 0),
      new THREE.Vector3(sx * 0.23, 0.58, 0),
    ]);
    const tube = new THREE.TubeGeometry(tubeCurve, 28, 0.042, 12, false);
    prepared.push(
      prepareHeroPartGeometry(tube, {
        boundsX: [-0.66, 0.66],
        boundsY: [-0.52, 0.64],
        uRange: [0.65, 0.81],
        vRange: [0.04, 0.455],
        groupId: 4,
        classify: () => 'easy-column',
      }),
    );
  }

  // 5. Wire guard cage rings, vertical rods & arched carrying bail (group 5)
  const cageParts: THREE.BufferGeometry[] = [];
  for (const ry of [-0.08, 0.14]) {
    const ring = new THREE.TorusGeometry(0.39, 0.018, 8, 28);
    ring.rotateX(Math.PI / 2);
    ring.translate(0, ry, 0);
    cageParts.push(ring);
  }
  for (const [gx, gz] of [
    [-0.27, 0.27],
    [0.27, 0.27],
    [-0.27, -0.27],
    [0.27, -0.27],
  ] as const) {
    cageParts.push(createStrutGeometry(gx, -0.26, gz, gx, 0.30, gz, 0.017, 8));
  }
  const bailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.48, 0.44, 0),
    new THREE.Vector3(-0.46, 0.88, 0.12),
    new THREE.Vector3(0, 1.06, 0.16),
    new THREE.Vector3(0.46, 0.88, 0.12),
    new THREE.Vector3(0.48, 0.44, 0),
  ]);
  cageParts.push(new THREE.TubeGeometry(bailCurve, 28, 0.022, 10, false));

  for (const g of cageParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-0.56, 0.56],
        boundsY: [-0.30, 1.12],
        uRange: [0.84, 0.97],
        vRange: [0.04, 0.455],
        groupId: 5,
        classify: () => 'easy-column',
      }),
    );
  }

  return prepared;
}

function buildViseGeometries(): PreparedGeometryPart[] {
  const prepared: PreparedGeometryPart[] = [];

  // 1. Heavy fixed cast-iron vise body & rear tapered anvil horn (group 1)
  const fixedShape = new THREE.Shape();
  fixedShape.moveTo(-0.08, -0.34);
  fixedShape.lineTo(0.66, -0.34);
  fixedShape.lineTo(0.76, -0.14);
  fixedShape.lineTo(1.12, 0.04);
  fixedShape.quadraticCurveTo(1.18, 0.12, 1.10, 0.17);
  fixedShape.lineTo(0.46, 0.20);
  fixedShape.lineTo(0.34, 0.42);
  fixedShape.lineTo(0.06, 0.42);
  fixedShape.lineTo(0.06, 0.06);
  fixedShape.lineTo(-0.08, 0.02);
  fixedShape.closePath();

  const fixedBody = new THREE.ExtrudeGeometry(fixedShape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  fixedBody.translate(0, 0, -0.22);
  prepared.push(
    prepareHeroPartGeometry(fixedBody, {
      boundsX: [-0.18, 1.22],
      boundsY: [-0.42, 0.48],
      uRange: [0.03, 0.44],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.48 ? 'surface' : 'width-unfold',
    }),
  );

  // Polished steel anvil horn strike plate on top of fixed body (shares group 1 top)
  const anvilPlate = new THREE.BoxGeometry(0.38, 0.055, 0.36);
  anvilPlate.translate(0.56, 0.205, 0);
  prepared.push(
    prepareHeroPartGeometry(anvilPlate, {
      boundsX: [-0.18, 1.22],
      boundsY: [-0.42, 0.48],
      uRange: [0.03, 0.44],
      vRange: [0.04, 0.45],
      groupId: 1,
      classify: (_cx, _cy, _cz, _fnx, fny, fnz) =>
        Math.abs(fny) >= 0.6 || Math.abs(fnz) >= 0.6 ? 'surface' : 'width-unfold',
    }),
  );

  // 2. Dynamic sliding front jaw tower & square slide-beam bar (group 2)
  const frontJawShape = new THREE.Shape();
  frontJawShape.moveTo(-0.78, -0.24);
  frontJawShape.lineTo(-0.42, -0.24);
  frontJawShape.lineTo(-0.42, 0.42);
  frontJawShape.lineTo(-0.68, 0.42);
  frontJawShape.quadraticCurveTo(-0.80, 0.22, -0.78, -0.24);
  frontJawShape.closePath();

  const frontJaw = new THREE.ExtrudeGeometry(frontJawShape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.022,
    bevelSegments: 2,
  });
  frontJaw.translate(0, 0, -0.22);
  prepared.push(
    prepareHeroPartGeometry(frontJaw, {
      boundsX: [-0.86, 0.80],
      boundsY: [-0.34, 0.48],
      uRange: [0.47, 0.72],
      vRange: [0.24, 0.455],
      groupId: 2,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.48 ? 'surface' : 'width-unfold',
    }),
  );

  const slideBeam = new THREE.BoxGeometry(1.44, 0.19, 0.22);
  slideBeam.translate(0.02, -0.15, 0);
  prepared.push(
    prepareHeroPartGeometry(slideBeam, {
      boundsX: [-0.86, 0.80],
      boundsY: [-0.34, 0.48],
      uRange: [0.47, 0.72],
      vRange: [0.24, 0.455],
      groupId: 2,
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.48 ? 'surface' : 'width-unfold',
    }),
  );

  // 3. Hardened serrated jaw face insert plates (group 3)
  const jawParts: THREE.BufferGeometry[] = [];
  const frontInsert = new THREE.BoxGeometry(0.075, 0.24, 0.46);
  frontInsert.translate(-0.37, 0.29, 0);
  jawParts.push(frontInsert);

  const rearInsert = new THREE.BoxGeometry(0.075, 0.24, 0.46);
  rearInsert.translate(0.01, 0.29, 0);
  jawParts.push(rearInsert);

  for (const g of jawParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-0.46, 0.10],
        boundsY: [0.12, 0.46],
        uRange: [0.47, 0.72],
        vRange: [0.04, 0.205],
        groupId: 3,
        classify: () => 'easy-column',
      }),
    );
  }

  // 4. Heavy circular swivel mounting baseplate & clamping lugs (group 4, XZ projection)
  const baseDisc = new THREE.CylinderGeometry(0.54, 0.59, 0.11, 32);
  baseDisc.translate(0.24, -0.40, 0);
  prepared.push(
    prepareHeroPartGeometry(baseDisc, {
      boundsX: [-0.42, 0.90],
      boundsY: [-0.62, 0.62],
      boundsZ: [-0.62, 0.62],
      project: 'xz',
      frontSideByNormalY: true,
      uRange: [0.75, 0.97],
      vRange: [0.24, 0.455],
      groupId: 4,
      classify: (_cx, _cy, _cz, _fnx, fny) =>
        Math.abs(fny) >= 0.45 ? 'surface' : 'width-unfold',
    }),
  );

  for (const [lx, lz] of [
    [-0.36, 0],
    [0.54, 0.50],
    [0.54, -0.50],
  ] as const) {
    const lug = new THREE.CylinderGeometry(0.11, 0.12, 0.08, 16);
    lug.translate(lx, -0.415, lz);
    prepared.push(
      prepareHeroPartGeometry(lug, {
        boundsX: [-0.42, 0.90],
        boundsY: [-0.62, 0.62],
        boundsZ: [-0.62, 0.62],
        project: 'xz',
        frontSideByNormalY: true,
        uRange: [0.75, 0.97],
        vRange: [0.24, 0.455],
        groupId: 4,
        classify: () => 'easy-column',
      }),
    );
  }

  // 5. Machined Acme leadscrew spindle, collar & sliding T-bar tommy handle (group 5)
  const spindleParts: THREE.BufferGeometry[] = [];
  const leadscrew = new THREE.CylinderGeometry(0.068, 0.068, 0.40, 18);
  leadscrew.rotateZ(Math.PI / 2);
  leadscrew.translate(-0.92, 0.04, 0);
  spindleParts.push(leadscrew);

  const spindleHub = new THREE.CylinderGeometry(0.115, 0.115, 0.16, 20);
  spindleHub.rotateZ(Math.PI / 2);
  spindleHub.translate(-1.06, 0.04, 0);
  spindleParts.push(spindleHub);

  const tommyBar = new THREE.CylinderGeometry(0.036, 0.036, 0.96, 14);
  tommyBar.rotateX(0.28);
  tommyBar.translate(-1.08, 0.04, 0);
  spindleParts.push(tommyBar);

  for (const endDir of [-1, 1]) {
    const ball = new THREE.SphereGeometry(0.068, 16, 14);
    ball.translate(
      -1.08,
      0.04 + endDir * Math.cos(0.28) * 0.49,
      endDir * Math.sin(0.28) * 0.49,
    );
    spindleParts.push(ball);
  }

  for (const g of spindleParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-1.24, -0.68],
        boundsY: [-0.54, 0.64],
        uRange: [0.75, 0.97],
        vRange: [0.04, 0.205],
        groupId: 5,
        classify: () => 'easy-column',
      }),
    );
  }

  return prepared;
}

function rasterizeUvCoverage(
  parts: PreparedGeometryPart[],
  silhouetteCanvas: HTMLCanvasElement,
  heavySurfaceCanvas: HTMLCanvasElement,
): { heavyMask: Uint8Array; partOwnerMask: Uint8Array } {
  const ctx = silhouetteCanvas.getContext('2d', { willReadFrequently: true })!;
  const hCtx = heavySurfaceCanvas.getContext('2d', { willReadFrequently: true })!;
  const w = silhouetteCanvas.width;
  const h = silhouetteCanvas.height;
  ctx.clearRect(0, 0, w, h);
  hCtx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';

  hCtx.fillStyle = '#FFFFFF';

  const rawOwner = new Uint8Array(w * h);

  for (const part of parts) {
    const uvAttr = part.geom.attributes.uv;
    if (!uvAttr) continue;
    const triCount = Math.floor(uvAttr.count / 3);
    for (let t = 0; t < triCount; t++) {
      const i = t * 3;
      const x0 = uvAttr.getX(i) * w;
      const y0 = (1 - uvAttr.getY(i)) * h;
      const x1 = uvAttr.getX(i + 1) * w;
      const y1 = (1 - uvAttr.getY(i + 1)) * h;
      const x2 = uvAttr.getX(i + 2) * w;
      const y2 = (1 - uvAttr.getY(i + 2)) * h;

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (part.heavyTriMask[t] === 1) {
        hCtx.beginPath();
        hCtx.moveTo(x0, y0);
        hCtx.lineTo(x1, y1);
        hCtx.lineTo(x2, y2);
        hCtx.closePath();
        hCtx.fill();
      }

      // Exact un-antialiased rasterization of island ownership ID (never blurred by canvas AA)
      const gid = part.groupTriIds[t] || 1;
      const minPx = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
      const maxPx = Math.min(w - 1, Math.ceil(Math.max(x0, x1, x2)));
      const minPy = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
      const maxPy = Math.min(h - 1, Math.ceil(Math.max(y0, y1, y2)));

      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(area) < 1e-4) {
        const cx = Math.max(0, Math.min(w - 1, Math.round((x0 + x1 + x2) / 3)));
        const cy = Math.max(0, Math.min(h - 1, Math.round((y0 + y1 + y2) / 3)));
        rawOwner[cy * w + cx] = gid;
        continue;
      }
      const invArea = 1 / area;
      for (let py = minPy; py <= maxPy; py++) {
        const sy = py + 0.5;
        const rowOff = py * w;
        for (let px = minPx; px <= maxPx; px++) {
          const sx = px + 0.5;
          const w0 = ((x1 - sx) * (y2 - sy) - (x2 - sx) * (y1 - sy)) * invArea;
          if (w0 < -0.02) continue;
          const w1 = ((x2 - sx) * (y0 - sy) - (x0 - sx) * (y2 - sy)) * invArea;
          if (w1 < -0.02) continue;
          const w2 = 1 - w0 - w1;
          if (w2 < -0.02) continue;
          rawOwner[rowOff + px] = gid;
        }
      }
    }
  }

  // Dilate island ownership 2px strictly into empty (0) pixels so silhouette edge strokes share exact owner ID
  const partOwnerMask = new Uint8Array(rawOwner);
  for (let pass = 0; pass < 2; pass++) {
    const src = pass === 0 ? rawOwner : new Uint8Array(partOwnerMask);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        if (partOwnerMask[idx] !== 0) continue;
        const n =
          src[idx - 1] ||
          src[idx + 1] ||
          src[idx - w] ||
          src[idx + w];
        if (n !== 0) {
          partOwnerMask[idx] = n;
        }
      }
    }
  }

  // Erode heavy surface mask inward ~5px so outer perimeter edges & cutout borders are easily cleanable
  const hImg = hCtx.getImageData(0, 0, w, h);
  const srcH = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    srcH[i] = hImg.data[i * 4 + 3] > 128 ? 1 : 0;
  }

  const heavyMask = new Uint8Array(w * h);
  const erodeOffsets: [number, number][] = [
    [-5, 0],
    [5, 0],
    [0, -5],
    [0, 5],
    [-4, -4],
    [4, -4],
    [-4, 4],
    [4, 4],
  ];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (srcH[idx] === 0) {
        hImg.data[idx * 4 + 3] = 0;
        continue;
      }
      let interior = true;
      for (let o = 0; o < erodeOffsets.length; o++) {
        const nx = x + erodeOffsets[o][0];
        const ny = y + erodeOffsets[o][1];
        if (nx < 0 || nx >= w || ny < 0 || ny >= h || srcH[ny * w + nx] === 0) {
          interior = false;
          break;
        }
      }
      if (interior) {
        heavyMask[idx] = 1;
      } else {
        hImg.data[idx * 4] = 0;
        hImg.data[idx * 4 + 1] = 0;
        hImg.data[idx * 4 + 2] = 0;
        hImg.data[idx * 4 + 3] = 0;
      }
    }
  }
  hCtx.putImageData(hImg, 0, 0);
  return { heavyMask, partOwnerMask };
}

function paintCleanMetalAtlas(
  id: ObjectId,
  cleanMetalCanvas: HTMLCanvasElement,
  polishSheenCanvas: HTMLCanvasElement,
  silhouetteCanvas: HTMLCanvasElement,
): void {
  const w = cleanMetalCanvas.width;
  const h = cleanMetalCanvas.height;
  const mCtx = cleanMetalCanvas.getContext('2d')!;
  const pCtx = polishSheenCanvas.getContext('2d')!;
  const seedLookup: Record<ObjectId, number> = {
    wrench: 1938,
    bell: 2049,
    bolt: 3112,
    handpump: 4189,
    bicycle: 5271,
    padlock: 6347,
    saw: 7129,
    gearbox: 8291,
    lantern: 9103,
    vise: 9973,
  };
  const rand = mulberry32(seedLookup[id]);

  mCtx.clearRect(0, 0, w, h);
  mCtx.save();

  for (let half = 0; half < 2; half++) {
    const yOff = half * (h * 0.5);
    const halfH = h * 0.5;

    if (id === 'wrench') {
      const grad = mCtx.createLinearGradient(0, yOff, 0, yOff + halfH);
      grad.addColorStop(0, '#DCE4EC');
      grad.addColorStop(0.26, '#BAC6D1');
      grad.addColorStop(0.5, '#ECF2F7');
      grad.addColorStop(0.75, '#95A2AE');
      grad.addColorStop(1, '#CBD5DF');
      mCtx.fillStyle = grad;
      mCtx.fillRect(0, yOff, w, halfH);

      // Crisp anisotropic brushed steel grain
      for (let i = 0; i < 680; i++) {
        const y = yOff + rand() * halfH;
        const x = rand() * w;
        const len = 44 + rand() * 190;
        mCtx.strokeStyle =
          rand() > 0.48 ? 'rgba(255, 255, 255, 0.24)' : 'rgba(24, 34, 46, 0.14)';
        mCtx.lineWidth = 0.65 + rand() * 0.95;
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(x + len, y);
        mCtx.stroke();
      }

      // Forged recessed handle pocket & embossed typography aligned to mainBody uRange [0.03, 0.78]
      const cy = yOff + halfH * 0.5;
      mCtx.fillStyle = 'rgba(72, 82, 94, 0.24)';
      mCtx.beginPath();
      mCtx.roundRect(w * 0.41, cy - 24, w * 0.23, 48, 14);
      mCtx.fill();

      mCtx.fillStyle = 'rgba(34, 42, 50, 0.55)';
      mCtx.font = '700 15px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('VANADIUM  ·  1938  ·  FORGED', w * 0.525, cy);
      mCtx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      mCtx.fillText('VANADIUM  ·  1938  ·  FORGED', w * 0.525, cy + 1.5);

      // Jaw ruler ticks
      mCtx.strokeStyle = 'rgba(36, 44, 52, 0.5)';
      mCtx.lineWidth = 1.6;
      for (let t = 0; t < 7; t++) {
        const tx = w * 0.105 + t * 13;
        mCtx.beginPath();
        mCtx.moveTo(tx, cy - 36);
        mCtx.lineTo(tx, cy - (t % 2 === 0 ? 52 : 45));
        mCtx.stroke();
      }
    } else if (id === 'bell') {
      // Warm burnished cast-bronze foundry bell finish
      const grad = mCtx.createLinearGradient(0, yOff, w, yOff + halfH);
      grad.addColorStop(0, '#EED59D');
      grad.addColorStop(0.25, '#CA9F55');
      grad.addColorStop(0.48, '#F6E3B7');
      grad.addColorStop(0.75, '#9F722F');
      grad.addColorStop(1, '#D5AE69');
      mCtx.fillStyle = grad;
      mCtx.fillRect(0, yOff, w, halfH);

      // Lathe-turned fine concentric bronze lines
      for (let i = 0; i < 340; i++) {
        const y = yOff + rand() * halfH;
        const x = rand() * w;
        const len = 45 + rand() * 190;
        mCtx.strokeStyle =
          rand() > 0.45 ? 'rgba(255, 245, 214, 0.16)' : 'rgba(84, 52, 16, 0.11)';
        mCtx.lineWidth = 0.7 + rand() * 0.9;
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(x + len, y);
        mCtx.stroke();
      }

      // Engraved foundry bell stamp centered on outer bell column (u in [0.03, 0.59])
      mCtx.fillStyle = 'rgba(65, 38, 12, 0.52)';
      mCtx.font = '700 21px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('FOUNDRY NO. 4', w * 0.31, yOff + halfH * 0.48);
    } else if (id === 'bolt') {
      // Machined zinc-chromate structural steel
      const grad = mCtx.createLinearGradient(0, yOff, 0, yOff + halfH);
      grad.addColorStop(0, '#E3EAF1');
      grad.addColorStop(0.28, '#B8C4D0');
      grad.addColorStop(0.5, '#EFF4F9');
      grad.addColorStop(0.76, '#8895A3');
      grad.addColorStop(1, '#CFD9E3');
      mCtx.fillStyle = grad;
      mCtx.fillRect(0, yOff, w, halfH);

      // Fine vertical lathe-turning bands along shank & threads
      for (let i = 0; i < 520; i++) {
        const x = rand() * w;
        const y = yOff + rand() * halfH;
        const len = 24 + rand() * 110;
        mCtx.strokeStyle =
          rand() > 0.5 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(26, 36, 48, 0.14)';
        mCtx.lineWidth = 0.7 + rand() * 0.9;
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(x, Math.min(yOff + halfH, y + len));
        mCtx.stroke();
      }

      const cy = yOff + halfH * 0.5;
      mCtx.fillStyle = 'rgba(34, 44, 56, 0.55)';
      mCtx.font = '700 17px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('GRADE 8.8  ·  M24', w * 0.275, cy);
    } else if (id === 'handpump') {
      // Two-tone brass barrel/footplate/t-handle + brushed steel rod/gauge/hose
      const brassGrad = mCtx.createLinearGradient(0, yOff, w * 0.62, yOff + halfH);
      brassGrad.addColorStop(0, '#F1D694');
      brassGrad.addColorStop(0.28, '#C89B4C');
      brassGrad.addColorStop(0.52, '#F7E4B2');
      brassGrad.addColorStop(0.78, '#9D712C');
      brassGrad.addColorStop(1, '#D8B067');
      mCtx.fillStyle = brassGrad;
      mCtx.fillRect(0, yOff, w * 0.625, halfH);

      const steelGrad = mCtx.createLinearGradient(w * 0.625, yOff, w, yOff + halfH);
      steelGrad.addColorStop(0, '#E4ECF4');
      steelGrad.addColorStop(0.5, '#BDC8D4');
      steelGrad.addColorStop(1, '#98A4B2');
      mCtx.fillStyle = steelGrad;
      mCtx.fillRect(w * 0.625, yOff, w * 0.375, halfH);

      // Warm brass finish also covers footBase (bottom-mid right) & T-handle strip
      mCtx.fillStyle = brassGrad;
      mCtx.fillRect(w * 0.625, yOff + halfH * 0.54, w * 0.19, halfH * 0.46);
      mCtx.fillRect(w * 0.625, yOff + halfH * 0.30, w * 0.375, halfH * 0.24);

      for (let i = 0; i < 420; i++) {
        const y = yOff + rand() * halfH;
        const x = rand() * w;
        const len = 32 + rand() * 140;
        mCtx.strokeStyle =
          rand() > 0.45 ? 'rgba(255, 248, 225, 0.18)' : 'rgba(65, 42, 16, 0.12)';
        mCtx.lineWidth = 0.7 + rand() * 0.9;
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(Math.min(w, x + len), y);
        mCtx.stroke();
      }

      mCtx.fillStyle = 'rgba(62, 36, 10, 0.56)';
      mCtx.font = '700 18px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('120 PSI', w * 0.225, yOff + halfH * 0.5);
    } else if (id === 'bicycle') {
      // Bicycle: enameled silver-slate frame & fenders (u <= 0.775) + gleaming chrome wheels/bars/drivetrain (u > 0.775)
      const frameGrad = mCtx.createLinearGradient(0, yOff, w * 0.775, yOff + halfH);
      frameGrad.addColorStop(0, '#D4DDE6');
      frameGrad.addColorStop(0.3, '#8FA1B4');
      frameGrad.addColorStop(0.55, '#E4ECF3');
      frameGrad.addColorStop(0.8, '#6B7D8F');
      frameGrad.addColorStop(1, '#B3C1CE');
      mCtx.fillStyle = frameGrad;
      mCtx.fillRect(0, yOff, w * 0.775, halfH);

      const chromeGrad = mCtx.createLinearGradient(w * 0.775, yOff, w, yOff + halfH);
      chromeGrad.addColorStop(0, '#F3F7FB');
      chromeGrad.addColorStop(0.45, '#CED8E3');
      chromeGrad.addColorStop(0.75, '#F8FBFD');
      chromeGrad.addColorStop(1, '#AEB9C6');
      mCtx.fillStyle = chromeGrad;
      mCtx.fillRect(w * 0.775, yOff, w * 0.225, halfH);

      for (let i = 0; i < 460; i++) {
        const y = yOff + rand() * halfH;
        const x = rand() * w;
        const len = 36 + rand() * 160;
        mCtx.strokeStyle =
          rand() > 0.48 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(24, 34, 46, 0.13)';
        mCtx.lineWidth = 0.65 + rand() * 0.9;
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(Math.min(w, x + len), y);
        mCtx.stroke();
      }

      mCtx.fillStyle = 'rgba(28, 38, 50, 0.55)';
      mCtx.font = '700 15px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('ROADSTER · NO. 5', w * 0.195, yOff + halfH * 0.5);
    } else if (id === 'padlock') {
      // Dark forged gunmetal-iron lock shield (u <= 0.785) + antique polished brass escutcheon/collars (u > 0.785)
      const ironGrad = mCtx.createLinearGradient(0, yOff, w * 0.785, yOff + halfH);
      ironGrad.addColorStop(0, '#D4DCE4');
      ironGrad.addColorStop(0.28, '#9BA6B2');
      ironGrad.addColorStop(0.55, '#E4EBF2');
      ironGrad.addColorStop(0.82, '#75808C');
      ironGrad.addColorStop(1, '#B8C2CC');
      mCtx.fillStyle = ironGrad;
      mCtx.fillRect(0, yOff, w * 0.785, halfH);

      const brassGrad = mCtx.createLinearGradient(w * 0.785, yOff, w, yOff + halfH);
      brassGrad.addColorStop(0, '#F1D694');
      brassGrad.addColorStop(0.35, '#C89B4C');
      brassGrad.addColorStop(0.65, '#F6E1AE');
      brassGrad.addColorStop(1, '#A47832');
      mCtx.fillStyle = brassGrad;
      mCtx.fillRect(w * 0.785, yOff, w * 0.215, halfH);

      for (let i = 0; i < 420; i++) {
        const y = yOff + rand() * halfH;
        const x = rand() * w;
        const len = 30 + rand() * 140;
        mCtx.strokeStyle =
          rand() > 0.48 ? 'rgba(255, 255, 255, 0.20)' : 'rgba(26, 34, 44, 0.13)';
        mCtx.lineWidth = 0.65 + rand() * 0.9;
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(Math.min(w, x + len), y);
        mCtx.stroke();
      }

      mCtx.fillStyle = 'rgba(32, 38, 46, 0.56)';
      mCtx.font = '700 17px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('WARDED · 1896', w * 0.265, yOff + halfH * 0.34);
    } else if (id === 'saw') {
      // Tempered blue-silver blade (u <= 0.605) + warm brass spine/medallions & satin handle (u > 0.605)
      const bladeGrad = mCtx.createLinearGradient(0, yOff, w * 0.605, yOff + halfH);
      bladeGrad.addColorStop(0, '#E3EAF1');
      bladeGrad.addColorStop(0.32, '#B6C2CF');
      bladeGrad.addColorStop(0.56, '#EEF3F8');
      bladeGrad.addColorStop(0.84, '#8A97A5');
      bladeGrad.addColorStop(1, '#CDD8E2');
      mCtx.fillStyle = bladeGrad;
      mCtx.fillRect(0, yOff, w * 0.605, halfH);

      // Handle island (top-mid-right) & brass spine/medallions
      const brassGrad = mCtx.createLinearGradient(w * 0.605, yOff, w, yOff + halfH);
      brassGrad.addColorStop(0, '#EED391');
      brassGrad.addColorStop(0.42, '#C79848');
      brassGrad.addColorStop(0.75, '#F6E3B4');
      brassGrad.addColorStop(1, '#9E702B');
      mCtx.fillStyle = brassGrad;
      mCtx.fillRect(w * 0.605, yOff, w * 0.395, halfH);

      const handleGrad = mCtx.createLinearGradient(w * 0.61, yOff, w * 0.85, yOff + halfH * 0.62);
      handleGrad.addColorStop(0, '#B9804D');
      handleGrad.addColorStop(0.45, '#8F582C');
      handleGrad.addColorStop(0.78, '#C48B57');
      handleGrad.addColorStop(1, '#71401B');
      mCtx.fillStyle = handleGrad;
      mCtx.fillRect(w * 0.605, yOff, w * 0.25, halfH * 0.62);

      for (let i = 0; i < 460; i++) {
        const y = yOff + rand() * halfH;
        const x = rand() * w;
        const len = 36 + rand() * 170;
        mCtx.strokeStyle =
          rand() > 0.46 ? 'rgba(255, 255, 255, 0.21)' : 'rgba(26, 36, 48, 0.13)';
        mCtx.lineWidth = 0.65 + rand() * 0.85;
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(Math.min(w, x + len), y);
        mCtx.stroke();
      }

      mCtx.fillStyle = 'rgba(30, 40, 52, 0.56)';
      mCtx.font = '700 17px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('SHEFFIELD · CROSSCUT', w * 0.30, yOff + halfH * 0.42);
    } else if (id === 'gearbox') {
      // Machined bull gear & crank steel + warm bronze pinion
      const steelGrad = mCtx.createLinearGradient(0, yOff, w * 0.485, yOff + halfH);
      steelGrad.addColorStop(0, '#DFE7EE');
      steelGrad.addColorStop(0.32, '#AEBAC6');
      steelGrad.addColorStop(0.55, '#ECF1F6');
      steelGrad.addColorStop(0.82, '#828F9C');
      steelGrad.addColorStop(1, '#C5D0DA');
      mCtx.fillStyle = steelGrad;
      mCtx.fillRect(0, yOff, w, halfH);

      const bronzeGrad = mCtx.createLinearGradient(w * 0.485, yOff, w * 0.775, yOff + halfH * 0.55);
      bronzeGrad.addColorStop(0, '#F0D390');
      bronzeGrad.addColorStop(0.45, '#C8984B');
      bronzeGrad.addColorStop(0.75, '#F5E0AC');
      bronzeGrad.addColorStop(1, '#9E702B');
      mCtx.fillStyle = bronzeGrad;
      mCtx.fillRect(w * 0.485, yOff, w * 0.29, halfH * 0.55);

      for (let i = 0; i < 420; i++) {
        const y = yOff + rand() * halfH;
        const x = rand() * w;
        const len = 30 + rand() * 150;
        mCtx.strokeStyle =
          rand() > 0.48 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(24, 34, 46, 0.14)';
        mCtx.lineWidth = 0.65 + rand() * 0.9;
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(Math.min(w, x + len), y);
        mCtx.stroke();
      }

      mCtx.fillStyle = 'rgba(30, 40, 50, 0.55)';
      mCtx.font = '700 16px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('RATIO 16:10 · NO. 8', w * 0.25, yOff + halfH * 0.28);
    } else if (id === 'lantern') {
      // Rich burnished copper fount/chimney (u <= 0.635) + bright chrome globe/tubes/guard (u > 0.635)
      const copperGrad = mCtx.createLinearGradient(0, yOff, w * 0.635, yOff + halfH);
      copperGrad.addColorStop(0, '#F1C6A6');
      copperGrad.addColorStop(0.28, '#CE8456');
      copperGrad.addColorStop(0.54, '#F5D3BA');
      copperGrad.addColorStop(0.80, '#9E5931');
      copperGrad.addColorStop(1, '#DB996E');
      mCtx.fillStyle = copperGrad;
      mCtx.fillRect(0, yOff, w * 0.635, halfH);

      const chromeGrad = mCtx.createLinearGradient(w * 0.635, yOff, w, yOff + halfH);
      chromeGrad.addColorStop(0, '#EFF4F9');
      chromeGrad.addColorStop(0.42, '#C7D2DD');
      chromeGrad.addColorStop(0.75, '#F8FBFD');
      chromeGrad.addColorStop(1, '#A4B0BD');
      mCtx.fillStyle = chromeGrad;
      mCtx.fillRect(w * 0.635, yOff, w * 0.365, halfH);
      // Central globe glass-tin sheen
      mCtx.fillRect(w * 0.365, yOff + halfH * 0.54, w * 0.27, halfH * 0.46);

      for (let i = 0; i < 420; i++) {
        const y = yOff + rand() * halfH;
        const x = rand() * w;
        const len = 30 + rand() * 140;
        mCtx.strokeStyle =
          rand() > 0.48 ? 'rgba(255, 248, 238, 0.20)' : 'rgba(65, 36, 18, 0.12)';
        mCtx.lineWidth = 0.65 + rand() * 0.9;
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(Math.min(w, x + len), y);
        mCtx.stroke();
      }

      mCtx.fillStyle = 'rgba(56, 28, 12, 0.56)';
      mCtx.font = '700 16px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('RAILWAY · 1912', w * 0.19, yOff + halfH * 0.52);
    } else if (id === 'vise') {
      // Heavy machined cast-iron & slate steel body + bright chrome jaw inserts & Acme spindle
      const castGrad = mCtx.createLinearGradient(0, yOff, w * 0.735, yOff + halfH);
      castGrad.addColorStop(0, '#CFD8E1');
      castGrad.addColorStop(0.30, '#96A3B0');
      castGrad.addColorStop(0.56, '#DCE4EC');
      castGrad.addColorStop(0.82, '#6E7A87');
      castGrad.addColorStop(1, '#AEB9C4');
      mCtx.fillStyle = castGrad;
      mCtx.fillRect(0, yOff, w, halfH);

      const brightSteelGrad = mCtx.createLinearGradient(w * 0.455, yOff, w, yOff + halfH);
      brightSteelGrad.addColorStop(0, '#F1F6FA');
      brightSteelGrad.addColorStop(0.45, '#CCD7E2');
      brightSteelGrad.addColorStop(0.75, '#F8FBFD');
      brightSteelGrad.addColorStop(1, '#A6B3C0');
      mCtx.fillStyle = brightSteelGrad;
      // Jaw plates (mid-lower) & Acme spindle (right-lower)
      mCtx.fillRect(w * 0.455, yOff + halfH * 0.54, w * 0.545, halfH * 0.46);

      for (let i = 0; i < 480; i++) {
        const y = yOff + rand() * halfH;
        const x = rand() * w;
        const len = 34 + rand() * 160;
        mCtx.strokeStyle =
          rand() > 0.48 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(22, 32, 44, 0.14)';
        mCtx.lineWidth = 0.65 + rand() * 0.9;
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(Math.min(w, x + len), y);
        mCtx.stroke();
      }

      mCtx.fillStyle = 'rgba(28, 36, 46, 0.56)';
      mCtx.font = '700 17px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('HEAVY VISE · NO. 10', w * 0.235, yOff + halfH * 0.54);
    }
  }

  mCtx.globalCompositeOperation = 'destination-in';
  mCtx.drawImage(silhouetteCanvas, 0, 0);
  mCtx.restore();

  // Subtle satin-mirror polish glaze overlay (avoids blinding sunlight whiteout at grazing angles)
  pCtx.clearRect(0, 0, w, h);
  pCtx.save();
  pCtx.drawImage(silhouetteCanvas, 0, 0);
  pCtx.globalCompositeOperation = 'source-in';
  const sheen = pCtx.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.04)');
  sheen.addColorStop(0.28, 'rgba(255, 253, 246, 0.18)');
  sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.22)');
  sheen.addColorStop(0.75, 'rgba(255, 252, 242, 0.16)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0.04)');
  pCtx.fillStyle = sheen;
  pCtx.fillRect(0, 0, w, h);
  pCtx.restore();
}

export function buildThreeHeroModel(
  id: ObjectId,
  maxAnisotropy: number,
  enableShadows: boolean,
): HeroModelPack {
  const preparedParts =
    id === 'wrench'
      ? buildWrenchGeometries()
      : id === 'bell'
        ? buildBellGeometries()
        : id === 'bolt'
          ? buildBoltGeometries()
          : id === 'handpump'
            ? buildHandpumpGeometries()
            : id === 'bicycle'
              ? buildBicycleGeometries()
              : id === 'padlock'
                ? buildPadlockGeometries()
                : id === 'saw'
                  ? buildSawGeometries()
                  : id === 'gearbox'
                    ? buildGearboxGeometries()
                    : id === 'lantern'
                      ? buildLanternGeometries()
                      : buildViseGeometries();
  const group = new THREE.Group();
  const raycastTargets: THREE.Mesh[] = [];

  const silhouetteCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const heavySurfaceCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const { heavyMask: heavySurfaceMask, partOwnerMask } = rasterizeUvCoverage(
    preparedParts,
    silhouetteCanvas,
    heavySurfaceCanvas,
  );

  const cleanMetalCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const polishSheenCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  paintCleanMetalAtlas(id, cleanMetalCanvas, polishSheenCanvas, silhouetteCanvas);

  const seedMap: Record<ObjectId, number> = {
    wrench: 731,
    bell: 1492,
    bolt: 2153,
    handpump: 3089,
    bicycle: 4217,
    padlock: 5381,
    saw: 6197,
    gearbox: 7451,
    lantern: 8623,
    vise: 9547,
  };
  const diffCfg = getRelicDifficultyConfig(id);
  const corrosion = generateCorrosionLayersForSilhouette(
    silhouetteCanvas,
    seedMap[id],
    diffCfg.dotCount,
    heavySurfaceCanvas,
    {
      heavyMask: heavySurfaceMask,
      crustThresholdOffset: diffCfg.crustThresholdOffset,
      rustDensityBoost: diffCfg.rustDensityBoost,
      tarnishAlphaBoost: diffCfg.tarnishAlphaBoost,
    },
  );
  // Release temporary rasterization buffer immediately after corrosion mask sampling
  heavySurfaceCanvas.width = 0;
  heavySurfaceCanvas.height = 0;

  const softenMaskCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const polishMaskCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const wetGlowCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const crustCompCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const polishCompCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const albedoCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const roughnessCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const metalnessCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const bumpCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);

  // Pre-set readFrequently flags once & expose cached contexts for pixel sync & PBR updates
  const silCtx = silhouetteCanvas.getContext('2d', { willReadFrequently: true })!;
  const dotsCtx = corrosion.blackDotsCanvas.getContext('2d', { willReadFrequently: true })!;
  const tarnishCtx = corrosion.tarnishCanvas.getContext('2d', { willReadFrequently: true })!;
  const medCtx = corrosion.mediumRustCanvas.getContext('2d', { willReadFrequently: true })!;
  const crustCtx = corrosion.heavyCrustCanvas.getContext('2d', { willReadFrequently: true })!;
  const softLayerCtx = corrosion.softenedCrustCanvas.getContext('2d', {
    willReadFrequently: true,
  })!;
  const softenCtx = softenMaskCanvas.getContext('2d', { willReadFrequently: true })!;
  const polishCtx = polishMaskCanvas.getContext('2d', { willReadFrequently: true })!;
  const wetCtx = wetGlowCanvas.getContext('2d', { willReadFrequently: true })!;
  const pCompCtx = polishCompCanvas.getContext('2d')!;
  const cCompCtx = crustCompCanvas.getContext('2d')!;
  const albedoCtx = albedoCanvas.getContext('2d')!;
  const roughCtx = roughnessCanvas.getContext('2d', { willReadFrequently: true })!;
  const metalPbrCtx = metalnessCanvas.getContext('2d', { willReadFrequently: true })!;
  const bumpCtx = bumpCanvas.getContext('2d', { willReadFrequently: true })!;

  // Sample restoration grid directly from generated buffers (zero redundant 1024x1024 getImageData readbacks)
  const silAlpha = corrosion.silAlpha;
  const crustData = corrosion.crustData;
  const medData = corrosion.medData;
  const tarnishData = corrosion.tarnishData;
  const dotsData = corrosion.dotsData;

  const mask = new Uint8Array(ATLAS_GRID_W * ATLAS_GRID_H);
  const initialCrust = new Float32Array(ATLAS_GRID_W * ATLAS_GRID_H);
  const initialRust = new Float32Array(ATLAS_GRID_W * ATLAS_GRID_H);
  const initialTarnish = new Float32Array(ATLAS_GRID_W * ATLAS_GRID_H);
  const initialBlackDots = new Float32Array(ATLAS_GRID_W * ATLAS_GRID_H);
  const initialCrustAlpha = new Uint8Array(ATLAS_GRID_W * ATLAS_GRID_H);
  const initialRustAlpha = new Uint8Array(ATLAS_GRID_W * ATLAS_GRID_H);
  const initialTarnishAlpha = new Uint8Array(ATLAS_GRID_W * ATLAS_GRID_H);
  const initialBlackDotsAlpha = new Uint8Array(ATLAS_GRID_W * ATLAS_GRID_H);

  const cellW = ATLAS_SIZE / ATLAS_GRID_W;
  const cellH = ATLAS_SIZE / ATLAS_GRID_H;

  for (let gy = 0; gy < ATLAS_GRID_H; gy++) {
    const sy = Math.min(ATLAS_SIZE - 1, Math.floor((gy + 0.5) * cellH));
    const cy0 = Math.floor(gy * cellH);
    const cy1 = Math.min(ATLAS_SIZE, Math.ceil((gy + 1) * cellH));
    for (let gx = 0; gx < ATLAS_GRID_W; gx++) {
      const sx = Math.min(ATLAS_SIZE - 1, Math.floor((gx + 0.5) * cellW));
      const atlasPixelIdx = sy * ATLAS_SIZE + sx;
      const pIdx = atlasPixelIdx * 4;
      const gIdx = gy * ATLAS_GRID_W + gx;
      if (silAlpha[atlasPixelIdx] > 60) {
        mask[gIdx] = 1;
        const cA = crustData[pIdx + 3];
        const rA = medData[pIdx + 3];
        const tA = tarnishData[pIdx + 3];

        const cx0 = Math.floor(gx * cellW);
        const cx1 = Math.min(ATLAS_SIZE, Math.ceil((gx + 1) * cellW));
        let maxDotA = 0;
        for (let py = cy0; py < cy1; py++) {
          for (let px = cx0; px < cx1; px++) {
            const dA = dotsData[(py * ATLAS_SIZE + px) * 4 + 3];
            if (dA > maxDotA) maxDotA = dA;
          }
        }

        initialCrustAlpha[gIdx] = cA;
        initialRustAlpha[gIdx] = rA;
        initialTarnishAlpha[gIdx] = tA;
        initialBlackDotsAlpha[gIdx] = maxDotA;
        initialCrust[gIdx] = cA > 40 ? 1 : 0;
        initialRust[gIdx] = rA > 30 ? 1 : 0;
        initialTarnish[gIdx] = tA > 30 ? 1 : 0;
        initialBlackDots[gIdx] = maxDotA > 40 ? 1 : 0;
      }
    }
  }

  const albedoTexture = new THREE.CanvasTexture(albedoCanvas);
  albedoTexture.colorSpace = THREE.SRGBColorSpace;
  albedoTexture.anisotropy = maxAnisotropy;

  const roughnessTexture = new THREE.CanvasTexture(roughnessCanvas);
  roughnessTexture.colorSpace = THREE.NoColorSpace;

  const metalnessTexture = new THREE.CanvasTexture(metalnessCanvas);
  metalnessTexture.colorSpace = THREE.NoColorSpace;

  const bumpTexture = new THREE.CanvasTexture(bumpCanvas);
  bumpTexture.colorSpace = THREE.NoColorSpace;

  const material = new THREE.MeshPhysicalMaterial({
    map: albedoTexture,
    roughnessMap: roughnessTexture,
    metalnessMap: metalnessTexture,
    bumpMap: bumpTexture,
    bumpScale: 0.052,
    roughness: 1.0,
    metalness: 1.0,
    anisotropy: 0.22,
    specularIntensity: 0.35,
    clearcoat: 0,
    clearcoatRoughness: 1.0,
    envMapIntensity: 0.56,
  });

  const colliderPoints: Vec3Like[] = [];
  const seenColliderBuckets = new Set<string>();
  for (const part of preparedParts) {
    const mesh = new THREE.Mesh(part.geom, material);
    mesh.castShadow = enableShadows;
    mesh.receiveShadow = enableShadows;
    group.add(mesh);
    raycastTargets.push(mesh);

    const posAttr = part.geom.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const vz = posAttr.getZ(i);
      const key = `${Math.round(vx * 12)},${Math.round(vy * 12)},${Math.round(vz * 12)}`;
      if (!seenColliderBuckets.has(key)) {
        seenColliderBuckets.add(key);
        colliderPoints.push({ x: vx, y: vy, z: vz });
      }
    }
  }

  // Persistent reusable 1024x1024 backing ImageData buffers eliminate per-stroke ImageData allocations
  const fullRoughImg = roughCtx.createImageData(ATLAS_SIZE, ATLAS_SIZE);
  const fullMetalImg = metalPbrCtx.createImageData(ATLAS_SIZE, ATLAS_SIZE);
  const fullBumpImg = bumpCtx.createImageData(ATLAS_SIZE, ATLAS_SIZE);
  const fullRoughData = fullRoughImg.data;
  const fullMetalData = fullMetalImg.data;
  const fullBumpData = fullBumpImg.data;
  const baseMetalByte =
    id === 'bell' || id === 'handpump' || id === 'lantern' ? 234 : 242;
  const maxRustCover = 1 / 255;

  const writePbrRectFromArrays = (
    x0: number,
    y0: number,
    bw: number,
    bh: number,
    cArr: Uint8ClampedArray,
    mArr: Uint8ClampedArray,
    tArr: Uint8ClampedArray,
    pArr: Uint8ClampedArray | null,
    srcStridePx: number,
    srcOriginOffset: boolean,
    updateBump: boolean,
  ) => {
    for (let py = 0; py < bh; py++) {
      const ay = y0 + py;
      const brushRowWave = BRUSH_ROW_WAVES[ay];
      const srcRowBase = (srcOriginOffset ? ay * srcStridePx + x0 : py * srcStridePx) * 4;
      const atlasRowOff = ay * ATLAS_SIZE + x0;

      for (let px = 0; px < bw; px++) {
        const atlasIdx = atlasRowOff + px;
        const srcIdx = srcRowBase + px * 4;
        const dstIdx = atlasIdx * 4;

        const cA = cArr[srcIdx + 3] * maxRustCover;
        const mA = mArr[srcIdx + 3] * maxRustCover;
        const tA = tArr[srcIdx + 3] * maxRustCover;
        const pA = pArr ? pArr[srcIdx + 3] * maxRustCover : 0;

        // Matte dielectric oxide (rough ~0.96, metalness ~0.03) -> satin brushed metal (rough ~0.50) -> smooth metallic sheen (rough ~0.23) without harsh sunlight hotspots
        const oxideCover = Math.min(1, cA + mA * (1 - cA) * 0.92);
        const tarnishCover = tA * (1 - oxideCover);
        const cleanFraction = Math.max(0, 1 - oxideCover - tarnishCover * 0.85);
        const brushStreak = brushRowWave * (1 - pA);

        const cleanRough = Math.max(58, 128 + brushStreak - 68 * pA);
        const roughVal = Math.round(
          254 * oxideCover +
            188 * tarnishCover * (1 - oxideCover) +
            cleanRough * cleanFraction,
        );
        const metalVal = Math.round(
          0 * oxideCover +
            96 * tarnishCover * (1 - oxideCover) +
            (baseMetalByte - 12 + 8 * pA) * cleanFraction,
        );

        const clampedR = Math.max(58, Math.min(254, roughVal));
        const clampedM = Math.max(0, Math.min(244, metalVal));

        fullRoughData[dstIdx] = clampedR;
        fullRoughData[dstIdx + 1] = clampedR;
        fullRoughData[dstIdx + 2] = clampedR;
        fullRoughData[dstIdx + 3] = 255;

        fullMetalData[dstIdx] = clampedM;
        fullMetalData[dstIdx + 1] = clampedM;
        fullMetalData[dstIdx + 2] = clampedM;
        fullMetalData[dstIdx + 3] = 255;

        if (updateBump) {
          const medB = corrosion.medBumpData[atlasIdx] || 128;
          const crustB = corrosion.crustBumpData[atlasIdx] || medB;
          const bumpVal = Math.round(
            crustB * cA +
              medB * mA * (1 - cA) +
              128 * Math.max(0, 1 - cA - mA * (1 - cA)),
          );
          fullBumpData[dstIdx] = bumpVal;
          fullBumpData[dstIdx + 1] = bumpVal;
          fullBumpData[dstIdx + 2] = bumpVal;
          fullBumpData[dstIdx + 3] = 255;
        }
      }
    }

    roughCtx.putImageData(fullRoughImg, 0, 0, x0, y0, bw, bh);
    metalPbrCtx.putImageData(fullMetalImg, 0, 0, x0, y0, bw, bh);
    roughnessTexture.needsUpdate = true;
    metalnessTexture.needsUpdate = true;
    if (updateBump) {
      bumpCtx.putImageData(fullBumpImg, 0, 0, x0, y0, bw, bh);
      bumpTexture.needsUpdate = true;
    }
  };

  const compositeAlbedoRect = (x0: number, y0: number, bw: number, bh: number) => {
    albedoCtx.clearRect(x0, y0, bw, bh);
    albedoCtx.globalCompositeOperation = 'source-over';
    albedoCtx.drawImage(cleanMetalCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    albedoCtx.drawImage(polishCompCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    albedoCtx.drawImage(corrosion.blackDotsCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    albedoCtx.drawImage(corrosion.tarnishCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    albedoCtx.drawImage(corrosion.mediumRustCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    albedoCtx.drawImage(corrosion.heavyCrustCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    albedoCtx.drawImage(crustCompCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    albedoCtx.save();
    albedoCtx.globalCompositeOperation = 'source-atop';
    albedoCtx.drawImage(wetGlowCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    albedoCtx.restore();
    albedoTexture.needsUpdate = true;
  };

  const updateDirtyRect = (
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    opts?: { skipPbr?: boolean; skipBump?: boolean; skipPolish?: boolean },
  ) => {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(ATLAS_SIZE, Math.ceil(rx + rw));
    const y1 = Math.min(ATLAS_SIZE, Math.ceil(ry + rh));
    const bw = x1 - x0;
    const bh = y1 - y0;
    if (bw <= 0 || bh <= 0) return;

    // 1. Composite polish sheen sub-rect (skip when tool never writes polish)
    if (!opts?.skipPolish) {
      pCompCtx.clearRect(x0, y0, bw, bh);
      pCompCtx.globalCompositeOperation = 'source-over';
      pCompCtx.drawImage(polishSheenCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
      pCompCtx.globalCompositeOperation = 'destination-in';
      pCompCtx.drawImage(polishMaskCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    }

    // 2. Composite softened crust sub-rect (only where Lemon soaked softenMaskCanvas & crust remains)
    cCompCtx.clearRect(x0, y0, bw, bh);
    cCompCtx.globalCompositeOperation = 'source-over';
    cCompCtx.drawImage(corrosion.softenedCrustCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    cCompCtx.globalCompositeOperation = 'destination-in';
    cCompCtx.drawImage(softenMaskCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    cCompCtx.globalCompositeOperation = 'destination-in';
    cCompCtx.drawImage(corrosion.heavyCrustCanvas, x0, y0, bw, bh, x0, y0, bw, bh);

    // 3. Composite final albedo sub-rect
    compositeAlbedoRect(x0, y0, bw, bh);

    if (opts?.skipPbr) return;

    // 4. Synchronize per-pixel PBR roughness, metalness & optional bump in the same sub-rect
    const cArr = crustCtx.getImageData(x0, y0, bw, bh).data;
    const mArr = medCtx.getImageData(x0, y0, bw, bh).data;
    const tArr = tarnishCtx.getImageData(x0, y0, bw, bh).data;
    const pArr = polishCtx.getImageData(x0, y0, bw, bh).data;
    writePbrRectFromArrays(
      x0,
      y0,
      bw,
      bh,
      cArr,
      mArr,
      tArr,
      pArr,
      bw,
      false,
      !opts?.skipBump,
    );
  };

  const updateWetGlowRect = (rx: number, ry: number, rw: number, rh: number) => {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(ATLAS_SIZE, Math.ceil(rx + rw));
    const y1 = Math.min(ATLAS_SIZE, Math.ceil(ry + rh));
    const bw = x1 - x0;
    const bh = y1 - y0;
    if (bw <= 0 || bh <= 0) return;
    compositeAlbedoRect(x0, y0, bw, bh);
  };

  let isFirstCompose = true;
  const composeAll = () => {
    if (isFirstCompose) {
      isFirstCompose = false;
      pCompCtx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
      cCompCtx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
      compositeAlbedoRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
      writePbrRectFromArrays(
        0,
        0,
        ATLAS_SIZE,
        ATLAS_SIZE,
        crustData,
        medData,
        tarnishData,
        null,
        ATLAS_SIZE,
        true,
        true,
      );
      return;
    }
    updateDirtyRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  };
  composeAll();

  return {
    id,
    group,
    raycastTargets,
    material,
    albedoTexture,
    roughnessTexture,
    metalnessTexture,
    bumpTexture,
    silhouetteCanvas,
    cleanMetalCanvas,
    polishSheenCanvas,
    blackDotsCanvas: corrosion.blackDotsCanvas,
    tarnishCanvas: corrosion.tarnishCanvas,
    mediumRustCanvas: corrosion.mediumRustCanvas,
    heavyCrustCanvas: corrosion.heavyCrustCanvas,
    softenedCrustCanvas: corrosion.softenedCrustCanvas,
    softenMaskCanvas,
    polishMaskCanvas,
    wetGlowCanvas,
    crustCompCanvas,
    polishCompCanvas,
    albedoCanvas,
    roughnessCanvas,
    metalnessCanvas,
    bumpCanvas,
    silCtx,
    dotsCtx,
    tarnishCtx,
    medCtx,
    crustCtx,
    softLayerCtx,
    softenCtx,
    polishCtx,
    wetCtx,
    silAlpha,
    heavySurfaceMask,
    partOwnerMask,
    mask,
    initialCrust,
    initialRust,
    initialTarnish,
    initialBlackDots,
    initialCrustAlpha,
    initialRustAlpha,
    initialTarnishAlpha,
    initialBlackDotsAlpha,
    gleamOverlayAlpha: 0,
    baseCenterY:
      id === 'wrench'
        ? 0.56
        : id === 'bolt'
          ? 0.62
          : id === 'saw'
            ? 0.68
            : id === 'vise'
              ? 0.78
              : id === 'padlock' || id === 'gearbox'
                ? 0.84
                : id === 'lantern'
                  ? 0.90
                  : id === 'handpump'
                    ? 0.91
                    : id === 'bicycle'
                      ? 0.90
                      : 0.94,
    baseTiltX:
      id === 'wrench'
        ? -0.18
        : id === 'bolt'
          ? -0.16
          : id === 'saw'
            ? -0.12
            : id === 'padlock'
              ? -0.10
              : id === 'gearbox'
                ? -0.08
                : id === 'bicycle'
                  ? -0.06
                  : id === 'vise'
                    ? -0.04
                    : id === 'lantern'
                      ? 0.04
                      : 0.06,
    colliderPoints,
    updateDirtyRect,
    updateWetGlowRect,
    composeAll,
    dispose: () => {
      for (const part of preparedParts) part.geom.dispose();
      material.dispose();
      albedoTexture.dispose();
      roughnessTexture.dispose();
      metalnessTexture.dispose();
      bumpTexture.dispose();
      for (const c of [
        silhouetteCanvas,
        cleanMetalCanvas,
        polishSheenCanvas,
        corrosion.blackDotsCanvas,
        corrosion.tarnishCanvas,
        corrosion.mediumRustCanvas,
        corrosion.heavyCrustCanvas,
        corrosion.softenedCrustCanvas,
        softenMaskCanvas,
        polishMaskCanvas,
        wetGlowCanvas,
        crustCompCanvas,
        polishCompCanvas,
        albedoCanvas,
        roughnessCanvas,
        metalnessCanvas,
        bumpCanvas,
      ]) {
        c.width = 0;
        c.height = 0;
      }
    },
  };
}
