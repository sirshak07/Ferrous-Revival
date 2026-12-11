import * as THREE from 'three';
import { createCanvas, makeNoise2D, mulberry32 } from './objectTextures';
import {
  computeHeroFulcrumWorldTransform,
  getHeroFulcrumSpec,
  getStandLayoutMetrics,
  type Vec3Like,
} from './restorationLogic';
import type { ObjectId } from './types';

export interface WorkbenchStage {
  root: THREE.Group;
  contactShadowMesh: THREE.Mesh;
  contactShadowMat: THREE.MeshBasicMaterial;
  trayTargetWorldPos: THREE.Vector3;
  boardTopY: number;
  boardMinX: number;
  boardMaxX: number;
  boardMinZ: number;
  boardMaxZ: number;
  physicalBoardMinX: number;
  physicalBoardMaxX: number;
  physicalBoardMinZ: number;
  physicalBoardMaxZ: number;
  platterTopY: number;
  platterRadius: number;
  setStandForObject: (id: ObjectId) => void;
  setStandYaw: (yaw: number) => void;
  setCradlePose: (extraHeight: number, rollZ: number, plinthLift?: number) => void;
  setFulcrumPose: (
    id: ObjectId,
    heroPos: Vec3Like,
    heroScale: number,
    heroRx: number,
    heroRy: number,
    heroRz: number,
  ) => void;
  setCompactMobile: (isMobile: boolean) => void;
  dispose: () => void;
}

function createRoughCounterTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const mapCanvas = createCanvas(size, size);
  const bumpCanvas = createCanvas(size, size);
  const roughCanvas = createCanvas(size, size);
  const mCtx = mapCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  const mImg = mCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const nMacro = makeNoise2D(4109, 16);
  const nMeso = makeNoise2D(902, 32);
  const nFine = makeNoise2D(1777, 64);
  const nGrit = makeNoise2D(2903, 128);
  const rand = mulberry32(5521);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      // Seamless multi-octave mottled mineral/plaster roughness with gentle diagonal flow
      const macro = nMacro((u + v * 0.5) * 16, (v - u * 0.5) * 16);
      const meso = nMeso((u * 2 + v) * 32, (v * 2 - u) * 32);
      const fine = nFine(u * 128, v * 128);
      const grit = nGrit(u * 256, v * 256);
      const micro = rand();

      // Combine into organic blotches + speckled pits matching the warm tan-beige reference swatch
      const blotch = smoothstep(0.24, 0.78, macro * 0.48 + meso * 0.34 + fine * 0.18);
      const speck = smoothstep(0.50, 0.82, fine * 0.50 + grit * 0.50);
      const pit = micro < 0.11 ? (0.11 - micro) * 2.4 : 0;

      // Rich warm sandy-tan base (#d0b692) -> mottled tan blotches (#a5845d) -> dark mineral specks (#8b6c48)
      const shade = blotch * 0.68 + speck * 0.32;
      const r = 208 - shade * 62 - pit * 26 + (micro - 0.5) * 10;
      const g = 181 - shade * 66 - pit * 24 + (micro - 0.5) * 9;
      const b = 146 - shade * 64 - pit * 21 + (micro - 0.5) * 8;

      mImg.data[idx] = Math.max(104, Math.min(220, Math.round(r)));
      mImg.data[idx + 1] = Math.max(82, Math.min(195, Math.round(g)));
      mImg.data[idx + 2] = Math.max(58, Math.min(162, Math.round(b)));
      mImg.data[idx + 3] = 255;

      // Tactile surface relief: darker mottled crevices sit recessed, mineral grains stand raised
      const bv = Math.max(
        16,
        Math.min(
          244,
          Math.round(142 - blotch * 68 + (grit - 0.5) * 92 - pit * 85 + (micro - 0.5) * 32),
        ),
      );
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      // High matte mineral roughness across the countertop (215..253 -> 0.84..0.99)
      const rv = Math.max(214, Math.min(254, Math.round(226 + shade * 24 + (micro - 0.5) * 12)));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  mCtx.putImageData(mImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(mapCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(7.5, 5);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(7.5, 5);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(7.5, 5);

  return { map, bumpMap, roughnessMap };
}

function createHardwoodBoardTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(7731);
  const noise = makeNoise2D(312, 64);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#9E6A3E');
  grad.addColorStop(0.5, '#88562F');
  grad.addColorStop(1, '#6E4221');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const strips = 8;
  const stripH = h / strips;
  for (let s = 0; s < strips; s++) {
    const sy = s * stripH;
    const shift = (rand() - 0.5) * 0.08;
    ctx.fillStyle =
      shift > 0
        ? `rgba(255, 224, 185, ${shift})`
        : `rgba(55, 28, 10, ${Math.abs(shift)})`;
    ctx.fillRect(0, sy, w, stripH);

    for (let k = 0; k < 14; k++) {
      const ly = sy + rand() * stripH;
      ctx.strokeStyle =
        rand() > 0.45 ? 'rgba(68, 37, 16, 0.12)' : 'rgba(248, 214, 172, 0.09)';
      ctx.lineWidth = 0.8 + rand() * 1.5;
      ctx.beginPath();
      ctx.moveTo(0, ly);
      for (let x = 0; x <= w; x += 24) {
        const wv = (noise(x * 0.02 + s * 3, ly * 0.05) - 0.5) * 5;
        ctx.lineTo(x, ly + wv);
      }
      ctx.stroke();
    }

    if (s > 0) {
      ctx.fillStyle = 'rgba(54, 28, 12, 0.16)';
      ctx.fillRect(0, sy, w, 1.2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCurbStoneTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(918);

  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#C7B8A5');
  g.addColorStop(0.5, '#A99781');
  g.addColorStop(1, '#7D6C58');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 420; i++) {
    ctx.fillStyle =
      rand() > 0.5 ? 'rgba(255, 248, 238, 0.16)' : 'rgba(42, 28, 16, 0.18)';
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 4, 1 + rand() * 1.6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    12,
    size * 0.5,
    size * 0.5,
    size * 0.48,
  );
  g.addColorStop(0, 'rgba(18, 9, 4, 0.52)');
  g.addColorStop(0.48, 'rgba(22, 11, 5, 0.28)');
  g.addColorStop(1, 'rgba(22, 11, 5, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createSalvageBedTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(6143);
  const noise = makeNoise2D(821, 64);

  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#171514');
  g.addColorStop(0.5, '#1e1a18');
  g.addColorStop(1, '#141110');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Gritty oil stains, iron-oxide dust pockets, and dark steel bin wear
  const img = ctx.getImageData(0, 0, w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const n1 = noise(x * 0.035, y * 0.035);
      const n2 = noise(x * 0.14 + 11.3, y * 0.14 + 7.7);
      const speck = rand();
      const rustDust = smoothstep(0.52, 0.85, n1) * 28;
      const r = 20 + n2 * 15 + rustDust * 1.15 + (speck - 0.5) * 10;
      const gCol = 18 + n2 * 12 + rustDust * 0.52 + (speck - 0.5) * 8;
      const b = 17 + n2 * 10 + rustDust * 0.30 + (speck - 0.5) * 7;
      img.data[idx] = Math.max(8, Math.min(72, Math.round(r)));
      img.data[idx + 1] = Math.max(7, Math.min(52, Math.round(gCol)));
      img.data[idx + 2] = Math.max(6, Math.min(44, Math.round(b)));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle ribbed tray channels & workshop tool scratches
  for (let i = 0; i < 70; i++) {
    ctx.strokeStyle =
      rand() > 0.55 ? 'rgba(84, 52, 32, 0.14)' : 'rgba(10, 9, 8, 0.32)';
    ctx.lineWidth = 1 + rand() * 1.8;
    ctx.beginPath();
    const y0 = rand() * h;
    ctx.moveTo(rand() * w, y0);
    ctx.lineTo(rand() * w, y0 + (rand() - 0.5) * 18);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  return tex;
}

function createPileRustTextures(
  seed: number,
  variant: 'partial' | 'medium' | 'heavy',
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 256;
  const mapCanvas = createCanvas(size, size);
  const bumpCanvas = createCanvas(size, size);
  const mCtx = mapCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const mImg = mCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  const nMacro = makeNoise2D(seed + 13, 32);
  const nMeso = makeNoise2D(seed + 47, 48);
  const nFine = makeNoise2D(seed + 89, 64);
  const nScale = makeNoise2D(seed + 157, 32);
  const rand = mulberry32(seed + 211);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const fbm =
        nMacro(x * 0.032, y * 0.032) * 0.52 +
        nMeso(x * 0.085, y * 0.085) * 0.30 +
        nFine(x * 0.24, y * 0.24) * 0.18;
      const scale = nScale(x * 0.06 + 4.1, y * 0.06 + 8.3);
      const grit = (rand() - 0.5) * 14;

      // Base oxidized maroon-slate scale & espresso-umber crust tones (matching natural rusted iron)
      const flakeMask = smoothstep(0.38, 0.72, fbm);
      const ochreBloom = smoothstep(0.60, 0.86, scale * 0.65 + fbm * 0.35);
      const hollow = smoothstep(0.42, 0.18, fbm);

      let r: number;
      let gr: number;
      let b: number;
      let bump: number;

      if (variant === 'heavy') {
        // Deep flaky maroon-taupe oxide plates + espresso pits + muted ochre edges
        r = 74 + flakeMask * 44 - hollow * 30 + ochreBloom * 48 + grit;
        gr = 44 + flakeMask * 24 - hollow * 20 + ochreBloom * 28 + grit * 0.65;
        b = 40 + flakeMask * 18 - hollow * 16 + ochreBloom * 8 + grit * 0.55;
        bump = 120 + flakeMask * 72 - hollow * 58 + ochreBloom * 22 + grit * 1.4;
      } else if (variant === 'medium') {
        // Burnt sienna / weathered terracotta iron oxide with dark crust seams & soft ochre dust
        r = 98 + flakeMask * 52 - hollow * 32 + ochreBloom * 44 + grit;
        gr = 54 + flakeMask * 28 - hollow * 20 + ochreBloom * 30 + grit * 0.65;
        b = 38 + flakeMask * 18 - hollow * 14 + ochreBloom * 10 + grit * 0.5;
        bump = 118 + flakeMask * 62 - hollow * 45 + ochreBloom * 18 + grit * 1.2;
      } else {
        // Partial rust: dark gunmetal steel (fbm < 0.48) creeping into burnt iron-oxide patches
        const rustCoverage = smoothstep(0.42, 0.62, fbm * 0.75 + scale * 0.25);
        const steelR = 88 + nFine(x * 0.18, y * 0.04) * 26 + grit * 0.5;
        const steelG = 91 + nFine(x * 0.18, y * 0.04) * 26 + grit * 0.5;
        const steelB = 96 + nFine(x * 0.18, y * 0.04) * 26 + grit * 0.5;

        const rustR = 114 + ochreBloom * 46 - hollow * 24 + grit;
        const rustG = 58 + ochreBloom * 28 - hollow * 16 + grit * 0.6;
        const rustB = 34 + ochreBloom * 10 - hollow * 10 + grit * 0.4;

        r = steelR * (1 - rustCoverage) + rustR * rustCoverage;
        gr = steelG * (1 - rustCoverage) + rustG * rustCoverage;
        b = steelB * (1 - rustCoverage) + rustB * rustCoverage;
        bump = 110 + rustCoverage * (45 + flakeMask * 38) + grit;
      }

      mImg.data[idx] = Math.max(22, Math.min(205, Math.round(r)));
      mImg.data[idx + 1] = Math.max(16, Math.min(148, Math.round(gr)));
      mImg.data[idx + 2] = Math.max(14, Math.min(132, Math.round(b)));
      mImg.data[idx + 3] = 255;

      const bv = Math.max(20, Math.min(240, Math.round(bump)));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  mCtx.putImageData(mImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(mapCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

function createBrushedMetalTextures(seed: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 256;
  const cMap = createCanvas(size, size);
  const cRough = createCanvas(size, size);
  const mCtx = cMap.getContext('2d')!;
  const rCtx = cRough.getContext('2d')!;
  const mImg = mCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const nGrain = makeNoise2D(seed + 19, 64);
  const rand = mulberry32(seed + 71);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const streak = nGrain(x * 0.03, y * 0.42);
      const smudge = nGrain(x * 0.07 + 5, y * 0.07 + 9);
      const val = Math.max(145, Math.min(242, Math.round(188 + streak * 34 + (rand() - 0.5) * 12)));
      mImg.data[idx] = val;
      mImg.data[idx + 1] = val;
      mImg.data[idx + 2] = Math.min(248, val + 4);
      mImg.data[idx + 3] = 255;

      const rv = Math.max(40, Math.min(185, Math.round(78 + smudge * 65 + (1 - streak) * 28)));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  mCtx.putImageData(mImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(cRough);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  return { map, roughnessMap };
}

function createTarnishedSteelTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const nPatina = makeNoise2D(519, 48);
  const rand = mulberry32(842);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const p = nPatina(x * 0.07, y * 0.07);
      const streak = nPatina(x * 0.03, y * 0.35);
      const g = rand();
      const rustSpot = smoothstep(0.58, 0.85, p) * 55;
      const base = 92 + streak * 38 + (g - 0.5) * 14;
      img.data[idx] = Math.max(38, Math.min(185, Math.round(base + rustSpot * 0.72)));
      img.data[idx + 1] = Math.max(36, Math.min(176, Math.round(base - rustSpot * 0.20)));
      img.data[idx + 2] = Math.max(34, Math.min(174, Math.round(base - rustSpot * 0.42)));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function mergeGeometriesSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let vOff = 0;
  for (let gi = 0; gi < nonIndexed.length; gi++) {
    const g = nonIndexed[gi];
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const i3 = (vOff + i) * 3;
      const i2 = (vOff + i) * 2;
      positions[i3] = pos.getX(i);
      positions[i3 + 1] = pos.getY(i);
      positions[i3 + 2] = pos.getZ(i);
      normals[i3] = norm.getX(i);
      normals[i3 + 1] = norm.getY(i);
      normals[i3 + 2] = norm.getZ(i);
      uvs[i2] = uv ? uv.getX(i) : pos.getX(i) * 1.5 + 0.5;
      uvs[i2 + 1] = uv ? uv.getY(i) : pos.getY(i) * 1.5 + 0.5;
    }
    vOff += pos.count;
    if (g !== geos[gi]) g.dispose();
  }
  for (const g of geos) g.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.center();
  return merged;
}

function createMiniatureWrenchGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.34, 0.085);
  s.quadraticCurveTo(-0.21, 0.165, -0.06, 0.068);
  s.lineTo(0.28, 0.064);
  s.quadraticCurveTo(0.39, 0.105, 0.43, 0);
  s.quadraticCurveTo(0.39, -0.105, 0.28, -0.064);
  s.lineTo(-0.06, -0.068);
  s.quadraticCurveTo(-0.21, -0.165, -0.34, -0.085);
  s.lineTo(-0.34, -0.036);
  s.lineTo(-0.20, -0.036);
  s.lineTo(-0.20, 0.036);
  s.lineTo(-0.34, 0.036);
  s.closePath();

  const hole = new THREE.Path();
  hole.absarc(0.33, 0, 0.042, 0, Math.PI * 2, true);
  s.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

function createMiniatureAdjustableWrenchGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.38, 0.12);
  s.quadraticCurveTo(-0.22, 0.19, -0.08, 0.07);
  s.lineTo(0.34, 0.052);
  s.quadraticCurveTo(0.42, 0.045, 0.42, 0);
  s.quadraticCurveTo(0.42, -0.045, 0.34, -0.052);
  s.lineTo(-0.08, -0.072);
  s.quadraticCurveTo(-0.20, -0.15, -0.36, -0.08);
  s.lineTo(-0.36, -0.028);
  s.lineTo(-0.22, -0.028);
  s.lineTo(-0.22, 0.048);
  s.lineTo(-0.38, 0.048);
  s.closePath();

  const hangHole = new THREE.Path();
  hangHole.absarc(0.36, 0, 0.024, 0, Math.PI * 2, true);
  s.holes.push(hangHole);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

function createMiniaturePliersGeometry(): THREE.BufferGeometry {
  const h1 = new THREE.Shape();
  h1.moveTo(-0.36, 0.02);
  h1.lineTo(-0.12, 0.075);
  h1.quadraticCurveTo(0.05, 0.095, 0.38, 0.125);
  h1.quadraticCurveTo(0.43, 0.115, 0.41, 0.075);
  h1.quadraticCurveTo(0.12, 0.035, -0.09, 0.015);
  h1.lineTo(-0.36, -0.005);
  h1.closePath();

  const h2 = new THREE.Shape();
  h2.moveTo(-0.36, -0.02);
  h2.lineTo(-0.12, -0.075);
  h2.quadraticCurveTo(0.05, -0.095, 0.38, -0.125);
  h2.quadraticCurveTo(0.43, -0.115, 0.41, -0.075);
  h2.quadraticCurveTo(0.12, -0.035, -0.09, -0.015);
  h2.lineTo(-0.36, 0.005);
  h2.closePath();

  const opts = {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.009,
    bevelSegments: 1,
    curveSegments: 4,
  };
  const g1 = new THREE.ExtrudeGeometry(h1, opts);
  const g2 = new THREE.ExtrudeGeometry(h2, opts);
  const pivot = new THREE.CylinderGeometry(0.062, 0.062, 0.08, 10);
  pivot.rotateX(Math.PI / 2);
  pivot.translate(-0.10, 0, 0.025);
  const merged = mergeGeometriesSimple([g1, g2, pivot]);
  merged.rotateX(-Math.PI / 2);
  merged.center();
  return merged;
}

function createMiniatureScrewdriverGeometry(): THREE.BufferGeometry {
  const handlePts = [
    new THREE.Vector2(0.0, -0.34),
    new THREE.Vector2(0.055, -0.33),
    new THREE.Vector2(0.078, -0.22),
    new THREE.Vector2(0.065, -0.12),
    new THREE.Vector2(0.074, -0.02),
    new THREE.Vector2(0.044, 0.02),
    new THREE.Vector2(0.022, 0.03),
    new THREE.Vector2(0.020, 0.32),
    new THREE.Vector2(0.026, 0.37),
    new THREE.Vector2(0.0, 0.38),
  ];
  const geo = new THREE.LatheGeometry(handlePts, 10);
  geo.rotateZ(-Math.PI / 2);
  geo.center();
  return geo;
}

function createMiniatureHammerGeometry(): THREE.BufferGeometry {
  const handle = new THREE.CylinderGeometry(0.034, 0.042, 0.72, 8);
  const head = new THREE.BoxGeometry(0.32, 0.11, 0.11);
  head.translate(0.02, 0.31, 0);
  const peen = new THREE.CylinderGeometry(0.055, 0.042, 0.08, 8);
  peen.rotateZ(Math.PI / 2);
  peen.translate(-0.15, 0.31, 0);
  const merged = mergeGeometriesSimple([handle, head, peen]);
  merged.rotateX(-Math.PI / 2);
  merged.center();
  return merged;
}

function createMiniatureBoltGeometry(): THREE.BufferGeometry {
  const head = new THREE.CylinderGeometry(0.145, 0.145, 0.095, 6);
  head.translate(0, 0.22, 0);
  const shank = new THREE.CylinderGeometry(0.075, 0.075, 0.42, 10);
  shank.translate(0, -0.02, 0);
  const collar = new THREE.CylinderGeometry(0.11, 0.11, 0.03, 10);
  collar.translate(0, 0.16, 0);
  const merged = mergeGeometriesSimple([head, shank, collar]);
  merged.rotateZ(Math.PI / 2);
  merged.center();
  return merged;
}

function createMiniatureSocketGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.045, -0.18),
    new THREE.Vector2(0.105, -0.18),
    new THREE.Vector2(0.105, -0.04),
    new THREE.Vector2(0.092, -0.02),
    new THREE.Vector2(0.092, 0.18),
    new THREE.Vector2(0.045, 0.18),
    new THREE.Vector2(0.045, -0.18),
  ];
  const geo = new THREE.LatheGeometry(pts, 12);
  geo.rotateZ(Math.PI / 2);
  geo.center();
  return geo;
}

function createMiniatureGearGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const teeth = 8;
  const rOut = 0.22;
  const rIn = 0.16;
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i * Math.PI) / teeth;
    const r = i % 2 === 0 ? rOut : rIn;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();

  const bore = new THREE.Path();
  bore.absarc(0, 0, 0.068, 0, Math.PI * 2, true);
  s.holes.push(bore);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

function createMiniatureHexNutGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const x = Math.cos(a) * 0.16;
    const y = Math.sin(a) * 0.16;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  const bore = new THREE.Path();
  bore.absarc(0, 0, 0.072, 0, Math.PI * 2, true);
  s.holes.push(bore);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.01,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

function createMiniatureValveWheelGeometry(): THREE.BufferGeometry {
  const rim = new THREE.TorusGeometry(0.18, 0.032, 7, 16);
  const spoke1 = new THREE.CylinderGeometry(0.018, 0.018, 0.34, 6);
  const spoke2 = new THREE.CylinderGeometry(0.018, 0.018, 0.34, 6);
  spoke2.rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.055, 0.055, 0.07, 10);
  hub.rotateX(Math.PI / 2);
  const merged = mergeGeometriesSimple([rim, spoke1, spoke2, hub]);
  merged.rotateX(-Math.PI / 2);
  merged.center();
  return merged;
}

function createMiniatureBellGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.01, 0.22),
    new THREE.Vector2(0.08, 0.2),
    new THREE.Vector2(0.11, 0.08),
    new THREE.Vector2(0.16, -0.06),
    new THREE.Vector2(0.22, -0.18),
    new THREE.Vector2(0.18, -0.18),
    new THREE.Vector2(0.02, 0.14),
  ];
  const geo = new THREE.LatheGeometry(pts, 12);
  geo.rotateZ(Math.PI * 0.44);
  geo.center();
  return geo;
}

/**
 * Builds the 3D workshop workbench stage:
 * - Warm oak countertop
 * - Chamfered hardwood restoration board with brass corner pins
 * - Concrete/stone backsplash curb
 * - Dark rear hardware trough overflowing with shiny, rust-free 3D chrome & brass tools
 * - Soft contact shadow disc underneath the 3D hero item
 */
export function buildWorkbenchStage(
  maxAnisotropy: number,
  enableShadows: boolean,
): WorkbenchStage {
  const root = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  // 1. Rough mottled sandstone/plaster workshop countertop sitting under the hardwood board
  const counterTextures = createRoughCounterTextures();
  counterTextures.map.anisotropy = maxAnisotropy;
  counterTextures.bumpMap.anisotropy = maxAnisotropy;
  disposables.push(
    counterTextures.map,
    counterTextures.bumpMap,
    counterTextures.roughnessMap,
  );

  const counterGeo = new THREE.BoxGeometry(24, 0.3, 16);
  const counterMat = new THREE.MeshStandardMaterial({
    map: counterTextures.map,
    bumpMap: counterTextures.bumpMap,
    bumpScale: 0.055,
    roughnessMap: counterTextures.roughnessMap,
    roughness: 0.98,
    metalness: 0.01,
    envMapIntensity: 0.30,
  });
  const counterMesh = new THREE.Mesh(counterGeo, counterMat);
  counterMesh.position.set(0, -0.65, 1.6);
  counterMesh.receiveShadow = enableShadows;
  root.add(counterMesh);
  disposables.push(counterGeo, counterMat);

  // 2. Compact, chunky chamfered hardwood restoration board positioned lower & slightly forward
  const boardTex = createHardwoodBoardTexture();
  boardTex.anisotropy = maxAnisotropy;
  disposables.push(boardTex);

  const boardW = 4.30;
  const boardD = 2.48;
  const boardCenterZ = 0.56;
  const cornerR = 0.18;
  const boardShape = new THREE.Shape();
  const hw = boardW * 0.5;
  const hd = boardD * 0.5;
  boardShape.moveTo(-hw + cornerR, -hd);
  boardShape.lineTo(hw - cornerR, -hd);
  boardShape.quadraticCurveTo(hw, -hd, hw, -hd + cornerR);
  boardShape.lineTo(hw, hd - cornerR);
  boardShape.quadraticCurveTo(hw, hd, hw - cornerR, hd);
  boardShape.lineTo(-hw + cornerR, hd);
  boardShape.quadraticCurveTo(-hw, hd, -hw, hd - cornerR);
  boardShape.lineTo(-hw, -hd + cornerR);
  boardShape.quadraticCurveTo(-hw, -hd, -hw + cornerR, -hd);

  const boardGeo = new THREE.ExtrudeGeometry(boardShape, {
    depth: 0.17,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.04,
    bevelSegments: 3,
    curveSegments: 10,
  });
  boardGeo.rotateX(-Math.PI / 2);

  // Normalize planar XZ UVs so wood grain runs cleanly horizontally across the board
  const bPos = boardGeo.attributes.position;
  const bUv = boardGeo.attributes.uv;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i);
    const z = bPos.getZ(i);
    bUv.setXY(i, (x + hw) / boardW, 1 - (z + hd) / boardD);
  }
  bUv.needsUpdate = true;

  const boardMat = new THREE.MeshStandardMaterial({
    map: boardTex,
    roughness: 0.68,
    metalness: 0.04,
  });
  const boardGroup = new THREE.Group();
  boardGroup.position.set(0, 0, boardCenterZ);
  root.add(boardGroup);

  const boardMesh = new THREE.Mesh(boardGeo, boardMat);
  boardMesh.position.set(0, -0.50, 0);
  boardMesh.receiveShadow = enableShadows;
  boardMesh.castShadow = enableShadows;
  boardGroup.add(boardMesh);
  disposables.push(boardGeo, boardMat);

  const boardTopY = -0.265;
  const boardMinX = -hw + 0.24;
  const boardMaxX = hw - 0.24;
  const boardMinZ = boardCenterZ - hd + 0.22;
  const boardMaxZ = boardCenterZ + hd - 0.22;

  // Four flush brass corner pins on the board
  const pinGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.02, 16);
  const pinMat = new THREE.MeshStandardMaterial({
    color: 0xdcb463,
    roughness: 0.25,
    metalness: 0.9,
  });
  disposables.push(pinGeo, pinMat);

  const pinOffsets: [number, number][] = [
    [-hw + 0.24, -hd + 0.22],
    [hw - 0.24, -hd + 0.22],
    [-hw + 0.24, hd - 0.22],
    [hw - 0.24, hd - 0.22],
  ];
  for (const [px, pz] of pinOffsets) {
    const pin = new THREE.Mesh(pinGeo, pinMat);
    pin.position.set(px, boardTopY + 0.004, pz);
    boardGroup.add(pin);
  }

  // 3. Soft contact shadow disc projected onto the lower cutting board directly beneath the stand & relic
  const shadowTex = createSoftShadowTexture();
  disposables.push(shadowTex);
  const contactShadowGeo = new THREE.PlaneGeometry(3.15, 1.82);
  contactShadowGeo.rotateX(-Math.PI / 2);
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  });
  const contactShadowMesh = new THREE.Mesh(contactShadowGeo, contactShadowMat);
  contactShadowMesh.position.set(0, boardTopY + 0.005, 0.16);
  root.add(contactShadowMesh);
  disposables.push(contactShadowGeo, contactShadowMat);

  // 3b. Grounded cast-iron & brushed-brass rotary workshop turntable stand sitting flush on boardTopY
  const standRoot = new THREE.Group();
  standRoot.position.set(0, boardTopY, 0.16);
  root.add(standRoot);

  const castIronMat = new THREE.MeshStandardMaterial({
    color: 0x262b31,
    roughness: 0.72,
    metalness: 0.48,
  });
  const standBrassMat = new THREE.MeshStandardMaterial({
    color: 0xd4ad57,
    roughness: 0.28,
    metalness: 0.9,
  });
  const leatherPadMat = new THREE.MeshStandardMaterial({
    color: 0x4b2f1d,
    roughness: 0.86,
    metalness: 0.04,
  });
  disposables.push(castIronMat, standBrassMat, leatherPadMat);

  // Heavy lower cast-iron stepped base (flush bottom at local y = 0 -> world boardTopY)
  const standBaseGeo = new THREE.CylinderGeometry(0.68, 0.74, 0.046, 36);
  const standBaseMesh = new THREE.Mesh(standBaseGeo, castIronMat);
  standBaseMesh.position.y = 0.023;
  standBaseMesh.castShadow = enableShadows;
  standBaseMesh.receiveShadow = enableShadows;
  standRoot.add(standBaseMesh);

  // Rotating brass turntable platter & degree dial ring
  const standRotateGroup = new THREE.Group();
  standRoot.add(standRotateGroup);

  const platterGeo = new THREE.CylinderGeometry(0.58, 0.62, 0.028, 36);
  const platterMesh = new THREE.Mesh(platterGeo, standBrassMat);
  platterMesh.position.y = 0.06;
  platterMesh.castShadow = enableShadows;
  platterMesh.receiveShadow = enableShadows;
  standRotateGroup.add(platterMesh);

  const padRingGeo = new THREE.CylinderGeometry(0.50, 0.50, 0.014, 32);
  const padRingMesh = new THREE.Mesh(padRingGeo, leatherPadMat);
  padRingMesh.position.y = 0.081;
  padRingMesh.receiveShadow = enableShadows;
  standRotateGroup.add(padRingMesh);
  disposables.push(standBaseGeo, platterGeo, padRingGeo);

  // Four brass alignment index pegs around turntable collar so slow turns read tactilely
  const pegGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.016, 10);
  disposables.push(pegGeo);
  for (let p = 0; p < 4; p++) {
    const a = (p * Math.PI) / 2;
    const peg = new THREE.Mesh(pegGeo, standBrassMat);
    peg.position.set(Math.cos(a) * 0.54, 0.076, Math.sin(a) * 0.54);
    standRotateGroup.add(peg);
  }

  // Articulated world-space telescoping gimbal fulcrum rig attached from rotary platter center
  // directly to each relic's live underside anchor (zero non-uniform scale shearing when tilted)
  const chromeRodMat = new THREE.MeshStandardMaterial({
    color: 0xbcc5ce,
    roughness: 0.24,
    metalness: 0.92,
  });
  disposables.push(chromeRodMat);

  const fulcrumRigGroup = new THREE.Group();
  root.add(fulcrumRigGroup);

  const pivotBallGeo = new THREE.SphereGeometry(0.095, 20, 16);
  const basePivotBall = new THREE.Mesh(pivotBallGeo, standBrassMat);
  basePivotBall.castShadow = enableShadows;
  fulcrumRigGroup.add(basePivotBall);

  const knuckleBallGeo = new THREE.SphereGeometry(0.084, 20, 16);
  const knuckleBallMesh = new THREE.Mesh(knuckleBallGeo, standBrassMat);
  knuckleBallMesh.castShadow = enableShadows;
  fulcrumRigGroup.add(knuckleBallMesh);

  const armGroup = new THREE.Group();
  fulcrumRigGroup.add(armGroup);

  const lowerSleeveGeo = new THREE.CylinderGeometry(0.084, 0.114, 1, 20);
  lowerSleeveGeo.translate(0, 0.5, 0);
  const lowerSleeveMesh = new THREE.Mesh(lowerSleeveGeo, castIronMat);
  lowerSleeveMesh.castShadow = enableShadows;
  armGroup.add(lowerSleeveMesh);

  const armCollarGeo = new THREE.CylinderGeometry(0.102, 0.102, 0.044, 20);
  const armCollarMesh = new THREE.Mesh(armCollarGeo, standBrassMat);
  armCollarMesh.castShadow = enableShadows;
  armGroup.add(armCollarMesh);

  const upperRodGeo = new THREE.CylinderGeometry(0.056, 0.064, 1, 18);
  upperRodGeo.translate(0, 0.5, 0);
  const upperRodMesh = new THREE.Mesh(upperRodGeo, chromeRodMat);
  upperRodMesh.castShadow = enableShadows;
  armGroup.add(upperRodMesh);

  // Item-fitted mount head group oriented identically to the hero item, with contact surface at local y = 0
  const mountHeadGroup = new THREE.Group();
  mountHeadGroup.rotation.order = 'XYZ';
  fulcrumRigGroup.add(mountHeadGroup);

  // 1) Cradle head (for Wrench, Bolt, Saw, Gearbox)
  const cradleHeadGroup = new THREE.Group();
  mountHeadGroup.add(cradleHeadGroup);

  const saddleBarGeo = new THREE.BoxGeometry(0.22, 0.036, 0.21);
  const saddleBar = new THREE.Mesh(saddleBarGeo, castIronMat);
  saddleBar.position.y = -0.018;
  saddleBar.castShadow = enableShadows;
  cradleHeadGroup.add(saddleBar);

  const wallGeo = new THREE.BoxGeometry(0.22, 0.095, 0.028);
  const frontWall = new THREE.Mesh(wallGeo, leatherPadMat);
  frontWall.position.set(0, 0.028, 0.095);
  const backWall = new THREE.Mesh(wallGeo, leatherPadMat);
  backWall.position.set(0, 0.028, -0.095);
  cradleHeadGroup.add(frontWall, backWall);

  // 2) Sleek plinth collar head (for Handpump, Bell, Padlock, Lantern, Vise)
  const plinthHeadGroup = new THREE.Group();
  mountHeadGroup.add(plinthHeadGroup);

  const plinthCollarGeo = new THREE.CylinderGeometry(0.12, 0.095, 0.03, 24);
  const plinthCollarMesh = new THREE.Mesh(plinthCollarGeo, standBrassMat);
  plinthCollarMesh.position.y = -0.024;
  plinthCollarMesh.castShadow = enableShadows;
  plinthHeadGroup.add(plinthCollarMesh);

  const plinthPadGeo = new THREE.CylinderGeometry(0.135, 0.128, 0.018, 24);
  const plinthPadMesh = new THREE.Mesh(plinthPadGeo, leatherPadMat);
  plinthPadMesh.position.y = -0.009;
  plinthPadMesh.receiveShadow = enableShadows;
  plinthHeadGroup.add(plinthPadMesh);
  plinthHeadGroup.visible = false;

  // 3) Bicycle bottom-bracket saddle head
  const bicycleHeadGroup = new THREE.Group();
  mountHeadGroup.add(bicycleHeadGroup);

  const bikeCollarGeo = new THREE.CylinderGeometry(0.082, 0.075, 0.032, 18);
  const bikeCollarMesh = new THREE.Mesh(bikeCollarGeo, standBrassMat);
  bikeCollarMesh.position.y = -0.028;
  bicycleHeadGroup.add(bikeCollarMesh);

  const bikeSaddleGeo = new THREE.BoxGeometry(0.16, 0.028, 0.13);
  const bikeSaddleMesh = new THREE.Mesh(bikeSaddleGeo, leatherPadMat);
  bikeSaddleMesh.position.y = -0.014;
  bicycleHeadGroup.add(bikeSaddleMesh);

  const bikeLipGeo = new THREE.BoxGeometry(0.16, 0.055, 0.022);
  const bikeLipF = new THREE.Mesh(bikeLipGeo, leatherPadMat);
  bikeLipF.position.set(0, 0.014, 0.068);
  const bikeLipB = new THREE.Mesh(bikeLipGeo, leatherPadMat);
  bikeLipB.position.set(0, 0.014, -0.068);
  bicycleHeadGroup.add(bikeLipF, bikeLipB);
  bicycleHeadGroup.visible = false;

  disposables.push(
    pivotBallGeo,
    knuckleBallGeo,
    lowerSleeveGeo,
    armCollarGeo,
    upperRodGeo,
    saddleBarGeo,
    wallGeo,
    plinthCollarGeo,
    plinthPadGeo,
    bikeCollarGeo,
    bikeSaddleGeo,
    bikeLipGeo,
  );

  // 4. Concrete/stone workshop backsplash curb behind the counter
  const curbTex = createCurbStoneTexture();
  curbTex.anisotropy = maxAnisotropy;
  disposables.push(curbTex);

  const curbGeo = new THREE.BoxGeometry(22, 0.52, 0.34);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    roughness: 0.84,
    metalness: 0.04,
  });
  const curbMesh = new THREE.Mesh(curbGeo, curbMat);
  curbMesh.position.set(0, -0.30, -1.78);
  curbMesh.castShadow = enableShadows;
  curbMesh.receiveShadow = enableShadows;
  root.add(curbMesh);
  disposables.push(curbGeo, curbMat);

  // Deep sloped oil-stained workshop salvage bin bed extending behind the top viewport edge
  const bedTex = createSalvageBedTexture();
  bedTex.anisotropy = maxAnisotropy;
  disposables.push(bedTex);

  const binTiltX = 0.175;
  const binCenterY = 0.42;
  const binCenterZ = -8.2;
  const binThickness = 0.25;

  const troughGeo = new THREE.BoxGeometry(24, binThickness, 13.0);
  const troughMat = new THREE.MeshStandardMaterial({
    map: bedTex,
    roughness: 0.9,
    metalness: 0.22,
  });
  const troughMesh = new THREE.Mesh(troughGeo, troughMat);
  troughMesh.position.set(0, binCenterY, binCenterZ);
  troughMesh.rotation.x = binTiltX;
  troughMesh.receiveShadow = enableShadows;
  root.add(troughMesh);
  disposables.push(troughGeo, troughMat);

  // Exact world-Y on top surface of the inclined salvage bin floor at any world Z
  const getBinFloorY = (z: number) =>
    binCenterY +
    binThickness * 0.5 * Math.cos(binTiltX) -
    ((z - binCenterZ) / Math.cos(binTiltX)) * Math.sin(binTiltX);

  // 5. Realistic densely packed salvage pile: 11 distinct tools & hardware spanning shiny brushed chrome/brass,
  // tarnished workshop steel, partial creeping rust, medium oxide, and heavy dark weathered rust crust
  const rand = mulberry32(9931);

  const brushedTex = createBrushedMetalTextures(205);
  brushedTex.map.anisotropy = maxAnisotropy;
  brushedTex.map.repeat.set(1.6, 1.6);
  brushedTex.roughnessMap.repeat.set(1.6, 1.6);

  const tarnishTex = createTarnishedSteelTexture();
  tarnishTex.anisotropy = maxAnisotropy;
  tarnishTex.repeat.set(1.8, 1.8);

  const partialRustTex = createPileRustTextures(173, 'partial');
  partialRustTex.map.anisotropy = maxAnisotropy;
  partialRustTex.map.repeat.set(1.8, 1.8);
  partialRustTex.bumpMap.repeat.set(1.8, 1.8);

  const medRustTex = createPileRustTextures(311, 'medium');
  medRustTex.map.anisotropy = maxAnisotropy;
  medRustTex.map.repeat.set(1.8, 1.8);
  medRustTex.bumpMap.repeat.set(1.8, 1.8);

  const heavyRustTex = createPileRustTextures(743, 'heavy');
  heavyRustTex.map.anisotropy = maxAnisotropy;
  heavyRustTex.map.repeat.set(1.8, 1.8);
  heavyRustTex.bumpMap.repeat.set(1.8, 1.8);

  disposables.push(
    brushedTex.map,
    brushedTex.roughnessMap,
    tarnishTex,
    partialRustTex.map,
    partialRustTex.bumpMap,
    medRustTex.map,
    medRustTex.bumpMap,
    heavyRustTex.map,
    heavyRustTex.bumpMap,
  );

  const chromeMat = new THREE.MeshStandardMaterial({
    map: brushedTex.map,
    roughnessMap: brushedTex.roughnessMap,
    color: 0xc2cbd4,
    roughness: 0.30,
    metalness: 0.94,
    envMapIntensity: 0.92,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    map: brushedTex.map,
    roughnessMap: brushedTex.roughnessMap,
    color: 0xd6b05c,
    roughness: 0.32,
    metalness: 0.90,
    envMapIntensity: 0.90,
  });
  const tarnishedMat = new THREE.MeshStandardMaterial({
    map: tarnishTex,
    color: 0xb6bbc2,
    roughness: 0.52,
    metalness: 0.68,
    envMapIntensity: 0.70,
  });
  const partialRustMat = new THREE.MeshStandardMaterial({
    map: partialRustTex.map,
    bumpMap: partialRustTex.bumpMap,
    bumpScale: 0.018,
    roughness: 0.72,
    metalness: 0.36,
    envMapIntensity: 0.52,
  });
  const medRustMat = new THREE.MeshStandardMaterial({
    map: medRustTex.map,
    bumpMap: medRustTex.bumpMap,
    bumpScale: 0.024,
    roughness: 0.92,
    metalness: 0.06,
    envMapIntensity: 0.32,
  });
  const heavyRustMat = new THREE.MeshStandardMaterial({
    map: heavyRustTex.map,
    bumpMap: heavyRustTex.bumpMap,
    bumpScale: 0.032,
    roughness: 0.96,
    metalness: 0.02,
    envMapIntensity: 0.28,
  });
  disposables.push(
    chromeMat,
    brassMat,
    tarnishedMat,
    partialRustMat,
    medRustMat,
    heavyRustMat,
  );

  const miniWrenchGeo = createMiniatureWrenchGeometry();
  const miniAdjWrenchGeo = createMiniatureAdjustableWrenchGeometry();
  const miniPliersGeo = createMiniaturePliersGeometry();
  const miniScrewdriverGeo = createMiniatureScrewdriverGeometry();
  const miniHammerGeo = createMiniatureHammerGeometry();
  const miniBoltGeo = createMiniatureBoltGeometry();
  const miniSocketGeo = createMiniatureSocketGeometry();
  const miniGearGeo = createMiniatureGearGeometry();
  const miniNutGeo = createMiniatureHexNutGeometry();
  const miniBellGeo = createMiniatureBellGeometry();
  const miniValveGeo = createMiniatureValveWheelGeometry();

  disposables.push(
    miniWrenchGeo,
    miniAdjWrenchGeo,
    miniPliersGeo,
    miniScrewdriverGeo,
    miniHammerGeo,
    miniBoltGeo,
    miniSocketGeo,
    miniGearGeo,
    miniNutGeo,
    miniBellGeo,
    miniValveGeo,
  );

  type FinishTier =
    | 'chrome'
    | 'brass'
    | 'tarnished'
    | 'partialRust'
    | 'medRust'
    | 'heavyRust';
  const finishMatMap: Record<FinishTier, THREE.Material> = {
    chrome: chromeMat,
    brass: brassMat,
    tarnished: tarnishedMat,
    partialRust: partialRustMat,
    medRust: medRustMat,
    heavyRust: heavyRustMat,
  };

  const populatePileTier = (
    geo: THREE.BufferGeometry,
    tier: FinishTier,
    count: number,
    scaleMin: number,
    scaleMax: number,
    tiltJitter = 0.20,
  ) => {
    const inst = new THREE.InstancedMesh(geo, finishMatMap[tier], count);
    inst.receiveShadow = enableShadows;
    const dummy = new THREE.Object3D();
    dummy.rotation.order = 'XYZ';
    const color = new THREE.Color();

    for (let i = 0; i < count; i++) {
      // Intermingle depth across tiers while subtly biasing heavy scrap deeper and bright pieces higher
      const rawLayer = rand();
      const layer =
        tier === 'heavyRust'
          ? rawLayer * 0.85
          : tier === 'chrome' || tier === 'brass'
            ? 0.18 + rawLayer * 0.82
            : rawLayer;

      const x = (rand() - 0.5) * 14.4;
      // Start behind the curb back wall (-1.95) with margin so tools sit inside the bin without clipping the stone front
      const z = -2.28 - rand() * 10.2;
      const floorY = getBinFloorY(z);
      const moundLift = Math.sin(((z + 2.28) / -10.2) * Math.PI) * 0.16;
      const y = floorY + 0.045 + layer * 0.25 + moundLift * layer;

      dummy.position.set(x, y, z);
      // Spin flat around Y first (in XYZ order: Rz then Ry then Rx), then tilt Rx to align with bin floor
      dummy.rotation.set(
        binTiltX + (rand() - 0.5) * tiltJitter * 2,
        rand() * Math.PI * 2,
        (rand() - 0.5) * tiltJitter * 2,
      );
      const sc = scaleMin + rand() * (scaleMax - scaleMin);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      // Natural ambient-occlusion depth shading: tools buried deeper in the tray are darker than top tools
      const ao = 0.58 + 0.42 * layer;

      if (tier === 'chrome') {
        const shade = (0.82 + rand() * 0.22) * ao;
        color.setRGB(shade * 0.98, shade, Math.min(1, shade * 1.03));
      } else if (tier === 'brass') {
        const warm = (0.84 + rand() * 0.20) * ao;
        color.setRGB(warm, warm * (0.91 + rand() * 0.07), warm * (0.76 + rand() * 0.10));
      } else if (tier === 'tarnished') {
        const grime = (0.76 + rand() * 0.24) * ao;
        color.setRGB(grime * 1.02, grime, grime * 0.96);
      } else if (tier === 'partialRust') {
        const mix = (0.82 + rand() * 0.20) * ao;
        color.setRGB(mix * (0.98 + rand() * 0.08), mix * 0.94, mix * 0.90);
      } else if (tier === 'medRust') {
        color.setRGB(
          (0.86 + rand() * 0.18) * ao,
          (0.76 + rand() * 0.20) * ao,
          (0.70 + rand() * 0.18) * ao,
        );
      } else {
        color.setRGB(
          (0.80 + rand() * 0.22) * ao,
          (0.72 + rand() * 0.20) * ao,
          (0.70 + rand() * 0.18) * ao,
        );
      }
      inst.setColorAt(i, color);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    root.add(inst);
  };

  // Densely distribute ~1,160 tools & hardware across 11 variants and 6 weathering tiers
  populatePileTier(miniWrenchGeo, 'chrome', 42, 0.84, 1.18, 0.20);
  populatePileTier(miniWrenchGeo, 'tarnished', 30, 0.82, 1.16, 0.22);
  populatePileTier(miniWrenchGeo, 'partialRust', 34, 0.82, 1.16, 0.22);
  populatePileTier(miniWrenchGeo, 'medRust', 36, 0.82, 1.18, 0.22);
  populatePileTier(miniWrenchGeo, 'heavyRust', 40, 0.82, 1.18, 0.20);

  populatePileTier(miniAdjWrenchGeo, 'chrome', 32, 0.82, 1.14, 0.20);
  populatePileTier(miniAdjWrenchGeo, 'partialRust', 30, 0.82, 1.14, 0.22);
  populatePileTier(miniAdjWrenchGeo, 'medRust', 32, 0.82, 1.14, 0.22);
  populatePileTier(miniAdjWrenchGeo, 'heavyRust', 34, 0.80, 1.14, 0.20);

  populatePileTier(miniPliersGeo, 'chrome', 26, 0.84, 1.16, 0.20);
  populatePileTier(miniPliersGeo, 'tarnished', 26, 0.82, 1.14, 0.22);
  populatePileTier(miniPliersGeo, 'partialRust', 26, 0.82, 1.14, 0.22);
  populatePileTier(miniPliersGeo, 'heavyRust', 32, 0.82, 1.14, 0.20);

  populatePileTier(miniScrewdriverGeo, 'chrome', 32, 0.84, 1.18, 0.22);
  populatePileTier(miniScrewdriverGeo, 'partialRust', 28, 0.84, 1.16, 0.24);
  populatePileTier(miniScrewdriverGeo, 'medRust', 30, 0.84, 1.16, 0.24);

  populatePileTier(miniHammerGeo, 'tarnished', 24, 0.80, 1.10, 0.22);
  populatePileTier(miniHammerGeo, 'partialRust', 22, 0.80, 1.10, 0.22);
  populatePileTier(miniHammerGeo, 'heavyRust', 26, 0.80, 1.10, 0.22);

  populatePileTier(miniBoltGeo, 'chrome', 42, 0.78, 1.12, 0.26);
  populatePileTier(miniBoltGeo, 'partialRust', 36, 0.78, 1.12, 0.26);
  populatePileTier(miniBoltGeo, 'medRust', 40, 0.78, 1.12, 0.26);
  populatePileTier(miniBoltGeo, 'heavyRust', 42, 0.78, 1.12, 0.26);

  populatePileTier(miniSocketGeo, 'chrome', 42, 0.78, 1.12, 0.28);
  populatePileTier(miniSocketGeo, 'tarnished', 30, 0.78, 1.10, 0.28);
  populatePileTier(miniSocketGeo, 'medRust', 28, 0.78, 1.10, 0.28);

  populatePileTier(miniGearGeo, 'chrome', 32, 0.80, 1.14, 0.24);
  populatePileTier(miniGearGeo, 'brass', 24, 0.78, 1.10, 0.24);
  populatePileTier(miniGearGeo, 'partialRust', 28, 0.80, 1.12, 0.24);
  populatePileTier(miniGearGeo, 'medRust', 32, 0.80, 1.14, 0.24);
  populatePileTier(miniGearGeo, 'heavyRust', 36, 0.80, 1.14, 0.24);

  populatePileTier(miniNutGeo, 'chrome', 42, 0.76, 1.10, 0.28);
  populatePileTier(miniNutGeo, 'brass', 28, 0.76, 1.08, 0.28);
  populatePileTier(miniNutGeo, 'partialRust', 32, 0.76, 1.08, 0.28);
  populatePileTier(miniNutGeo, 'medRust', 36, 0.76, 1.10, 0.28);
  populatePileTier(miniNutGeo, 'heavyRust', 38, 0.76, 1.10, 0.28);

  populatePileTier(miniBellGeo, 'brass', 34, 0.74, 1.04, 0.28);
  populatePileTier(miniBellGeo, 'partialRust', 18, 0.74, 1.04, 0.28);
  populatePileTier(miniBellGeo, 'medRust', 18, 0.74, 1.02, 0.28);

  populatePileTier(miniValveGeo, 'brass', 24, 0.80, 1.12, 0.24);
  populatePileTier(miniValveGeo, 'partialRust', 22, 0.80, 1.12, 0.24);
  populatePileTier(miniValveGeo, 'heavyRust', 28, 0.80, 1.12, 0.24);

  const desktopStand = getStandLayoutMetrics(1024);
  let standScaleXZ = desktopStand.scaleXZ;
  let standScaleY = desktopStand.scaleY;
  const armUpVec = new THREE.Vector3(0, 1, 0);
  const armDirVec = new THREE.Vector3();
  const baseHubVec = new THREE.Vector3(0, boardTopY + 0.088 * standScaleY, 0.16);
  const lastFulcrumState: {
    id: ObjectId;
    heroPos: Vec3Like;
    heroScale: number;
    rx: number;
    ry: number;
    rz: number;
    valid: boolean;
  } = {
    id: 'wrench',
    heroPos: { x: 0, y: 0.64, z: 0.16 },
    heroScale: 1.18,
    rx: -0.18,
    ry: 0.18,
    rz: 0,
    valid: false,
  };

  const applyMountTypeVisibility = (mountType: 'cradle' | 'plinth' | 'bicycle') => {
    cradleHeadGroup.visible = mountType === 'cradle';
    plinthHeadGroup.visible = mountType === 'plinth';
    bicycleHeadGroup.visible = mountType === 'bicycle';
  };

  const stage: WorkbenchStage = {
    root,
    contactShadowMesh,
    contactShadowMat,
    trayTargetWorldPos: new THREE.Vector3(0.32, 0.42, -4.3),
    boardTopY,
    boardMinX,
    boardMaxX,
    boardMinZ,
    boardMaxZ,
    physicalBoardMinX: -hw - 0.04,
    physicalBoardMaxX: hw + 0.04,
    physicalBoardMinZ: boardCenterZ - hd - 0.04,
    physicalBoardMaxZ: boardCenterZ + hd + 0.04,
    platterTopY: boardTopY + desktopStand.platterLocalTopY,
    platterRadius: desktopStand.baseRadius,
    setStandForObject: (id: ObjectId) => {
      applyMountTypeVisibility(getHeroFulcrumSpec(id).mountType);
    },
    setStandYaw: (yaw: number) => {
      standRotateGroup.rotation.y = yaw;
    },
    setCradlePose: (_extraHeight: number, _rollZ: number, _plinthLift = 0) => {
      // Articulated pose is driven directly by setFulcrumPose; kept for API compatibility.
    },
    setFulcrumPose: (
      id: ObjectId,
      heroPos: Vec3Like,
      heroScale: number,
      heroRx: number,
      heroRy: number,
      heroRz: number,
    ) => {
      lastFulcrumState.id = id;
      lastFulcrumState.heroPos = { x: heroPos.x, y: heroPos.y, z: heroPos.z };
      lastFulcrumState.heroScale = heroScale;
      lastFulcrumState.rx = heroRx;
      lastFulcrumState.ry = heroRy;
      lastFulcrumState.rz = heroRz;
      lastFulcrumState.valid = true;

      const headScale = Math.max(0.76, standScaleXZ);
      const shaftScale = Math.max(0.72, standScaleXZ);
      const xf = computeHeroFulcrumWorldTransform(
        id,
        heroPos,
        heroScale,
        heroRx,
        heroRy,
        heroRz,
        headScale,
      );
      applyMountTypeVisibility(xf.mountType);

      baseHubVec.set(0, boardTopY + 0.088 * standScaleY, 0.16);
      basePivotBall.position.copy(baseHubVec);
      basePivotBall.scale.setScalar(shaftScale);

      knuckleBallMesh.position.set(xf.knucklePos.x, xf.knucklePos.y, xf.knucklePos.z);
      knuckleBallMesh.scale.setScalar(shaftScale);

      mountHeadGroup.position.set(xf.mountPos.x, xf.mountPos.y, xf.mountPos.z);
      mountHeadGroup.rotation.set(xf.mountRot.x, xf.mountRot.y, xf.mountRot.z);
      mountHeadGroup.scale.setScalar(headScale);

      armDirVec.set(
        xf.knucklePos.x - baseHubVec.x,
        xf.knucklePos.y - baseHubVec.y,
        xf.knucklePos.z - baseHubVec.z,
      );
      const dist = armDirVec.length();
      if (dist > 0.005) {
        armDirVec.divideScalar(dist);
        armGroup.quaternion.setFromUnitVectors(armUpVec, armDirVec);
      } else {
        armGroup.quaternion.identity();
      }
      armGroup.position.copy(baseHubVec);

      const safeDist = Math.max(0.02, dist);
      const sleeveLen = Math.max(0.02, Math.min(safeDist * 0.62, 0.42));
      const rodStart = sleeveLen * 0.45;
      const rodLen = Math.max(0.015, safeDist - rodStart);

      lowerSleeveMesh.scale.set(shaftScale, sleeveLen, shaftScale);
      armCollarMesh.position.set(0, sleeveLen, 0);
      armCollarMesh.scale.setScalar(shaftScale);
      upperRodMesh.position.set(0, rodStart, 0);
      upperRodMesh.scale.set(shaftScale, rodLen, shaftScale);
    },
    setCompactMobile: (isMobile: boolean) => {
      const sx = isMobile ? 0.46 : 1;
      const sz = isMobile ? 0.66 : 1;
      const cz = isMobile ? 0.28 : boardCenterZ;
      boardGroup.scale.set(sx, 1, sz);
      boardGroup.position.z = cz;
      contactShadowMesh.scale.set(isMobile ? 0.54 : 1, 1, isMobile ? 0.64 : 1);

      const standMetrics = getStandLayoutMetrics(isMobile ? 390 : 1024);
      standScaleXZ = standMetrics.scaleXZ;
      standScaleY = standMetrics.scaleY;
      standRoot.scale.set(standScaleXZ, standScaleY, standScaleXZ);
      stage.platterTopY = boardTopY + standMetrics.platterLocalTopY;
      stage.platterRadius = standMetrics.baseRadius;
      if (lastFulcrumState.valid) {
        stage.setFulcrumPose(
          lastFulcrumState.id,
          lastFulcrumState.heroPos,
          lastFulcrumState.heroScale,
          lastFulcrumState.rx,
          lastFulcrumState.ry,
          lastFulcrumState.rz,
        );
      }

      stage.boardMinX = -hw * sx + (isMobile ? 0.14 : 0.24);
      stage.boardMaxX = hw * sx - (isMobile ? 0.14 : 0.24);
      stage.boardMinZ = cz - hd * sz + (isMobile ? 0.14 : 0.22);
      stage.boardMaxZ = cz + hd * sz - (isMobile ? 0.14 : 0.22);
      stage.physicalBoardMinX = -hw * sx - 0.04;
      stage.physicalBoardMaxX = hw * sx + 0.04;
      stage.physicalBoardMinZ = cz - hd * sz - 0.04;
      stage.physicalBoardMaxZ = cz + hd * sz + 0.04;
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
        if ('isTexture' in d) {
          const img = (d as THREE.Texture).image as HTMLCanvasElement | undefined;
          if (img && typeof img.width === 'number' && 'getContext' in img) {
            img.width = 0;
            img.height = 0;
          }
        }
      }
    },
  };
  return stage;
}
