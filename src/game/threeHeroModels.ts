import * as THREE from 'three';
import {
  createCanvas,
  generateCorrosionLayersForSilhouette,
  mulberry32,
} from './objectTextures';
import { isTriangleFrontHemisphere } from './restorationLogic';
import type { ObjectId } from './types';

export const ATLAS_SIZE = 1024;
export const ATLAS_GRID_W = 128;
export const ATLAS_GRID_H = 128;

export interface HeroModelPack {
  id: ObjectId;
  group: THREE.Group;
  raycastTargets: THREE.Mesh[];
  material: THREE.MeshPhysicalMaterial;
  albedoTexture: THREE.CanvasTexture;
  roughnessTexture: THREE.CanvasTexture;
  metalnessTexture: THREE.CanvasTexture;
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
  /** 1 = broad exterior surface (full heavy crust + black dots); 0 = edge, thickness width, or inner portion (easy clean) */
  heavySurfaceMask: Uint8Array;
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
  updateDirtyRect: (x0: number, y0: number, w: number, h: number) => void;
  composeAll: () => void;
  dispose: () => void;
}

interface PreparedGeometryPart {
  geom: THREE.BufferGeometry;
  /** Per-triangle flag: 1 = primary broad exterior surface, 0 = edge/width/inner portion */
  heavyTriMask: Uint8Array;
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
    uRange: [number, number];
    easyURange?: [number, number];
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

  const minX = options.boundsX[0];
  const spanX = Math.max(0.001, options.boundsX[1] - options.boundsX[0]);
  const minY = options.boundsY[0];
  const spanY = Math.max(0.001, options.boundsY[1] - options.boundsY[0]);
  const [uMin, uMax] = options.uRange;
  const [euMin, euMax] = options.easyURange ?? [uMin, uMax];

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

    // Width/side walls stay unified on front half so sawtooth thickness triangles never split across atlas halves
    const isFront =
      zone === 'width-unfold' ? true : isTriangleFrontHemisphere(cz, fnz);

    const xyLen = Math.hypot(fnx, fny);
    const unX = xyLen > 1e-4 ? fnx / xyLen : 0;
    const unY = xyLen > 1e-4 ? fny / xyLen : 0;

    const activeUMin = zone === 'easy-column' ? euMin : uMin;
    const activeUMax = zone === 'easy-column' ? euMax : uMax;
    const activeUSpan = activeUMax - activeUMin;

    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      const rawX = pos.getX(idx);
      const rawY = pos.getY(idx);
      const rawZ = pos.getZ(idx);

      let vx = rawX;
      let vy = rawY;
      if (zone === 'width-unfold') {
        const push = 0.028 + (0.11 - rawZ) * 0.24;
        vx = rawX + unX * push;
        vy = rawY + unY * push;
      }

