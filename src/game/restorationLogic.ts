import {
  TOOLS,
  type DominantCorrosionLayer,
  type GamePhase,
  type ObjectId,
  type RestorationProgress,
  type ToolId,
} from './types';

export interface RestorationGrid {
  width: number;
  height: number;
  /** 1 if pixel belongs to the metal object, 0 otherwise */
  mask: Uint8Array;
  /** Total active cells inside mask */
  activeCount: number;
  /** 0..1 heavy flaky crust remaining */
  crust: Float32Array;
  /** 0..1 lemon acid soak softening level */
  softened: Float32Array;
  /** 0..1 medium granular rust remaining */
  mediumRust: Float32Array;
  /** 0..1 dull tarnish & stain film remaining */
  tarnish: Float32Array;
  /** 0..1 stubborn black oxide pit dots remaining */
  blackDots: Float32Array;
  /** 0..1 mirror polish level achieved */
  polish: Float32Array;
  /** 1 if cell is an easily cleanable edge/width/inner portion, 0 if main heavy surface */
  easyZone: Uint8Array;
  /** Precomputed flat indices of all active mask > 0 cells */
  activeIndices: Uint32Array;
  /** Precomputed flat indices of active cells on side 1 (y < halfH) */
  side1Indices: Uint32Array;
  /** Precomputed flat indices of active cells on side 2 (y >= halfH) */
  side2Indices: Uint32Array;
  initialCrustTotal: number;
  initialRustTotal: number;
  initialTarnishTotal: number;
  initialBlackDotsTotal: number;
  side1ActiveCount: number;
  side1InitialCrust: number;
  side1InitialRust: number;
  side1InitialTarnish: number;
  side1InitialDots: number;
  side2ActiveCount: number;
  side2InitialCrust: number;
  side2InitialRust: number;
  side2InitialTarnish: number;
  side2InitialDots: number;
}

export interface StrokeApplicationResult {
  crustRemoved: number;
  softenedCrustRemoved: number;
  hardCrustHit: number;
  rustRemoved: number;
  tarnishRemoved: number;
  blackDotsRemoved: number;
  polishAdded: number;
  acidApplied: number;
  resistanceRatio: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export const COMPLETION_SNAP_THRESHOLD = 96.5;

export interface RelicDifficultyConfig {
  wearScale: number;
  lemonScale: number;
  easyScale: number;
  dotCount: number;
  crustThresholdOffset: number;
  rustDensityBoost: number;
  tarnishAlphaBoost: number;
  completionThreshold: number;
  crustClearedReq: number;
  rustBrushedReq: number;
  dotsClearedReq: number;
  tarnishWipedReq: number;
}

const STANDARD_DIFFICULTY: RelicDifficultyConfig = {
  wearScale: 1.18,
  lemonScale: 1.22,
  easyScale: 1.22,
  dotCount: 250,
  crustThresholdOffset: 0.025,
  rustDensityBoost: -0.04,
  tarnishAlphaBoost: -6,
  completionThreshold: 93.8,
  crustClearedReq: 0.89,
  rustBrushedReq: 0.88,
  dotsClearedReq: 0.85,
  tarnishWipedReq: 0.88,
};

const RELIC_DIFFICULTY_MAP: Record<ObjectId, RelicDifficultyConfig> = {
  wrench: STANDARD_DIFFICULTY,
  handpump: STANDARD_DIFFICULTY,
  bolt: STANDARD_DIFFICULTY,
  bell: STANDARD_DIFFICULTY,
  bicycle: STANDARD_DIFFICULTY,
  padlock: {
    wearScale: 0.62,
    lemonScale: 0.72,
    easyScale: 0.72,
    dotCount: 460,
    crustThresholdOffset: -0.055,
    rustDensityBoost: 0.14,
    tarnishAlphaBoost: 14,
    completionThreshold: 97.6,
    crustClearedReq: 0.96,
    rustBrushedReq: 0.95,
    dotsClearedReq: 0.93,
    tarnishWipedReq: 0.95,
  },
  saw: {
    wearScale: 0.56,
    lemonScale: 0.66,
    easyScale: 0.68,
    dotCount: 510,
    crustThresholdOffset: -0.065,
    rustDensityBoost: 0.18,
    tarnishAlphaBoost: 18,
    completionThreshold: 97.9,
    crustClearedReq: 0.965,
    rustBrushedReq: 0.955,
    dotsClearedReq: 0.94,
    tarnishWipedReq: 0.955,
  },
  gearbox: {
    wearScale: 0.49,
    lemonScale: 0.60,
    easyScale: 0.62,
    dotCount: 560,
    crustThresholdOffset: -0.075,
    rustDensityBoost: 0.22,
    tarnishAlphaBoost: 22,
    completionThreshold: 98.2,
    crustClearedReq: 0.97,
    rustBrushedReq: 0.96,
    dotsClearedReq: 0.945,
    tarnishWipedReq: 0.96,
  },
  lantern: {
    wearScale: 0.44,
    lemonScale: 0.54,
    easyScale: 0.58,
    dotCount: 620,
    crustThresholdOffset: -0.085,
    rustDensityBoost: 0.26,
    tarnishAlphaBoost: 26,
    completionThreshold: 98.5,
    crustClearedReq: 0.975,
    rustBrushedReq: 0.965,
    dotsClearedReq: 0.95,
    tarnishWipedReq: 0.965,
  },
  vise: {
    wearScale: 0.38,
    lemonScale: 0.48,
    easyScale: 0.52,
    dotCount: 700,
    crustThresholdOffset: -0.095,
    rustDensityBoost: 0.30,
    tarnishAlphaBoost: 30,
    completionThreshold: 98.8,
    crustClearedReq: 0.98,
    rustBrushedReq: 0.97,
    dotsClearedReq: 0.96,
    tarnishWipedReq: 0.97,
  },
};

export function getRelicDifficultyConfig(id: ObjectId): RelicDifficultyConfig {
  return RELIC_DIFFICULTY_MAP[id] ?? STANDARD_DIFFICULTY;
}

/**
 * Creates a restoration grid initialized with realistic corrosion distribution.
 */
export function createRestorationGrid(
  width: number,
  height: number,
  mask: Uint8Array,
  initialCrust?: Float32Array,
  initialRust?: Float32Array,
  initialTarnish?: Float32Array,
  initialBlackDots?: Float32Array,
  easyZone?: Uint8Array,
): RestorationGrid {
  const size = width * height;
  const crust = new Float32Array(size);
  const softened = new Float32Array(size);
  const mediumRust = new Float32Array(size);
  const tarnish = new Float32Array(size);
  const blackDots = new Float32Array(size);
  const polish = new Float32Array(size);
  const resolvedEasyZone = easyZone ? new Uint8Array(easyZone) : new Uint8Array(size);

  let activeCount = 0;
  let initialCrustTotal = 0;
  let initialRustTotal = 0;
  let initialTarnishTotal = 0;
  let initialBlackDotsTotal = 0;

  const halfH = Math.floor(height * 0.5);
  let side1ActiveCount = 0;
  let side1InitialCrust = 0;
  let side1InitialRust = 0;
  let side1InitialTarnish = 0;
  let side1InitialDots = 0;
  let side2ActiveCount = 0;
  let side2InitialCrust = 0;
  let side2InitialRust = 0;
  let side2InitialTarnish = 0;
  let side2InitialDots = 0;

  const activeIdxBuf: number[] = [];
  const side1IdxBuf: number[] = [];
  const side2IdxBuf: number[] = [];

  for (let y = 0; y < height; y++) {
    const isSide1 = y < halfH;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      if (mask[i] > 0) {
        activeCount++;
        activeIdxBuf.push(i);
        const isEasy = resolvedEasyZone[i] === 1;
        crust[i] = isEasy ? 0 : initialCrust ? initialCrust[i] : 1;
        mediumRust[i] = initialRust ? initialRust[i] : isEasy ? 0.35 : 1;
        tarnish[i] = initialTarnish ? initialTarnish[i] : isEasy ? 0.45 : 1;
        blackDots[i] = isEasy ? 0 : initialBlackDots ? initialBlackDots[i] : 1;
        initialCrustTotal += crust[i];
        initialRustTotal += mediumRust[i];
        initialTarnishTotal += tarnish[i];
        initialBlackDotsTotal += blackDots[i];

        if (isSide1) {
          side1ActiveCount++;
          side1IdxBuf.push(i);
          side1InitialCrust += crust[i];
          side1InitialRust += mediumRust[i];
          side1InitialTarnish += tarnish[i];
          side1InitialDots += blackDots[i];
        } else {
          side2ActiveCount++;
          side2IdxBuf.push(i);
          side2InitialCrust += crust[i];
          side2InitialRust += mediumRust[i];
          side2InitialTarnish += tarnish[i];
          side2InitialDots += blackDots[i];
        }
      }
    }
  }

  return {
    width,
    height,
    mask,
    activeCount: Math.max(1, activeCount),
    crust,
    softened,
    mediumRust,
    tarnish,
    blackDots,
    polish,
    easyZone: resolvedEasyZone,
    activeIndices: new Uint32Array(activeIdxBuf),
    side1Indices: new Uint32Array(side1IdxBuf),
    side2Indices: new Uint32Array(side2IdxBuf),
    initialCrustTotal: Math.max(1, initialCrustTotal),
    initialRustTotal: Math.max(1, initialRustTotal),
    initialTarnishTotal: Math.max(1, initialTarnishTotal),
    initialBlackDotsTotal: Math.max(1, initialBlackDotsTotal),
    side1ActiveCount,
    side1InitialCrust,
    side1InitialRust,
    side1InitialTarnish,
    side1InitialDots,
    side2ActiveCount,
    side2InitialCrust,
    side2InitialRust,
    side2InitialTarnish,
    side2InitialDots,
  };
}

/**
 * Generates evenly spaced sample points along a pointer drag segment
 * so fast mouse movements never skip patches or leave blocky gaps.
 */
export function interpolateStrokePoints(
  from: Point2D,
  to: Point2D,
  spacingPx: number,
): Point2D[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const step = Math.max(1, spacingPx);
  if (dist <= step) {
    return [to];
  }
  const count = Math.ceil(dist / step);
  const points: Point2D[] = [];
  for (let i = 1; i <= count; i++) {
    const t = i / count;
    points.push({
      x: from.x + dx * t,
      y: from.y + dy * t,
    });
  }
  return points;
}

/**
 * Computes minimum squared distance from point (px, py) to a polyline of 1+ points.
 * Used for continuous anti-aliased capsule strokes without circular stair-stepping.
 */
