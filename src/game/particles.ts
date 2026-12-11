import { computeWasteEvaporationVisual } from './restorationLogic';

export interface FlakeParticle {
  active: boolean;
  isCurlStrip: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  vAngle: number;
  scale: number;
  curlRadius: number;
  curlArc: number;
  floorY: number;
  settled: boolean;
  color: string;
  edgeColor: string;
  alpha: number;
  /** Irregular polygon vertices in local space */
  pts: number[];
  evaporating: boolean;
  evapAge: number;
  evapLife: number;
  swirlPhase: number;
  swirlFreq: number;
  swirlAmp: number;
  startScale: number;
  startAlpha: number;
  shimmer: number;
}

export interface FizzBubble {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  life: number;
}

export interface DustMote {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  floorY: number;
  settled: boolean;
  alpha: number;
  color: string;
  evaporating: boolean;
  evapAge: number;
  evapLife: number;
  swirlPhase: number;
  swirlFreq: number;
  swirlAmp: number;
  startSize: number;
  startAlpha: number;
  shimmer: number;
}

export interface PartyVaporMote {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  life: number;
  phase: number;
  color: string;
}

export interface PolishSparkle {
  active: boolean;
  x: number;
  y: number;
  size: number;
  age: number;
  life: number;
  rotation: number;
}

export interface LaserSpark {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  life: number;
  hot: boolean;
}

export interface LemonDrip {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  floorY: number;
  splashed: boolean;
  age: number;
  life: number;
}

export interface DustPuff {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  maxRadius: number;
  age: number;
  life: number;
  color: string;
  midColor: string;
  outerColor: string;
}

export interface SmokeWisp {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  life: number;
  phase: number;
}

export interface ActivePeelRibbon {
  active: boolean;
  x: number;
  y: number;
  angle: number;
  length: number;
  maxLength: number;
  color: string;
  edgeColor: string;
}

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
}

const MAX_FLAKES = 520;
const MAX_FIZZ = 160;
const MAX_DRIPS = 72;
const MAX_DUST = 800;
const MAX_DUST_PUFFS = 72;
const MAX_SPARKLES = 80;
const MAX_LASER_SPARKS = 96;
const MAX_SMOKE_WISPS = 72;
const MAX_VAPOR_MOTES = 220;

const PARTY_SHIMMER_PALETTE = [
  '#FFE29A',
  '#FFF5D1',
  '#FFB976',
  '#FFD07B',
  '#FFEAD0',
] as const;

export class ParticleSystem {
  private flakes: FlakeParticle[] = [];
  private flakeHead = 0;

  private bubbles: FizzBubble[] = [];
  private bubbleHead = 0;

  private drips: LemonDrip[] = [];
  private dripHead = 0;

  private dust: DustMote[] = [];
  private dustHead = 0;

  private dustPuffs: DustPuff[] = [];
  private dustPuffHead = 0;

  private sparkles: PolishSparkle[] = [];
  private sparkleHead = 0;

  private laserSparks: LaserSpark[] = [];
  private laserSparkHead = 0;

  private smokeWisps: SmokeWisp[] = [];
  private smokeWispHead = 0;

  private vaporMotes: PartyVaporMote[] = [];
  private vaporMoteHead = 0;

  private ambient: AmbientMote[] = [];

  private boardMinX = 286;
  private boardMaxX = 1154;
  private boardMinY = 260;
  private boardMaxY = 714;

  public activePeel: ActivePeelRibbon = {
    active: false,
    x: 0,
    y: 0,
    angle: 0,
    length: 0,
    maxLength: 34,
    color: '#6E381E',
    edgeColor: '#A65B33',
  };