      const normX = Math.max(0, Math.min(1, (vx - minX) / spanX));
      const normY = Math.max(0, Math.min(1, (vy - minY) / spanY));
      const u = Math.max(
        0.025,
        Math.min(0.975, activeUMin + normX * activeUSpan),
      );
      const localV = Math.max(0.035, Math.min(0.465, 0.04 + 0.41 * normY));
      const v = isFront ? 0.5 + localV : localV;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return { geom, heavyTriMask };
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
      uRange: [0.035, 0.865],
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
      uRange: [0.035, 0.865],
      easyURange: [0.885, 0.965],
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.62 ? 'surface' : 'easy-column',
    }),
  );

  // 3. Machined adjustable jaw cheek plates (slightly thicker precision collar)
  const jawPlate = new THREE.BoxGeometry(0.46, 0.21, 0.19);
  jawPlate.translate(-1.26, 0.24, 0);
  prepared.push(
    prepareHeroPartGeometry(jawPlate, {
      boundsX: [-1.74, 1.76],
      boundsY: [-0.66, 0.66],
      uRange: [0.035, 0.865],
      easyURange: [0.885, 0.965],
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.65 ? 'surface' : 'easy-column',
    }),
  );

  const lowerJawPlate = new THREE.BoxGeometry(0.44, 0.17, 0.19);
  lowerJawPlate.translate(-1.25, -0.22, 0);
  prepared.push(
    prepareHeroPartGeometry(lowerJawPlate, {
      boundsX: [-1.74, 1.76],
      boundsY: [-0.66, 0.66],
      uRange: [0.035, 0.865],
      easyURange: [0.885, 0.965],
      classify: (_cx, _cy, _cz, _fnx, _fny, fnz) =>
        Math.abs(fnz) >= 0.65 ? 'surface' : 'easy-column',
    }),
  );

  // 4. Inner knurled worm gear & hanging eyelet bore collar (easily cleanable inner portions)
  const innerParts: THREE.BufferGeometry[] = [];
  const screwAxis = new THREE.CylinderGeometry(0.075, 0.075, 0.30, 18);
  screwAxis.rotateZ(Math.PI / 2);
  screwAxis.translate(-0.835, -0.22, 0);
  innerParts.push(screwAxis);

  for (let k = 0; k < 5; k++) {
    const knurlRing = new THREE.CylinderGeometry(0.098, 0.098, 0.026, 18);
    knurlRing.rotateZ(Math.PI / 2);
    knurlRing.translate(-0.94 + k * 0.052, -0.22, 0);
    innerParts.push(knurlRing);
  }

  const eyeCollar = new THREE.TorusGeometry(0.115, 0.026, 12, 24);
  eyeCollar.scale(1, 1, 2.2);
  eyeCollar.translate(1.38, 0, 0);
  innerParts.push(eyeCollar);

  for (const innerGeom of innerParts) {
    prepared.push(
      prepareHeroPartGeometry(innerGeom, {
        boundsX: [-1.74, 1.76],
        boundsY: [-0.66, 0.66],
        uRange: [0.885, 0.965],
        easyURange: [0.885, 0.965],
        classify: () => 'easy-column',
      }),
    );
  }

  return prepared;
}