export function computeMinDistSqToPolyline(
  px: number,
  py: number,
  pts: readonly Point2D[],
): number {
  const n = pts.length;
  if (n === 0) return Infinity;
  if (n === 1) {
    const dx = px - pts[0].x;
    const dy = py - pts[0].y;
    return dx * dx + dy * dy;
  }

  let best = Infinity;
  for (let i = 0; i < n - 1; i++) {
    const ax = pts[i].x;
    const ay = pts[i].y;
    const bx = pts[i + 1].x;
    const by = pts[i + 1].y;
    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;
    let dSq: number;
    if (lenSq <= 1e-6) {
      const dx = px - ax;
      const dy = py - ay;
      dSq = dx * dx + dy * dy;
    } else {
      const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
      const cx = ax + abx * t;
      const cy = ay + aby * t;
      const dx = px - cx;
      const dy = py - cy;
      dSq = dx * dx + dy * dy;
    }
    if (dSq < best) best = dSq;
  }
  return best;
}

/**
 * Finds the nearest projected 2D point from a set of object surface samples to the cursor,
 * keeping a pressed tool controllable along the item's edge when dragged off-item.
 */
export function findNearestProjectedPoint2D(
  points: readonly Point2D[],
  cursorX: number,
  cursorY: number,
): { index: number; point: Point2D; distSq: number } | null {
  if (points.length === 0) return null;
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < points.length; i++) {
    const dx = points[i].x - cursorX;
    const dy = points[i].y - cursorY;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return {
    index: bestIdx,
    point: points[bestIdx],
    distSq: bestDistSq,
  };
}

/**
 * Generates inward probe coordinates from a silhouette edge point toward an interior reference
 * (plus small orthogonal offsets for concave notches/holes) to secure a clean surface raycast.
 */
export function buildInwardEdgeProbePoints(
  edgePoint: Point2D,
  interiorPoint: Point2D,
): Point2D[] {
  const probes: Point2D[] = [{ x: edgePoint.x, y: edgePoint.y }];
  const dx = interiorPoint.x - edgePoint.x;
  const dy = interiorPoint.y - edgePoint.y;
  const len = Math.hypot(dx, dy);
  if (len > 1e-5) {
    const ux = dx / len;
    const uy = dy / len;
    for (const s of [0.005, 0.014, 0.028, 0.055]) {
      const t = Math.min(len, s);
      probes.push({
        x: edgePoint.x + ux * t,
        y: edgePoint.y + uy * t,
      });
    }
  }
  for (const [ox, oy] of [
    [0.014, 0],
    [-0.014, 0],
    [0, 0.014],
    [0, -0.014],
  ]) {
    probes.push({ x: edgePoint.x + ox, y: edgePoint.y + oy });
  }
  return probes;
}

/**
 * Returns the screen-space radius (in CSS px) of the white dotted contact circle rendered around each tool.
 */
export function getToolHaloRadiusPx(tool: ToolId): number {
  const spec = TOOLS.find((t) => t.id === tool);
  return (spec?.radiusPx ?? 28) * 0.36;
}

export interface AtlasRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Merges a newly modified atlas rectangle into `rects` only when the union remains
 * compact, preventing seam/corner jumps (e.g. front face <-> side bevel) from ballooning
 * into a full-atlas update.
 */
export function mergeAtlasDirtyRects(rects: AtlasRect[], next: AtlasRect): void {
  if (next.x1 <= next.x0 || next.y1 <= next.y0) return;
  const nextArea = (next.x1 - next.x0) * (next.y1 - next.y0);
  for (let i = 0; i < rects.length; i++) {
    const cur = rects[i];
    const ux0 = Math.min(cur.x0, next.x0);
    const uy0 = Math.min(cur.y0, next.y0);
    const ux1 = Math.max(cur.x1, next.x1);
    const uy1 = Math.max(cur.y1, next.y1);
    const unionArea = (ux1 - ux0) * (uy1 - uy0);
    const curArea = (cur.x1 - cur.x0) * (cur.y1 - cur.y0);
    if (unionArea <= (curArea + nextArea) * 1.4) {
      cur.x0 = ux0;
      cur.y0 = uy0;
      cur.x1 = ux1;
      cur.y1 = uy1;
      return;
    }
  }
  rects.push({ x0: next.x0, y0: next.y0, x1: next.x1, y1: next.y1 });
}

/**
 * Downsamples a single-frame burst of high-frequency pointer events while always preserving
 * the initial entry point and final cursor sample so fast corner drags never flood 3D raycasts.
 */
export function downsampleStrokeSamples<T>(samples: readonly T[], maxCount = 4): T[] {
  const n = samples.length;
  if (n <= maxCount || maxCount < 2) {
    return samples.slice();
  }
  const out: T[] = [samples[0]];
  const step = (n - 1) / (maxCount - 1);
  let lastIdx = 0;
  for (let i = 1; i < maxCount - 1; i++) {
    const idx = Math.min(n - 2, Math.max(lastIdx + 1, Math.round(i * step)));
    if (idx > lastIdx && idx < n - 1) {
      out.push(samples[idx]);
      lastIdx = idx;
    }
  }
  out.push(samples[n - 1]);
  return out;
}

/**
 * Builds ordered screen-space probe coordinates strictly within `haloRadiusPx` around `(centerX, centerY)`.
 * Probes are sorted strictly nearest-to-center first (breaking ties toward `nearestTarget`) so the caller
 * can stop on the very first mesh intersection.
 */
export function buildDottedCircleProbePoints(
  centerX: number,
  centerY: number,
  haloRadiusPx: number,
  nearestTarget?: Point2D | null,
): Point2D[] {
  const candidates: { x: number; y: number; distSq: number; prio: number }[] = [];
  const r = Math.max(0, haloRadiusPx);
  if (r <= 0.5) return [];

  if (nearestTarget) {
    const dx = nearestTarget.x - centerX;
    const dy = nearestTarget.y - centerY;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.5) {
      const ux = dx / dist;
      const uy = dy / dist;
      for (const frac of [0.28, 0.56, 0.85, 0.98]) {
        const step = r * frac;
        const px = centerX + ux * step;
        const py = centerY + uy * step;
        candidates.push({ x: px, y: py, distSq: step * step, prio: 0 });
      }
      if (dist <= r) {
        const nudge = Math.min(r, dist + 2);
        const px = centerX + ux * nudge;
        const py = centerY + uy * nudge;
        candidates.push({ x: px, y: py, distSq: nudge * nudge, prio: 0 });
      }
      const baseAngle = Math.atan2(uy, ux);
      for (const degOffset of [-28, 28]) {
        const ang = baseAngle + (degOffset * Math.PI) / 180;
        const rad = r * 0.88;
        candidates.push({
          x: centerX + Math.cos(ang) * rad,
          y: centerY + Math.sin(ang) * rad,
          distSq: rad * rad,
          prio: 1,
        });
      }
    }
  }

  for (const [frac, count] of [
    [0.44, 6],
    [0.90, 8],
  ] as const) {
    const ringR = r * frac;
    const dSq = ringR * ringR;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      candidates.push({
        x: centerX + Math.cos(ang) * ringR,
        y: centerY + Math.sin(ang) * ringR,
        distSq: dSq,
        prio: 2,
      });
    }
  }

  candidates.sort((a, b) => a.distSq - b.distSq || a.prio - b.prio);
  return candidates.map(({ x, y }) => ({ x, y }));
}

/**
 * Applies a single tool stamp in grid-space coordinates and returns
 * tactile feedback metrics (used for particle spawning, shake, and audio).
 */
