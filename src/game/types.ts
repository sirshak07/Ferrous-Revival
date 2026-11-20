export type ToolId = 'lemon' | 'razor' | 'brush' | 'cloth' | 'laser';

export type GamePhase = 'title' | 'playing' | 'paused' | 'victory';

export type ObjectId = 'wrench' | 'bell';

export interface ToolDefinition {
  id: ToolId;
  name: string;
  shortLabel: string;
  shortcut: string;
  roleClue: string;
  radiusPx: number;
  accentHex: string;
}

export type DominantCorrosionLayer =
  | 'crust'
  | 'soften'
  | 'rust'
  | 'tarnish'
  | 'dots'
  | 'polish';

export const TOOLS: readonly ToolDefinition[] = [
  {
    id: 'lemon',
    name: 'Lemon Soak',
    shortLabel: 'Lemon',
    shortcut: '1',
    roleClue: 'Softens dark crust',
    radiusPx: 74,
    accentHex: '#D9A726',
  },
  {
    id: 'razor',
    name: 'Razor Scraper',
    shortLabel: 'Scraper',
    shortcut: '2',
    roleClue: 'Peels flaky layers',
    radiusPx: 54,
    accentHex: '#8E9AA4',
  },
  {
    id: 'brush',
    name: 'Wire Brush',
    shortLabel: 'Brush',
    shortcut: '3',
    roleClue: 'Scrubs medium rust',
    radiusPx: 68,
    accentHex: '#B86634',
  },
  {
    id: 'cloth',
    name: 'Polishing Cloth',
    shortLabel: 'Polish',
    shortcut: '4',
    roleClue: 'Buffs mirror sheen',
    radiusPx: 78,
    accentHex: '#C8A986',
  },
  {
    id: 'laser',
    name: 'Rust Laser',
    shortLabel: 'Laser',
    shortcut: '5',
    roleClue: 'Zaps black pit dots',
    radiusPx: 56,
    accentHex: '#E04D2D',
  },
] as const;

export interface RelicDefinition {
  id: ObjectId;
  name: string;
  subtitle: string;
  material: string;
}

export const RELICS: readonly RelicDefinition[] = [
  {
    id: 'wrench',
    name: '1938 Forged Wrench',
    subtitle: 'Drop-forged vanadium steel',
    material: 'Brushed Steel',
  },
  {
    id: 'bell',
    name: 'Foundry Shop Bell',
    subtitle: 'Cast iron & bronze yoke',
    material: 'Burnished Iron',
  },
] as const;

export interface RestorationProgress {
  percent: number;
  rawPercent: number;
  side1Percent: number;
  side2Percent: number;
  dominantLayer: DominantCorrosionLayer;
  crustClearedPercent: number;
  rustBrushedPercent: number;
  tarnishWipedPercent: number;
  blackDotsClearedPercent: number;
  polishPercent: number;
  soakedPercent: number;
  isComplete: boolean;
}

export interface RunSummary {
  objectId: ObjectId;
  objectName: string;
  percent: number;
  elapsedSeconds: number;
  strokesCount: number;
}
