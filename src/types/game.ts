import type { BuildingTypeId, UnitTypeId } from '../config';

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

export type ZoneKind = 'hq_build' | 'radar_outpost' | 'center_no_build';

export interface MapZone {
  id: string;
  kind: ZoneKind;
  owner?: OwnerId;
  sourceBuildingId?: number;
  bounds: GridAABB;
  planets: PlanetId[];
  /** True while the source radar is still constructing (blocks overlap, but does not allow refinery yet) */
  pending?: boolean;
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
  harvestTimeSec: number;
  /** ID des aktuell abbauenden Erzsammlers (max. 1 aktiver Sammler pro Quelle) */
  occupiedByHarvesterId: number | null;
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
  /** 0 = passable, 1 = impassable mountain, 2 = impassable completed building */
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

export type HarvesterState =
  | 'SEEK_ORE'
  | 'MOVE_TO_ORE'
  | 'WAIT_FOR_SLOT'
  | 'HARVEST'
  | 'RETURN_TO_REFINERY'
  | 'UNLOAD';

export interface HarvesterData {
  homeRefineryId: number;
  state: HarvesterState;
  targetDepositId: string | null;
  targetRefineryId: number | null;
  harvestTimer: number;
  unloadTimer: number;
  cargoMetal: number;
  /** 0..1 visuelle Füllung der Ladefläche */
  cargoRatio: number;
  pathPending: boolean;
  retryCooldown: number;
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
  /** Nur für autonome Erzsammler gesetzt */
  harvester?: HarvesterData;
}

export type BuildingStatus = 'constructing' | 'completed';

export interface ProductionQueueItem {
  id: number;
  unitType: UnitTypeId;
  totalTimeSec: number;
  elapsedSec: number;
  cost: number;
}

export interface BuildingEntity {
  id: number;
  type: BuildingTypeId;
  owner: OwnerId;
  topLeft: TileCoord;
  widthTiles: number;
  heightTiles: number;
  footprint: GridAABB;
  hp: number;
  maxHp: number;
  status: BuildingStatus;
  buildProgressSec: number;
  buildTimeSec: number;
  /** Zugeordnete Bauzone (HQ-Bauzone oder Radar-Außenposten-Zone) */
  zoneId?: string;
  /** Ob ein Radar außerhalb der HQ-Zone platziert wurde und eine 12×12-Zone erzeugt */
  isOutpostRadar?: boolean;
  /** Produktions-Warteschlange (Kaserne, Fabrik, Flugfeld) */
  productionQueue: ProductionQueueItem[];
  /** Sammelpunkt in Weltkoordinaten (px) */
  rallyPoint: Vec2 | null;
  /** Metall-Raffinerie: zugehöriger Erzsammler & Auto-Respawn-Steuerung */
  harvesterId: number | null;
  autoRespawnEnabled: boolean;
  harvesterRespawnTimer: number;
  harvesterRespawnActive: boolean;
  /** Gebäude-Abriss / Verkauf (3 s Countdown -> 50 % Rückerstattung) */
  sellingRemainingSec: number | null;
}

export interface PlayerEconomy {
  owner: OwnerId;
  metal: number;
  passiveMetalPerSec: number;
  energyProduced: number;
  energyConsumed: number;
  energyBalance: number;
  isLowPower: boolean;
  speedMultiplier: number;
  /** Glättungswert für geliefertes Erz (Metall/s Anzeige) */
  recentOreMetalPerSec: number;
}

export interface PlacementValidationResult {
  valid: boolean;
  reason: string;
  footprint: GridAABB;
  isInsideOwnHqZone: boolean;
  createsOutpostZone: boolean;
  outpostZoneBounds: GridAABB | null;
  nearestOreInRadius: {
    deposit: OreDeposit;
    distanceTiles: number;
    occupied: boolean;
  } | null;
}

export interface PlacementPreviewState {
  buildingType: BuildingTypeId;
  topLeft: TileCoord;
  validation: PlacementValidationResult;
}

export interface TargetFeedback {
  x: number;
  y: number;
  createdAt: number;
  durationMs: number;
  kind: 'valid' | 'blocked';
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  createdAt: number;
  durationMs: number;
}