export function applyToolAtGridPoint(
  grid: RestorationGrid,
  tool: ToolId,
  gx: number,
  gy: number,
  radiusGrid: number,
  intensity = 1,
  difficultyConfig?: Partial<RelicDifficultyConfig>,
): StrokeApplicationResult {
  const wearScale = difficultyConfig?.wearScale ?? 1;
  const lemonScale = difficultyConfig?.lemonScale ?? wearScale;
  const easyScale = difficultyConfig?.easyScale ?? wearScale;
  const result: StrokeApplicationResult = {
    crustRemoved: 0,
    softenedCrustRemoved: 0,
    hardCrustHit: 0,
    rustRemoved: 0,
    tarnishRemoved: 0,
    blackDotsRemoved: 0,
    polishAdded: 0,
    acidApplied: 0,
    resistanceRatio: 0,
  };

  const minX = Math.max(0, Math.floor(gx - radiusGrid));
  const maxX = Math.min(grid.width - 1, Math.ceil(gx + radiusGrid));
  const minY = Math.max(0, Math.floor(gy - radiusGrid));
  const maxY = Math.min(grid.height - 1, Math.ceil(gy + radiusGrid));

  const rSq = radiusGrid * radiusGrid;
  let hardWeight = 0;
  let totalCrustWeight = 0;

  for (let y = minY; y <= maxY; y++) {
    const dy = y - gy;
    const dySq = dy * dy;
    const rowOffset = y * grid.width;

    for (let x = minX; x <= maxX; x++) {
      const idx = rowOffset + x;
      if (grid.mask[idx] === 0) continue;

      const dx = x - gx;
      const distSq = dx * dx + dySq;
      if (distSq > rSq) continue;

      const normDist = Math.sqrt(distSq) / Math.max(0.001, radiusGrid);
      // Smooth bell falloff for organic, non-blocky erosion
      const falloff = (1 - normDist * normDist) * intensity;
      if (falloff <= 0) continue;

      if (grid.easyZone[idx] === 1) {
        if (tool === 'lemon') {
          // Lemon only softens edges/width too—it never wipes rust or adds polish directly
          if (grid.mediumRust[idx] > 0.02 || grid.tarnish[idx] > 0.02) {
            const prevSoft = grid.softened[idx];
            const nextSoft = Math.min(1, prevSoft + 0.72 * falloff * lemonScale);
            grid.softened[idx] = nextSoft;
            result.acidApplied += nextSoft - prevSoft;
          }
        } else if (tool === 'cloth') {
          // Final polish wipes any leftover edge rust + brownish haze effortlessly
          if (grid.crust[idx] > 0) {
            const dc = Math.min(grid.crust[idx], 0.95 * falloff * easyScale);
            grid.crust[idx] -= dc;
            result.crustRemoved += dc;
          }
          if (grid.mediumRust[idx] > 0) {
            const dr = Math.min(grid.mediumRust[idx], 0.92 * falloff * easyScale);
            grid.mediumRust[idx] -= dr;
            result.rustRemoved += dr;
          }
          if (grid.tarnish[idx] > 0) {
            const dt = Math.min(grid.tarnish[idx], 0.96 * falloff * easyScale);
            grid.tarnish[idx] -= dt;
            result.tarnishRemoved += dt;
          }
          if (grid.polish[idx] < 1) {
            const dp = Math.min(1 - grid.polish[idx], 0.9 * falloff * easyScale);
            grid.polish[idx] += dp;
            result.polishAdded += dp;
          }
        } else if (tool === 'laser') {
          if (grid.blackDots[idx] > 0.01) {
            const removed = Math.min(grid.blackDots[idx], 0.94 * falloff * easyScale);
            grid.blackDots[idx] -= removed;
            result.blackDotsRemoved += removed;
          }
        } else {
          // Edges, thickness width, and inner portions wipe rust effortlessly while keeping faint brownish film until Polish
          if (grid.crust[idx] > 0) {
            const dc = Math.min(grid.crust[idx], 0.95 * falloff * easyScale);
            grid.crust[idx] -= dc;
            result.crustRemoved += dc;
          }
          if (grid.mediumRust[idx] > 0) {
            const dr = Math.min(grid.mediumRust[idx], 0.92 * falloff * easyScale);
            grid.mediumRust[idx] -= dr;
            result.rustRemoved += dr;
          }
        }
        continue;
      }

      if (tool === 'lemon') {
        // Lemon never cleans directly; it only penetrates and softens crust/rust so Scraper & Brush work smoothly
        if (grid.crust[idx] > 0.04 || grid.mediumRust[idx] > 0.04 || grid.tarnish[idx] > 0.05) {
          const prevSoft = grid.softened[idx];
          const nextSoft = Math.min(1, prevSoft + 0.72 * falloff * lemonScale);
          grid.softened[idx] = nextSoft;
          result.acidApplied += nextSoft - prevSoft;
        }
      } else if (tool === 'razor') {
        const curCrust = grid.crust[idx];
        const isSoft = grid.softened[idx] > 0.32;
        if (curCrust > 0.01) {
          totalCrustWeight += falloff;
          const peelRate = (isSoft ? 0.96 : 0.2) * wearScale;
          const removed = Math.min(curCrust, peelRate * falloff);
          grid.crust[idx] = curCrust - removed;
          result.crustRemoved += removed;
          if (isSoft) {
            result.softenedCrustRemoved += removed;
          } else {
            result.hardCrustHit += removed;
            hardWeight += falloff * curCrust;
          }
        }
        // Scrapes exposed medium rust, leaving subtle brownish tarnish exclusively for final Polish
        if (grid.crust[idx] < 0.25 && grid.mediumRust[idx] > 0.02) {
          const rustScrapeRate = (isSoft ? 0.32 : 0.16) * wearScale;
          const dr = Math.min(grid.mediumRust[idx], rustScrapeRate * falloff);
          grid.mediumRust[idx] -= dr;
          result.rustRemoved += dr;
        }
      } else if (tool === 'brush') {
        // Wire brush scrubs medium rust cleanly, leaving faint brownish haze strictly for final Polish
        const isSoft = grid.softened[idx] > 0.28;
        if (grid.crust[idx] > 0.02) {
          const cRate = (isSoft ? 0.42 : 0.16) * wearScale;
          const dc = Math.min(grid.crust[idx], cRate * falloff);
          grid.crust[idx] -= dc;
          result.crustRemoved += dc;
        }
        if (grid.crust[idx] < 0.65 && grid.mediumRust[idx] > 0.01) {
          const baseRate = grid.crust[idx] < 0.15 ? 0.68 : 0.34;
          const brushRate = Math.min(0.98, baseRate * (isSoft ? 1.42 : 1.0)) * wearScale;
          const removed = Math.min(grid.mediumRust[idx], brushRate * falloff);
          grid.mediumRust[idx] -= removed;
          result.rustRemoved += removed;
        }
      } else if (tool === 'laser') {
        // Precision rust laser zaps black oxide pit dots once crust & orange rust clear, before final Polish
        if (grid.crust[idx] >= 0.35) {
          const dc = Math.min(grid.crust[idx], 0.18 * wearScale * falloff);
          grid.crust[idx] -= dc;
          result.crustRemoved += dc;
        } else if (grid.mediumRust[idx] >= 0.42) {
          const dr = Math.min(grid.mediumRust[idx], 0.18 * wearScale * falloff);
          grid.mediumRust[idx] -= dr;
          result.rustRemoved += dr;
        } else if (grid.blackDots[idx] > 0.01) {
          const dotRate = (0.45 + 0.49 * wearScale) * falloff;
          const removed = Math.min(grid.blackDots[idx], dotRate);
          grid.blackDots[idx] -= removed;
          result.blackDotsRemoved += removed;
        }
      } else if (tool === 'cloth') {
        // Final Polishing Cloth clears the faint brownish oxidation film & buffs mirror shine
        if (grid.crust[idx] > 0.25) {
          const dc = Math.min(grid.crust[idx], 0.16 * wearScale * falloff);
          grid.crust[idx] -= dc;
          result.crustRemoved += dc;
        } else if (grid.mediumRust[idx] > 0.35) {
          const dr = Math.min(grid.mediumRust[idx], 0.18 * wearScale * falloff);
          grid.mediumRust[idx] -= dr;
          result.rustRemoved += dr;
        } else {
          if (grid.tarnish[idx] > 0.01) {
            const removed = Math.min(grid.tarnish[idx], 0.92 * wearScale * falloff);
            grid.tarnish[idx] -= removed;
            result.tarnishRemoved += removed;
          }
          if (grid.tarnish[idx] < 0.45 && grid.polish[idx] < 1) {
            const added = Math.min(1 - grid.polish[idx], 0.88 * wearScale * falloff);
            grid.polish[idx] += added;
            result.polishAdded += added;
          }
        }
      }
    }
  }

  if (totalCrustWeight > 0) {
    result.resistanceRatio = Math.min(1, hardWeight / totalCrustWeight);
  }

  return result;
}

function computeSideScoreFromSums(
  active: number,
  initCrust: number,
  initRust: number,
  initTarn: number,
  initDots: number,
  cRem: number,
  rRem: number,
  tRem: number,
  dRem: number,
  pSum: number,
): number {
  if (active === 0) return 100;

  let weightSum = 0.12;
  let score = Math.max(0, Math.min(1, pSum / active)) * 0.12;

  if (initCrust > 0.001) {
    weightSum += 0.30;
    score += Math.max(0, Math.min(1, 1 - cRem / initCrust)) * 0.30;
  }
  if (initRust > 0.001) {
    weightSum += 0.27;
    score += Math.max(0, Math.min(1, 1 - rRem / initRust)) * 0.27;
  }
  if (initTarn > 0.001) {
    weightSum += 0.17;
    score += Math.max(0, Math.min(1, 1 - tRem / initTarn)) * 0.17;
  }
  if (initDots > 0.001) {
    weightSum += 0.14;
    score += Math.max(0, Math.min(1, 1 - dRem / initDots)) * 0.14;
  }

  return Math.max(0, Math.min(100, Math.round((score / Math.max(0.001, weightSum)) * 100)));
}

/**
 * Computes weighted restoration percentage across both sides of all active object cells
 * in a single pass over precomputed active side indices.
 */
export function computeRestorationProgress(
  grid: RestorationGrid,
  difficultyConfig?: Partial<RelicDifficultyConfig>,
): RestorationProgress {
  const completionThreshold =
    difficultyConfig?.completionThreshold ?? COMPLETION_SNAP_THRESHOLD;
  const crustClearedReq = difficultyConfig?.crustClearedReq ?? 0.94;
  const rustBrushedReq = difficultyConfig?.rustBrushedReq ?? 0.93;
  const dotsClearedReq = difficultyConfig?.dotsClearedReq ?? 0.91;
  const tarnishWipedReq = difficultyConfig?.tarnishWipedReq ?? 0.93;

  const { crust, mediumRust, tarnish, blackDots, polish, softened } = grid;

  let s1CRem = 0;
  let s1RRem = 0;
  let s1TRem = 0;
  let s1DRem = 0;
  let s1PSum = 0;
  let s1Soft = 0;
  const s1Idx = grid.side1Indices;
  for (let k = 0; k < s1Idx.length; k++) {
    const i = s1Idx[k];
    const c = crust[i];
    s1CRem += c;
    s1RRem += mediumRust[i];
    s1TRem += tarnish[i];
    s1DRem += blackDots[i];
    s1PSum += polish[i];
    s1Soft += c > 0.05 ? softened[i] : 1;
  }

  let s2CRem = 0;
  let s2RRem = 0;
  let s2TRem = 0;
  let s2DRem = 0;
  let s2PSum = 0;
  let s2Soft = 0;
  const s2Idx = grid.side2Indices;
  for (let k = 0; k < s2Idx.length; k++) {
    const i = s2Idx[k];
    const c = crust[i];
    s2CRem += c;
    s2RRem += mediumRust[i];
    s2TRem += tarnish[i];
    s2DRem += blackDots[i];
    s2PSum += polish[i];
    s2Soft += c > 0.05 ? softened[i] : 1;
  }

  const crustRemain = s1CRem + s2CRem;
  const rustRemain = s1RRem + s2RRem;
  const tarnishRemain = s1TRem + s2TRem;
  const blackDotsRemain = s1DRem + s2DRem;
  const polishSum = s1PSum + s2PSum;
  const softSum = s1Soft + s2Soft;
  const total = grid.activeCount;

  const crustCleared = Math.max(
    0,
    Math.min(1, 1 - crustRemain / grid.initialCrustTotal),
  );
  const rustBrushed = Math.max(
    0,
    Math.min(1, 1 - rustRemain / grid.initialRustTotal),
  );
  const tarnishWiped = Math.max(
    0,
    Math.min(1, 1 - tarnishRemain / grid.initialTarnishTotal),
  );
  const blackDotsCleared = Math.max(
    0,
    Math.min(1, 1 - blackDotsRemain / grid.initialBlackDotsTotal),
  );
  const polishRatio = Math.max(0, Math.min(1, polishSum / total));
  const soakedRatio = Math.max(0, Math.min(1, softSum / total));

  const rawPercent =
    (crustCleared * 0.28 +
      rustBrushed * 0.26 +
      blackDotsCleared * 0.14 +
      tarnishWiped * 0.18 +
      polishRatio * 0.14) *
    100;

  const isComplete =
    rawPercent >= completionThreshold &&
    crustCleared >= crustClearedReq &&
    rustBrushed >= rustBrushedReq &&
    blackDotsCleared >= dotsClearedReq &&
    tarnishWiped >= tarnishWipedReq;

  const percent = isComplete ? 100 : Math.min(99, Math.round(rawPercent));
  const side1Percent = isComplete
    ? 100
    : computeSideScoreFromSums(
        grid.side1ActiveCount,
        grid.side1InitialCrust,
        grid.side1InitialRust,
        grid.side1InitialTarnish,
        grid.side1InitialDots,
        s1CRem,
        s1RRem,
        s1TRem,
        s1DRem,
        s1PSum,
      );
  const side2Percent = isComplete
    ? 100
    : computeSideScoreFromSums(
        grid.side2ActiveCount,
        grid.side2InitialCrust,
        grid.side2InitialRust,
        grid.side2InitialTarnish,
        grid.side2InitialDots,
        s2CRem,
        s2RRem,
        s2TRem,
        s2DRem,
        s2PSum,
      );

  let dominantLayer: DominantCorrosionLayer = 'polish';
  if (crustCleared < 0.84) {
    dominantLayer = soakedRatio < 0.35 ? 'crust' : 'soften';
  } else if (rustBrushed < 0.85) {
    dominantLayer = 'rust';
  } else if (blackDotsCleared < 0.92) {
    dominantLayer = 'dots';
  } else if (tarnishWiped < 0.91) {
    dominantLayer = 'tarnish';
  }

  return {
    percent,
    rawPercent,
    side1Percent,
    side2Percent,
    dominantLayer,
    crustClearedPercent: Math.round(crustCleared * 100),
    rustBrushedPercent: Math.round(rustBrushed * 100),
    tarnishWipedPercent: Math.round(tarnishWiped * 100),
    blackDotsClearedPercent: Math.round(blackDotsCleared * 100),
    polishPercent: Math.round(polishRatio * 100),
    soakedPercent: Math.round(soakedRatio * 100),
    isComplete,
  };
}

