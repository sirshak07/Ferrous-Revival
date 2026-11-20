import type {
  DominantCorrosionLayer,
  GamePhase,
  RestorationProgress,
  ToolId,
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

  for (let y = 0; y < height; y++) {
    const isSide1 = y < halfH;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      if (mask[i] > 0) {
        activeCount++;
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
          side1InitialCrust += crust[i];
          side1InitialRust += mediumRust[i];
          side1InitialTarnish += tarnish[i];
          side1InitialDots += blackDots[i];
        } else {
          side2ActiveCount++;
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
): StrokeApplicationResult {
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
        if (tool !== 'laser') {
          // Edges, thickness width, and inner portions wipe clean effortlessly in a single light pass
          if (grid.crust[idx] > 0) {
            const dc = Math.min(grid.crust[idx], 0.95 * falloff);
            grid.crust[idx] -= dc;
            result.crustRemoved += dc;
          }
          if (grid.mediumRust[idx] > 0) {
            const dr = Math.min(grid.mediumRust[idx], 0.92 * falloff);
            grid.mediumRust[idx] -= dr;
            result.rustRemoved += dr;
          }
          if (grid.tarnish[idx] > 0) {
            const dt = Math.min(grid.tarnish[idx], 0.92 * falloff);
            grid.tarnish[idx] -= dt;
            result.tarnishRemoved += dt;
          }
          if (grid.polish[idx] < 1) {
            const dp = Math.min(1 - grid.polish[idx], 0.85 * falloff);
            grid.polish[idx] += dp;
            result.polishAdded += dp;
          }
        } else if (grid.blackDots[idx] > 0.01) {
          const removed = Math.min(grid.blackDots[idx], 0.94 * falloff);
          grid.blackDots[idx] -= removed;
          result.blackDotsRemoved += removed;
        }
        continue;
      }

      if (tool === 'lemon') {
        if (grid.crust[idx] > 0.04) {
          const prevSoft = grid.softened[idx];
          const nextSoft = Math.min(1, prevSoft + 0.65 * falloff);
          grid.softened[idx] = nextSoft;
          result.acidApplied += nextSoft - prevSoft;
          // Mild citric etch gently lifts ~18% flaky crust top
          const dc = Math.min(grid.crust[idx], 0.16 * falloff);
          grid.crust[idx] -= dc;
          result.crustRemoved += dc;
        } else if (grid.mediumRust[idx] > 0.04) {
          // Wrong-layer ~18% efficiency on exposed orange rust so stroke never feels dead
          const dr = Math.min(grid.mediumRust[idx], 0.16 * falloff);
          grid.mediumRust[idx] -= dr;
          result.rustRemoved += dr;
        }
        if (grid.tarnish[idx] > 0.05) {
          const dt = Math.min(grid.tarnish[idx], 0.14 * falloff);
          grid.tarnish[idx] -= dt;
          result.tarnishRemoved += dt;
        }
      } else if (tool === 'razor') {
        const curCrust = grid.crust[idx];
        if (curCrust > 0.01) {
          totalCrustWeight += falloff;
          const isSoft = grid.softened[idx] > 0.32;
          const peelRate = isSoft ? 0.94 : 0.22;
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
        // Wrong-layer ~22% scrape efficiency on medium rust & tarnish
        if (grid.crust[idx] < 0.25 && grid.mediumRust[idx] > 0.02) {
          const dr = Math.min(grid.mediumRust[idx], 0.18 * falloff);
          grid.mediumRust[idx] -= dr;
          result.rustRemoved += dr;
        }
        if (grid.crust[idx] < 0.2 && grid.mediumRust[idx] < 0.25 && grid.tarnish[idx] > 0.05) {
          const dt = Math.min(grid.tarnish[idx], 0.15 * falloff);
          grid.tarnish[idx] -= dt;
          result.tarnishRemoved += dt;
        }
      } else if (tool === 'brush') {
        // Wire brush scrubs medium rust cleanly, and chips ~20% of crust / ~18% tarnish
        if (grid.crust[idx] > 0.02) {
          const cRate = grid.softened[idx] > 0.45 ? 0.34 : 0.18;
          const dc = Math.min(grid.crust[idx], cRate * falloff);
          grid.crust[idx] -= dc;
          result.crustRemoved += dc;
        }
        if (grid.crust[idx] < 0.65 && grid.mediumRust[idx] > 0.01) {
          const brushRate = grid.crust[idx] < 0.15 ? 0.82 : 0.38;
          const removed = Math.min(grid.mediumRust[idx], brushRate * falloff);
          grid.mediumRust[idx] -= removed;
          result.rustRemoved += removed;
        }
        if (grid.mediumRust[idx] < 0.25 && grid.tarnish[idx] > 0.05) {
          const dt = Math.min(grid.tarnish[idx], 0.16 * falloff);
          grid.tarnish[idx] -= dt;
          result.tarnishRemoved += dt;
        }
      } else if (tool === 'cloth') {
        // Buffing cloth wipes tarnish cleanly & has ~18% stubborn surface effect on crust/rust
        if (grid.crust[idx] > 0.25) {
          const dc = Math.min(grid.crust[idx], 0.16 * falloff);
          grid.crust[idx] -= dc;
          result.crustRemoved += dc;
        } else if (grid.mediumRust[idx] > 0.35) {
          const dr = Math.min(grid.mediumRust[idx], 0.18 * falloff);
          grid.mediumRust[idx] -= dr;
          result.rustRemoved += dr;
        } else {
          if (grid.tarnish[idx] > 0.01) {
            const removed = Math.min(grid.tarnish[idx], 0.86 * falloff);
            grid.tarnish[idx] -= removed;
            result.tarnishRemoved += removed;
          }
          if (grid.tarnish[idx] < 0.45 && grid.polish[idx] < 1) {
            const added = Math.min(1 - grid.polish[idx], 0.82 * falloff);
            grid.polish[idx] += added;
            result.polishAdded += added;
          }
        }
      } else if (tool === 'laser') {
        // Precision rust laser zaps exposed black oxide pit dots at the end,
        // lightly chars ~18% crust/rust if fired early, and NEVER replaces Cloth on tarnish/polish.
        if (grid.crust[idx] >= 0.35) {
          const dc = Math.min(grid.crust[idx], 0.18 * falloff);
          grid.crust[idx] -= dc;
          result.crustRemoved += dc;
        } else if (grid.mediumRust[idx] >= 0.42) {
          const dr = Math.min(grid.mediumRust[idx], 0.18 * falloff);
          grid.mediumRust[idx] -= dr;
          result.rustRemoved += dr;
        } else if (grid.tarnish[idx] < 0.52) {
          if (grid.blackDots[idx] > 0.01) {
            const removed = Math.min(grid.blackDots[idx], 0.94 * falloff);
            grid.blackDots[idx] -= removed;
            result.blackDotsRemoved += removed;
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

function computeSideRestorationScore(
  grid: RestorationGrid,
  side: 1 | 2,
): number {
  const halfH = Math.floor(grid.height * 0.5);
  const yStart = side === 1 ? 0 : halfH;
  const yEnd = side === 1 ? halfH : grid.height;

  const active = side === 1 ? grid.side1ActiveCount : grid.side2ActiveCount;
  if (active === 0) return 100;

  const initCrust = side === 1 ? grid.side1InitialCrust : grid.side2InitialCrust;
  const initRust = side === 1 ? grid.side1InitialRust : grid.side2InitialRust;
  const initTarn = side === 1 ? grid.side1InitialTarnish : grid.side2InitialTarnish;
  const initDots = side === 1 ? grid.side1InitialDots : grid.side2InitialDots;

  let cRem = 0;
  let rRem = 0;
  let tRem = 0;
  let dRem = 0;
  let pSum = 0;

  for (let y = yStart; y < yEnd; y++) {
    const row = y * grid.width;
    for (let x = 0; x < grid.width; x++) {
      const i = row + x;
      if (grid.mask[i] === 0) continue;
      cRem += grid.crust[i];
      rRem += grid.mediumRust[i];
      tRem += grid.tarnish[i];
      dRem += grid.blackDots[i];
      pSum += grid.polish[i];
    }
  }

  let weightSum = 0.12;
  let score = (Math.max(0, Math.min(1, pSum / active))) * 0.12;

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
 * Computes weighted restoration percentage across both sides of all active object cells.
 */
export function computeRestorationProgress(
  grid: RestorationGrid,
): RestorationProgress {
  let crustRemain = 0;
  let rustRemain = 0;
  let tarnishRemain = 0;
  let blackDotsRemain = 0;
  let polishSum = 0;
  let softSum = 0;

  const total = grid.activeCount;
  const len = grid.mask.length;

  for (let i = 0; i < len; i++) {
    if (grid.mask[i] === 0) continue;
    crustRemain += grid.crust[i];
    rustRemain += grid.mediumRust[i];
    tarnishRemain += grid.tarnish[i];
    blackDotsRemain += grid.blackDots[i];
    polishSum += grid.polish[i];
    if (grid.crust[i] > 0.05) {
      softSum += grid.softened[i];
    } else {
      softSum += 1;
    }
  }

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
    (crustCleared * 0.30 +
      rustBrushed * 0.27 +
      tarnishWiped * 0.17 +
      blackDotsCleared * 0.14 +
      polishRatio * 0.12) *
    100;

  const isComplete =
    rawPercent >= COMPLETION_SNAP_THRESHOLD &&
    crustCleared >= 0.94 &&
    rustBrushed >= 0.93 &&
    tarnishWiped >= 0.91 &&
    blackDotsCleared >= 0.91;

  const percent = isComplete ? 100 : Math.min(99, Math.round(rawPercent));
  const side1Percent = isComplete ? 100 : computeSideRestorationScore(grid, 1);
  const side2Percent = isComplete ? 100 : computeSideRestorationScore(grid, 2);

  let dominantLayer: DominantCorrosionLayer = 'polish';
  if (crustCleared < 0.84) {
    dominantLayer = soakedRatio < 0.35 ? 'crust' : 'soften';
  } else if (rustBrushed < 0.85) {
    dominantLayer = 'rust';
  } else if (tarnishWiped < 0.86) {
    dominantLayer = 'tarnish';
  } else if (blackDotsCleared < 0.92) {
    dominantLayer = 'dots';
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
  const len = grid.mask.length;
  for (let i = 0; i < len; i++) {
    if (grid.mask[i] === 0) continue;
    grid.crust[i] = 0;
    grid.mediumRust[i] = 0;
    grid.tarnish[i] = 0;
    grid.blackDots[i] = 0;
    grid.polish[i] = 1;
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
}

export interface WasteSpawnBudget {
  count: number;
  remainder: number;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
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

export const TURN_MIN_PITCH = -0.78;
export const TURN_MAX_PITCH = 0.78;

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
    Math.min(TURN_MAX_PITCH, state.targetPitch + deltaY * sensitivity * 0.72),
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
 * Per-tool ergonomic flat resting pitch/offset so every tool sits flush on top of the cutting board.
 */
export function getToolTableRestPose(tool: ToolId): {
  restRz: number;
  restYOffset: number;
} {
  if (tool === 'lemon') return { restRz: 0.42, restYOffset: 0.075 };
  if (tool === 'razor') return { restRz: -0.22, restYOffset: 0.032 };
  if (tool === 'brush') return { restRz: -0.14, restYOffset: 0.024 };
  if (tool === 'laser') return { restRz: -0.36, restYOffset: 0.055 };
  return { restRz: 0, restYOffset: 0.015 };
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
    const flatAlpha = 1 - Math.exp(-16 * safeDt);
    state.rx += (0 - state.rx) * flatAlpha;
    state.rz += (state.targetRz - state.rz) * flatAlpha;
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
      return 'Lemon: dissolves mild oxide—crust is already soaked';
    }
    return 'Lemon: dark crust is clear—lightly etches film';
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
    if (dom === 'crust' || dom === 'soften' || dom === 'rust') {
      return 'Polish: buffs cleanest after rust is brushed clear';
    }
    if (dom === 'tarnish') {
      return 'Polish: rub dull patina into bare brushed metal';
    }
    return 'Polish: swirl gently for a mirror shine';
  }

  // selectedTool === 'laser'
  if (dom === 'dots') {
    return 'Laser: sweep over remaining black pit dots';
  }
  if (dom === 'crust' || dom === 'soften' || dom === 'rust') {
    return 'Laser: precision beam targets black pit dots after rust clears';
  }
  return 'Laser: precision beam clears stubborn black oxide dots';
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
    if (crust < 0.12 && softened > 0.4 && mediumRust > 0.28) {
      return {
        isWrongTool: true,
        recommendedTool: 'brush',
        message: 'Try the Wire Brush',
      };
    }
    if (crust < 0.12 && mediumRust < 0.25 && tarnish > 0.35) {
      return {
        isWrongTool: true,
        recommendedTool: 'cloth',
        message: 'Buff with Polish Cloth',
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
    if (crust < 0.12 && mediumRust < 0.18 && tarnish > 0.38) {
      return {
        isWrongTool: true,
        recommendedTool: 'cloth',
        message: 'Buff with Polish Cloth',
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
    if (crust < 0.12 && mediumRust < 0.15 && tarnish < 0.25 && blackDots > 0.12) {
      return {
        isWrongTool: true,
        recommendedTool: 'laser',
        message: 'Use Laser on black dots',
      };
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
    if (tarnish > 0.48) {
      return {
        isWrongTool: true,
        recommendedTool: 'cloth',
        message: 'Buff with Polish Cloth',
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

