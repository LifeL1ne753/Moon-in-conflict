import type { UnitTypeId } from '../config';

export type PlanetId = 'earth' | 'moon';
export type TeamColorId = 'cyan' | 'crimson' | 'amber' | 'violet';
export type OwnerId = 'player' | 'opponent';
export type OreTier = 'tier1_start' | 'tier2_mid' | 'tier3_center';

export interface Vec2 {
  x: number;
  y: number;
}

export interface TileCoord {
  tx: number;
  ty: number;
}

export interface GridAABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export type ZoneKind = 'hq_build' | 'center_no_build';

export interface MapZone {
  id: string;
  kind: ZoneKind;
  owner?: OwnerId;
  bounds: GridAABB;
  planets: PlanetId[];
}

export interface HqPlacement {
  id: string;
  owner: OwnerId;
  centerTile: TileCoord;
  footprint: GridAABB;
  buildZone: MapZone;
}

export interface OreDeposit {
  id: string;
  tier: OreTier;
  topLeft: TileCoord;
  tiles: TileCoord[];
  payloadMetal: number;
}

export interface MoonCrater {
  x: number;
  y: number;
  radius: number;
}

export interface He3Vein {
  id: string;
  topLeft: TileCoord;
  tiles: TileCoord[];
}

export interface GameMapData {
  cols: number;
  rows: number;
  tileSize: number;
  worldWidth: number;
  worldHeight: number;
  /** 0 = passable, 1 = impassable mountain, 2 = impassable HQ structure */
  blocked: Uint8Array;
  /** Visual terrain variation per tile (0..3) */
  terrainVariant: Uint8Array;
  /** Mountain height level (0 = none, 1 = slope, 2 = ridge, 3 = peak) */
  mountainLevel: Uint8Array;
  hqs: HqPlacement[];
  zones: MapZone[];
  oreDeposits: OreDeposit[];
  he3Veins: He3Vein[];
  craters: MoonCrater[];
}

export interface UnitEntity {
  id: number;
  type: UnitTypeId;
  owner: OwnerId;
  /** World coordinates in pixels */
  x: number;
  y: number;
  /** Facing angle in radians */
  angle: number;
  /** Turret angle in radians (for vehicles/tanks) */
  turretAngle: number;
  hp: number;
  maxHp: number;
  selected: boolean;
  /** World-space waypoints in pixels */
  path: Vec2[];
  /** Visual bobbing phase for VTOL air units */
  hoverPhase: number;
}

export interface TargetFeedback {
  x: number;
  y: number;
  createdAt: number;
  durationMs: number;
  kind: 'valid' | 'blocked';
}
