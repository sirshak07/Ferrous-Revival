export type ToolId = 'lemon' | 'razor' | 'brush' | 'cloth' | 'laser';

export type GamePhase = 'title' | 'playing' | 'paused' | 'victory';

export type ObjectId =
  | 'wrench'
  | 'handpump'
  | 'bolt'
  | 'bell'
  | 'bicycle'
  | 'padlock'
  | 'saw'
  | 'gearbox'
  | 'lantern'
  | 'vise';

export type RelicDifficulty = 'Standard' | 'Hard' | 'Very Hard' | 'Master';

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
    roleClue: 'Softens hard rust',
    radiusPx: 74,
    accentHex: '#D9A726',
  },
  {
    id: 'razor',
    name: 'Razor Scraper',
    shortLabel: 'Scraper',
    shortcut: '2',
    roleClue: 'Scrapes off thick rust',
    radiusPx: 54,
    accentHex: '#8E9AA4',
  },
  {
    id: 'brush',
    name: 'Wire Brush',
    shortLabel: 'Brush',
    shortcut: '3',
    roleClue: 'Brushes off orange rust',
    radiusPx: 68,
    accentHex: '#B86634',
  },
  {
    id: 'laser',
    name: 'Rust Laser',
    shortLabel: 'Laser',
    shortcut: '4',
    roleClue: 'Removes tiny black spots',
    radiusPx: 56,
    accentHex: '#E04D2D',
  },
  {
    id: 'cloth',
    name: 'Polishing Cloth',
    shortLabel: 'Polish',
    shortcut: '5',
    roleClue: 'Wipes tint and shines',
    radiusPx: 78,
    accentHex: '#C8A986',
  },
] as const;

export interface RelicDefinition {
  id: ObjectId;
  level: number;
  name: string;
  subtitle: string;
  material: string;
  difficulty: RelicDifficulty;
}

export const RELICS: readonly RelicDefinition[] = [
  {
    id: 'wrench',
    level: 1,
    name: 'Level 1 : Wrench',
    subtitle: 'Drop-forged vanadium steel',
    material: 'Brushed Steel',
    difficulty: 'Standard',
  },
  {
    id: 'handpump',
    level: 2,
    name: 'Level 2 : Handpump',
    subtitle: 'Vintage brass & steel pump',
    material: 'Brass & Steel',
    difficulty: 'Standard',
  },
  {
    id: 'bolt',
    level: 3,
    name: 'Level 3 : Bolt',
    subtitle: 'Heavy hex flange & threads',
    material: 'Machined Steel',
    difficulty: 'Standard',
  },
  {
    id: 'bell',
    level: 4,
    name: 'Level 4 : Bell',
    subtitle: 'Cast iron & bronze yoke',
    material: 'Burnished Iron',
    difficulty: 'Standard',
  },
  {
    id: 'bicycle',
    level: 5,
    name: 'Level 5 : Bicycle',
    subtitle: 'Classic steel-frame roadster',
    material: 'Chrome & Steel',
    difficulty: 'Standard',
  },
  {
    id: 'padlock',
    level: 6,
    name: 'Level 6 : Padlock',
    subtitle: 'Heavy warded iron & brass shackle',
    material: 'Iron & Brass',
    difficulty: 'Hard',
  },
  {
    id: 'saw',
    level: 7,
    name: 'Level 7 : Handsaw',
    subtitle: 'Tempered crosscut blade & brass nuts',
    material: 'Tempered Steel',
    difficulty: 'Hard',
  },
  {
    id: 'gearbox',
    level: 8,
    name: 'Level 8 : Gearset',
    subtitle: 'Meshed cast spur gears & crank yoke',
    material: 'Steel & Bronze',
    difficulty: 'Very Hard',
  },
  {
    id: 'lantern',
    level: 9,
    name: 'Level 9 : Lantern',
    subtitle: 'Storm-vented copper & wire guard',
    material: 'Copper & Chrome',
    difficulty: 'Very Hard',
  },
  {
    id: 'vise',
    level: 10,
    name: 'Level 10 : Bench Vise',
    subtitle: 'Heavy cast-iron jaws & Acme screw',
    material: 'Cast Iron & Steel',
    difficulty: 'Master',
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