/**
 * Snap-clears any remaining micro-specks when completion threshold is reached.
 */
export function finalizeGridToComplete(grid: RestorationGrid): void {
  const { activeIndices, crust, mediumRust, tarnish, blackDots, polish } = grid;
  for (let k = 0; k < activeIndices.length; k++) {
    const i = activeIndices[k];
    crust[i] = 0;
    mediumRust[i] = 0;
    tarnish[i] = 0;
    blackDots[i] = 0;
    polish[i] = 1;
  }
}

export function formatDuration(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Synchronizes a single RestorationGrid cell directly from rendered layer pixel alphas,
 * guaranteeing 1:1 parity between canvas visuals and HUD restoration percentage.
 */
export function syncGridCellFromAlphas(
  grid: RestorationGrid,
  idx: number,
  crustAlpha: number,
  initialCrustAlpha: number,
  softenAlpha: number,
  rustAlpha: number,
  initialRustAlpha: number,
  tarnishAlpha: number,
  initialTarnishAlpha: number,
  polishAlpha: number,
  blackDotAlpha = 0,
  initialBlackDotAlpha = 0,
): void {
  if (grid.mask[idx] === 0) return;

  grid.crust[idx] =
    initialCrustAlpha > 40
      ? Math.max(0, Math.min(1, crustAlpha / initialCrustAlpha))
      : 0;
  grid.softened[idx] = Math.max(0, Math.min(1, softenAlpha / 210));
  grid.mediumRust[idx] =
    initialRustAlpha > 30
      ? Math.max(0, Math.min(1, rustAlpha / initialRustAlpha))
      : 0;
  grid.tarnish[idx] =
    initialTarnishAlpha > 30
      ? Math.max(0, Math.min(1, tarnishAlpha / initialTarnishAlpha))
      : 0;
  grid.blackDots[idx] =
    initialBlackDotAlpha > 40
      ? Math.max(0, Math.min(1, blackDotAlpha / initialBlackDotAlpha))
      : 0;
  grid.polish[idx] = Math.max(0, Math.min(1, polishAlpha / 220));
}

export interface ScrapColorPalette {
  r: number;
  g: number;
  b: number;
  color: string;
  flakeColor: string;
  edgeColor: string;
  midRgba: string;
  outerRgba: string;
}

export interface WasteSpawnBudget {
  count: number;
  remainder: number;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/**
 * Converts an sRGB byte channel (0..255) to Linear-sRGB (0..1) using the
 * standard IEC 61966-2-1 transfer function so Three.js instance colors
 * match SRGBColorSpace canvas textures pixel-for-pixel.
 */
export function srgbByteToLinearComponent(byte: number): number {
  const c = Math.max(0, Math.min(1, byte / 255));
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}

/**
 * Computes exact Linear-sRGB color components from removed corrosion sRGB bytes.
 */
export function computeLinearWasteRgb(
  r: number,
  g: number,
  b: number,
): { r: number; g: number; b: number } {
  return {
    r: srgbByteToLinearComponent(r),
    g: srgbByteToLinearComponent(g),
    b: srgbByteToLinearComponent(b),
  };
}

/**
 * Computes an exact RGB waste palette matching the weighted average of pixels
 * actually removed from the corrosion layers during a tool stamp.
 */
export function computeScrapColorFromTotals(
  sumR: number,
  sumG: number,
  sumB: number,
  totalWeight: number,
  fallback = { r: 101, g: 49, b: 24 },
): ScrapColorPalette {
  const valid = totalWeight > 0.0001;
  const r = clampByte(valid ? sumR / totalWeight : fallback.r);
  const g = clampByte(valid ? sumG / totalWeight : fallback.g);
  const b = clampByte(valid ? sumB / totalWeight : fallback.b);

  const fR = clampByte(r - 8);
  const fG = clampByte(g - 5);
  const fB = clampByte(b - 3);

  const eR = clampByte(r + 36);
  const eG = clampByte(g + 26);
  const eB = clampByte(b + 15);

  return {
    r,
    g,
    b,
    color: `rgb(${r}, ${g}, ${b})`,
    flakeColor: `rgb(${fR}, ${fG}, ${fB})`,
    edgeColor: `rgb(${eR}, ${eG}, ${eB})`,
    midRgba: `rgba(${r}, ${g}, ${b}, 0.42)`,
    outerRgba: `rgba(${r}, ${g}, ${b}, 0)`,
  };
}

/**
 * Applies subtle natural luminance variation to an RGB dust/scrap shade.
 */
export function varyRgbString(
  r: number,
  g: number,
  b: number,
  delta: number,
): string {
  const vr = clampByte(r + delta);
  const vg = clampByte(g + delta * 0.72);
  const vb = clampByte(b + delta * 0.45);
  return `rgb(${vr}, ${vg}, ${vb})`;
}

/**
 * Converts accumulated removed-scrap mass into discrete spawned particle count
 * capped at maxBurst per sub-step so waste density tracks actual scrap removed.
 */
export function consumeScrapMass(
  accumulated: number,
  unitCost: number,
  maxBurst: number,
): WasteSpawnBudget {
  if (accumulated <= 0 || unitCost <= 0) {
    return { count: 0, remainder: Math.max(0, accumulated) };
  }
  const rawCount = Math.floor(accumulated / unitCost);
  const count = Math.max(0, Math.min(maxBurst, rawCount));
  const remainder = Math.max(0, accumulated - rawCount * unitCost);
  return { count, remainder };
}

/**
 * Computes balanced background soundtrack volume so it stays cozy underneath
 * ASMR tool foley during active play and softens gently when paused.
 */
export function getSoundtrackTargetVolume(
  phase: GamePhase,
  muted: boolean,
): number {
  if (muted) return 0;
  if (phase === 'paused') return 0.11;
  if (phase === 'title') return 0.18;
  if (phase === 'victory') return 0.22;
  return 0.26;
}

export const COMPLETION_ANIM_DURATION_SEC = 2.6;

export interface CompletionFlightState {
  phase: 'gleam' | 'lift' | 'fly' | 'settled';
  flyProgress: number;
  centerX: number;
  centerY: number;
  scale: number;
  rotationRad: number;
  boardShadowAlpha: number;
  trayShadowAlpha: number;
  gleamSweep: number;
  clipToTray: boolean;
  isComplete: boolean;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Computes the 100%-restored celebration flight kinematics:
 * 1) gleam sweep on the board,
 * 2) item lifts up slightly toward the viewer & starts rotating,
 * 3) item continues rotating, decreases in size, and arcs into the background shiny pile.
 */
export function computeCompletionFlightState(
  timerSec: number,
  startCenterX: number,
  startCenterY: number,
  targetCenterX: number,
  targetCenterY: number,
  targetScale = 0.165,
): CompletionFlightState {
  const t = Math.max(0, timerSec);
  const gleamSweep = clamp01(t / 0.72);

  const uLift = clamp01((t - 0.3) / 0.75);
  const sLift = 1 - Math.pow(1 - uLift, 3);

  const uFly = clamp01((t - 1.05) / 1.25);
  const sFly =
    uFly < 0.5
      ? 4 * uFly * uFly * uFly
      : 1 - Math.pow(-2 * uFly + 2, 3) / 2;

  const liftCenterY = startCenterY - 58 * sLift;
  const liftScale = 1 + 0.14 * sLift;

  const centerX = startCenterX + (targetCenterX - startCenterX) * sFly;
  const centerY =
    liftCenterY +
    (targetCenterY - liftCenterY) * sFly -
    Math.sin(sFly * Math.PI) * 26;
  const scale = liftScale + (targetScale - liftScale) * sFly;
  const rotationRad = 0.62 * sLift + 1.83 * sFly;

  const shadowT = clamp01((t - 0.3) / 0.45);
  const boardShadowAlpha = (1 - shadowT) * (1 - shadowT);
  const trayShadowAlpha = clamp01((uFly - 0.68) / 0.32);

  let phase: CompletionFlightState['phase'] = 'settled';
  if (t < 0.3) phase = 'gleam';
  else if (t < 1.05) phase = 'lift';
  else if (uFly < 1) phase = 'fly';

  return {
    phase,
    flyProgress: uFly,
    centerX,
    centerY,
    scale,
    rotationRad,
    boardShadowAlpha,
    trayShadowAlpha,
    gleamSweep,
    clipToTray: uFly >= 0.78,
    isComplete: t >= COMPLETION_ANIM_DURATION_SEC,
  };
}

export interface WasteEvaporationVisual {
  scaleFactor: number;
  alphaFactor: number;
  shimmerIntensity: number;
}

/**
 * Computes normalized visual curves for celebratory party wastage evaporation:
 * a brief festive pop -> luminous shimmer as scrap rises -> smooth shrink & dissolve to 0.
 */
export function computeWasteEvaporationVisual(
  progress01: number,
): WasteEvaporationVisual {
  const t = clamp01(progress01);

  // Quick celebratory pop (1.0 -> 1.14) around t = 0.14, then smooth shrink -> 0.12
  const pop = t < 0.18 ? Math.sin((t / 0.18) * (Math.PI * 0.5)) * 0.14 : 0;
  const shrinkT = clamp01((t - 0.18) / 0.82);
  const easedShrink = shrinkT * shrinkT * (3 - 2 * shrinkT);
  const scaleFactor =
    t < 0.18 ? 1 + pop : Math.max(0.1, 1.14 * (1 - easedShrink * 0.88));

  // Stay crisp while rising initially, then evaporate smoothly to zero
  const fadeT = clamp01((t - 0.24) / 0.76);
  const alphaFactor = Math.max(0, 1 - Math.pow(fadeT, 1.45));

  // Warm golden/party glow peaks mid-rise as scrap turns into rising vapor
  const shimmerIntensity = Math.sin(t * Math.PI) * (1 - fadeT * 0.35);

  return {
    scaleFactor,
    alphaFactor,
    shimmerIntensity,
  };
}

