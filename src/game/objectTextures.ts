import type { ObjectId } from './types';

export const WORKSPACE_W = 1440;
export const WORKSPACE_H = 900;
export const OBJ_W = 860;
export const OBJ_H = 420;
export const BOARD_W = 900;
export const BOARD_H = 450;
export const BOARD_X = (WORKSPACE_W - BOARD_W) / 2;
export const BOARD_Y = 264;
export const BOARD_BOTTOM_Y = BOARD_Y + BOARD_H;
export const GRID_W = 140;
export const GRID_H = 68;

export interface ObjectLayerPack {
  id: ObjectId;
  width: number;
  height: number;
  mask: Uint8Array;
  initialCrust: Float32Array;
  initialRust: Float32Array;
  initialTarnish: Float32Array;
  initialBlackDots: Float32Array;
  initialCrustAlpha: Uint8Array;
  initialRustAlpha: Uint8Array;
  initialTarnishAlpha: Uint8Array;
  initialBlackDotsAlpha: Uint8Array;
  silhouetteCanvas: HTMLCanvasElement;
  shadowCanvas: HTMLCanvasElement;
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
  composedObjectCanvas: HTMLCanvasElement;
}

/** Deterministic fast hash PRNG */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 2D value noise for organic rust patches */
export function makeNoise2D(seed: number, gridSize = 64) {
  const rand = mulberry32(seed);
  const table = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < table.length; i++) {
    table[i] = rand();
  }
  const isPow2 = (gridSize & (gridSize - 1)) === 0;
  const mask = gridSize - 1;
  return (x: number, y: number): number => {
    let x0: number;
    let y0: number;
    let x1: number;
    let y1: number;
    let sx: number;
    let sy: number;
    if (isPow2) {
      const fx = Math.floor(x);
      const fy = Math.floor(y);
      sx = x - fx;
      sy = y - fy;
      x0 = fx & mask;
      y0 = fy & mask;
      x1 = (x0 + 1) & mask;
      y1 = (y0 + 1) & mask;
    } else {
      const gx = ((x % gridSize) + gridSize) % gridSize;
      const gy = ((y % gridSize) + gridSize) % gridSize;
      x0 = Math.floor(gx);
      y0 = Math.floor(gy);
      x1 = (x0 + 1) % gridSize;
      y1 = (y0 + 1) % gridSize;
      sx = gx - x0;
      sy = gy - y0;
    }
    const ux = sx * sx * (3 - 2 * sx);
    const uy = sy * sy * (3 - 2 * sy);

    const row0 = y0 * gridSize;
    const row1 = y1 * gridSize;
    const v00 = table[row0 + x0];
    const v10 = table[row0 + x1];
    const v01 = table[row1 + x0];
    const v11 = table[row1 + x1];

    const ix0 = v00 + (v10 - v00) * ux;
    const ix1 = v01 + (v11 - v01) * ux;
    return ix0 + (ix1 - ix0) * uy;
  };
}

export function fbm(
  noise: (x: number, y: number) => number,
  x: number,
  y: number,
  octaves = 4,
): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += noise(x * freq, y * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return value / norm;
}

export function ridgedFbm(
  noise: (x: number, y: number) => number,
  x: number,
  y: number,
  octaves = 4,
): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = noise(x * freq, y * freq);
    const ridge = 1 - Math.abs(n * 2 - 1);
    value += ridge * ridge * amp;
    norm += amp;
    amp *= 0.52;
    freq *= 2.12;
  }
  return value / norm;
}