function buildBellGeometries(): PreparedGeometryPart[] {
  const prepared: PreparedGeometryPart[] = [];

  // 1. Cast bronze foundry bell body (ordered inside-down -> lip -> outside-up so outer normals face outward)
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
      boundsY: [-1.02, 1.24],
      uRange: [0.04, 0.68],
      easyURange: [0.73, 0.965],
      classify: (cx, cy, cz, fnx, fny, fnz) => {
        const rHoriz = Math.hypot(cx, cz);
        const radialDot =
          rHoriz > 1e-4 ? (cx * fnx + cz * fnz) / rHoriz : fny;
        // Inner concave cavity OR bottom lip rim edge -> dedicated easy zone
        if (radialDot < -0.15) return 'easy-column';
        if (cy < -0.78 && fny < -0.18) return 'easy-column';
        return 'surface';
      },
    }),
  );

  // 2. Turned decorative ribs, crown yoke & interior clapper -> dedicated easy zone (no crusty crevice buildup)
  const easyBellParts: THREE.BufferGeometry[] = [];
  const ribSpecs: [number, number, number][] = [
    [0.505, 0.34, 0.026],
    [0.562, -0.05, 0.025],
    [0.822, -0.72, 0.030],
  ];
  for (const [radius, yPos, tube] of ribSpecs) {
    const rib = new THREE.TorusGeometry(radius, tube, 12, 36);
    rib.rotateX(Math.PI / 2);
    rib.translate(0, yPos, 0);
    easyBellParts.push(rib);
  }

  const hexNut = new THREE.CylinderGeometry(0.18, 0.21, 0.14, 6);
  hexNut.translate(0, 0.83, 0);
  easyBellParts.push(hexNut);

  const crownLoop = new THREE.TorusGeometry(0.18, 0.055, 14, 28);
  crownLoop.translate(0, 1.03, 0);
  easyBellParts.push(crownLoop);

  const clapperRod = new THREE.CylinderGeometry(0.032, 0.04, 1.18, 12);
  clapperRod.translate(0, -0.08, 0);
  easyBellParts.push(clapperRod);

  const clapperBall = new THREE.SphereGeometry(0.155, 20, 16);
  clapperBall.translate(0, -0.72, 0);
  easyBellParts.push(clapperBall);

  for (const g of easyBellParts) {
    prepared.push(
      prepareHeroPartGeometry(g, {
        boundsX: [-1.02, 1.02],
        boundsY: [-1.02, 1.24],
        uRange: [0.73, 0.965],
        easyURange: [0.73, 0.965],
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
): Uint8Array {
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
  return heavyMask;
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
  const rand = mulberry32(id === 'wrench' ? 1938 : 2049);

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

      // Forged recessed handle pocket & embossed typography on both sides
      const cy = yOff + halfH * 0.5;
      mCtx.fillStyle = 'rgba(72, 82, 94, 0.24)';
      mCtx.beginPath();
      mCtx.roundRect(w * 0.43, cy - 24, w * 0.29, 48, 14);
      mCtx.fill();

      mCtx.fillStyle = 'rgba(34, 42, 50, 0.55)';
      mCtx.font = '700 16px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('VANADIUM  ·  1938  ·  FORGED', w * 0.575, cy);
      mCtx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      mCtx.fillText('VANADIUM  ·  1938  ·  FORGED', w * 0.575, cy + 1.5);

      // Jaw ruler ticks
      mCtx.strokeStyle = 'rgba(36, 44, 52, 0.5)';
      mCtx.lineWidth = 1.6;
      for (let t = 0; t < 7; t++) {
        const tx = w * 0.12 + t * 14;
        mCtx.beginPath();
        mCtx.moveTo(tx, cy - 36);
        mCtx.lineTo(tx, cy - (t % 2 === 0 ? 52 : 45));
        mCtx.stroke();
      }
    } else {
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

      // Engraved foundry bell stamp centered on outer bell column (u in [0.04, 0.68])
      mCtx.fillStyle = 'rgba(65, 38, 12, 0.52)';
      mCtx.font = '700 22px "Fraunces", Georgia, serif';
      mCtx.textAlign = 'center';
      mCtx.textBaseline = 'middle';
      mCtx.fillText('FOUNDRY NO. 4', w * 0.36, yOff + halfH * 0.48);
    }
  }

  mCtx.globalCompositeOperation = 'destination-in';
  mCtx.drawImage(silhouetteCanvas, 0, 0);
  mCtx.restore();

  // Mirror polish highlight glaze overlay
  pCtx.clearRect(0, 0, w, h);
  pCtx.save();
  pCtx.drawImage(silhouetteCanvas, 0, 0);
  pCtx.globalCompositeOperation = 'source-in';
  const sheen = pCtx.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  sheen.addColorStop(0.28, 'rgba(255, 253, 246, 0.42)');
  sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.48)');
  sheen.addColorStop(0.75, 'rgba(255, 252, 242, 0.36)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0.08)');
  pCtx.fillStyle = sheen;
  pCtx.fillRect(0, 0, w, h);
  pCtx.restore();
}