export interface TurnControlState {
  yaw: number;
  pitch: number;
  targetYaw: number;
  targetPitch: number;
}

export function createTurnControlState(
  initialYaw = 0,
  initialPitch = 0,
): TurnControlState {
  return {
    yaw: initialYaw,
    pitch: initialPitch,
    targetYaw: initialYaw,
    targetPitch: initialPitch,
  };
}

export const TURN_MIN_PITCH = -1.95;
export const TURN_MAX_PITCH = 1.55;

/**
 * Smooth vertical inspection lift when tilting upright/pedestal relics steeply
 * so wide lower bases (such as Level 2 Handpump) clear the platter and cutting board
 * across all 360° yaw angles without hitting the table mid-tilt.
 */
export function computeTurnPitchLift(id: ObjectId, pitch: number): number {
  const amp =
    id === 'handpump'
      ? 0.36
      : id === 'bell' || id === 'lantern' || id === 'vise'
        ? 0.26
        : id === 'padlock' || id === 'gearbox' || id === 'bicycle'
          ? 0.18
          : 0;
  if (amp <= 0) return 0;
  const clampedAngle = Math.min(Math.PI * 0.5, Math.abs(pitch) * 1.8);
  return amp * Math.sin(clampedAngle);
}

/**
 * Applies pointer drag deltas from outside the 3D hero object to turn yaw/pitch smoothly.
 */
export function applyOutsideDragDelta(
  state: TurnControlState,
  deltaX: number,
  deltaY: number,
  sensitivity = 0.0085,
): void {
  state.targetYaw += deltaX * sensitivity;
  state.targetPitch = Math.max(
    TURN_MIN_PITCH,
    Math.min(TURN_MAX_PITCH, state.targetPitch + deltaY * sensitivity * 0.95),
  );
}

/**
 * Steps Left/Right arrow continuous rotation + exponential damping for 3D item turning.
 */
export function stepTurnControl(
  state: TurnControlState,
  turnDirection: -1 | 0 | 1,
  dt: number,
  keyTurnSpeedRadPerSec = 2.45,
  dampingRate = 14,
): boolean {
  const safeDt = Math.max(0, Math.min(0.22, dt));
  if (turnDirection !== 0) {
    state.targetYaw += turnDirection * keyTurnSpeedRadPerSec * safeDt;
  }

  const alpha = 1 - Math.exp(-dampingRate * safeDt);
  const dYaw = state.targetYaw - state.yaw;
  const dPitch = state.targetPitch - state.pitch;

  state.yaw += dYaw * alpha;
  state.pitch += dPitch * alpha;

  return (
    turnDirection !== 0 ||
    Math.abs(dYaw) > 0.0005 ||
    Math.abs(dPitch) > 0.0005
  );
}

export interface TableColliderBounds {
  boardTopY: number;
  boardMinX: number;
  boardMaxX: number;
  boardMinZ: number;
  boardMaxZ: number;
  platterTopY?: number;
  platterRadius?: number;
  platterCenterZ?: number;
  counterTopY: number;
  curbTopY: number;
  curbMaxZ: number;
  clearance: number;
}

export interface HeroTableCollisionResult {
  safePitch: number;
  liftY: number;
  colliding: boolean;
  minWorldY: number;
}

/**
 * Returns the physical surface elevation (turntable platter/cutting board/counter/backsplash curb) beneath world (x, z).
 */
export function getTableSurfaceYAtXZ(
  x: number,
  z: number,
  bounds: TableColliderBounds,
): number {
  if (
    bounds.platterTopY !== undefined &&
    bounds.platterRadius !== undefined &&
    bounds.platterRadius > 0
  ) {
    const cz = bounds.platterCenterZ ?? 0.16;
    if (x * x + (z - cz) * (z - cz) <= bounds.platterRadius * bounds.platterRadius) {
      return Math.max(bounds.boardTopY, bounds.platterTopY);
    }
  }
  if (
    x >= bounds.boardMinX &&
    x <= bounds.boardMaxX &&
    z >= bounds.boardMinZ &&
    z <= bounds.boardMaxZ
  ) {
    return bounds.boardTopY;
  }
  if (z <= bounds.curbMaxZ) {
    return bounds.curbTopY;
  }
  return bounds.counterTopY;
}

/**
 * Computes minimum vertical clearance across all local 3D collider vertices transformed
 * by Three.js 'XYZ' Euler rotation (Rx * Ry) at (posX, posY, posZ).
 */
export function computeHeroMinClearance(
  points: readonly Vec3Like[],
  posX: number,
  posY: number,
  posZ: number,
  rx: number,
  ry: number,
  bounds: TableColliderBounds,
  scale = 1,
  rz = 0,
): { minClearance: number; minWorldY: number } {
  if (points.length === 0) {
    return { minClearance: 1, minWorldY: posY };
  }
  const cosZ = Math.cos(rz);
  const sinZ = Math.sin(rz);
  const cosY = Math.cos(ry);
  const sinY = Math.sin(ry);
  const cosX = Math.cos(rx);
  const sinX = Math.sin(rx);

  let minClearance = Infinity;
  let minWorldY = Infinity;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const lx = p.x * scale;
    const ly = p.y * scale;
    const lz = p.z * scale;
    // Apply Rz first, then Ry, then Rx (matches Three.js Euler order 'XYZ': Rx * Ry * Rz)
    const x0 = lx * cosZ - ly * sinZ;
    const y0 = lx * sinZ + ly * cosZ;
    const z0 = lz;
    const wx = posX + x0 * cosY + z0 * sinY;
    const z1 = -x0 * sinY + z0 * cosY;
    const wy = posY + y0 * cosX - z1 * sinX;
    const wz = posZ + y0 * sinX + z1 * cosX;

    const floorY = getTableSurfaceYAtXZ(wx, wz, bounds) + bounds.clearance;
    const clearance = wy - floorY;
    if (clearance < minClearance) minClearance = clearance;
    if (wy < minWorldY) minWorldY = wy;
  }

  return { minClearance, minWorldY };
}

/**
 * Enforces solid collision between the rotating 3D item and the cutting board / table below.
 * Stops downward pitch right where the item touches the table surface and guarantees zero penetration.
 */
export function resolveHeroTableCollision(
  points: readonly Vec3Like[],
  posX: number,
  baseCenterY: number,
  posZ: number,
  baseTiltX: number,
  yaw: number,
  desiredPitch: number,
  bounds: TableColliderBounds,
  scale = 1,
  rz = 0,
): HeroTableCollisionResult {
  const initial = computeHeroMinClearance(
    points,
    posX,
    baseCenterY,
    posZ,
    baseTiltX + desiredPitch,
    yaw,
    bounds,
    scale,
    rz,
  );
  if (initial.minClearance >= 0) {
    return {
      safePitch: desiredPitch,
      liftY: 0,
      colliding: false,
      minWorldY: initial.minWorldY,
    };
  }

  // Binary search between level (pitch = 0) and desiredPitch for the exact table-touch angle
  const level = computeHeroMinClearance(
    points,
    posX,
    baseCenterY,
    posZ,
    baseTiltX,
    yaw,
    bounds,
    scale,
    rz,
  );

  if (level.minClearance >= 0) {
    let safe = 0;
    let unsafe = desiredPitch;
    let safeWorldY = level.minWorldY;

    for (let iter = 0; iter < 12; iter++) {
      const mid = (safe + unsafe) * 0.5;
      const probe = computeHeroMinClearance(
        points,
        posX,
        baseCenterY,
        posZ,
        baseTiltX + mid,
        yaw,
        bounds,
        scale,
        rz,
      );
      if (probe.minClearance >= 0) {
        safe = mid;
        safeWorldY = probe.minWorldY;
      } else {
        unsafe = mid;
      }
    }

    return {
      safePitch: safe,
      liftY: 0,
      colliding: true,
      minWorldY: safeWorldY,
    };
  }

  // Fallback invariant: if even level pose touches, lift item cleanly so minClearance === 0
  const liftY = -level.minClearance;
  return {
    safePitch: 0,
    liftY,
    colliding: true,
    minWorldY: level.minWorldY + liftY,
  };
}

/**
 * Converts Three.js CanvasTexture UV coordinates (v=1 top, v=0 bottom)
 * into canvas 2D pixel coordinates (y=0 top, y=height-1 bottom).
 */
export function uvToCanvasPixel(
  u: number,
  v: number,
  width: number,
  height: number,
): Point2D {
  const cu = Math.max(0, Math.min(1, u));
  const cv = Math.max(0, Math.min(1, v));
  return {
    x: Math.max(0, Math.min(width - 1, cu * width)),
    y: Math.max(0, Math.min(height - 1, (1 - cv) * height)),
  };
}

/**
 * Classifies whether a triangle belongs to the front hemisphere (+Z) or back hemisphere (-Z)
 * of a dual-sided 3D restoration atlas so front/back corrosion stays cleanly separated.
 */