/** Crisp deterministic integer lattice hash (0..1) for mineral grit */
export function hash2(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface CellFlakeResult {
  f1: number;
  edge: number;
  cellVal: number;
}

/** Zero-allocation Worley / Voronoi F1 & edge metric for fractured flaky rust scales */
export function cellFlakeInto(
  x: number,
  y: number,
  seed: number,
  out: CellFlakeResult,
): void {
  const gx = Math.floor(x);
  const gy = Math.floor(y);
  let d1 = 9;
  let d2 = 9;
  let bestVal = 0.5;

  for (let oy = -1; oy <= 1; oy++) {
    const cy = gy + oy;
    for (let ox = -1; ox <= 1; ox++) {
      const cx = gx + ox;
      const px = cx + 0.15 + hash2(cx, cy, seed) * 0.7;
      const py = cy + 0.15 + hash2(cx, cy, seed + 17) * 0.7;
      const dx = px - x;
      const dy = py - y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        bestVal = hash2(cx, cy, seed + 41);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  out.f1 = Math.min(1, d1);
  out.edge = Math.min(1, d2 - d1);
  out.cellVal = bestVal;
}

/** Lightweight Worley / Voronoi F1 & edge metric for fractured flaky rust scales */
export function cellFlake(
  x: number,
  y: number,
  seed: number,
): CellFlakeResult {
  const out: CellFlakeResult = { f1: 0, edge: 0, cellVal: 0.5 };
  cellFlakeInto(x, y, seed, out);
  return out;
}

export function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Creates a subtle brushed-chrome micro-grain tile for shiny rust-free hardware
 * stacked in the background tray.
 */
function createSalvageChromeTile(): HTMLCanvasElement {
  const size = 160;
  const tile = createCanvas(size, size);
  const ctx = tile.getContext('2d')!;
  const rand = mulberry32(8421);

  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 320; i++) {
    const y = rand() * size;
    const x = rand() * size;
    const len = 18 + rand() * 54;
    ctx.strokeStyle =
      rand() > 0.45 ? 'rgba(255, 255, 255, 0.18)' : 'rgba(42, 56, 72, 0.11)';
    ctx.lineWidth = 0.6 + rand() * 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + (rand() - 0.5) * 1.2);
    ctx.stroke();
  }
  return tile;
}

/**
 * Traces detailed miniature tool & foundry relic silhouettes for the top tray.
 */
function traceSalvageItemPath(
  ctx: CanvasRenderingContext2D,
  kind: number,
  size: number,
): void {
  ctx.beginPath();
  if (kind === 0) {
    // Open-end / adjustable wrench
    const L = size * 1.15;
    const h = size * 0.16;
    ctx.roundRect(-L * 0.55, -h, L * 0.85, h * 2, h * 0.6);
    ctx.arc(-L * 0.52, 0, size * 0.34, 0.55, Math.PI * 2 - 0.55);
    ctx.arc(L * 0.32, 0, size * 0.22, 0, Math.PI * 2);
  } else if (kind === 1) {
    // Cogwheel / spur gear
    const teeth = 10;
    const rOuter = size * 0.44;
    const rInner = size * 0.32;
    for (let i = 0; i < teeth * 2; i++) {
      const a = (i * Math.PI) / teeth;
      const r = i % 2 === 0 ? rOuter : rInner;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.moveTo(size * 0.13, 0);
    ctx.arc(0, 0, size * 0.13, 0, Math.PI * 2, true);
  } else if (kind === 2) {
    // Foundry bell silhouette
    const s = size * 0.46;
    ctx.moveTo(-s * 0.32, -s * 0.9);
    ctx.quadraticCurveTo(0, -s * 1.05, s * 0.32, -s * 0.9);
    ctx.quadraticCurveTo(s * 0.58, -s * 0.1, s * 0.95, s * 0.72);
    ctx.quadraticCurveTo(0, s * 0.92, -s * 0.95, s * 0.72);
    ctx.quadraticCurveTo(-s * 0.58, -s * 0.1, -s * 0.32, -s * 0.9);
    ctx.closePath();
  } else if (kind === 3) {
    // Heavy hex nut / flanged washer
    const r = size * 0.38;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.moveTo(size * 0.16, 0);
    ctx.arc(0, 0, size * 0.16, 0, Math.PI * 2, true);
  } else if (kind === 4) {
    // Forged pliers / tongs
    const s = size * 0.55;
    ctx.roundRect(-s, -s * 0.22, s * 1.9, s * 0.18, s * 0.08);
    ctx.roundRect(-s * 0.9, s * 0.02, s * 1.75, s * 0.18, s * 0.08);
    ctx.arc(-s * 0.12, 0, s * 0.22, 0, Math.PI * 2);
  } else if (kind === 5) {
    // Hex bolt + thick shaft
    const s = size * 0.46;
    ctx.roundRect(-s * 1.05, -s * 0.42, s * 0.52, s * 0.84, s * 0.12);
    ctx.roundRect(-s * 0.55, -s * 0.22, s * 1.55, s * 0.44, s * 0.1);
  } else {
    // Heavy hammer head / cold chisel
    const s = size * 0.48;
    ctx.moveTo(-s * 0.95, -s * 0.34);
    ctx.lineTo(s * 0.82, -s * 0.42);
    ctx.lineTo(s * 1.02, 0);
    ctx.lineTo(s * 0.82, s * 0.42);
    ctx.lineTo(-s * 0.95, s * 0.34);
    ctx.closePath();
  }
}

/**
 * Renders a recessed top tray overflowing with gleaming, rust-free polished
 * steel wrenches, gears, bells, bolts, pliers, and machined hardware.
 */
function drawTopSalvagePile(
  ctx: CanvasRenderingContext2D,
  width: number,
  rand: () => number,
): void {
  const binBottom = 194;

  // Recessed dark charcoal-walnut tray interior so gleaming chrome pops
  const binGrad = ctx.createLinearGradient(0, 0, 0, binBottom);
  binGrad.addColorStop(0, '#14181E');
  binGrad.addColorStop(0.55, '#20262E');
  binGrad.addColorStop(1, '#12161B');
  ctx.fillStyle = binGrad;
  ctx.fillRect(0, 0, width, binBottom);

  // Subtle dark oak end-caps on extreme edges
  for (const sx of [0, width - 16]) {
    const slatG = ctx.createLinearGradient(sx, 0, sx + 16, 0);
    slatG.addColorStop(0, '#3C2819');
    slatG.addColorStop(0.5, '#543824');
    slatG.addColorStop(1, '#2B1B10');
    ctx.fillStyle = slatG;
    ctx.fillRect(sx, 0, 16, binBottom);
  }

  const chromeTile = createSalvageChromeTile();
  const chromePattern = ctx.createPattern(chromeTile, 'repeat');

  // Clip all hardware strictly inside the trough behind the backsplash curb
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, binBottom);
  ctx.clip();

  // Draw 4 overlapping depth rows (deep shadowed bottom layer to bright chrome top)
  const layers = 4;
  for (let layer = 0; layer < layers; layer++) {
    const tLayer = layer / (layers - 1); // 0 = deep back, 1 = front top
    const count = 50 + layer * 8;
    const yMin = 12 + layer * 22;
    const yMax = 104 + layer * 23;

    for (let i = 0; i < count; i++) {
      const ix = -15 + (i / Math.max(1, count - 1)) * (width + 30) + (rand() - 0.5) * 34;
      const iy = yMin + rand() * (yMax - yMin);
      const kind = Math.floor(rand() * 7);
      const size = (44 + rand() * 32) * (0.86 + tLayer * 0.2);
      const angle = (rand() - 0.5) * Math.PI * 2;
      const warmTint = rand() > 0.86; // Occasional polished brass/gold gear or bell

      ctx.save();
      ctx.translate(ix, iy);
      ctx.rotate(angle);

      // Soft contact shadow onto pieces beneath
      ctx.shadowColor = `rgba(6, 10, 16, ${0.48 + tLayer * 0.24})`;
      ctx.shadowBlur = 7 + tLayer * 4;
      ctx.shadowOffsetX = 2;
      ctx.shadowOffsetY = 4;

      traceSalvageItemPath(ctx, kind, size);
      ctx.fillStyle = warmTint ? '#D8BC7E' : '#BCC8D4';
      ctx.fill('evenodd');

      // Clear shadow before metallic sheen & highlights
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;

      ctx.save();
      ctx.clip('evenodd');

      // Global overhead chrome studio gradient (un-rotated so highlights align consistently)
      ctx.rotate(-angle);
      const span = size * 0.72;
      const sheenGrad = ctx.createLinearGradient(-span * 0.3, -span, span * 0.3, span);
      if (warmTint) {
        // Polished brass / bronze accent
        sheenGrad.addColorStop(0, '#FFF7DF');
        sheenGrad.addColorStop(0.24, '#EDD089');
        sheenGrad.addColorStop(0.45, '#FFF2C6');
        sheenGrad.addColorStop(0.68, '#B89143');
        sheenGrad.addColorStop(1, '#755823');
      } else {
        // Mirror-bright brushed chrome / vanadium steel
        sheenGrad.addColorStop(0, '#FAFCFF');
        sheenGrad.addColorStop(0.22, '#CBD6E1');
        sheenGrad.addColorStop(0.42, '#FFFFFF');
        sheenGrad.addColorStop(0.62, '#8E9CA9');
        sheenGrad.addColorStop(0.84, '#5E6B78');
        sheenGrad.addColorStop(1, '#AAB7C4');
      }
      ctx.fillStyle = sheenGrad;
      ctx.fillRect(-size * 1.5, -size * 1.5, size * 3, size * 3);

      // Crisp diagonal specular gloss band across the face
      const diagGrad = ctx.createLinearGradient(-span, -span * 0.5, span, span * 0.5);
      diagGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      diagGrad.addColorStop(0.44, 'rgba(255, 255, 255, 0.08)');
      diagGrad.addColorStop(0.5, `rgba(255, 255, 255, ${0.42 + tLayer * 0.24})`);
      diagGrad.addColorStop(0.56, 'rgba(255, 255, 255, 0.08)');
      diagGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = diagGrad;
      ctx.fillRect(-size * 1.5, -size * 1.5, size * 3, size * 3);
      ctx.rotate(angle);

      // Fine anisotropic brushed steel grain
      if (chromePattern) {
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = chromePattern;
        ctx.fillRect(-size * 1.4, -size * 1.4, size * 2.8, size * 2.8);
        ctx.globalAlpha = 1;
      }

      ctx.restore();

      // Machined bevel rim: bright highlight stroke + crisp metallic edge
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.stroke();
      ctx.lineWidth = 1.0;
      ctx.strokeStyle = 'rgba(32, 42, 54, 0.62)';
      ctx.stroke();

      // Subtle depth dimming on deeper rear layers while keeping specular gleam
      if (tLayer < 0.85) {
        ctx.fillStyle = `rgba(18, 26, 36, ${(1 - tLayer) * 0.42})`;
        ctx.fill('evenodd');
      }

      // Soft pinpoint overhead lamp glint on prominent top-row pieces
      if (tLayer > 0.75 && rand() > 0.82) {
        ctx.rotate(-angle);
        const gx = (rand() - 0.5) * size * 0.35;
        const gy = -size * 0.18 + (rand() - 0.5) * size * 0.14;
        const glint = ctx.createRadialGradient(gx, gy, 0, gx, gy, 9);
        glint.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
        glint.addColorStop(0.35, 'rgba(235, 246, 255, 0.38)');
        glint.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = glint;
        ctx.beginPath();
        ctx.arc(gx, gy, 9, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  // Subtle recessed shadow along the bottom edge where tools tuck behind the curb
  const troughShade = ctx.createLinearGradient(0, binBottom - 36, 0, binBottom);
  troughShade.addColorStop(0, 'rgba(12, 16, 22, 0)');
  troughShade.addColorStop(1, 'rgba(10, 14, 20, 0.58)');
  ctx.fillStyle = troughShade;
  ctx.fillRect(0, binBottom - 36, width, 36);
  ctx.restore();

  // Horizontal chamfered workshop backsplash curb separating salvage bin from counter
  const curbY = 190;
  const curbH = 30;
  const curbTopGrad = ctx.createLinearGradient(0, curbY, 0, curbY + 8);
  curbTopGrad.addColorStop(0, '#DFD2C0');
  curbTopGrad.addColorStop(1, '#BAA994');
  ctx.fillStyle = curbTopGrad;
  ctx.fillRect(0, curbY, width, 8);

  const curbFaceGrad = ctx.createLinearGradient(0, curbY + 8, 0, curbY + curbH);
  curbFaceGrad.addColorStop(0, '#AC9A84');
  curbFaceGrad.addColorStop(0.7, '#8D7A64');
  curbFaceGrad.addColorStop(1, '#5E4E3D');
  ctx.fillStyle = curbFaceGrad;
  ctx.fillRect(0, curbY + 8, width, curbH - 8);

  // Subtle mineral flecks along the backsplash curb
  for (let i = 0; i < 160; i++) {
    const mx = rand() * width;
    const my = curbY + 2 + rand() * (curbH - 5);
    ctx.fillStyle =
      rand() > 0.5 ? 'rgba(255, 248, 238, 0.14)' : 'rgba(42, 28, 16, 0.16)';
    ctx.fillRect(mx, my, 2 + rand() * 5, 1 + rand() * 1.8);
  }

  // Soft cast shadow from curb forward onto the oak counter
  const castGrad = ctx.createLinearGradient(0, curbY + curbH, 0, curbY + curbH + 26);
  castGrad.addColorStop(0, 'rgba(28, 16, 7, 0.34)');
  castGrad.addColorStop(1, 'rgba(28, 16, 7, 0)');
  ctx.fillStyle = castGrad;
  ctx.fillRect(0, curbY + curbH, width, 26);
}

/**
 * Generates the warm oak workshop counter planks, overflowing top rusty tool pile,
 * workshop backsplash lip, & ambient overhead lamp vignette.
 */
export function createWorkbenchBackdrop(
  width = WORKSPACE_W,
  height = WORKSPACE_H,
): HTMLCanvasElement {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(4109);
  const noise = makeNoise2D(902, 64);

  // Outer warm oak/stone workshop counter
  const bgGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.56,
    80,
    width * 0.5,
    height * 0.58,
    width * 0.72,
  );
  bgGrad.addColorStop(0, '#D9C8B4');
  bgGrad.addColorStop(0.55, '#B89E82');
  bgGrad.addColorStop(1, '#755D47');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle horizontal workshop plank seams & warm wood grain on counter surface
  const plankCount = 7;
  const plankH = height / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const py = p * plankH;
    ctx.fillStyle = p % 2 === 0 ? 'rgba(92, 62, 36, 0.04)' : 'rgba(255, 245, 232, 0.03)';
    ctx.fillRect(0, py, width, plankH);

    // Subtle grain streaks
    for (let g = 0; g < 22; g++) {
      const gy = py + rand() * plankH;
      ctx.strokeStyle =
        rand() > 0.5 ? 'rgba(84, 54, 30, 0.045)' : 'rgba(255, 244, 228, 0.035)';
      ctx.lineWidth = 0.8 + rand() * 1.4;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      for (let x = 0; x <= width; x += 60) {
        const wave = (noise(x * 0.012, gy * 0.03) - 0.5) * 6;
        ctx.lineTo(x, gy + wave);
      }
      ctx.stroke();
    }

    if (p > 0) {
      ctx.fillStyle = 'rgba(54, 35, 20, 0.14)';
      ctx.fillRect(0, py - 1, width, 1.5);
      ctx.fillStyle = 'rgba(255, 240, 220, 0.09)';
      ctx.fillRect(0, py + 0.5, width, 1);
    }
  }

  // Overflowing rusty tool & hardware pile along the top workshop trough + curb
  drawTopSalvagePile(ctx, width, rand);

  // Soft overhead workshop lamp lighting pool + warm edge vignette
  const lampGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.52,
    140,
    width * 0.5,
    height * 0.54,
    width * 0.72,
  );
  lampGrad.addColorStop(0, 'rgba(255, 245, 224, 0.12)');
  lampGrad.addColorStop(0.58, 'rgba(255, 245, 224, 0)');
  lampGrad.addColorStop(1, 'rgba(24, 15, 9, 0.44)');
  ctx.fillStyle = lampGrad;
  ctx.fillRect(0, 0, width, height);

  return canvas;
}

/**
 * Generates the chamfered hardwood restoration board positioned in the main
 * foreground workbench area beneath the top salvage pile and backsplash.
 */
export function createRestorationBoard(
  width = WORKSPACE_W,
  height = WORKSPACE_H,
): HTMLCanvasElement {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(4109);
  const noise = makeNoise2D(902, 64);

  const boardW = BOARD_W;
  const boardH = BOARD_H;
  const bx = BOARD_X;
  const by = BOARD_Y;
  const r = 18;

  // Board drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(28, 17, 9, 0.42)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = '#8C5E38';
  ctx.beginPath();
  ctx.roundRect(bx, by, boardW, boardH, r);
  ctx.fill();
  ctx.restore();

  // Board thick front bevel edge (3D slab thickness)
  ctx.save();
  ctx.fillStyle = '#6B4324';
  ctx.beginPath();
  ctx.roundRect(bx, by + 10, boardW, boardH, r);
  ctx.fill();
  ctx.restore();

  // Top face of the hardwood restoration board
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(bx, by, boardW, boardH, r);
  ctx.clip();

  const boardGrad = ctx.createLinearGradient(bx, by, bx, by + boardH);
  boardGrad.addColorStop(0, '#B88454');
  boardGrad.addColorStop(0.5, '#A97546');
  boardGrad.addColorStop(1, '#946237');
  ctx.fillStyle = boardGrad;
  ctx.fillRect(bx, by, boardW, boardH);

  // Butcher-block vertical/horizontal strips on the board
  const strips = 8;
  const stripH = boardH / strips;
  for (let s = 0; s < strips; s++) {
    const sy = by + s * stripH;
    const toneShift = (rand() - 0.5) * 0.08;
    ctx.fillStyle =
      toneShift > 0
        ? `rgba(255, 224, 185, ${toneShift})`
        : `rgba(55, 28, 10, ${Math.abs(toneShift)})`;
    ctx.fillRect(bx, sy, boardW, stripH);

    // Rich wood grain inside each strip
    for (let k = 0; k < 14; k++) {
      const ly = sy + rand() * stripH;
      ctx.strokeStyle =
        rand() > 0.45 ? 'rgba(68, 37, 16, 0.10)' : 'rgba(248, 214, 172, 0.08)';
      ctx.lineWidth = 0.8 + rand() * 1.5;
      ctx.beginPath();
      ctx.moveTo(bx, ly);
      for (let x = bx; x <= bx + boardW; x += 28) {
        const wv = (noise(x * 0.018 + s * 4, ly * 0.05) - 0.5) * 5;
        ctx.lineTo(x, ly + wv);
      }
      ctx.stroke();
    }

    if (s > 0) {
      ctx.fillStyle = 'rgba(54, 28, 12, 0.12)';
      ctx.fillRect(bx, sy, boardW, 1);
    }
  }

  // Soft chamfer highlight & inner lip around board edge
  ctx.strokeStyle = 'rgba(255, 232, 202, 0.28)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(bx + 1.5, by + 1.5, boardW - 3, boardH - 3, r - 1);
  ctx.stroke();

  // Subtle brass corner pins on the restoration board
  const pinOffsets = [
    [bx + 24, by + 24],
    [bx + boardW - 24, by + 24],
    [bx + 24, by + boardH - 24],
    [bx + boardW - 24, by + boardH - 24],
  ];
  for (const [px, py] of pinOffsets) {
    const pinG = ctx.createRadialGradient(px - 1.5, py - 1.5, 1, px, py, 6);
    pinG.addColorStop(0, '#F4D58D');
    pinG.addColorStop(0.6, '#B8893A');
    pinG.addColorStop(1, '#5D4018');
    ctx.fillStyle = pinG;
    ctx.beginPath();
    ctx.arc(px, py, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  return canvas;
}

/**
 * Draws the detailed silhouette and structural shading of the Vintage Adjustable Wrench.
 */
function renderWrenchBase(
  silhouetteCtx: CanvasRenderingContext2D,
  metalCtx: CanvasRenderingContext2D,
  polishCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
) {
  const cy = h * 0.5;

  const traceWrenchPath = (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    // Left open-jaw & adjustable head (centered around x = 195, y = cy)
    // Upper fixed jaw
    ctx.moveTo(92, cy - 66);
    ctx.quadraticCurveTo(132, cy - 104, 214, cy - 98);
    ctx.quadraticCurveTo(266, cy - 94, 294, cy - 52);
    // Neck transition into beam handle
    ctx.quadraticCurveTo(320, cy - 28, 355, cy - 26);
    // Handle top rail
    ctx.lineTo(682, cy - 30);
    // Tail hanging-hole swell
    ctx.quadraticCurveTo(748, cy - 42, 774, cy - 12);
    ctx.quadraticCurveTo(784, cy, 774, cy + 12);
    ctx.quadraticCurveTo(748, cy + 42, 682, cy + 30);
    // Handle bottom rail
    ctx.lineTo(355, cy + 26);
    // Lower head belly (worm gear housing)
    ctx.quadraticCurveTo(318, cy + 32, 294, cy + 62);
    ctx.quadraticCurveTo(266, cy + 102, 206, cy + 102);
    ctx.quadraticCurveTo(138, cy + 100, 96, cy + 56);
    // Lower jaw tip
    ctx.lineTo(96, cy + 22);
    // Inner jaw mouth opening
    ctx.lineTo(176, cy + 22);
    ctx.quadraticCurveTo(192, cy + 22, 192, cy);
    ctx.quadraticCurveTo(192, cy - 24, 174, cy - 24);
    ctx.lineTo(92, cy - 24);
    ctx.closePath();

    // Hanging hole cutout at tail (x = 736, y = cy)
    ctx.moveTo(754, cy);
    ctx.arc(736, cy, 18, 0, Math.PI * 2, true);

    // Worm-gear window cutout inside lower head (x = 232, y = cy + 44)
    const gx = 204;
    const gy = cy + 26;
    const gw = 58;
    const gh = 34;
    ctx.moveTo(gx + 6, gy);
    ctx.lineTo(gx + gw - 6, gy);
    ctx.quadraticCurveTo(gx + gw, gy, gx + gw, gy + 6);
    ctx.lineTo(gx + gw, gy + gh - 6);
    ctx.quadraticCurveTo(gx + gw, gy + gh, gx + gw - 6, gy + gh);
    ctx.lineTo(gx + 6, gy + gh);
    ctx.quadraticCurveTo(gx, gy + gh, gx, gy + gh - 6);
    ctx.lineTo(gx, gy + 6);
    ctx.quadraticCurveTo(gx, gy, gx + 6, gy);
    ctx.closePath();
  };

  // 1. Silhouette mask (evenodd so cutouts are true holes)
  silhouetteCtx.clearRect(0, 0, w, h);
  silhouetteCtx.fillStyle = '#FFFFFF';
  traceWrenchPath(silhouetteCtx);
  silhouetteCtx.fill('evenodd');

  // 2. Clean brushed vanadium steel base
  metalCtx.save();
  traceWrenchPath(metalCtx);
  metalCtx.clip('evenodd');

  // Cylindrical forged steel base gradient
  const steelGrad = metalCtx.createLinearGradient(0, cy - 104, 0, cy + 104);
  steelGrad.addColorStop(0, '#D4DCE2');
  steelGrad.addColorStop(0.22, '#B6C1CA');
  steelGrad.addColorStop(0.45, '#E4EAF0');
  steelGrad.addColorStop(0.62, '#8F9AA4');
  steelGrad.addColorStop(0.88, '#66717C');
  steelGrad.addColorStop(1, '#9BA5AE');
  metalCtx.fillStyle = steelGrad;
  metalCtx.fillRect(0, 0, w, h);

  // Fine horizontal brushed grain lines
  const rand = mulberry32(1938);
  for (let i = 0; i < 420; i++) {
    const y = cy - 105 + rand() * 210;
    const x1 = 80 + rand() * 680;
    const len = 30 + rand() * 140;
    metalCtx.strokeStyle =
      rand() > 0.5 ? 'rgba(255, 255, 255, 0.14)' : 'rgba(30, 38, 46, 0.09)';
    metalCtx.lineWidth = 0.6 + rand() * 0.8;
    metalCtx.beginPath();
    metalCtx.moveTo(x1, y);
    metalCtx.lineTo(x1 + len, y);
    metalCtx.stroke();
  }

  // Forged recessed handle pocket (classic drop-forged beam detail)
  const pocketGrad = metalCtx.createLinearGradient(0, cy - 16, 0, cy + 16);
  pocketGrad.addColorStop(0, '#5B6570');
  pocketGrad.addColorStop(0.35, '#8A959F');
  pocketGrad.addColorStop(0.85, '#B7C2CC');
  pocketGrad.addColorStop(1, '#CED7DF');
  metalCtx.fillStyle = pocketGrad;
  metalCtx.beginPath();
  metalCtx.roundRect(350, cy - 14, 326, 28, 12);
  metalCtx.fill();

  metalCtx.strokeStyle = 'rgba(28, 35, 42, 0.45)';
  metalCtx.lineWidth = 1.6;
  metalCtx.stroke();

  // Embossed vintage foundry stamp inside the handle recess
  metalCtx.fillStyle = 'rgba(42, 50, 58, 0.58)';
  metalCtx.font = '700 13px "Fraunces", Georgia, serif';
  metalCtx.textAlign = 'center';
  metalCtx.textBaseline = 'middle';
  metalCtx.fillText('VANADIUM  ·  1938  ·  DROP FORGED', 514, cy + 1);
  metalCtx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  metalCtx.fillText('VANADIUM  ·  1938  ·  DROP FORGED', 514, cy + 2);

  // Machined jaw faces (shiny flat ground steel)
  const jawGrad = metalCtx.createLinearGradient(90, cy - 95, 210, cy + 50);
  jawGrad.addColorStop(0, '#E8EEF2');
  jawGrad.addColorStop(0.5, '#C0CAD2');
  jawGrad.addColorStop(1, '#8D98A3');
  metalCtx.fillStyle = jawGrad;
  metalCtx.fillRect(92, cy - 68, 96, 44);
  metalCtx.fillRect(96, cy + 22, 96, 36);

  // Precision ruler tick marks on upper jaw
  metalCtx.strokeStyle = 'rgba(40, 48, 56, 0.45)';
  metalCtx.lineWidth = 1.2;
  for (let t = 0; t < 7; t++) {
    const tx = 112 + t * 11;
    const th = t % 2 === 0 ? 9 : 5;
    metalCtx.beginPath();
    metalCtx.moveTo(tx, cy - 24);
    metalCtx.lineTo(tx, cy - 24 - th);
    metalCtx.stroke();
  }

  // Sliding rack teeth & knurled worm screw recessed wall inside cutout frame
  metalCtx.strokeStyle = 'rgba(22, 28, 34, 0.65)';
  metalCtx.lineWidth = 2.5;
  metalCtx.beginPath();
  metalCtx.roundRect(203, cy + 25, 60, 36, 6);
  metalCtx.stroke();

  // Inner chamfer edge highlight & underside AO shadow
  metalCtx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  metalCtx.lineWidth = 2;
  traceWrenchPath(metalCtx);
  metalCtx.stroke();

  metalCtx.restore();

  // Draw the knurled thumbscrew inside the worm gear window (part of the silhouette)
  // Let's also include the thumbscrew in silhouette so it gets rusted & restored too!
  silhouetteCtx.fillStyle = '#FFFFFF';
  silhouetteCtx.beginPath();
  silhouetteCtx.roundRect(208, cy + 30, 50, 26, 4);
  silhouetteCtx.fill();

  metalCtx.save();
  metalCtx.beginPath();
  metalCtx.roundRect(208, cy + 30, 50, 26, 4);
  metalCtx.clip();
  const screwGrad = metalCtx.createLinearGradient(0, cy + 30, 0, cy + 56);
  screwGrad.addColorStop(0, '#5E6872');
  screwGrad.addColorStop(0.35, '#CBD4DC');
  screwGrad.addColorStop(0.7, '#75808B');
  screwGrad.addColorStop(1, '#3B4249');
  metalCtx.fillStyle = screwGrad;
  metalCtx.fillRect(208, cy + 30, 50, 26);

  for (let k = 0; k < 7; k++) {
    const kx = 212 + k * 7;
    metalCtx.fillStyle = 'rgba(24, 30, 36, 0.5)';
    metalCtx.fillRect(kx, cy + 30, 2.5, 26);
    metalCtx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    metalCtx.fillRect(kx + 2.5, cy + 30, 1.5, 26);
  }
  metalCtx.restore();

  // 3. Mirror polish sheen layer (revealed smoothly by the Polishing Cloth)
  polishCtx.save();
  polishCtx.drawImage(silhouetteCtx.canvas, 0, 0);
  polishCtx.globalCompositeOperation = 'source-in';

  // Crisp bright chrome/mirror diagonal reflection bands
  const sheenGrad = polishCtx.createLinearGradient(120, cy - 110, 740, cy + 110);
  sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0.05)');
  sheenGrad.addColorStop(0.22, 'rgba(255, 252, 245, 0.42)');
  sheenGrad.addColorStop(0.36, 'rgba(220, 232, 244, 0.08)');
  sheenGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.48)');
  sheenGrad.addColorStop(0.7, 'rgba(200, 215, 230, 0.08)');
  sheenGrad.addColorStop(0.88, 'rgba(255, 250, 240, 0.36)');
  sheenGrad.addColorStop(1, 'rgba(255, 255, 255, 0.06)');
  polishCtx.fillStyle = sheenGrad;
  polishCtx.fillRect(0, 0, w, h);

  // Specular top-edge rim catchlight
  polishCtx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  polishCtx.lineWidth = 4;
  polishCtx.beginPath();
  polishCtx.moveTo(118, cy - 75);
  polishCtx.quadraticCurveTo(214, cy - 96, 294, cy - 50);
  polishCtx.lineTo(682, cy - 28);
  polishCtx.stroke();

  polishCtx.restore();
}

/**
 * Draws a detailed Cast Iron & Bronze Foundry Workshop Bell (2nd unlockable relic).
 */
function renderBellBase(
  silhouetteCtx: CanvasRenderingContext2D,
  metalCtx: CanvasRenderingContext2D,
  polishCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
) {
  const cx = w * 0.5;
  const cy = h * 0.5;

  const traceBellPath = (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    // Bell crown loop & yoke at left, flaring bell skirt to right (lying sideways on board)
    // Crown ring
    ctx.moveTo(175, cy - 28);
    ctx.quadraticCurveTo(132, cy - 28, 132, cy);
    ctx.quadraticCurveTo(132, cy + 28, 175, cy + 28);
    // Neck collar
    ctx.lineTo(228, cy + 44);
    ctx.quadraticCurveTo(250, cy + 56, 265, cy + 88);
    // Bell shoulder to flared mouth
    ctx.bezierCurveTo(320, cy + 96, 480, cy + 92, 598, cy + 148);
    ctx.quadraticCurveTo(638, cy + 166, 658, cy + 132);
    // Bell lip arc
    ctx.quadraticCurveTo(676, cy, 658, cy - 132);
    ctx.quadraticCurveTo(638, cy - 166, 598, cy - 148);
    // Upper shoulder back to collar
    ctx.bezierCurveTo(480, cy - 92, 320, cy - 96, 265, cy - 88);
    ctx.quadraticCurveTo(250, cy - 56, 228, cy - 44);
    ctx.closePath();

    // Crown ring hole
    ctx.moveTo(175, cy);
    ctx.arc(163, cy, 12, 0, Math.PI * 2, true);
  };

  silhouetteCtx.clearRect(0, 0, w, h);
  silhouetteCtx.fillStyle = '#FFFFFF';
  traceBellPath(silhouetteCtx);
  silhouetteCtx.fill('evenodd');

  metalCtx.save();
  traceBellPath(metalCtx);
  metalCtx.clip('evenodd');

  // Warm burnished cast-bronze / bell-metal gradient
  const bronzeGrad = metalCtx.createLinearGradient(0, cy - 155, 0, cy + 155);
  bronzeGrad.addColorStop(0, '#E9CE96');
  bronzeGrad.addColorStop(0.22, '#C89D54');
  bronzeGrad.addColorStop(0.42, '#F5E1B5');
  bronzeGrad.addColorStop(0.68, '#8E6428');
  bronzeGrad.addColorStop(0.9, '#624117');
  bronzeGrad.addColorStop(1, '#A97E3D');
  metalCtx.fillStyle = bronzeGrad;
  metalCtx.fillRect(0, 0, w, h);

  // Turned lathe ribs around bell body
  const ribPositions = [258, 305, 535, 558, 608];
  for (const rx of ribPositions) {
    metalCtx.strokeStyle = 'rgba(65, 38, 12, 0.38)';
    metalCtx.lineWidth = 3;
    metalCtx.beginPath();
    metalCtx.moveTo(rx, cy - 155);
    metalCtx.quadraticCurveTo(rx + 18, cy, rx, cy + 155);
    metalCtx.stroke();

    metalCtx.strokeStyle = 'rgba(255, 240, 198, 0.48)';
    metalCtx.lineWidth = 1.6;
    metalCtx.beginPath();
    metalCtx.moveTo(rx + 2.5, cy - 155);
    metalCtx.quadraticCurveTo(rx + 20.5, cy, rx + 2.5, cy + 155);
    metalCtx.stroke();
  }

  // Engraved foundry band
  metalCtx.save();
  metalCtx.translate(425, cy);
  metalCtx.rotate(-Math.PI / 2);
  metalCtx.fillStyle = 'rgba(62, 36, 12, 0.45)';
  metalCtx.font = '700 16px "Fraunces", Georgia, serif';
  metalCtx.textAlign = 'center';
  metalCtx.fillText('FOUNDRY NO. 4', 0, 0);
  metalCtx.restore();

  metalCtx.restore();

  // Polish sheen
  polishCtx.save();
  polishCtx.drawImage(silhouetteCtx.canvas, 0, 0);
  polishCtx.globalCompositeOperation = 'source-in';
  const sheen = polishCtx.createLinearGradient(160, cy - 150, 660, cy + 150);
  sheen.addColorStop(0, 'rgba(255, 248, 224, 0.08)');
  sheen.addColorStop(0.32, 'rgba(255, 250, 232, 0.48)');
  sheen.addColorStop(0.54, 'rgba(255, 230, 175, 0.12)');
  sheen.addColorStop(0.78, 'rgba(255, 252, 240, 0.44)');
  sheen.addColorStop(1, 'rgba(255, 248, 224, 0.08)');
  polishCtx.fillStyle = sheen;
  polishCtx.fillRect(0, 0, w, h);
  polishCtx.restore();
}

/**
 * Populates the 4 organic corrosion texture canvases clipped to the object's silhouette
 * and samples the initial restoration grid arrays from the actual generated layers.
 */
export function buildObjectLayerPack(id: ObjectId): ObjectLayerPack {
  const w = OBJ_W;
  const h = OBJ_H;

  const silhouetteCanvas = createCanvas(w, h);
  const shadowCanvas = createCanvas(w, h);
  const cleanMetalCanvas = createCanvas(w, h);
  const polishSheenCanvas = createCanvas(w, h);
  const blackDotsCanvas = createCanvas(w, h);
  const tarnishCanvas = createCanvas(w, h);
  const mediumRustCanvas = createCanvas(w, h);
  const heavyCrustCanvas = createCanvas(w, h);
  const softenedCrustCanvas = createCanvas(w, h);
  const softenMaskCanvas = createCanvas(w, h);
  const polishMaskCanvas = createCanvas(w, h);
  const wetGlowCanvas = createCanvas(w, h);
  const crustCompCanvas = createCanvas(w, h);
  const polishCompCanvas = createCanvas(w, h);
  const composedObjectCanvas = createCanvas(w, h);

  const silCtx = silhouetteCanvas.getContext('2d', { willReadFrequently: true })!;
  const metalCtx = cleanMetalCanvas.getContext('2d')!;
  const polishCtx = polishSheenCanvas.getContext('2d')!;
  // Pre-init readback flags on all pixel-stamped layer canvases
  softenMaskCanvas.getContext('2d', { willReadFrequently: true });
  polishMaskCanvas.getContext('2d', { willReadFrequently: true });

  if (id === 'wrench') {
    renderWrenchBase(silCtx, metalCtx, polishCtx, w, h);
  } else {
    renderBellBase(silCtx, metalCtx, polishCtx, w, h);
  }

  // Pre-bake dark espresso contact + ambient shadow onto shadowCanvas once
  const darkSilhouette = createCanvas(w, h);
  const dsCtx = darkSilhouette.getContext('2d')!;
  dsCtx.drawImage(silhouetteCanvas, 0, 0);
  dsCtx.globalCompositeOperation = 'source-in';
  dsCtx.fillStyle = '#180C05';
  dsCtx.fillRect(0, 0, w, h);

  const shCtx = shadowCanvas.getContext('2d')!;
  shCtx.save();
  shCtx.translate(5, 14);
  shCtx.filter = 'blur(11px)';
  shCtx.globalAlpha = 0.48;
  shCtx.drawImage(darkSilhouette, 0, 0);
  shCtx.restore();
  shCtx.save();
  shCtx.translate(2, 5);
  shCtx.filter = 'blur(3px)';
  shCtx.globalAlpha = 0.42;
  shCtx.drawImage(darkSilhouette, 0, 0);
  shCtx.restore();

  const silData = silCtx.getImageData(0, 0, w, h).data;

  // Prepare pixel-level organic textures for Black Dots, Tarnish, Medium Rust, Heavy Crust, Softened Crust
  const dotsCtx = blackDotsCanvas.getContext('2d', { willReadFrequently: true })!;
  const tarnishCtx = tarnishCanvas.getContext('2d', { willReadFrequently: true })!;
  const medCtx = mediumRustCanvas.getContext('2d', { willReadFrequently: true })!;
  const crustCtx = heavyCrustCanvas.getContext('2d', { willReadFrequently: true })!;
  const softCtx = softenedCrustCanvas.getContext('2d', { willReadFrequently: true })!;

  const tarnishImg = tarnishCtx.createImageData(w, h);
  const medImg = medCtx.createImageData(w, h);
  const crustImg = crustCtx.createImageData(w, h);
  const softImg = softCtx.createImageData(w, h);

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
  const seedBase = seedMap[id];
  const nTarnish = makeNoise2D(seedBase + 11, 64);
  const nMed = makeNoise2D(seedBase + 29, 64);
  const nCrust = makeNoise2D(seedBase + 53, 64);
  const nWarp = makeNoise2D(seedBase + 71, 64);
  const nSpeck = makeNoise2D(seedBase + 97, 64);

  // Height map buffer across silhouette pixels for crisp top-left directional relief shading
  const medHeight = new Float32Array(w * h);
  const crustHeight = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const pIdx = idx * 4;
      const alpha = silData[pIdx + 3];
      if (alpha < 20) continue;

      // Domain warp breaks up smooth grid gradients into natural jagged corrosion fractures
      const wxOff = (fbm(nWarp, x * 0.085, y * 0.085, 3) - 0.5) * 16;
      const wyOff = (fbm(nWarp, x * 0.085 + 19.3, y * 0.085 + 7.1, 3) - 0.5) * 16;
      const wx = x + wxOff;
      const wy = y + wyOff;

      const fT = fbm(nTarnish, x * 0.055, y * 0.055, 3);
      const fM = fbm(nMed, wx * 0.125, wy * 0.125, 4);
      const rM = ridgedFbm(nMed, wx * 0.21, wy * 0.21, 3);
      const fC = fbm(nCrust, wx * 0.108, wy * 0.108, 4);
      const rC = ridgedFbm(nCrust, wx * 0.21, wy * 0.21, 3);
      const flakesLarge = cellFlake(wx * 0.125, wy * 0.125, seedBase + 131);
      const flakesFine = cellFlake(x * 0.29 + wxOff * 0.25, y * 0.29 + wyOff * 0.25, seedBase + 179);

      const grit = hash2(x, y, seedBase + 223);
      const fineNoise = nSpeck(x * 0.42, y * 0.42);

      // Edge rim darkening within ~3px of forged silhouette border
      const nL = x > 2 ? silData[(y * w + (x - 3)) * 4 + 3] : 0;
      const nR = x < w - 3 ? silData[(y * w + (x + 3)) * 4 + 3] : 0;
      const nU = y > 2 ? silData[((y - 3) * w + x) * 4 + 3] : 0;
      const nD = y < h - 3 ? silData[((y + 3) * w + x) * 4 + 3] : 0;
      const isBorder = nL < 120 || nR < 120 || nU < 120 || nD < 120;
      const rimShade = isBorder ? -18 : 0;

      // 1. Low-opacity warm brownish oxidation film (remains visibly faint until final Polish)
      tarnishImg.data[pIdx] = Math.max(66, Math.round(114 + fT * 26 + fineNoise * 12 + rimShade * 0.4));
      tarnishImg.data[pIdx + 1] = Math.max(32, Math.round(58 + fT * 16 + fineNoise * 8 + rimShade * 0.3));
      tarnishImg.data[pIdx + 2] = Math.max(10, Math.round(18 + fT * 8 + fineNoise * 5 + rimShade * 0.2));
      tarnishImg.data[pIdx + 3] = Math.round((84 + fT * 28) * (alpha / 255));

      // 2. Medium granular iron-oxide rust (vibrant terracotta-orange + crisp mineral speckles)
      const hMed =
        fM * 0.40 +
        rM * 0.28 +
        flakesFine.cellVal * 0.18 +
        grit * 0.14;
      medHeight[idx] = hMed;
      const prevHMed =
        x > 0 && y > 0 ? medHeight[(y - 1) * w + (x - 1)] || hMed : hMed;
      const medRelief = (hMed - prevHMed) * 230;

      // Crisp micro-pitting and sunlit ochre oxide flecks seen in reference orange areas
      const ochreGlint = flakesFine.edge < 0.14 && grit > 0.52 ? 32 : 0;
      const darkPore = grit < 0.055 && fineNoise < 0.45 ? -52 : 0;

      const mR = 186 + fM * 42 + medRelief * 0.95 + ochreGlint + darkPore + (grit - 0.5) * 26 + rimShade;
      const mG = 86 + fM * 34 + medRelief * 0.65 + ochreGlint * 0.8 + darkPore * 0.65 + (grit - 0.5) * 18 + rimShade * 0.6;
      const mB = 34 + fM * 16 + medRelief * 0.35 + ochreGlint * 0.45 + darkPore * 0.35 + (grit - 0.5) * 10 + rimShade * 0.3;

      medImg.data[pIdx] = Math.max(28, Math.min(246, Math.round(mR)));
      medImg.data[pIdx + 1] = Math.max(16, Math.min(172, Math.round(mG)));
      medImg.data[pIdx + 2] = Math.max(10, Math.min(94, Math.round(mB)));
      medImg.data[pIdx + 3] = Math.round(
        Math.min(255, (226 + rM * 29) * (alpha / 255)),
      );

      // 3. Heavy flaky dark crust (dappled fractured charred-umber / dark-espresso scale clusters)
      const scaleFactor =
        fC * 0.48 +
        rC * 0.22 +
        flakesLarge.cellVal * 0.18 +
        (1 - flakesFine.f1) * 0.12;
      // Add crisp micro-fracture jitter so boundaries are organic & flaky, never blurry blobs
      const fractureThreshold = 0.455 + (grit - 0.5) * 0.06;
      const inCrust = scaleFactor > fractureThreshold || (isBorder && fC > 0.38);

      const hCrust = inCrust
        ? scaleFactor * 0.65 + flakesFine.edge * 0.22 + grit * 0.13
        : 0;
      crustHeight[idx] = hCrust;

      if (inCrust) {
        const prevHCrust =
          x > 0 && y > 0 ? crustHeight[(y - 1) * w + (x - 1)] : 0;
        const crustRelief = (hCrust - prevHCrust) * 240;
        const coreDepth = Math.max(0, Math.min(1, (scaleFactor - 0.45) * 3.6));
        const rimWarmth = flakesLarge.edge < 0.15 || scaleFactor < 0.51 ? 26 : 0;
        const microPit = grit < 0.08 ? -22 : 0;

        // Core dark charred espresso-umber mottled with oxidized terracotta seams
        const baseCR = 72 - coreDepth * 36 + rimWarmth + crustRelief * 0.9 + microPit + (grit - 0.5) * 20 + rimShade * 0.7;
        const baseCG = 38 - coreDepth * 20 + rimWarmth * 0.56 + crustRelief * 0.56 + microPit * 0.6 + (grit - 0.5) * 12 + rimShade * 0.5;
        const baseCB = 20 - coreDepth * 10 + rimWarmth * 0.30 + crustRelief * 0.32 + microPit * 0.4 + (grit - 0.5) * 8 + rimShade * 0.3;

        const cR = Math.max(16, Math.min(162, baseCR));
        const cG = Math.max(10, Math.min(98, baseCG));
        const cB = Math.max(6, Math.min(58, baseCB));

        crustImg.data[pIdx] = Math.round(cR);
        crustImg.data[pIdx + 1] = Math.round(cG);
        crustImg.data[pIdx + 2] = Math.round(cB);
        crustImg.data[pIdx + 3] = Math.round(
          Math.min(255, (224 + coreDepth * 31) * (alpha / 255)),
        );

        // 4. Softened crust (moistened warm cinnamon-ochre retaining exact flaky relief & pores)
        softImg.data[pIdx] = Math.round(Math.min(218, cR + 62));
        softImg.data[pIdx + 1] = Math.round(Math.min(156, cG + 48));
        softImg.data[pIdx + 2] = Math.round(Math.min(90, cB + 26));
        softImg.data[pIdx + 3] = crustImg.data[pIdx + 3];
      } else {
        crustImg.data[pIdx + 3] = 0;
        softImg.data[pIdx + 3] = 0;
      }
    }
  }

  tarnishCtx.putImageData(tarnishImg, 0, 0);
  medCtx.putImageData(medImg, 0, 0);
  crustCtx.putImageData(crustImg, 0, 0);
  softCtx.putImageData(softImg, 0, 0);

  // 5. Deep stubborn black oxide pit dots (revealed cleanly at the end after rust & tarnish are cleared)
  const dotRand = mulberry32(seedBase + 211);
  let dotsPlaced = 0;
  let attempts = 0;
  while (dotsPlaced < 145 && attempts < 2600) {
    attempts++;
    const dx = Math.floor(70 + dotRand() * (w - 140));
    const dy = Math.floor(40 + dotRand() * (h - 80));
    const sAlpha = silData[(dy * w + dx) * 4 + 3];
    if (sAlpha < 210) continue;

    // Fine organic black oxide pin-dots (1.1px - 2.7px radius)
    const r = 1.1 + dotRand() * 1.6;
    dotsCtx.fillStyle = dotRand() > 0.35 ? '#15100D' : '#221813';
    dotsCtx.beginPath();
    dotsCtx.arc(dx, dy, r, 0, Math.PI * 2);
    dotsCtx.fill();

    // Faint deep-pit oxide rim
    dotsCtx.strokeStyle = 'rgba(62, 36, 20, 0.50)';
    dotsCtx.lineWidth = 0.7;
    dotsCtx.stroke();

    // Occasional companion satellite micro-dot in natural pit clusters
    if (dotRand() < 0.45) {
      const ang = dotRand() * Math.PI * 2;
      const dist = r + 1.8 + dotRand() * 3.8;
      const sx = Math.round(dx + Math.cos(ang) * dist);
      const sy = Math.round(dy + Math.sin(ang) * dist);
      if (
        sx >= 0 &&
        sx < w &&
        sy >= 0 &&
        sy < h &&
        silData[(sy * w + sx) * 4 + 3] >= 180
      ) {
        dotsCtx.fillStyle = '#140F0C';
        dotsCtx.beginPath();
        dotsCtx.arc(sx, sy, 0.9 + dotRand() * 1.0, 0, Math.PI * 2);
        dotsCtx.fill();
      }
    }
    dotsPlaced++;
  }
  // Clip black dots strictly to object silhouette
  dotsCtx.globalCompositeOperation = 'destination-in';
  dotsCtx.drawImage(silhouetteCanvas, 0, 0);
  dotsCtx.globalCompositeOperation = 'source-over';

  const dotsData = dotsCtx.getImageData(0, 0, w, h).data;

  // Sample downsampled restoration grid directly from generated alpha layers
  const mask = new Uint8Array(GRID_W * GRID_H);
  const initialCrust = new Float32Array(GRID_W * GRID_H);
  const initialRust = new Float32Array(GRID_W * GRID_H);
  const initialTarnish = new Float32Array(GRID_W * GRID_H);
  const initialBlackDots = new Float32Array(GRID_W * GRID_H);
  const initialCrustAlpha = new Uint8Array(GRID_W * GRID_H);
  const initialRustAlpha = new Uint8Array(GRID_W * GRID_H);
  const initialTarnishAlpha = new Uint8Array(GRID_W * GRID_H);
  const initialBlackDotsAlpha = new Uint8Array(GRID_W * GRID_H);

  const cellW = w / GRID_W;
  const cellH = h / GRID_H;

  for (let gy = 0; gy < GRID_H; gy++) {
    const sy = Math.min(h - 1, Math.floor((gy + 0.5) * cellH));
    const cy0 = Math.floor(gy * cellH);
    const cy1 = Math.min(h, Math.ceil((gy + 1) * cellH));
    for (let gx = 0; gx < GRID_W; gx++) {
      const sx = Math.min(w - 1, Math.floor((gx + 0.5) * cellW));
      const pIdx = (sy * w + sx) * 4;
      const gIdx = gy * GRID_W + gx;
      if (silData[pIdx + 3] > 60) {
        mask[gIdx] = 1;
        const cA = crustImg.data[pIdx + 3];
        const rA = medImg.data[pIdx + 3];
        const tA = tarnishImg.data[pIdx + 3];

        // Sample max black-dot alpha across the cell block so small pin-dots are never missed
        const cx0 = Math.floor(gx * cellW);
        const cx1 = Math.min(w, Math.ceil((gx + 1) * cellW));
        let maxDotA = 0;
        for (let py = cy0; py < cy1; py++) {
          for (let px = cx0; px < cx1; px++) {
            const dA = dotsData[(py * w + px) * 4 + 3];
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

  return {
    id,
    width: w,
    height: h,
    mask,
    initialCrust,
    initialRust,
    initialTarnish,
    initialBlackDots,
    initialCrustAlpha,
    initialRustAlpha,
    initialTarnishAlpha,
    initialBlackDotsAlpha,
    silhouetteCanvas,
    shadowCanvas,
    cleanMetalCanvas,
    polishSheenCanvas,
    blackDotsCanvas,
    tarnishCanvas,
    mediumRustCanvas,
    heavyCrustCanvas,
    softenedCrustCanvas,
    softenMaskCanvas,
    polishMaskCanvas,
    wetGlowCanvas,
    crustCompCanvas,
    polishCompCanvas,
    composedObjectCanvas,
  };
}

export interface CorrosionAtlasResult {
  blackDotsCanvas: HTMLCanvasElement;
  tarnishCanvas: HTMLCanvasElement;
  mediumRustCanvas: HTMLCanvasElement;
  heavyCrustCanvas: HTMLCanvasElement;
  softenedCrustCanvas: HTMLCanvasElement;
  medBumpData: Uint8Array;
  crustBumpData: Uint8Array;
  silAlpha: Uint8Array;
  tarnishData: Uint8ClampedArray;
  medData: Uint8ClampedArray;
  crustData: Uint8ClampedArray;
  dotsData: Uint8ClampedArray;
}

export interface CorrosionGenerationOptions {
  crustThresholdOffset?: number;
  rustDensityBoost?: number;
  tarnishAlphaBoost?: number;
  heavyMask?: Uint8Array;
}

/**
 * Generates realistic multi-layer dappled foundry corrosion (tarnish, iron-oxide rust,
 * heavy fractured crust, softened crust, and black pit dots) clipped strictly to any
 * UV-rasterized silhouetteCanvas (e.g., dual-sided 1024x1024 3D atlas).
 */
export function generateCorrosionLayersForSilhouette(
  silhouetteCanvas: HTMLCanvasElement,
  seedBase: number,
  dotCount = 240,
  heavySurfaceCanvas?: HTMLCanvasElement,
  options?: CorrosionGenerationOptions,
): CorrosionAtlasResult {
  const crustThresholdOffset = options?.crustThresholdOffset ?? 0;
  const rustDensityBoost = options?.rustDensityBoost ?? 0;
  const tarnishAlphaBoost = options?.tarnishAlphaBoost ?? 0;
  const precomputedHeavyMask = options?.heavyMask;
  const w = silhouetteCanvas.width;
  const h = silhouetteCanvas.height;
  const silCtx = silhouetteCanvas.getContext('2d', { willReadFrequently: true })!;
  const silData = silCtx.getImageData(0, 0, w, h).data;
  const silAlpha = new Uint8Array(w * h);
  for (let i = 0; i < silAlpha.length; i++) {
    silAlpha[i] = silData[i * 4 + 3];
  }
  const heavyData =
    !precomputedHeavyMask && heavySurfaceCanvas
      ? heavySurfaceCanvas
          .getContext('2d', { willReadFrequently: true })!
          .getImageData(0, 0, w, h).data
      : null;

  const blackDotsCanvas = createCanvas(w, h);
  const tarnishCanvas = createCanvas(w, h);
  const mediumRustCanvas = createCanvas(w, h);
  const heavyCrustCanvas = createCanvas(w, h);
  const softenedCrustCanvas = createCanvas(w, h);

  const dotsCtx = blackDotsCanvas.getContext('2d', { willReadFrequently: true })!;
  const tarnishCtx = tarnishCanvas.getContext('2d', { willReadFrequently: true })!;
  const medCtx = mediumRustCanvas.getContext('2d', { willReadFrequently: true })!;
  const crustCtx = heavyCrustCanvas.getContext('2d', { willReadFrequently: true })!;
  const softCtx = softenedCrustCanvas.getContext('2d', { willReadFrequently: true })!;

  const tarnishImg = tarnishCtx.createImageData(w, h);
  const medImg = medCtx.createImageData(w, h);
  const crustImg = crustCtx.createImageData(w, h);
  const softImg = softCtx.createImageData(w, h);

  const nTarnish = makeNoise2D(seedBase + 11, 64);
  const nMed = makeNoise2D(seedBase + 29, 64);
  const nCrust = makeNoise2D(seedBase + 53, 64);
  const nWarp = makeNoise2D(seedBase + 71, 64);
  const nSpeck = makeNoise2D(seedBase + 97, 64);

  const medHeight = new Float32Array(w * h);
  const crustHeight = new Float32Array(w * h);
  const medBumpData = new Uint8Array(w * h);
  const crustBumpData = new Uint8Array(w * h);

  const flakesLarge: CellFlakeResult = { f1: 0, edge: 0, cellVal: 0.5 };
  const flakesMed: CellFlakeResult = { f1: 0, edge: 0, cellVal: 0.5 };
  const flakesFine: CellFlakeResult = { f1: 0, edge: 0, cellVal: 0.5 };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const alpha = silAlpha[idx];
      if (alpha < 20) continue;
      const pIdx = idx * 4;

      const isHeavySurface = precomputedHeavyMask
        ? precomputedHeavyMask[idx] === 1
        : heavyData
          ? heavyData[pIdx + 3] > 128
          : true;

      const wxOff = (fbm(nWarp, x * 0.055, y * 0.055, 3) - 0.5) * 24;
      const wyOff = (fbm(nWarp, x * 0.055 + 19.3, y * 0.055 + 7.1, 3) - 0.5) * 24;
      const wx = x + wxOff;
      const wy = y + wyOff;

      const fT = fbm(nTarnish, x * 0.042, y * 0.042, 3);
      const fM = fbm(nMed, wx * 0.072, wy * 0.072, 4);
      const rM = ridgedFbm(nMed, wx * 0.145, wy * 0.145, 3);
      const fC = fbm(nCrust, wx * 0.056, wy * 0.056, 4);
      const rC = ridgedFbm(nCrust, wx * 0.135, wy * 0.135, 3);
      const fOchre = fbm(nMed, wx * 0.095 + 31.4, wy * 0.095 + 17.8, 3);
      const fChalk = fbm(nCrust, x * 0.11 + 8.3, y * 0.11 + 22.1, 3);
      cellFlakeInto(wx * 0.058, wy * 0.058, seedBase + 131, flakesLarge);
      cellFlakeInto(wx * 0.135 + 4.1, wy * 0.135 + 9.7, seedBase + 157, flakesMed);
      cellFlakeInto(x * 0.28 + wxOff * 0.25, y * 0.28 + wyOff * 0.25, seedBase + 179, flakesFine);

      const grit = hash2(x, y, seedBase + 223);
      const microGrit = hash2(x * 2 + 1, y * 2 + 3, seedBase + 307);
      const fineNoise = nSpeck(x * 0.42, y * 0.42);
      const grainNoise = nSpeck(x * 0.88 + 5.1, y * 0.88 + 11.7);

      const nL = x > 2 ? silData[(y * w + (x - 3)) * 4 + 3] : 0;
      const nR = x < w - 3 ? silData[(y * w + (x + 3)) * 4 + 3] : 0;
      const nU = y > 2 ? silData[((y - 3) * w + x) * 4 + 3] : 0;
      const nD = y < h - 3 ? silData[((y + 3) * w + x) * 4 + 3] : 0;
      const isBorder = nL < 120 || nR < 120 || nU < 120 || nD < 120;
      const rimShade = isBorder ? -12 : 0;

      // 1. Low-opacity warm brownish film (remains visible after scraping, brushing & lasering until final Polish)
      const pitDark = grit < 0.045 && fineNoise < 0.42 ? -10 : 0;
      const edgeWearTarnish = isBorder ? -12 : 0;
      tarnishImg.data[pIdx] = Math.max(64, Math.round(118 + fT * 26 + fineNoise * 12 + rimShade * 0.35 + pitDark));
      tarnishImg.data[pIdx + 1] = Math.max(32, Math.round(60 + fT * 16 + fineNoise * 8 + rimShade * 0.25 + pitDark * 0.6));
      tarnishImg.data[pIdx + 2] = Math.max(10, Math.round(18 + fT * 8 + fineNoise * 5 + rimShade * 0.2 + pitDark * 0.4));
      const tarnishAlphaBase = Math.max(
        56,
        Math.min(
          168,
          (isHeavySurface ? 86 + fT * 30 : 68 + fT * 22) + edgeWearTarnish + tarnishAlphaBoost,
        ),
      );
      tarnishImg.data[pIdx + 3] = Math.round(tarnishAlphaBase * (alpha / 255));

      // 2. Medium realistic granular rust — muted burnt-sienna, raw-ochre blisters, dusty pale-rust flake lips & dark umber pits
      const hMed =
        fM * 0.32 +
        rM * 0.22 +
        flakesMed.cellVal * 0.18 +
        flakesFine.cellVal * 0.14 +
        grit * 0.14;
      medHeight[idx] = hMed;
      const prevHMed =
        x > 1 && y > 1 ? medHeight[(y - 2) * w + (x - 2)] || hMed : hMed;
      const medRelief = (hMed - prevHMed) * 280;

      const isOchreBloom = fOchre > 0.56 && flakesMed.cellVal > 0.40;
      const isPaleFlakeLip = flakesMed.edge < 0.11 && grit > 0.46;
      const isDeepUmberPit = (fM < 0.36 + rustDensityBoost * 0.18 && fineNoise < 0.50) || (grit < 0.095 && microGrit < 0.55);

      let mR = 144 + (fM - 0.5) * 44 + medRelief * 0.85 + (grit - 0.5) * 30 + (grainNoise - 0.5) * 22 + rimShade * 0.6;
      let mG = 72 + (fM - 0.5) * 28 + medRelief * 0.52 + (grit - 0.5) * 18 + (grainNoise - 0.5) * 14 + rimShade * 0.4;
      let mB = 38 + (fM - 0.5) * 18 + medRelief * 0.32 + (grit - 0.5) * 12 + (grainNoise - 0.5) * 10 + rimShade * 0.25;

      if (isOchreBloom) {
        // Golden-ochre / raw-sienna corrosion blisters seen across real weathered steel
        const ochreMix = Math.min(1, (fOchre - 0.54) * 3.5);
        mR = mR * (1 - ochreMix * 0.5) + (188 + (grit - 0.5) * 24) * (ochreMix * 0.5);
        mG = mG * (1 - ochreMix * 0.6) + (116 + (grit - 0.5) * 18) * (ochreMix * 0.6);
        mB = mB * (1 - ochreMix * 0.5) + (32 + (grit - 0.5) * 12) * (ochreMix * 0.5);
      }
      if (isPaleFlakeLip) {
        // Dusty chalky terracotta-peach edge where rust scale splits away
        mR += 34;
        mG += 32;
        mB += 28;
      }
      if (isDeepUmberPit) {
        // Dark espresso-umber corrosion hollows
        mR = mR * 0.44;
        mG = mG * 0.40;
        mB = mB * 0.42;
      }

      medImg.data[pIdx] = Math.max(36, Math.min(220, Math.round(mR)));
      medImg.data[pIdx + 1] = Math.max(17, Math.min(154, Math.round(mG)));
      medImg.data[pIdx + 2] = Math.max(11, Math.min(108, Math.round(mB)));
      const edgeWearRust = isBorder ? -16 : 0;
      const medAlphaBase = Math.max(
        175,
        (isHeavySurface ? 244 + rM * 11 : 230 + rM * 24) + edgeWearRust + rustDensityBoost * 36,
      );
      medImg.data[pIdx + 3] = Math.round(
        Math.min(255, medAlphaBase * (alpha / 255)),
      );

      medBumpData[idx] = Math.max(
        20,
        Math.min(
          224,
          Math.round(
            114 +
              (hMed - 0.48) * 155 +
              (isPaleFlakeLip ? 26 : 0) +
              (isDeepUmberPit ? -44 : 0) +
              (grit - 0.5) * 48,
          ),
        ),
      );

      // 3. Heavy flaky dark rust crust — weathered purplish-brown & espresso-maroon scale plates with sharp peeling bevels & ochre blooms
      if (!isHeavySurface) {
        crustHeight[idx] = 0;
        crustBumpData[idx] = 0;
        crustImg.data[pIdx + 3] = 0;
        softImg.data[pIdx + 3] = 0;
        continue;
      }

      const fCMacro = fbm(nCrust, wx * 0.028 + 5.2, wy * 0.028 + 2.8, 4);
      const fCMed = fbm(nCrust, wx * 0.088 + 13.7, wy * 0.088 + 9.4, 4);
      const scaleFactor =
        fCMacro * 0.42 +
        fCMed * 0.28 +
        flakesLarge.cellVal * 0.16 +
        rC * 0.14;
      // Irregular delaminated cracks & pitted windows exposing burnt-sienna/ochre rust underneath
      const crackRelax = Math.max(0, -crustThresholdOffset * 1.4);
      const crackCut =
        (flakesLarge.edge < Math.max(0.025, 0.055 - crackRelax * 0.25) &&
          fCMed < 0.56 - crackRelax * 0.5) ||
        (flakesMed.edge < Math.max(0.018, 0.036 - crackRelax * 0.16) && grit > 0.48) ||
        (fOchre > 0.65 + crackRelax * 0.4 && fCMed < 0.52);
      const fractureThreshold = 0.436 + crustThresholdOffset + (grit - 0.5) * 0.048;
      const inCrust = scaleFactor > fractureThreshold && !crackCut;

      const hCrust = inCrust
        ? scaleFactor * 0.44 +
          flakesMed.cellVal * 0.22 +
          flakesFine.cellVal * 0.16 +
          rC * 0.08 +
          grit * 0.10
        : 0;
      crustHeight[idx] = hCrust;

      if (inCrust) {
        const prevHCrust =
          x > 1 && y > 1 ? crustHeight[(y - 2) * w + (x - 2)] : hCrust;
        const crustRelief = (hCrust - prevHCrust) * 290;
        const edgeDist = scaleFactor - fractureThreshold;
        const coreDepth = Math.max(0, Math.min(1, edgeDist * 4.2));

        // Weathering signatures matching the real-rust macro photo:
        // - dusty purple-taupe oxidized scale surfaces
        // - dark espresso-brown recessed pits
        // - occasional ochre-amber rust blisters erupting through crust
        // - crisp light terracotta peeling edge bevels
        const isPeelLip = edgeDist < 0.032 || flakesLarge.edge < 0.075;
        const isCrustOchreSpot = fOchre > 0.62 && flakesFine.cellVal > 0.56 && !isPeelLip;
        const isDeepHollow = (coreDepth > 0.62 && fCMed < 0.44) || grit < 0.075;
        const chalkDust = fChalk > 0.56 ? (fChalk - 0.56) * 62 : 0;

        // Muted weathered purplish-brown / maroon-slate iron-oxide base (desaturated, realistic, NOT red lava)
        let cR =
          92 -
          coreDepth * 22 +
          chalkDust * 0.95 +
          crustRelief * 0.92 +
          (flakesMed.cellVal - 0.5) * 20 +
          (grit - 0.5) * 24 +
          (grainNoise - 0.5) * 16;
        let cG =
          56 -
          coreDepth * 16 +
          chalkDust * 0.72 +
          crustRelief * 0.62 +
          (flakesMed.cellVal - 0.5) * 14 +
          (grit - 0.5) * 16 +
          (grainNoise - 0.5) * 11;
        let cB =
          50 -
          coreDepth * 14 +
          chalkDust * 0.74 +
          crustRelief * 0.54 +
          (flakesMed.cellVal - 0.5) * 12 +
          (grit - 0.5) * 14 +
          (grainNoise - 0.5) * 10;

        if (isDeepHollow) {
          // Rich dark ferric-umber pits without pitch-black flatness
          cR = cR * 0.52 + (grit - 0.5) * 10;
          cG = cG * 0.42 + (grit - 0.5) * 6;
          cB = cB * 0.38 + (grit - 0.5) * 5;
        }
        if (isCrustOchreSpot) {
          // Small warm amber-ochre rust speckles sitting on the dark crust
          cR = 166 + (grit - 0.5) * 24 + crustRelief * 0.45;
          cG = 94 + (grit - 0.5) * 16 + crustRelief * 0.30;
          cB = 28 + (grit - 0.5) * 10 + crustRelief * 0.15;
        }
        if (isPeelLip) {
          // Crisp flaking terracotta-peach edge where scale delaminates
          cR += 36;
          cG += 22;
          cB += 10;
        }

        const fR = Math.max(32, Math.min(206, cR));
        const fG = Math.max(15, Math.min(138, cG));
        const fB = Math.max(11, Math.min(106, cB));

        crustImg.data[pIdx] = Math.round(fR);
        crustImg.data[pIdx + 1] = Math.round(fG);
        crustImg.data[pIdx + 2] = Math.round(fB);
        crustImg.data[pIdx + 3] = Math.round(
          Math.min(255, (238 + coreDepth * 17) * (alpha / 255)),
        );

        crustBumpData[idx] = Math.max(
          18,
          Math.min(
            255,
            Math.round(
              148 +
                (hCrust - 0.5) * 165 +
                (isPeelLip ? 38 : 0) +
                (isDeepHollow ? -52 : 0) +
                (flakesFine.edge < 0.11 ? -32 : 12) +
                (grit - 0.5) * 44,
            ),
          ),
        );

        softImg.data[pIdx] = Math.round(Math.min(222, fR + 78));
        softImg.data[pIdx + 1] = Math.round(Math.min(168, fG + 72));
        softImg.data[pIdx + 2] = Math.round(Math.min(104, fB + 38));
        softImg.data[pIdx + 3] = crustImg.data[pIdx + 3];
      } else {
        crustBumpData[idx] = 0;
        crustImg.data[pIdx + 3] = 0;
        softImg.data[pIdx + 3] = 0;
      }
    }
  }

  tarnishCtx.putImageData(tarnishImg, 0, 0);
  medCtx.putImageData(medImg, 0, 0);
  crustCtx.putImageData(crustImg, 0, 0);
  softCtx.putImageData(softImg, 0, 0);

  // 4. Black oxide pit dots strictly inside main surface islands (never on narrow edges, side width, or inner holes)
  const dotRand = mulberry32(seedBase + 211);
  let dotsPlaced = 0;
  let attempts = 0;
  while (dotsPlaced < dotCount && attempts < dotCount * 48) {
    attempts++;
    const dx = Math.floor(dotRand() * w);
    const dy = Math.floor(dotRand() * h);
    const off = dy * w + dx;
    const sAlpha = silAlpha[off];
    const hAlpha = precomputedHeavyMask
      ? precomputedHeavyMask[off] === 1
        ? 255
        : 0
      : heavyData
        ? heavyData[off * 4 + 3]
        : sAlpha;
    if (sAlpha < 210 || hAlpha < 200) continue;

    const r = 1.3 + dotRand() * 1.9;
    dotsCtx.fillStyle = dotRand() > 0.35 ? '#15100D' : '#221813';
    dotsCtx.beginPath();
    dotsCtx.arc(dx, dy, r, 0, Math.PI * 2);
    dotsCtx.fill();

    dotsCtx.strokeStyle = 'rgba(62, 36, 20, 0.50)';
    dotsCtx.lineWidth = 0.7;
    dotsCtx.stroke();

    if (dotRand() < 0.45) {
      const ang = dotRand() * Math.PI * 2;
      const dist = r + 2.0 + dotRand() * 4.2;
      const sx = Math.round(dx + Math.cos(ang) * dist);
      const sy = Math.round(dy + Math.sin(ang) * dist);
      if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
        const sOff = sy * w + sx;
        const shAlpha = precomputedHeavyMask
          ? precomputedHeavyMask[sOff] === 1
            ? 255
            : 0
          : heavyData
            ? heavyData[sOff * 4 + 3]
            : 255;
        if (silAlpha[sOff] >= 180 && shAlpha >= 180) {
          dotsCtx.fillStyle = '#140F0C';
          dotsCtx.beginPath();
          dotsCtx.arc(sx, sy, 1.0 + dotRand() * 1.1, 0, Math.PI * 2);
          dotsCtx.fill();
        }
      }
    }
    dotsPlaced++;
  }

  dotsCtx.globalCompositeOperation = 'destination-in';
  dotsCtx.drawImage(heavySurfaceCanvas ?? silhouetteCanvas, 0, 0);
  dotsCtx.globalCompositeOperation = 'source-over';
  const dotsData = dotsCtx.getImageData(0, 0, w, h).data;

  return {
    blackDotsCanvas,
    tarnishCanvas,
    mediumRustCanvas,
    heavyCrustCanvas,
    softenedCrustCanvas,
    medBumpData,
    crustBumpData,
    silAlpha,
    tarnishData: tarnishImg.data,
    medData: medImg.data,
    crustData: crustImg.data,
    dotsData,
  };
}