  constructor(worldW: number, worldH: number) {
    for (let i = 0; i < MAX_FLAKES; i++) {
      this.flakes.push({
        active: false,
        isCurlStrip: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        angle: 0,
        vAngle: 0,
        scale: 1,
        curlRadius: 8,
        curlArc: 2.2,
        floorY: 600,
        settled: false,
        color: '#6E381E',
        edgeColor: '#9E552E',
        alpha: 1,
        pts: [-5, -3, 4, -4, 6, 2, 1, 5, -6, 3],
        evaporating: false,
        evapAge: 0,
        evapLife: 1.7,
        swirlPhase: 0,
        swirlFreq: 6,
        swirlAmp: 36,
        startScale: 1,
        startAlpha: 1,
        shimmer: 0,
      });
    }

    for (let i = 0; i < MAX_FIZZ; i++) {
      this.bubbles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 2,
        age: 0,
        life: 0.5,
      });
    }

    for (let i = 0; i < MAX_DUST; i++) {
      this.dust.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 1.5,
        floorY: 600,
        settled: false,
        alpha: 0.8,
        color: '#B85D2B',
        evaporating: false,
        evapAge: 0,
        evapLife: 1.5,
        swirlPhase: 0,
        swirlFreq: 7,
        swirlAmp: 42,
        startSize: 1.5,
        startAlpha: 0.8,
        shimmer: 0,
      });
    }

    for (let i = 0; i < MAX_SPARKLES; i++) {
      this.sparkles.push({
        active: false,
        x: 0,
        y: 0,
        size: 8,
        age: 0,
        life: 0.6,
        rotation: 0,
      });
    }

    for (let i = 0; i < MAX_LASER_SPARKS; i++) {
      this.laserSparks.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 2,
        age: 0,
        life: 0.35,
        hot: true,
      });
    }

    for (let i = 0; i < MAX_VAPOR_MOTES; i++) {
      this.vaporMotes.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 2.2,
        age: 0,
        life: 1.2,
        phase: 0,
        color: '#FFE29A',
      });
    }

    for (let i = 0; i < MAX_DRIPS; i++) {
      this.drips.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 2.6,
        floorY: 600,
        splashed: false,
        age: 0,
        life: 0.9,
      });
    }

    for (let i = 0; i < MAX_DUST_PUFFS; i++) {
      this.dustPuffs.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 8,
        maxRadius: 24,
        age: 0,
        life: 0.65,
        color: '#C76D32',
        midColor: 'rgba(199, 109, 50, 0.42)',
        outerColor: 'rgba(199, 109, 50, 0)',
      });
    }

    for (let i = 0; i < MAX_SMOKE_WISPS; i++) {
      this.smokeWisps.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: -36,
        radius: 6,
        age: 0,
        life: 0.9,
        phase: 0,
      });
    }

    for (let i = 0; i < 24; i++) {
      this.ambient.push({
        x: Math.random() * worldW,
        y: Math.random() * worldH,
        vx: (Math.random() - 0.5) * 10,
        vy: -4 - Math.random() * 8,
        r: 1 + Math.random() * 1.8,
        alpha: 0.08 + Math.random() * 0.14,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public setBoardBounds(
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
  ): void {
    this.boardMinX = minX;
    this.boardMaxX = Math.max(minX + 40, maxX);
    this.boardMinY = minY;
    this.boardMaxY = Math.max(minY + 40, maxY);
  }

  public clearWorkbench(): void {
    for (const f of this.flakes) {
      f.active = false;
      f.evaporating = false;
    }
    for (const b of this.bubbles) b.active = false;
    for (const dr of this.drips) dr.active = false;
    for (const d of this.dust) {
      d.active = false;
      d.evaporating = false;
    }
    for (const dp of this.dustPuffs) dp.active = false;
    for (const s of this.sparkles) s.active = false;
    for (const ls of this.laserSparks) ls.active = false;
    for (const sw of this.smokeWisps) sw.active = false;
    for (const vm of this.vaporMotes) vm.active = false;
    this.activePeel.active = false;
    this.activePeel.length = 0;
  }

  public hasActiveAnimations(): boolean {
    if (this.activePeel.active) return true;
    for (let i = 0; i < MAX_FLAKES; i++) {
      if (this.flakes[i].active && (!this.flakes[i].settled || this.flakes[i].evaporating)) {
        return true;
      }
    }
    for (let i = 0; i < MAX_FIZZ; i++) {
      if (this.bubbles[i].active) return true;
    }
    for (let i = 0; i < MAX_DRIPS; i++) {
      if (this.drips[i].active) return true;
    }
    for (let i = 0; i < MAX_DUST; i++) {
      if (this.dust[i].active && (!this.dust[i].settled || this.dust[i].evaporating)) {
        return true;
      }
    }
    for (let i = 0; i < MAX_DUST_PUFFS; i++) {
      if (this.dustPuffs[i].active) return true;
    }
    for (let i = 0; i < MAX_SPARKLES; i++) {
      if (this.sparkles[i].active) return true;
    }
    for (let i = 0; i < MAX_LASER_SPARKS; i++) {
      if (this.laserSparks[i].active) return true;
    }
    for (let i = 0; i < MAX_SMOKE_WISPS; i++) {
      if (this.smokeWisps[i].active) return true;
    }
    for (let i = 0; i < MAX_VAPOR_MOTES; i++) {
      if (this.vaporMotes[i].active) return true;
    }
    return false;
  }

  public advanceActivePeel(
    x: number,
    y: number,
    dragAngle: number,
    lengthDelta: number,
    color: string,
    edgeColor: string,
  ): void {
    this.activePeel.active = true;
    this.activePeel.x = x;
    this.activePeel.y = y;
    this.activePeel.angle = dragAngle;
    this.activePeel.color = color;
    this.activePeel.edgeColor = edgeColor;
    this.activePeel.length = Math.min(30, this.activePeel.length + lengthDelta);
  }

  public resetActivePeelLength(nextLength = 4): void {
    if (this.activePeel.active) {
      this.activePeel.length = nextLength;
    }
  }

  public releaseActivePeel(boardBottomY: number): void {
    if (this.activePeel.active && this.activePeel.length > 14) {
      this.spawnCurlStrip(
        this.activePeel.x,
        this.activePeel.y,
        this.activePeel.angle,
        this.activePeel.color,
        this.activePeel.edgeColor,
        boardBottomY,
      );
    }
    this.activePeel.active = false;
    this.activePeel.length = 0;
  }

  public spawnCurlStrip(
    x: number,
    y: number,
    angle: number,
    color: string,
    edgeColor: string,
    boardBottomY: number,
  ): void {
    const f = this.flakes[this.flakeHead];
    this.flakeHead = (this.flakeHead + 1) % MAX_FLAKES;

    const boardTopY = Math.min(boardBottomY - 40, this.boardMinY);
    f.active = true;
    f.isCurlStrip = true;
    f.x = x + (Math.random() - 0.5) * 6;
    f.y = y + (Math.random() - 0.5) * 6;
    const eject = angle + (Math.random() - 0.5) * 0.9;
    const speed = 42 + Math.random() * 68;
    f.vx = Math.cos(eject) * speed;
    f.vy = -52 - Math.random() * 72 + Math.sin(eject) * 28;
    f.angle = Math.random() * Math.PI * 2;
    f.vAngle = (Math.random() - 0.5) * 10;
    f.scale = 0.85 + Math.random() * 0.42;
    f.curlRadius = 4.2 + Math.random() * 3.8;
    f.curlArc = 1.9 + Math.random() * 1.45;
    f.floorY = Math.max(
      boardTopY,
      Math.min(Math.min(this.boardMaxY, boardBottomY) - 18, y + 32 + Math.random() * 94),
    );
    f.settled = false;
    f.alpha = 0.96;
    f.color = color;
    f.edgeColor = edgeColor;
    f.evaporating = false;
    f.shimmer = 0;
  }

  public spawnRustFlake(
    x: number,
    y: number,
    color: string,
    edgeColor: string,
    boardBottomY: number,
  ): void {
    const f = this.flakes[this.flakeHead];
    this.flakeHead = (this.flakeHead + 1) % MAX_FLAKES;

    const boardTopY = Math.min(boardBottomY - 40, this.boardMinY);
    f.active = true;
    f.isCurlStrip = false;
    f.x = x + (Math.random() - 0.5) * 10;
    f.y = y + (Math.random() - 0.5) * 10;
    f.vx = (Math.random() - 0.5) * 115;
    f.vy = -40 - Math.random() * 88;
    f.angle = Math.random() * Math.PI * 2;
    f.vAngle = (Math.random() - 0.5) * 13;
    f.scale = 0.82 + Math.random() * 0.5;
    f.floorY = Math.max(
      boardTopY,
      Math.min(Math.min(this.boardMaxY, boardBottomY) - 16, y + 28 + Math.random() * 88),
    );
    f.settled = false;
    f.alpha = 0.95;
    f.color = color;
    f.edgeColor = edgeColor;
    f.evaporating = false;
    f.shimmer = 0;

    const s = 2.5 + Math.random() * 2.1;
    f.pts = [
      -s * (0.7 + Math.random() * 0.4),
      -s * (0.5 + Math.random() * 0.4),
      s * (0.6 + Math.random() * 0.5),
      -s * (0.6 + Math.random() * 0.3),
      s * (0.8 + Math.random() * 0.4),
      s * (0.4 + Math.random() * 0.4),
      -s * (0.5 + Math.random() * 0.5),
      s * (0.6 + Math.random() * 0.4),
    ];
  }

  public spawnFizzBubble(x: number, y: number): void {
    const b = this.bubbles[this.bubbleHead];
    this.bubbleHead = (this.bubbleHead + 1) % MAX_FIZZ;

    b.active = true;
    b.x = x + (Math.random() - 0.5) * 34;
    b.y = y + (Math.random() - 0.5) * 34;
    b.vx = (Math.random() - 0.5) * 16;
    b.vy = -14 - Math.random() * 26;
    b.radius = 1.6 + Math.random() * 3.2;
    b.age = 0;
    b.life = 0.45 + Math.random() * 0.55;
  }

  public spawnBrushDust(
    x: number,
    y: number,
    dirX: number,
    dirY: number,
    color: string,
    boardBottomY: number,
  ): void {
    const d = this.dust[this.dustHead];
    this.dustHead = (this.dustHead + 1) % MAX_DUST;

    const boardTopY = Math.min(boardBottomY - 40, this.boardMinY);
    d.active = true;
    d.x = x + (Math.random() - 0.5) * 18;
    d.y = y + (Math.random() - 0.5) * 18;
    d.vx = dirX * (45 + Math.random() * 72) + (Math.random() - 0.5) * 88;
    d.vy = dirY * (32 + Math.random() * 48) - 28 - Math.random() * 52;
    d.size = 1.35 + Math.random() * 1.35;
    d.floorY = Math.max(
      boardTopY,
      Math.min(Math.min(this.boardMaxY, boardBottomY) - 14, y + 24 + Math.random() * 86),
    );
    d.settled = false;
    d.alpha = 0.74 + Math.random() * 0.22;
    d.color = color;
    d.evaporating = false;
    d.shimmer = 0;
  }

  public spawnPolishSparkle(x: number, y: number): void {
    const s = this.sparkles[this.sparkleHead];
    this.sparkleHead = (this.sparkleHead + 1) % MAX_SPARKLES;

    s.active = true;
    s.x = x + (Math.random() - 0.5) * 44;
    s.y = y + (Math.random() - 0.5) * 44;
    s.size = 7.5 + Math.random() * 9.5;
    s.age = 0;
    s.life = 0.48 + Math.random() * 0.36;
    s.rotation = Math.random() * Math.PI * 0.5;
  }

  public spawnLemonDrip(x: number, y: number, boardBottomY: number): void {
    const dr = this.drips[this.dripHead];
    this.dripHead = (this.dripHead + 1) % MAX_DRIPS;

    dr.active = true;
    dr.x = x + (Math.random() - 0.5) * 24;
    dr.y = y + (Math.random() - 0.5) * 12;
    dr.vx = (Math.random() - 0.5) * 26;
    dr.vy = 22 + Math.random() * 44;
    dr.radius = 2.0 + Math.random() * 1.8;
    dr.floorY = Math.min(this.boardMaxY, boardBottomY) - 18 - Math.random() * 48;
    dr.splashed = false;
    dr.age = 0;
    dr.life = 0.72 + Math.random() * 0.35;
  }

  public spawnDustPuff(
    x: number,
    y: number,
    color = 'rgba(182, 92, 40, 1)',
    midColor = 'rgba(182, 92, 40, 0.42)',
    outerColor = 'rgba(182, 92, 40, 0)',
  ): void {
    const dp = this.dustPuffs[this.dustPuffHead];
    this.dustPuffHead = (this.dustPuffHead + 1) % MAX_DUST_PUFFS;

    dp.active = true;
    dp.x = x + (Math.random() - 0.5) * 22;
    dp.y = y + (Math.random() - 0.5) * 18;
    dp.vx = (Math.random() - 0.5) * 52;
    dp.vy = -18 - Math.random() * 34;
    dp.radius = 7 + Math.random() * 5;
    dp.maxRadius = 20 + Math.random() * 16;
    dp.age = 0;
    dp.life = 0.45 + Math.random() * 0.28;
    dp.color = color;
    dp.midColor = midColor;
    dp.outerColor = outerColor;
  }

  public spawnLaserSmokeWisp(x: number, y: number): void {
    const sw = this.smokeWisps[this.smokeWispHead];
    this.smokeWispHead = (this.smokeWispHead + 1) % MAX_SMOKE_WISPS;

    sw.active = true;
    sw.x = x + (Math.random() - 0.5) * 14;
    sw.y = y - 4 + (Math.random() - 0.5) * 8;
    sw.vx = (Math.random() - 0.5) * 18;
    sw.vy = -38 - Math.random() * 32;
    sw.radius = 5 + Math.random() * 5;
    sw.age = 0;
    sw.life = 0.72 + Math.random() * 0.42;
    sw.phase = Math.random() * Math.PI * 2;
  }

  public spawnLaserSpark(x: number, y: number): void {
    const ls = this.laserSparks[this.laserSparkHead];
    this.laserSparkHead = (this.laserSparkHead + 1) % MAX_LASER_SPARKS;

    const angle = -Math.PI * 0.5 + (Math.random() - 0.5) * 2.1;
    const speed = 36 + Math.random() * 92;
    ls.active = true;
    ls.x = x + (Math.random() - 0.5) * 18;
    ls.y = y + (Math.random() - 0.5) * 18;
    ls.vx = Math.cos(angle) * speed;
    ls.vy = Math.sin(angle) * speed - 18;
    ls.size = 1.6 + Math.random() * 2.4;
    ls.age = 0;
    ls.life = 0.24 + Math.random() * 0.26;
    ls.hot = Math.random() > 0.3;
  }

  private spawnPartyVaporMote(x: number, y: number, speedBoost = 1): void {
    const vm = this.vaporMotes[this.vaporMoteHead];
    this.vaporMoteHead = (this.vaporMoteHead + 1) % MAX_VAPOR_MOTES;

    vm.active = true;
    vm.x = x + (Math.random() - 0.5) * 16;
    vm.y = y + (Math.random() - 0.5) * 10;
    vm.vx = (Math.random() - 0.5) * 68;
    vm.vy = (-95 - Math.random() * 145) * speedBoost;
    vm.size = 1.6 + Math.random() * 2.8;
    vm.age = 0;
    vm.life = 0.75 + Math.random() * 0.85;
    vm.phase = Math.random() * Math.PI * 2;
    vm.color =
      PARTY_SHIMMER_PALETTE[
        Math.floor(Math.random() * PARTY_SHIMMER_PALETTE.length)
      ];
  }

  /**
   * Launches all accumulated rust curls, flakes, and brushed dust off the board
   * in a joyful, swirling, confetti-like upward evaporation wave when the object hits 100%.
   */
  public triggerWasteCelebration(centerX = 720, centerY = 489): void {
    let activeWasteCount = 0;

    for (let i = 0; i < MAX_FLAKES; i++) {
      const f = this.flakes[i];
      if (!f.active) continue;
      activeWasteCount++;
      const dx = f.x - centerX;
      const distRatio = Math.min(1, Math.hypot(dx, f.y - centerY) / 420);
      const delay = distRatio * 0.26 + Math.random() * 0.14;

      f.evaporating = true;
      f.settled = false;
      f.evapAge = -delay;
      f.evapLife = 1.45 + Math.random() * 0.55;
      f.startScale = f.scale;
      f.startAlpha = f.alpha;
      f.shimmer = 0;
      f.vx = (dx / 420) * 55 + (Math.random() - 0.5) * 90;
      f.vy = -135 - Math.random() * 145;
      f.vAngle = (Math.random() > 0.5 ? 1 : -1) * (5 + Math.random() * 9);
      f.swirlPhase = Math.random() * Math.PI * 2;
      f.swirlFreq = 5 + Math.random() * 5;
      f.swirlAmp = 34 + Math.random() * 44;
    }

    for (let i = 0; i < MAX_DUST; i++) {
      const d = this.dust[i];
      if (!d.active) continue;
      activeWasteCount++;
      const dx = d.x - centerX;
      const distRatio = Math.min(1, Math.hypot(dx, d.y - centerY) / 420);
      const delay = distRatio * 0.24 + Math.random() * 0.16;

      d.evaporating = true;
      d.settled = false;
      d.evapAge = -delay;
      d.evapLife = 1.25 + Math.random() * 0.6;
      d.startSize = d.size;
      d.startAlpha = d.alpha;
      d.shimmer = 0;
      d.vx = (dx / 420) * 65 + (Math.random() - 0.5) * 110;
      d.vy = -150 - Math.random() * 165;
      d.swirlPhase = Math.random() * Math.PI * 2;
      d.swirlFreq = 6 + Math.random() * 6;
      d.swirlAmp = 38 + Math.random() * 48;
    }

    // Add initial festive champagne sparkles where scrap lifts off
    const burstCount = Math.min(48, Math.max(18, Math.floor(activeWasteCount * 0.35)));
    for (let i = 0; i < burstCount; i++) {
      const rx = centerX + (Math.random() - 0.5) * 560;
      const ry = centerY + 30 + Math.random() * 140;
      this.spawnPartyVaporMote(rx, ry, 1.15);
    }
  }

  public update(dt: number, worldW: number, worldH: number): void {
    const gravity = 820;
    const drag045 = Math.pow(0.45, dt);
    const drag040 = Math.pow(0.4, dt);
    const drag025 = Math.pow(0.25, dt);
    const drag028 = Math.pow(0.28, dt);

    // Update flakes & curls (normal falling OR celebratory party upward evaporation)
    for (let i = 0; i < MAX_FLAKES; i++) {
      const f = this.flakes[i];
      if (!f.active) continue;

      if (f.evaporating) {
        f.evapAge += dt;
        if (f.evapAge < 0) continue; // waiting staggered wave delay

        const t = f.evapAge / f.evapLife;
        if (t >= 1) {
          f.active = false;
          f.evaporating = false;
          continue;
        }

        const vis = computeWasteEvaporationVisual(t);
        f.scale = f.startScale * vis.scaleFactor;
        f.alpha = f.startAlpha * vis.alphaFactor;
        f.shimmer = vis.shimmerIntensity;

        // Buoyant upward lift + confetti flutter
        f.vy = Math.max(-340, f.vy - 150 * dt);
        f.vx *= drag045;
        const flutter =
          Math.sin(f.swirlPhase + f.evapAge * f.swirlFreq) * f.swirlAmp;
        f.x += (f.vx + flutter) * dt;
        f.y += f.vy * dt;
        f.angle += f.vAngle * dt;

        if (t > 0.25 && t < 0.88 && Math.random() < 0.09) {
          this.spawnPartyVaporMote(f.x, f.y, 0.9);
        }
        continue;
      }

      if (f.settled) continue;

      f.vy += gravity * dt;
      f.vx *= drag045;
      f.x = Math.max(this.boardMinX, Math.min(this.boardMaxX, f.x + f.vx * dt));
      f.y += f.vy * dt;
      f.angle += f.vAngle * dt;

      if (f.y >= f.floorY) {
        f.y = f.floorY;
        if (Math.abs(f.vy) > 95) {
          f.vy = -f.vy * 0.25;
          f.vx *= 0.55;
          f.vAngle *= 0.4;
        } else {
          f.vy = 0;
          f.vx = 0;
          f.vAngle = 0;
          f.settled = true;
        }
      }
    }

    // Update lemon fizz bubbles
    for (let i = 0; i < MAX_FIZZ; i++) {
      const b = this.bubbles[i];
      if (!b.active) continue;
      b.age += dt;
      if (b.age >= b.life) {
        b.active = false;
        continue;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.radius += dt * 1.4;
    }

    // Update wire brush dust (normal falling OR celebratory party upward evaporation)
    for (let i = 0; i < MAX_DUST; i++) {
      const d = this.dust[i];
      if (!d.active) continue;

      if (d.evaporating) {
        d.evapAge += dt;
        if (d.evapAge < 0) continue;

        const t = d.evapAge / d.evapLife;
        if (t >= 1) {
          d.active = false;
          d.evaporating = false;
          continue;
        }

        const vis = computeWasteEvaporationVisual(t);
        d.size = d.startSize * vis.scaleFactor;
        d.alpha = d.startAlpha * vis.alphaFactor;
        d.shimmer = vis.shimmerIntensity;

        d.vy = Math.max(-360, d.vy - 170 * dt);
        d.vx *= drag040;
        const flutter =
          Math.sin(d.swirlPhase + d.evapAge * d.swirlFreq) * d.swirlAmp;
        d.x += (d.vx + flutter) * dt;
        d.y += d.vy * dt;

        if (t > 0.3 && t < 0.85 && Math.random() < 0.018) {
          this.spawnPartyVaporMote(d.x, d.y, 0.95);
        }
        continue;
      }

      if (d.settled) continue;

      d.vy += 520 * dt;
      d.vx *= drag025;
      d.x = Math.max(this.boardMinX, Math.min(this.boardMaxX, d.x + d.vx * dt));
      d.y += d.vy * dt;
      if (d.y >= d.floorY) {
        d.y = d.floorY;
        d.vx = 0;
        d.vy = 0;
        d.settled = true;
      }
    }

    // Update polish sparkles
    for (let i = 0; i < MAX_SPARKLES; i++) {
      const s = this.sparkles[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
      }
    }

    // Update laser ablation ember sparks
    for (let i = 0; i < MAX_LASER_SPARKS; i++) {
      const ls = this.laserSparks[i];
      if (!ls.active) continue;
      ls.age += dt;
      if (ls.age >= ls.life) {
        ls.active = false;
        continue;
      }
      ls.vy += 190 * dt;
      ls.vx *= drag028;
      ls.x += ls.vx * dt;
      ls.y += ls.vy * dt;
    }

    // Update festive party vapor motes drifting skyward as scraps evaporate
    for (let i = 0; i < MAX_VAPOR_MOTES; i++) {
      const vm = this.vaporMotes[i];
      if (!vm.active) continue;
      vm.age += dt;
      if (vm.age >= vm.life) {
        vm.active = false;
        continue;
      }
      vm.phase += dt * 7;
      vm.vy = Math.max(-320, vm.vy - 95 * dt);
      vm.vx *= drag045;
      vm.x += (vm.vx + Math.sin(vm.phase) * 28) * dt;
      vm.y += vm.vy * dt;
    }

    // Update lemon drips
    for (let i = 0; i < MAX_DRIPS; i++) {
      const dr = this.drips[i];
      if (!dr.active) continue;
      dr.age += dt;
      if (dr.age >= dr.life) {
        dr.active = false;
        continue;
      }
      if (!dr.splashed) {
        dr.vy += 420 * dt;
        dr.x += dr.vx * dt;
        dr.y += dr.vy * dt;
        if (dr.y >= dr.floorY) {
          dr.y = dr.floorY;
          dr.splashed = true;
          dr.vx = 0;
          dr.vy = 0;
        }
      }
    }

    // Update rust dust puff clouds
    for (let i = 0; i < MAX_DUST_PUFFS; i++) {
      const dp = this.dustPuffs[i];
      if (!dp.active) continue;
      dp.age += dt;
      if (dp.age >= dp.life) {
        dp.active = false;
        continue;
      }
      dp.x += dp.vx * dt;
      dp.y += dp.vy * dt;
      dp.vx *= drag025;
      dp.vy *= drag045;
    }

    // Update laser ablation smoke wisps
    for (let i = 0; i < MAX_SMOKE_WISPS; i++) {
      const sw = this.smokeWisps[i];
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age >= sw.life) {
        sw.active = false;
        continue;
      }
      sw.phase += dt * 6;
      sw.x += (sw.vx + Math.sin(sw.phase) * 18) * dt;
      sw.y += sw.vy * dt;
      sw.radius += dt * 11;
    }

    // Update ambient workshop dust motes
    for (let i = 0; i < this.ambient.length; i++) {
      const m = this.ambient[i];
      m.phase += dt * 1.2;
      m.x += (m.vx + Math.sin(m.phase) * 6) * dt;
      m.y += m.vy * dt;
      if (m.y < -10) {
        m.y = worldH + 10;
        m.x = Math.random() * worldW;
      }
      if (m.x < -10) m.x = worldW + 10;
      if (m.x > worldW + 10) m.x = -10;
    }
  }

  private renderFlakeEntity(
    ctx: CanvasRenderingContext2D,
    f: FlakeParticle,
    drawShadow: boolean,
  ): void {
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.angle);
    ctx.scale(f.scale, f.scale);
    ctx.globalAlpha = f.alpha;

    // Warm festive party halo around evaporating rising curls/chips
    if (f.shimmer > 0.05) {
      const glowR = f.isCurlStrip ? f.curlRadius * 2.2 : 8.5;
      const haloSprite = getPartyHaloSprite();
      if (haloSprite) {
        ctx.save();
        ctx.globalAlpha = f.alpha * f.shimmer;
        ctx.drawImage(haloSprite, -glowR, -glowR, glowR * 2, glowR * 2);
        ctx.restore();
      }
    }

    if (f.isCurlStrip) {
      if (drawShadow) {
        ctx.beginPath();
        ctx.arc(1.7, 2.5, f.curlRadius, 0, f.curlArc);
        ctx.lineWidth = 3.3;
        ctx.strokeStyle = 'rgba(28, 15, 7, 0.20)';
        ctx.stroke();
      }

      // Crisp curling strip body
      ctx.beginPath();
      ctx.arc(0, 0, f.curlRadius, 0, f.curlArc);
      ctx.lineWidth = 3.6;
      ctx.lineCap = 'round';
      ctx.strokeStyle = f.color;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, -0.6, Math.max(1, f.curlRadius - 1.0), 0.15, f.curlArc - 0.15);
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = f.shimmer > 0.3 ? '#FFE4A8' : f.edgeColor;
      ctx.stroke();
    } else {
      const p = f.pts;
      if (drawShadow) {
        ctx.fillStyle = 'rgba(28, 15, 7, 0.22)';
        ctx.beginPath();
        ctx.moveTo(p[0] + 1.2, p[1] + 1.5);
        for (let k = 2; k < p.length; k += 2) {
          ctx.lineTo(p[k] + 1.2, p[k + 1] + 1.5);
        }
        ctx.closePath();
        ctx.fill();
      }

      // Flake chip
      ctx.fillStyle = f.color;
      ctx.strokeStyle = f.shimmer > 0.3 ? '#FFE099' : f.edgeColor;
      ctx.lineWidth = f.shimmer > 0.3 ? 1.0 : 0.7;
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      for (let k = 2; k < p.length; k += 2) {
        ctx.lineTo(p[k], p[k + 1]);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  public renderSettledAndFalling(ctx: CanvasRenderingContext2D): void {
    // 1. Settled & airborne dust motes resting on board (not yet launched into party evaporation)
    for (let i = 0; i < MAX_DUST; i++) {
      const d = this.dust[i];
      if (!d.active || (d.evaporating && d.evapAge >= 0)) continue;
      ctx.globalAlpha = d.settled ? d.alpha * 0.72 : d.alpha;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 2. Settled & falling rust flakes and curling peel strips on board
    for (let i = 0; i < MAX_FLAKES; i++) {
      const f = this.flakes[i];
      if (!f.active || (f.evaporating && f.evapAge >= 0)) continue;
      this.renderFlakeEntity(ctx, f, true);
    }
  }

  public renderActiveEffects(ctx: CanvasRenderingContext2D): void {
    // Active curling ribbon attached right at the blade edge during drag!
    if (this.activePeel.active && this.activePeel.length > 2) {
      const p = this.activePeel;
      const arcSpan = Math.min(3.4, 0.4 + p.length * 0.085);
      const r = 5.0 + Math.min(5.5, p.length * 0.15);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle - Math.PI * 0.45);

      ctx.beginPath();
      ctx.arc(0, -r, r, Math.PI * 0.5, Math.PI * 0.5 + arcSpan);
      ctx.lineWidth = 3.8;
      ctx.lineCap = 'round';
      ctx.strokeStyle = p.color;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, -r, Math.max(1, r - 1.1), Math.PI * 0.55, Math.PI * 0.5 + arcSpan - 0.1);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = p.edgeColor;
      ctx.stroke();
      ctx.restore();
    }

    // Rising, swirling, evaporating party wastages lifted off the board
    for (let i = 0; i < MAX_DUST; i++) {
      const d = this.dust[i];
      if (!d.active || !d.evaporating || d.evapAge < 0) continue;
      ctx.save();
      ctx.globalAlpha = d.alpha;
      if (d.shimmer > 0.15) {
        ctx.fillStyle = `rgba(255, 224, 150, ${d.shimmer * 0.38})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size * 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (let i = 0; i < MAX_FLAKES; i++) {
      const f = this.flakes[i];
      if (!f.active || !f.evaporating || f.evapAge < 0) continue;
      this.renderFlakeEntity(ctx, f, false);
    }

    // Festive rising party vapor sparkles drifting up from dissolved wastages
    for (let i = 0; i < MAX_VAPOR_MOTES; i++) {
      const vm = this.vaporMotes[i];
      if (!vm.active) continue;
      const t = vm.age / vm.life;
      const pulse = Math.sin(t * Math.PI);
      const twinkle = 0.65 + 0.35 * Math.sin(vm.phase * 2.2);
      ctx.save();
      ctx.globalAlpha = Math.max(0, pulse * twinkle * 0.92);
      ctx.fillStyle = vm.color;
      ctx.beginPath();
      ctx.arc(vm.x, vm.y, vm.size * (0.6 + 0.5 * pulse), 0, Math.PI * 2);
      ctx.fill();

      // Tiny crisp 4-point gleam core
      if (vm.size > 2.2) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(vm.x - 0.7, vm.y - vm.size * 1.1, 1.4, vm.size * 2.2);
        ctx.fillRect(vm.x - vm.size * 1.1, vm.y - 0.7, vm.size * 2.2, 1.4);
      }
      ctx.restore();
    }

    // Lemon fizzing bubbles
    for (let i = 0; i < MAX_FIZZ; i++) {
      const b = this.bubbles[i];
      if (!b.active) continue;
      const t = b.age / b.life;
      const alpha = t < 0.2 ? t * 5 : (1 - t) * 1.25;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(0.85, alpha));
      ctx.fillStyle = 'rgba(255, 240, 165, 0.45)';
      ctx.strokeStyle = 'rgba(255, 250, 210, 0.9)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Lemon falling juice drips
    for (let i = 0; i < MAX_DRIPS; i++) {
      const dr = this.drips[i];
      if (!dr.active) continue;
      const t = dr.age / dr.life;
      const alpha = (1 - Math.pow(t, 1.5)) * 0.85;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = 'rgba(248, 206, 62, 0.78)';
      ctx.strokeStyle = 'rgba(255, 248, 198, 0.85)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      if (dr.splashed) {
        ctx.ellipse(dr.x, dr.y, dr.radius * 1.9, dr.radius * 0.55, 0, 0, Math.PI * 2);
      } else {
        ctx.ellipse(dr.x, dr.y, dr.radius * 0.85, dr.radius * 1.35, 0, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Wire brush rust dust puff clouds
    for (let i = 0; i < MAX_DUST_PUFFS; i++) {
      const dp = this.dustPuffs[i];
      if (!dp.active) continue;
      const t = dp.age / dp.life;
      const rad = dp.radius + (dp.maxRadius - dp.radius) * Math.sin(t * Math.PI * 0.5);
      const alpha = (1 - t) * 0.42;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      const g = ctx.createRadialGradient(dp.x, dp.y, 1, dp.x, dp.y, rad);
      g.addColorStop(0, dp.color);
      g.addColorStop(0.55, dp.midColor);
      g.addColorStop(1, dp.outerColor);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(dp.x, dp.y, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Polish sparkles + multi-ray specular glints
    const sparkleSprite = getSparkleGlowSprite();
    for (let i = 0; i < MAX_SPARKLES; i++) {
      const s = this.sparkles[i];
      if (!s.active) continue;
      const t = s.age / s.life;
      const scale = Math.sin(t * Math.PI);
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rotation + t * 0.65);
      ctx.scale(scale, scale);
      ctx.globalAlpha = scale * 0.94;

      const glowR = s.size * 1.15;
      if (sparkleSprite) {
        ctx.drawImage(sparkleSprite, -glowR, -glowR, glowR * 2, glowR * 2);
      }

      ctx.fillStyle = '#FFFDF6';
      ctx.beginPath();
      const rOuter = s.size * 1.15;
      const rInner = s.size * 0.2;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const rad = k % 2 === 0 ? rOuter : rInner;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Laser smoke wisps rising from vaporized oxide spots
    const smokeSprite = getSmokeWispSprite();
    for (let i = 0; i < MAX_SMOKE_WISPS; i++) {
      const sw = this.smokeWisps[i];
      if (!sw.active) continue;
      const t = sw.age / sw.life;
      const alpha = Math.sin(t * Math.PI) * 0.36;
      if (alpha <= 0) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (smokeSprite) {
        ctx.drawImage(
          smokeSprite,
          sw.x - sw.radius,
          sw.y - sw.radius,
          sw.radius * 2,
          sw.radius * 2,
        );
      }
      ctx.restore();
    }

    // Laser ablation ember sparks
    for (let i = 0; i < MAX_LASER_SPARKS; i++) {
      const ls = this.laserSparks[i];
      if (!ls.active) continue;
      const t = ls.age / ls.life;
      const alpha = (1 - t) * 0.95;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ls.hot ? '#FFF1B8' : '#FF6B35';
      ctx.beginPath();
      ctx.arc(ls.x, ls.y, ls.size * (1 - t * 0.45), 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 110, 50, 0.55)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(ls.x, ls.y);
      ctx.lineTo(ls.x - ls.vx * 0.025, ls.y - ls.vy * 0.025);
      ctx.stroke();
      ctx.restore();
    }
  }

  public renderAmbientDust(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.fillStyle = '#FFF2D6';
    for (let i = 0; i < this.ambient.length; i++) {
      const m = this.ambient[i];
      ctx.globalAlpha = m.alpha * (0.7 + 0.3 * Math.sin(m.phase));
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

let _sparkleGlowSprite: HTMLCanvasElement | null = null;
let _smokeWispSprite: HTMLCanvasElement | null = null;
let _partyHaloSprite: HTMLCanvasElement | null = null;

function createRadialSprite(
  size: number,
  stops: [number, string][],
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gCtx = c.getContext('2d');
  if (!gCtx) return null;
  const r = size * 0.5;
  const grad = gCtx.createRadialGradient(r, r, 0, r, r, r);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  gCtx.fillStyle = grad;
  gCtx.fillRect(0, 0, size, size);
  return c;
}

function getSparkleGlowSprite(): HTMLCanvasElement | null {
  if (!_sparkleGlowSprite) {
    _sparkleGlowSprite = createRadialSprite(96, [
      [0, 'rgba(255, 252, 232, 0.72)'],
      [1, 'rgba(255, 240, 190, 0)'],
    ]);
  }
  return _sparkleGlowSprite;
}

function getSmokeWispSprite(): HTMLCanvasElement | null {
  if (!_smokeWispSprite) {
    _smokeWispSprite = createRadialSprite(96, [
      [0, 'rgba(235, 224, 212, 0.68)'],
      [0.55, 'rgba(180, 174, 168, 0.35)'],
      [1, 'rgba(160, 156, 152, 0)'],
    ]);
  }
  return _smokeWispSprite;
}

function getPartyHaloSprite(): HTMLCanvasElement | null {
  if (!_partyHaloSprite) {
    _partyHaloSprite = createRadialSprite(64, [
      [0, 'rgba(255, 224, 148, 0.45)'],
      [1, 'rgba(255, 210, 120, 0)'],
    ]);
  }
  return _partyHaloSprite;
}