export function buildThreeHeroModel(
  id: ObjectId,
  maxAnisotropy: number,
  enableShadows: boolean,
): HeroModelPack {
  const preparedParts = id === 'wrench' ? buildWrenchGeometries() : buildBellGeometries();
  const group = new THREE.Group();
  const raycastTargets: THREE.Mesh[] = [];

  const silhouetteCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const heavySurfaceCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const heavySurfaceMask = rasterizeUvCoverage(
    preparedParts,
    silhouetteCanvas,
    heavySurfaceCanvas,
  );

  const cleanMetalCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const polishSheenCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  paintCleanMetalAtlas(id, cleanMetalCanvas, polishSheenCanvas, silhouetteCanvas);

  const corrosion = generateCorrosionLayersForSilhouette(
    silhouetteCanvas,
    id === 'wrench' ? 731 : 1492,
    250,
    heavySurfaceCanvas,
  );

  const softenMaskCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const polishMaskCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const wetGlowCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const crustCompCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const polishCompCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const albedoCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const roughnessCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const metalnessCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);

  // Pre-set readFrequently flags for pixel sync & PBR updates
  const silCtx = silhouetteCanvas.getContext('2d', { willReadFrequently: true })!;
  const dotsCtx = corrosion.blackDotsCanvas.getContext('2d', { willReadFrequently: true })!;
  const tarnishCtx = corrosion.tarnishCanvas.getContext('2d', { willReadFrequently: true })!;
  const medCtx = corrosion.mediumRustCanvas.getContext('2d', { willReadFrequently: true })!;
  const crustCtx = corrosion.heavyCrustCanvas.getContext('2d', { willReadFrequently: true })!;
  softenMaskCanvas.getContext('2d', { willReadFrequently: true });
  const polishCtx = polishMaskCanvas.getContext('2d', { willReadFrequently: true })!;
  const pCompCtx = polishCompCanvas.getContext('2d')!;
  const cCompCtx = crustCompCanvas.getContext('2d')!;
  const albedoCtx = albedoCanvas.getContext('2d')!;
  const roughCtx = roughnessCanvas.getContext('2d', { willReadFrequently: true })!;
  const metalPbrCtx = metalnessCanvas.getContext('2d', { willReadFrequently: true })!;

  // Sample restoration grid from 3D UV atlas coverage
  const silData = silCtx.getImageData(0, 0, ATLAS_SIZE, ATLAS_SIZE).data;
  const crustData = crustCtx.getImageData(0, 0, ATLAS_SIZE, ATLAS_SIZE).data;
  const medData = medCtx.getImageData(0, 0, ATLAS_SIZE, ATLAS_SIZE).data;
  const tarnishData = tarnishCtx.getImageData(0, 0, ATLAS_SIZE, ATLAS_SIZE).data;
  const dotsData = dotsCtx.getImageData(0, 0, ATLAS_SIZE, ATLAS_SIZE).data;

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
      const pIdx = (sy * ATLAS_SIZE + sx) * 4;
      const gIdx = gy * ATLAS_GRID_W + gx;
      if (silData[pIdx + 3] > 60) {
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

  const material = new THREE.MeshPhysicalMaterial({
    map: albedoTexture,
    roughnessMap: roughnessTexture,
    metalnessMap: metalnessTexture,
    roughness: 1.0,
    metalness: 1.0,
    anisotropy: 0.72,
    clearcoat: 0.18,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.62,
  });

  for (const part of preparedParts) {
    const mesh = new THREE.Mesh(part.geom, material);
    mesh.castShadow = enableShadows;
    mesh.receiveShadow = enableShadows;
    group.add(mesh);
    raycastTargets.push(mesh);
  }

  const updateDirtyRect = (rx: number, ry: number, rw: number, rh: number) => {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(ATLAS_SIZE, Math.ceil(rx + rw));
    const y1 = Math.min(ATLAS_SIZE, Math.ceil(ry + rh));
    const bw = x1 - x0;
    const bh = y1 - y0;
    if (bw <= 0 || bh <= 0) return;

    // 1. Composite polish sheen sub-rect
    pCompCtx.clearRect(x0, y0, bw, bh);
    pCompCtx.globalCompositeOperation = 'source-over';
    pCompCtx.drawImage(polishSheenCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    pCompCtx.globalCompositeOperation = 'destination-in';
    pCompCtx.drawImage(polishMaskCanvas, x0, y0, bw, bh, x0, y0, bw, bh);

    // 2. Composite softened crust sub-rect
    cCompCtx.clearRect(x0, y0, bw, bh);
    cCompCtx.globalCompositeOperation = 'source-over';
    cCompCtx.drawImage(corrosion.heavyCrustCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    cCompCtx.globalCompositeOperation = 'source-atop';
    cCompCtx.drawImage(softenMaskCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
    cCompCtx.globalCompositeOperation = 'source-in';
    cCompCtx.drawImage(corrosion.softenedCrustCanvas, x0, y0, bw, bh, x0, y0, bw, bh);

    // 3. Composite final albedo sub-rect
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

    // 4. Synchronize per-pixel PBR roughness & metalness in the same sub-rect
    const cArr = crustCtx.getImageData(x0, y0, bw, bh).data;
    const mArr = medCtx.getImageData(x0, y0, bw, bh).data;
    const tArr = tarnishCtx.getImageData(x0, y0, bw, bh).data;
    const pArr = polishCtx.getImageData(x0, y0, bw, bh).data;

    const roughImg = roughCtx.createImageData(bw, bh);
    const metalImg = metalPbrCtx.createImageData(bw, bh);

    const baseMetalByte = id === 'wrench' ? 242 : 234;
    const maxRustCover = 1 / 255;

    for (let py = 0; py < bh; py++) {
      // Deterministic horizontal anisotropic brush streaks baked right into brushed-metal roughness
      const brushRowWave =
        Math.sin((y0 + py) * 1.45) * 9 + Math.sin((y0 + py) * 3.7) * 5;
      const rowOff = py * bw;

      for (let px = 0; px < bw; px++) {
        const i = rowOff + px;
        const pIdx = i * 4;
        const cA = cArr[pIdx + 3] * maxRustCover;
        const mA = mArr[pIdx + 3] * maxRustCover;
        const tA = tArr[pIdx + 3] * maxRustCover;
        const pA = pArr[pIdx + 3] * maxRustCover;

        // Matte dielectric oxide (rough ~0.96, metalness ~0.03) -> brushed anisotropic metal (rough ~0.31) -> crisp mirror reflection (rough ~0.06, metalness ~0.98)
        const oxideCover = Math.min(1, cA + mA * (1 - cA) * 0.92);
        const tarnishCover = tA * (1 - oxideCover);
        const cleanFraction = Math.max(0, 1 - oxideCover - tarnishCover * 0.85);
        const brushStreak = brushRowWave * (1 - pA);

        const cleanRough = Math.max(16, 80 + brushStreak - 64 * pA);
        const roughVal = Math.round(
          246 * oxideCover +
            174 * tarnishCover * (1 - oxideCover) +
            cleanRough * cleanFraction,
        );
        const metalVal = Math.round(
          8 * oxideCover +
            106 * tarnishCover * (1 - oxideCover) +
            (baseMetalByte + 10 * pA) * cleanFraction,
        );

        const clampedR = Math.max(16, Math.min(248, roughVal));
        const clampedM = Math.max(6, Math.min(252, metalVal));

        roughImg.data[pIdx] = clampedR;
        roughImg.data[pIdx + 1] = clampedR;
        roughImg.data[pIdx + 2] = clampedR;
        roughImg.data[pIdx + 3] = 255;

        metalImg.data[pIdx] = clampedM;
        metalImg.data[pIdx + 1] = clampedM;
        metalImg.data[pIdx + 2] = clampedM;
        metalImg.data[pIdx + 3] = 255;
      }
    }

    roughCtx.putImageData(roughImg, x0, y0);
    metalPbrCtx.putImageData(metalImg, x0, y0);

    albedoTexture.needsUpdate = true;
    roughnessTexture.needsUpdate = true;
    metalnessTexture.needsUpdate = true;
  };

  const composeAll = () => updateDirtyRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  composeAll();

  return {
    id,
    group,
    raycastTargets,
    material,
    albedoTexture,
    roughnessTexture,
    metalnessTexture,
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
    heavySurfaceMask,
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
    baseCenterY: id === 'wrench' ? 0.56 : 0.78,
    baseTiltX: id === 'wrench' ? -0.18 : 0.14,
    updateDirtyRect,
    composeAll,
    dispose: () => {
      for (const part of preparedParts) part.geom.dispose();
      material.dispose();
      albedoTexture.dispose();
      roughnessTexture.dispose();
      metalnessTexture.dispose();
    },
  };
}