export function isTriangleFrontHemisphere(
  centerZ: number,
  faceNormalZ: number,
): boolean {
  if (Math.abs(faceNormalZ) > 0.08) {
    return faceNormalZ >= 0;
  }
  return centerZ >= 0;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/**
 * Computes a normalized outward tool-surface axis biased toward the camera hemisphere
 * so tools stay cleanly in front of curved/grazing 3D silhouettes instead of dipping inside.
 */
export function computeOutwardSafeAxis(
  surfaceNormal: Vec3Like,
  toCamera: Vec3Like,
): Vec3Like {
  const nLen = Math.hypot(surfaceNormal.x, surfaceNormal.y, surfaceNormal.z) || 1;
  const nx = surfaceNormal.x / nLen;
  const ny = surfaceNormal.y / nLen;
  const nz = surfaceNormal.z / nLen;

  const cLen = Math.hypot(toCamera.x, toCamera.y, toCamera.z) || 1;
  const cx = toCamera.x / cLen;
  const cy = toCamera.y / cLen;
  const cz = toCamera.z / cLen;

  // Blend strongly with surface normal, but enforce minimum camera-facing dot >= 0.45
  let bx = nx * 0.72 + cx * 0.28;
  let by = ny * 0.72 + cy * 0.28;
  let bz = nz * 0.72 + cz * 0.28;
  let bLen = Math.hypot(bx, by, bz) || 1;
  bx /= bLen;
  by /= bLen;
  bz /= bLen;

  const dotCam = bx * cx + by * cy + bz * cz;
  if (dotCam < 0.45) {
    const push = 0.45 - dotCam;
    bx += cx * push * 1.4;
    by += cy * push * 1.4;
    bz += cz * push * 1.4;
    bLen = Math.hypot(bx, by, bz) || 1;
    bx /= bLen;
    by /= bLen;
    bz /= bLen;
  }

  return { x: bx, y: by, z: bz };
}

/**
 * Determines whether releasing the mouse after a tool stroke should trigger
 * the gravity drop-to-table animation (true when released off-item or when no rust/progress occurred).
 */
export function shouldDropToolOnRelease(
  isTouchingItemAtRelease: boolean,
  removedRustOrProgress: boolean,
  hadToolContact: boolean,
): boolean {
  if (!hadToolContact) return false;
  return !isTouchingItemAtRelease || !removedRustOrProgress;
}

export interface ToolDropPhysicsState {
  active: boolean;
  settled: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  targetRz: number;
  bounces: number;
  restAge: number;
  tableY: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  opacity: number;
}

export interface ToolDropStepResult {
  stillVisible: boolean;
  justBounced: boolean;
}

/**
 * Visual 3D scale multiplier per tool: every tool except the laser pen is half-scale (0.5)
 * with preserved 1:1:1 aspect ratio, while laser remains at 1.0.
 */
export function getToolVisualScale(tool: ToolId): number {
  return tool === 'laser' ? 1 : 0.5;
}

/**
 * Per-tool ergonomic flat resting pitch/offset so every tool sits flush on top of the cutting board.
 */
export function getToolTableRestPose(tool: ToolId): {
  restRz: number;
  restYOffset: number;
} {
  if (tool === 'lemon') return { restRz: 0.42, restYOffset: 0.038 };
  if (tool === 'razor') return { restRz: -0.22, restYOffset: 0.016 };
  if (tool === 'brush') return { restRz: -0.14, restYOffset: 0.012 };
  if (tool === 'laser') return { restRz: -0.36, restYOffset: 0.055 };
  return { restRz: 0, restYOffset: 0.008 };
}

/**
 * Creates a tool resting cleanly on the front-left of the wooden workbench board
 * whenever the cursor is not touching the item.
 */
export function createTableRestingToolState(
  tableTopY: number,
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  tool: ToolId,
): ToolDropPhysicsState {
  const { restRz, restYOffset } = getToolTableRestPose(tool);
  const restX = Math.max(bounds.minX + 0.45, Math.min(bounds.maxX - 0.45, -1.22));
  const restZ = Math.max(bounds.minZ + 0.72, Math.min(bounds.maxZ - 0.25, 1.02));
  return {
    active: true,
    settled: true,
    x: restX,
    y: tableTopY + restYOffset,
    z: restZ,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0.28,
    rz: restRz,
    vrx: 0,
    vry: 0,
    vrz: 0,
    targetRz: restRz,
    bounces: 1,
    restAge: 0,
    tableY: tableTopY + restYOffset,
    minX: bounds.minX + 0.25,
    maxX: bounds.maxX - 0.25,
    minZ: bounds.minZ + 0.65,
    maxZ: bounds.maxZ - 0.12,
    opacity: 1,
  };
}

export function createToolDropPhysics(
  startPos: Vec3Like,
  startRot: Vec3Like,
  tableTopY: number,
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  tool: ToolId = 'razor',
  gentleHoverDrop = false,
): ToolDropPhysicsState {
  const { restRz, restYOffset } = getToolTableRestPose(tool);
  const targetDockX = -1.18;
  return {
    active: true,
    settled: false,
    x: startPos.x,
    y: startPos.y,
    // Start well in front of widest relic silhouette (e.g. flared bell mouth at z~0.95) so tool never clips while falling
    z: Math.min(bounds.maxZ - 0.14, Math.max(bounds.minZ + 0.55, 1.04, startPos.z + 0.24)),
    vx: (targetDockX - startPos.x) * (gentleHoverDrop ? 0.75 : 0.45),
    vy: gentleHoverDrop ? 0.05 : 0.35,
    vz: gentleHoverDrop ? 0.95 : 0.78,
    rx: startRot.x,
    ry: startRot.y,
    rz: startRot.z,
    vrx: gentleHoverDrop ? 1.8 : 3.4,
    vry: gentleHoverDrop ? 0.8 : 1.6,
    vrz: gentleHoverDrop ? -1.4 : -2.8,
    targetRz: restRz,
    bounces: 0,
    restAge: 0,
    tableY: tableTopY + restYOffset,
    minX: bounds.minX + 0.25,
    maxX: bounds.maxX - 0.25,
    minZ: bounds.minZ + 0.65,
    maxZ: bounds.maxZ - 0.12,
    opacity: 1,
  };
}

/**
 * Advances 3D gravity drop, soft table bounce, and flat resting pose on the table below.
 * Once settled, the tool remains cleanly resting on the cutting board until picked up.
 */
export function stepToolDropPhysics(
  state: ToolDropPhysicsState,
  dt: number,
  gravity = -13.5,
): ToolDropStepResult {
  if (!state.active) {
    return { stillVisible: false, justBounced: false };
  }

  const safeDt = Math.max(0.001, Math.min(0.18, dt));
  let justBounced = false;

  if (!state.settled) {
    state.vy += gravity * safeDt;
    state.vx *= Math.pow(0.65, safeDt);
    state.vz *= Math.pow(0.65, safeDt);

    state.x = Math.max(state.minX, Math.min(state.maxX, state.x + state.vx * safeDt));
    state.y += state.vy * safeDt;
    state.z = Math.max(state.minZ, Math.min(state.maxZ, state.z + state.vz * safeDt));

    state.rx += state.vrx * safeDt;
    state.ry += state.vry * safeDt;
    state.rz += state.vrz * safeDt;

    if (state.y <= state.tableY) {
      state.y = state.tableY;
      if (state.bounces === 0 && Math.abs(state.vy) > 1.1) {
        state.bounces += 1;
        state.vy = -state.vy * 0.28;
        state.vx *= 0.45;
        state.vz *= 0.45;
        state.vrx *= 0.25;
        state.vry *= 0.35;
        state.vrz *= 0.25;
        justBounced = true;
      } else {
        state.vy = 0;
        state.vx = 0;
        state.vz = 0;
        state.vrx = 0;
        state.vry = 0;
        state.vrz = 0;
        state.settled = true;
        justBounced = state.bounces === 0;
        state.bounces = Math.max(1, state.bounces);
        state.rx = 0;
        state.rz = state.targetRz;
      }
    }
  } else {
    state.restAge += safeDt;
    if (Math.abs(state.rx) < 0.0005 && Math.abs(state.targetRz - state.rz) < 0.0005) {
      state.rx = 0;
      state.rz = state.targetRz;
    } else {
      const flatAlpha = 1 - Math.exp(-16 * safeDt);
      state.rx += (0 - state.rx) * flatAlpha;
      state.rz += (state.targetRz - state.rz) * flatAlpha;
    }
    state.opacity = 1;
  }

  return { stillVisible: true, justBounced };
}

/**
 * Generates one concise contextual hint strictly describing the SELECTED tool
 * and the object's current dominant layer (never mentions another tool by full name,
 * and never mentions "Razor Scraper" while another tool is selected).
 */
export function getContextualToolHint(
  selectedTool: ToolId,
  progress: RestorationProgress,
): string {
  const dom = progress.dominantLayer;

  if (selectedTool === 'lemon') {
    if (dom === 'crust' || dom === 'soften') {
      return 'Lemon: soak dark crust first to soften it';
    }
    if (dom === 'rust') {
      return 'Lemon: softens orange rust so Brush scrubs smoother';
    }
    return 'Lemon: softens buildup—switch to Scraper or Brush to clean';
  }

  if (selectedTool === 'razor') {
    if (dom === 'crust') {
      return 'Scraper: soak dry dark crust slightly before peeling';
    }
    if (dom === 'soften') {
      return 'Scraper: drag across soaked crust to peel curls';
    }
    if (dom === 'rust') {
      return 'Scraper: peels stubborn heavy crust ridges';
    }
    return 'Scraper: crust is already cleared';
  }

  if (selectedTool === 'brush') {
    if (dom === 'crust' || dom === 'soften') {
      return 'Brush: works fastest after heavy crust is lifted';
    }
    if (dom === 'rust') {
      return 'Brush: scrub briskly across orange iron rust';
    }
    if (dom === 'tarnish') {
      return 'Brush: clears stubborn rust pockets';
    }
    return 'Brush: medium rust is already brushed away';
  }

  if (selectedTool === 'cloth') {
    if (dom === 'crust' || dom === 'soften' || dom === 'rust' || dom === 'dots') {
      return 'Polish: finish last after crust, rust, and pit dots are cleared';
    }
    if (dom === 'tarnish') {
      return 'Polish: buff away the faint brownish film into mirror metal';
    }
    return 'Polish: swirl gently for a final mirror shine';
  }

  // selectedTool === 'laser'
  if (dom === 'dots') {
    return 'Laser: zap remaining black pit dots before final polish';
  }
  if (dom === 'crust' || dom === 'soften' || dom === 'rust') {
    return 'Laser: precision beam targets black pit dots once rust clears';
  }
  return 'Laser: pit dots cleared—switch to Polish for final shine';
}

export interface SurfaceLayerSample {
  crust: number; // 0..1
  softened: number; // 0..1
  mediumRust: number; // 0..1
  tarnish: number; // 0..1
  blackDots: number; // 0..1
}

export interface WrongToolEvaluation {
  isWrongTool: boolean;
  recommendedTool: ToolId | null;
  message: string | null;
}

/**
 * Evaluates whether the tool currently stroking a local surface patch is mismatched
 * with the dominant layer underneath it, returning a cursor-near hint and recommended tool.
 */
export function evaluateWrongToolFeedback(
  selectedTool: ToolId,
  sample: SurfaceLayerSample,
): WrongToolEvaluation {
  const { crust, softened, mediumRust, tarnish, blackDots } = sample;

  if (selectedTool === 'razor') {
    if (crust > 0.22 && softened < 0.28) {
      return {
        isWrongTool: true,
        recommendedTool: 'lemon',
        message: 'Soften with Lemon first',
      };
    }
    if (crust < 0.14 && mediumRust > 0.28) {
      return {
        isWrongTool: true,
        recommendedTool: 'brush',
        message: 'Switch to Wire Brush',
      };
    }
  } else if (selectedTool === 'lemon') {
    if (crust > 0.22 && softened > 0.72) {
      return {
        isWrongTool: true,
        recommendedTool: 'razor',
        message: 'Ready for Scraper',
      };
    }
    if (crust < 0.12 && softened > 0.4 && mediumRust > 0.28) {
      return {
        isWrongTool: true,
        recommendedTool: 'brush',
        message: 'Try the Wire Brush',
      };
    }
    if (crust < 0.12 && mediumRust < 0.25 && blackDots > 0.12) {
      return {
        isWrongTool: true,
        recommendedTool: 'laser',
        message: 'Zap black dots with Laser',
      };
    }
    if (crust < 0.12 && mediumRust < 0.25 && tarnish > 0.25) {
      return {
        isWrongTool: true,
        recommendedTool: 'cloth',
        message: 'Finish with Polish Cloth',
      };
    }
  } else if (selectedTool === 'brush') {
    if (crust > 0.26) {
      if (softened < 0.28) {
        return {
          isWrongTool: true,
          recommendedTool: 'lemon',
          message: 'Soften with Lemon first',
        };
      }
      return {
        isWrongTool: true,
        recommendedTool: 'razor',
        message: 'Try the Scraper',
      };
    }
    if (crust < 0.12 && mediumRust < 0.18) {
      if (blackDots > 0.12) {
        return {
          isWrongTool: true,
          recommendedTool: 'laser',
          message: 'Zap black dots with Laser',
        };
      }
      if (tarnish > 0.28) {
        return {
          isWrongTool: true,
          recommendedTool: 'cloth',
          message: 'Finish with Polish Cloth',
        };
      }
    }
  } else if (selectedTool === 'laser') {
    if (crust > 0.22) {
      return softened < 0.28
        ? {
            isWrongTool: true,
            recommendedTool: 'lemon',
            message: 'Soften with Lemon first',
          }
        : {
            isWrongTool: true,
            recommendedTool: 'razor',
            message: 'Try the Scraper',
          };
    }
    if (mediumRust > 0.26) {
      return {
        isWrongTool: true,
        recommendedTool: 'brush',
        message: 'Scrub with Wire Brush',
      };
    }
    if (blackDots <= 0.05 && tarnish > 0.28) {
      return {
        isWrongTool: true,
        recommendedTool: 'cloth',
        message: 'Buff brown haze with Polish',
      };
    }
  } else if (selectedTool === 'cloth') {
    if (crust > 0.22) {
      return softened < 0.28
        ? {
            isWrongTool: true,
            recommendedTool: 'lemon',
            message: 'Soften with Lemon first',
          }
        : {
            isWrongTool: true,
            recommendedTool: 'razor',
            message: 'Try the Scraper',
          };
    }
    if (mediumRust > 0.25) {
      return {
        isWrongTool: true,
        recommendedTool: 'brush',
        message: 'Scrub with Wire Brush',
      };
    }
    if (crust < 0.12 && mediumRust < 0.15 && blackDots > 0.12) {
      return {
        isWrongTool: true,
        recommendedTool: 'laser',
        message: 'Zap black dots with Laser first',
      };
    }
  }

  return {
    isWrongTool: false,
    recommendedTool: null,
    message: null,
  };
}

/**
 * Returns true when the currently facing side is >= 90% clean while the reverse side still needs work.
 */
export function shouldShowTurnOverHint(
  activeSide: 1 | 2,
  side1Percent: number,
  side2Percent: number,
  isComplete: boolean,
): boolean {
  if (isComplete) return false;
  const visible = activeSide === 1 ? side1Percent : side2Percent;
  const hidden = activeSide === 1 ? side2Percent : side1Percent;
  return visible >= 90 && hidden < 90;
}

/**
 * Smoothly eases the displayed restoration percentage toward the live underlying raw percent.
 */
export function easeProgressValue(
  currentDisplay: number,
  targetRaw: number,
  dtSec: number,
): number {
  const safeDt = Math.max(0, Math.min(0.2, dtSec));
  if (targetRaw >= 100) return 100;
  const diff = targetRaw - currentDisplay;
  if (Math.abs(diff) < 0.05) return targetRaw;
  const alpha = 1 - Math.exp(-10 * safeDt);
  return Math.max(0, Math.min(99.4, currentDisplay + diff * alpha));
}

export const LEVEL1_RECOMMEND_CLEAN_MS = 3000;

export interface Level1TeachState {
  activeTool: ToolId;
  activeRecommendedTool: ToolId | null;
  requiresThreeSecCleaning: boolean;
  cleaningMs: number;
  reportedCompleted: boolean;
}

export function createLevel1TeachState(
  initialTool: ToolId = 'lemon',
): Level1TeachState {
  return {
    activeTool: initialTool,
    activeRecommendedTool: null,
    requiresThreeSecCleaning: initialTool === 'lemon',
    cleaningMs: 0,
    reportedCompleted: false,
  };
}

export function onLevel1ToolSelected(
  state: Level1TeachState,
  nextTool: ToolId,
): Level1TeachState {
  if (nextTool === state.activeTool) {
    return state;
  }
  const usedRecommended = state.activeRecommendedTool === nextTool;
  return {
    activeTool: nextTool,
    activeRecommendedTool: null,
    requiresThreeSecCleaning: usedRecommended,
    cleaningMs: 0,
    reportedCompleted: false,
  };
}

export function getNextLevel1ToolRecommendation(
  currentTool: ToolId,
  progress: RestorationProgress,
): ToolId | null {
  if (progress.isComplete) return null;

  const needsCrust = progress.crustClearedPercent < 90;
  const needsRust = progress.rustBrushedPercent < 90;
  const needsDots = progress.blackDotsClearedPercent < 90;
  const needsPolish =
    progress.tarnishWipedPercent < 90 || progress.polishPercent < 90;

  if (currentTool === 'lemon') {
    if (needsCrust) return 'razor';
    if (needsRust) return 'brush';
    if (needsDots) return 'laser';
    if (needsPolish) return 'cloth';
    return null;
  }
  if (currentTool === 'razor') {
    if (needsRust) return 'brush';
    if (needsDots) return 'laser';
    if (needsPolish) return 'cloth';
    return null;
  }
  if (currentTool === 'brush') {
    if (needsDots) return 'laser';
    if (needsPolish) return 'cloth';
    return null;
  }
  if (currentTool === 'laser') {
    if (needsPolish) return 'cloth';
    return null;
  }
  if (currentTool === 'cloth') {
    if (needsCrust) return progress.soakedPercent > 35 ? 'razor' : 'lemon';
    if (needsRust) return 'brush';
    if (needsDots) return 'laser';
    return null;
  }
  return null;
}

export function stepLevel1ToolCleaning(
  state: Level1TeachState,
  deltaMs: number,
  isActivelyCleaning: boolean,
  progress: RestorationProgress,
): {
  state: Level1TeachState;
  triggeredRecommendation: ToolId | null;
  completedTool: ToolId | null;
} {
  if (!isActivelyCleaning || deltaMs <= 0 || progress.isComplete) {
    return { state, triggeredRecommendation: null, completedTool: null };
  }

  const nextMs = state.cleaningMs + deltaMs;
  let nextRec = state.activeRecommendedTool;
  let nextReported = state.reportedCompleted;
  let triggered: ToolId | null = null;
  let completedTool: ToolId | null = null;

  if (
    state.requiresThreeSecCleaning &&
    nextMs >= LEVEL1_RECOMMEND_CLEAN_MS &&
    !state.reportedCompleted
  ) {
    nextReported = true;
    completedTool = state.activeTool;
    if (state.activeRecommendedTool === null) {
      const candidate = getNextLevel1ToolRecommendation(state.activeTool, progress);
      if (candidate && candidate !== state.activeTool) {
        nextRec = candidate;
        triggered = candidate;
      }
    } else {
      triggered = state.activeRecommendedTool;
    }
  }

  return {
    state: {
      ...state,
      cleaningMs: nextMs,
      activeRecommendedTool: nextRec,
      reportedCompleted: nextReported,
    },
    triggeredRecommendation: triggered,
    completedTool,
  };
}

export function canTriggerLevel1WrongToolRecommendation(
  state: Level1TeachState,
): boolean {
  if (!state.requiresThreeSecCleaning) return true;
  return state.cleaningMs >= LEVEL1_RECOMMEND_CLEAN_MS;
}

export function recordLevel1RecommendedTool(
  state: Level1TeachState,
  tool: ToolId | null,
): Level1TeachState {
  if (tool === state.activeTool) {
    return state;
  }
  return {
    ...state,
    activeRecommendedTool: tool,
    reportedCompleted:
      state.requiresThreeSecCleaning &&
      state.cleaningMs >= LEVEL1_RECOMMEND_CLEAN_MS
        ? true
        : state.reportedCompleted,
  };
}

/**
 * Clamps a canvas dirty-rect Y interval strictly to the hit point's atlas hemisphere
 * ([0, half] for front side or [half, atlasHeight] for back side) so stamping on one side
 * never bleeds across y = half onto the opposite side.
 */
export function clampAtlasBoundsToHemisphere(
  y0: number,
  y1: number,
  sampleY: number,
  atlasHeight: number,
): { y0: number; y1: number } {
  const half = atlasHeight * 0.5;
  if (sampleY < half) {
    return {
      y0: Math.max(0, y0),
      y1: Math.min(half, y1),
    };
  }
  return {
    y0: Math.max(half, y0),
    y1: Math.min(atlasHeight, y1),
  };
}

/**
 * Resolves the structural UV island group ID under a stroke point, checking a small 3px
 * neighborhood fallback for exact triangle border hits.
 */
export function resolveStrokePartGroupId(
  partOwnerMask: Uint8Array,
  atlasSize: number,
  pts: readonly Point2D[],
): number {
  if (pts.length === 0 || partOwnerMask.length < atlasSize * atlasSize) {
    return 0;
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const cx = Math.max(0, Math.min(atlasSize - 1, Math.round(pts[i].x)));
    const cy = Math.max(0, Math.min(atlasSize - 1, Math.round(pts[i].y)));
    const direct = partOwnerMask[cy * atlasSize + cx];
    if (direct !== 0) return direct;
  }
  const anchor = pts[pts.length - 1];
  const ax = Math.max(0, Math.min(atlasSize - 1, Math.round(anchor.x)));
  const ay = Math.max(0, Math.min(atlasSize - 1, Math.round(anchor.y)));
  for (let r = 1; r <= 3; r++) {
    for (let dy = -r; dy <= r; dy++) {
      const ny = ay + dy;
      if (ny < 0 || ny >= atlasSize) continue;
      for (let dx = -r; dx <= r; dx++) {
        const nx = ax + dx;
        if (nx < 0 || nx >= atlasSize) continue;
        const g = partOwnerMask[ny * atlasSize + nx];
        if (g !== 0) return g;
      }
    }
  }
  return 0;
}

/**
 * Checks whether consecutive atlas hit points belong to the same continuous surface
 * without crossing hemispheres, switching part islands, jumping far, or bridging across
 * empty UV air gaps (such as between wrench jaws or inside cutouts).
 */
export function shouldContinueAtlasStrokeSegment(
  prev: Point2D,
  next: Point2D,
  prevGroupId: number,
  nextGroupId: number,
  atlasSize: number,
  partOwnerMask?: Uint8Array,
): boolean {
  const half = atlasSize * 0.5;
  if ((prev.y < half) !== (next.y < half)) {
    return false;
  }
  if (prevGroupId !== 0 && nextGroupId !== 0 && prevGroupId !== nextGroupId) {
    return false;
  }
  const dist = Math.hypot(next.x - prev.x, next.y - prev.y);
  if (dist > 72) {
    return false;
  }
  if (partOwnerMask && partOwnerMask.length >= atlasSize * atlasSize && dist > 14) {
    const expectedGroup = nextGroupId !== 0 ? nextGroupId : prevGroupId;
    for (const t of [0.25, 0.5, 0.75]) {
      const sx = Math.max(
        0,
        Math.min(atlasSize - 1, Math.round(prev.x + (next.x - prev.x) * t)),
      );
      const sy = Math.max(
        0,
        Math.min(atlasSize - 1, Math.round(prev.y + (next.y - prev.y) * t)),
      );
      const g = partOwnerMask[sy * atlasSize + sx];
      if (g === 0) return false;
      if (expectedGroup !== 0 && g !== expectedGroup) return false;
    }
  }
  return true;
}

const MOBILE_HERO_SCALE_MAP: Record<ObjectId, number> = {
  wrench: 0.75,
  bolt: 0.82,
  saw: 0.78,
  bicycle: 0.78,
  gearbox: 0.96,
  vise: 0.87,
  bell: 0.86,
  handpump: 1.14,
  lantern: 1.14,
  padlock: 1.20,
};

const MOBILE_HERO_ROLL_MAP: Partial<Record<ObjectId, number>> = {
  wrench: -0.58,
  bolt: -0.56,
  saw: -0.56,
};

const MOBILE_HERO_YAW_MAP: Partial<Record<ObjectId, number>> = {
  wrench: -0.32,
  bolt: -0.30,
  saw: -0.28,
  bicycle: 0.62,
  gearbox: 0.34,
  vise: -0.24,
};

const MOBILE_HERO_OFFSET_MAP: Partial<Record<ObjectId, number>> = {
  wrench: 0.18,
  bolt: 0.16,
  saw: 0.22,
  bicycle: -0.02,
  gearbox: 0.02,
  vise: -0.24,
  bell: 0.02,
  handpump: 0.08,
  lantern: 0.08,
  padlock: 0.12,
};

const MOBILE_PLINTH_LIFT_MAP: Partial<Record<ObjectId, number>> = {
  bicycle: 0.11,
  handpump: -0.02,
  lantern: -0.02,
  vise: 0.08,
};

const DESKTOP_HERO_SCALE_MAP: Record<ObjectId, number> = {
  wrench: 1.18,
  bolt: 1.18,
  saw: 1.20,
  bicycle: 1.16,
  gearbox: 1.26,
  vise: 1.26,
  bell: 1.08,
  handpump: 1.30,
  lantern: 1.30,
  padlock: 1.34,
};

/**
 * Returns responsive hero scale, vertical fulcrum offset, presentation yaw, roll angle,
 * effective baseTiltX, and plinth support lift so items stay grounded on their stand and
 * rotate smoothly around a true vertical axis on mobile and desktop without platter clipping.
 */
export function getResponsiveHeroLayout(
  id: ObjectId,
  baseCenterY: number,
  viewportWidth: number,
  defaultBaseTiltX = 0,
): {
  scale: number;
  centerYOffset: number;
  initialYaw: number;
  rollZ: number;
  plinthLift: number;
  baseTiltX: number;
} {
  if (viewportWidth >= 720) {
    const scale = DESKTOP_HERO_SCALE_MAP[id] ?? 1.22;
    const centerYOffset = Math.max(0, (baseCenterY - 0.10) * (scale - 1));
    return {
      scale,
      centerYOffset,
      initialYaw: 0.18,
      rollZ: 0,
      plinthLift: 0,
      baseTiltX: defaultBaseTiltX,
    };
  }

  const scale = MOBILE_HERO_SCALE_MAP[id] ?? 1.04;
  const rollZ = MOBILE_HERO_ROLL_MAP[id] ?? 0;
  const centerYOffset =
    MOBILE_HERO_OFFSET_MAP[id] ?? Math.max(0, (baseCenterY - 0.10) * (scale - 1));
  const initialYaw = MOBILE_HERO_YAW_MAP[id] ?? 0.20;
  const plinthLift = MOBILE_PLINTH_LIFT_MAP[id] ?? 0;
  // Tilted mobile items spin true to the vertical rotary stand when baseTiltX stays near upright
  const baseTiltX = rollZ !== 0 ? -0.04 : defaultBaseTiltX;
  return {
    scale,
    centerYOffset,
    initialYaw,
    rollZ,
    plinthLift,
    baseTiltX,
  };
}

export interface StandLayoutMetrics {
  scaleXZ: number;
  scaleY: number;
  baseRadius: number;
  platterLocalTopY: number;
}

/**
 * Returns responsive rotary fulcrum scale and collider metrics so mobile viewports get
 * a sleeker, smaller stand proportional to the compact board without altering desktop scale.
 */
export function getStandLayoutMetrics(viewportWidth: number): StandLayoutMetrics {
  const isMobile = viewportWidth < 720;
  const scaleXZ = isMobile ? 0.65 : 1;
  const scaleY = isMobile ? 0.68 : 1;
  return {
    scaleXZ,
    scaleY,
    baseRadius: 0.74 * scaleXZ,
    platterLocalTopY: 0.095 * scaleY,
  };
}

export const WET_HOLD_SEC = 2.6;
export const WET_FADE_INTERVAL_SEC = 0.16;
export const WET_FADE_MAX_STEPS = 62;

export function expandAtlasBounds(
  current: AtlasRect | null,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): AtlasRect | null {
  if (x1 <= x0 || y1 <= y0) return current;
  if (!current) {
    return { x0, y0, x1, y1 };
  }
  if (x0 < current.x0) current.x0 = x0;
  if (y0 < current.y0) current.y0 = y0;
  if (x1 > current.x1) current.x1 = x1;
  if (y1 > current.y1) current.y1 = y1;
  return current;
}

/**
 * Tracks strictly disjoint front (y < half) and back (y >= half) bounding boxes for wet glow
 * so evaporation never double-fades overlapping stroke rectangles.
 */
export function recordWetDirtyBounds(
  state: { frontRect: AtlasRect | null; backRect: AtlasRect | null },
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  atlasSize = 1024,
): void {
  const half = atlasSize * 0.5;
  if (y0 < half) {
    state.frontRect = expandAtlasBounds(
      state.frontRect,
      x0,
      y0,
      x1,
      Math.min(y1, half),
    );
  }
  if (y1 > half) {
    state.backRect = expandAtlasBounds(
      state.backRect,
      x0,
      Math.max(y0, half),
      x1,
      y1,
    );
  }
}

export type FulcrumMountType = 'cradle' | 'plinth' | 'bicycle';

export interface HeroFulcrumSpec {
  mountType: FulcrumMountType;
  anchorLocal: Vec3Like;
  mountThickness: number;
}

const HERO_FULCRUM_SPEC_MAP: Record<ObjectId, HeroFulcrumSpec> = {
  wrench: {
    mountType: 'cradle',
    anchorLocal: { x: 0.15, y: -0.132, z: 0 },
    mountThickness: 0.032,
  },
  handpump: {
    mountType: 'plinth',
    anchorLocal: { x: 0, y: -0.87, z: 0 },
    mountThickness: 0.036,
  },
  bolt: {
    mountType: 'cradle',
    anchorLocal: { x: -0.35, y: -0.272, z: 0 },
    mountThickness: 0.032,
  },
  bell: {
    mountType: 'plinth',
    anchorLocal: { x: 0, y: -0.875, z: 0 },
    mountThickness: 0.036,
  },
  bicycle: {
    mountType: 'bicycle',
    anchorLocal: { x: -0.14, y: -0.4, z: 0 },
    mountThickness: 0.032,
  },
  padlock: {
    mountType: 'plinth',
    anchorLocal: { x: 0, y: -0.79, z: 0 },
    mountThickness: 0.034,
  },
  saw: {
    mountType: 'cradle',
    anchorLocal: { x: 0, y: -0.32, z: 0 },
    mountThickness: 0.03,
  },
  gearbox: {
    mountType: 'cradle',
    anchorLocal: { x: -0.36, y: -0.725, z: 0 },
    mountThickness: 0.032,
  },
  lantern: {
    mountType: 'plinth',
    anchorLocal: { x: 0, y: -0.818, z: 0 },
    mountThickness: 0.036,
  },
  vise: {
    mountType: 'plinth',
    anchorLocal: { x: 0.24, y: -0.45, z: 0 },
    mountThickness: 0.036,
  },
};

export function getHeroFulcrumSpec(id: ObjectId): HeroFulcrumSpec {
  return HERO_FULCRUM_SPEC_MAP[id];
}

/**
 * Computes exact world-space mount head & ball-joint knuckle positions attached flush
 * to the underside of any relic across all yaw, pitch, rollZ, scale, and lift states.
 */
export function computeHeroFulcrumWorldTransform(
  id: ObjectId,
  heroPos: Vec3Like,
  heroScale: number,
  heroRx: number,
  heroRy: number,
  heroRz: number,
  headScale = 1,
): {
  mountType: FulcrumMountType;
  mountPos: Vec3Like;
  mountRot: Vec3Like;
  knucklePos: Vec3Like;
} {
  const spec = HERO_FULCRUM_SPEC_MAP[id];
  const cosZ = Math.cos(heroRz);
  const sinZ = Math.sin(heroRz);
  const cosY = Math.cos(heroRy);
  const sinY = Math.sin(heroRy);
  const cosX = Math.cos(heroRx);
  const sinX = Math.sin(heroRx);

  // Transform anchorLocal * heroScale via Three.js 'XYZ' Euler order (Rz -> Ry -> Rx)
  const lx = spec.anchorLocal.x * heroScale;
  const ly = spec.anchorLocal.y * heroScale;
  const lz = spec.anchorLocal.z * heroScale;
  const x0 = lx * cosZ - ly * sinZ;
  const y0 = lx * sinZ + ly * cosZ;
  const wx = heroPos.x + x0 * cosY + lz * sinY;
  const z1 = -x0 * sinY + lz * cosY;
  const wy = heroPos.y + y0 * cosX - z1 * sinX;
  const wz = heroPos.z + y0 * sinX + z1 * cosX;

  // Transform item-local downward vector (0, -1, 0) via same 'XYZ' Euler rotation
  const dx0 = sinZ;
  const dy0 = -cosZ;
  const dx = dx0 * cosY;
  const dz1 = -dx0 * sinY;
  const dy = dy0 * cosX - dz1 * sinX;
  const dz = dy0 * sinX + dz1 * cosX;

  const knOffset = spec.mountThickness * headScale;
  return {
    mountType: spec.mountType,
    mountPos: { x: wx, y: wy, z: wz },
    mountRot: { x: heroRx, y: heroRy, z: heroRz },
    knucklePos: {
      x: wx + dx * knOffset,
      y: wy + dy * knOffset,
      z: wz + dz * knOffset,
    },
  };
}





