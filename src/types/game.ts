import type { BuildingTypeId, TechUpgradeId, UnitTypeId } from '../config';

export type PlanetId = 'earth' | 'moon';
export type MapSizePresetId = 'small' | 'medium' | 'large';
export type TeamColorId = 'cyan' | 'crimson' | 'amber' | 'violet' | 'green' | 'white';
export type MatchMode = '1v1' | '2v2' | '3v3';
export type TeamId = 'teamLeft' | 'teamRight';
export type OwnerId = 'player' | 'ally' | 'ally2' | 'opponent' | 'opponent2' | 'opponent3';
export type BotDifficulty = 'easy' | 'medium' | 'hard';
export type SlotKind = 'human' | 'bot' | 'empty';
export type SupplyCargoKind = 'metal' | 'he3' | 'energy_capacitor';
export type WeaponDamageMode = 'kinetic' | 'energy';

export interface MatchSlotSetup {
  slot: OwnerId;
  kind: 'human' | 'bot';
  name: string;
  color: TeamColorId;
  botDifficulty?: BotDifficulty;
}
export type OreTier = 'tier1_start' | 'tier2_mid' | 'tier3_center';
export type WeaponTypeId = 'rifle_mg' | 'rocket' | 'cannon' | 'flak' | 'air_ground' | 'air_air';
export type ArmorClass = 'light' | 'light_armor' | 'heavy_armor' | 'air' | 'structure';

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
  /** Gesetzt, falls die Zone nach Disconnect temporär an den Teamkollegen delegiert wurde */
  originalOwner?: OwnerId;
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
  /** Geordnete FIFO-Warteschlange wartender Erzsammler (max. 2 wartend, gesamt max. 3) */
  queuedHarvesterIds: number[];
  /** Gesamtanzahl der aktuell dieser Quelle zugewiesenen Sammler (0..3) */
  assignedHarvesterCount: number;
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
  planet: PlanetId;
  cols: number;
  rows: number;
  tileSize: number;
  worldWidth: number;
  worldHeight: number;
  /** 0 = passable, 1 = impassable mountain, 2 = impassable completed building */
  blocked: Uint8Array;
  /** 0 = none, 1 = player building, 2 = opponent building (für FoW-A*-Pathfinding) */
  buildingOwner: Uint8Array;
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
  /** True, wenn alle erreichbaren Erzquellen voll (3/3) sind und der Sammler an der Raffinerie wartet */
  waitingAtRefinery?: boolean;
}

export interface OrbitalUnitData {
  hasMoonHqKit: boolean;
  he3Cargo: number;
  metalCargo: number;
  deployingHqSec: number | null;
  deployTargetTopLeft: TileCoord | null;
  autoHe3Transport?: boolean;
  autoHe3WaitSec?: number;
}

export interface OrbitalTransitMission {
  id: number;
  unit: UnitEntity;
  fromPlanet: PlanetId;
  toPlanet: PlanetId;
  remainingSec: number;
  totalSec: number;
}

export interface TeamSupplyData {
  senderOwner: OwnerId;
  recipientOwner: OwnerId;
  targetBuildingId: number;
  cargoKind: SupplyCargoKind;
  amount: number;
  /** Dauer des temporären Energie-Kondensator-Schubs in Sekunden (falls cargoKind === 'energy_capacitor') */
  energyBoostDurationSec?: number;
}

export interface UnitEntity {
  id: number;
  type: UnitTypeId;
  owner: OwnerId;
  /** Gesetzt, falls die Einheit nach Disconnect temporär an den Teamkollegen delegiert wurde */
  originalOwner?: OwnerId;
  planet: PlanetId;
  /** World coordinates in pixels */
  x: number;
  y: number;
  /** Facing angle in radians */
  angle: number;
  /** Turret angle in radians (for vehicles/tanks) */
  turretAngle: number;
  hp: number;
  maxHp: number;
  shield?: number;
  maxShield?: number;
  /** Kinetische / Energetische Waffe (5s Umrüstzeit + Cooldown) */
  weaponMode?: WeaponDamageMode;
  weaponTargetMode?: WeaponDamageMode | null;
  weaponSwitchRemainingSec?: number;
  weaponSwitchCooldownSec?: number;
  /** Tarnmodus für Aufklärer & Buggy (serverseitig berechnet) */
  stealthed?: boolean;
  stealthRevealedSec?: number;
  detectedByEnemy?: boolean;
  detectedByProximity?: boolean;
  detectedByScout?: boolean;
  selected: boolean;
  /** World-space waypoints in pixels */
  path: Vec2[];
  /** Verbands-Bewegungs-ID & einheitliches Gruppen-Tempo (Felder/s) bei gemeinsamen MOVE-Befehlen */
  moveGroupId?: number | null;
  groupMoveSpeed?: number | null;
  /** Visual bobbing phase for VTOL air units */
  hoverPhase: number;
  /** Kampf-Status */
  attackCooldownSec: number;
  manualTargetUnitId: number | null;
  manualTargetBuildingId: number | null;
  chaseRepathCooldown: number;
  lastDamagedAtMs: number;
  lastAttackerUnitId: number | null;
  lastAttackerOwner?: OwnerId;
  /** Aktive Truppen-Verteidigung (Ankerpunkt & 10-Felder-Freiraum) */
  anchorPos: Vec2;
  aggroTargetUnitId: number | null;
  returningToAnchor: boolean;
  /** Truppentransport (Dropship, Buggy, Orbital-Transporter) */
  boardingTargetId: number | null;
  unloadDestination: Vec2 | null;
  cargo: UnitEntity[];
  /** Nur für autonome Erzsammler gesetzt */
  harvester?: HarvesterData;
  /** Nur für Orbital-Transporter gesetzt */
  orbital?: OrbitalUnitData;
  /** Nur für unsteuerbare 2v2 Team-Versorgungstransporter gesetzt */
  supply?: TeamSupplyData;
}

export type BuildingStatus = 'constructing' | 'completed';
export type BuildingLevel = 1 | 2 | 3;
export type BuildingExtensionId =
  | 'wall_self_repair'
  | 'reactor_efficiency'
  | 'reactor_ex_protection'
  | 'turret_ground_weapon_type'
  | 'turret_aa_weapon_type'
  | 'regen_radius_barracks'
  | 'regen_radius_factory'
  | 'regen_radius_airfield'
  | 'regen_radius_spaceport';
export type TurretCombatMode = 'ground' | 'air';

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
  /** Gesetzt, falls das Gebäude nach Disconnect temporär an den Teamkollegen delegiert wurde */
  originalOwner?: OwnerId;
  planet: PlanetId;
  topLeft: TileCoord;
  widthTiles: number;
  heightTiles: number;
  footprint: GridAABB;
  hp: number;
  maxHp: number;
  shield?: number;
  maxShield?: number;
  status: BuildingStatus;
  level: BuildingLevel;
  upgradingToLevel: BuildingLevel | null;
  upgradeProgressSec: number;
  upgradeTimeSec: number;
  extensions: BuildingExtensionId[];
  buildProgressSec: number;
  buildTimeSec: number;
  zoneId?: string;
  isOutpostRadar?: boolean;
  productionQueue: ProductionQueueItem[];
  rallyPoint: Vec2 | null;
  harvesterId: number | null;
  autoRespawnEnabled: boolean;
  harvesterRespawnTimer: number;
  harvesterRespawnActive: boolean;
  sellingRemainingSec: number | null;
  /** Kampf & Verteidigungstürme */
  attackCooldownSec: number;
  turretAngle: number;
  isFiring: boolean;
  turretMode?: TurretCombatMode;
  turretTargetMode?: TurretCombatMode | null;
  turretSwitchRemainingSec?: number;
  turretSwitchCooldownSec?: number;
  /** Stationäre Kinetik-/Energiewaffen-Umschaltung (+dauerhafter MW-Bedarf) */
  weaponMode?: WeaponDamageMode;
  weaponTargetMode?: WeaponDamageMode | null;
  weaponSwitchRemainingSec?: number;
  weaponSwitchCooldownSec?: number;
  /** Reaktor-Overclocking (ab Stufe 3) */
  overclockRemainingSec?: number;
  overclockCooldownSec?: number;
  /** Manuelle Gebäudereparatur (pausierbar; stoppt bei Beschuss oder Fe-Mangel) */
  repairActive?: boolean;
  lastDamagedAtMs: number;
  lastAttackerUnitId: number | null;
  lastAttackerOwner?: OwnerId;
  /** Mond ³He-Extraktor & Katapult (oder geliefertes ³He im Mond-Außenposten) */
  catapultTimerSec: number;
  storedHe3: number;
  /** Superwaffe: Basis-Artillerie Lade-/Cooldown-Zustand */
  artilleryPhase?: 'charging' | 'cooldown' | 'ready';
  artilleryTimerSec?: number;
  artilleryTotalSec?: number;
}

export interface PlanetEnergyState {
  energyProduced: number;
  energyConsumed: number;
  energyBalance: number;
  turretSpikeEnergy: number;
  /** Temporärer Energie-Kondensator-Schub durch Team-Lieferung (2v2) */
  capacitorBoostEnergy?: number;
  capacitorBoostRemainingSec?: number;
  isLowPower: boolean;
  speedMultiplier: number;
  harvestMultiplier?: number;
  productionMultiplier?: number;
  buildSpeedMultiplier?: number;
  turretFireRateMultiplier: number;
}

export interface PlayerEconomy {
  owner: OwnerId;
  /** Getrennte Metall-Konten für Erde und Mond */
  metalEarth: number;
  metalMoon: number;
  /** Getrennte Helium-3-Bestände (Erde: nutzbarer Fusionsvorrat · Mond: in Extraktoren gelagert) */
  he3Earth: number;
  he3Moon: number;
  he3TotalHarvested: number;
  he3BoostActive: boolean;
  passiveMetalEarthPerSec: number;
  passiveMetalMoonPerSec: number;
  recentOreMetalPerSec: number;
  /** Höchste erreichte HQ-/Außenposten-Tech-Stufe (1..3) */
  hqTechLevel: BuildingLevel;
  /** Globales Ex-Schutz-Upgrade: deaktiviert Reaktor-Explosion dauerhaft für alle Reaktoren des Spielers */
  reactorExplosionProtected?: boolean;
  /** Globales Mauer-Selbstreparatur-Upgrade: gilt für alle eigenen Mauern */
  wallSelfRepairUnlocked?: boolean;
  /** Dauerhaft global freigeschaltete Gebäudeerweiterungen (Ex-Schutz, Mauern, Waffentyp, Regen-Radius) */
  globalExtensions?: BuildingExtensionId[];
  /** Dauerhaft freigeschaltete Labor- & Einheiten-Upgrades */
  techUpgrades?: TechUpgradeId[];
  planets: Record<PlanetId, PlanetEnergyState>;
}

export interface FogOfWarState {
  cols: number;
  rows: number;
  /** 0 = unerkundet, 1 = erkundet (abgedunkelt), 2 = aktiv sichtbar */
  tiles: Uint8Array;
  version: number;
  dirty: boolean;
}

export interface CombatProjectile {
  id: number;
  owner: OwnerId;
  weapon: WeaponTypeId;
  weaponMode?: WeaponDamageMode;
  startX: number;
  startY: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  speedPx: number;
  createdAtMs: number;
  lifeSec: number;
  maxLifeSec: number;
}

export interface ArtilleryStrike {
  id: number;
  owner: OwnerId;
  planet: PlanetId;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  elapsedSec: number;
  flightTimeSec: number;
  splashRadiusTiles: number;
  baseDamage: number;
  hqMaxHpDamageRatio: number;
}

export interface ExplosionEffect {
  x: number;
  y: number;
  radius: number;
  color: string;
  createdAt: number;
  durationMs: number;
  kind: 'hit' | 'shield_hit' | 'unit' | 'building' | 'flak' | 'reactor_blast' | 'artillery_blast';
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
    assignedCount: number;
    maxAssigned: number;
    redirectedFromFull: boolean;
  } | null;
}

export type WallBendMode = 'hv' | 'vh';

export interface WallSegmentPreview {
  tile: TileCoord;
  footprint: GridAABB;
  valid: boolean;
  reason: string;
}

export interface WallChainPreview {
  start: TileCoord;
  end: TileCoord;
  bendMode: WallBendMode;
  hasExplicitStart: boolean;
  segments: WallSegmentPreview[];
  validCount: number;
  totalCost: number;
  passageBlocked: boolean;
  truncated: boolean;
}

export interface PlacementPreviewState {
  planet: PlanetId;
  buildingType: BuildingTypeId;
  topLeft: TileCoord;
  validation: PlacementValidationResult;
  wallChain?: WallChainPreview;
}

export interface TargetFeedback {
  x: number;
  y: number;
  createdAt: number;
  durationMs: number;
  kind: 'valid' | 'blocked' | 'attack';
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  createdAt: number;
  durationMs: number;
  owner?: OwnerId;
}

export interface PlanetAlert {
  planet: PlanetId;
  x: number;
  y: number;
  kind: 'attack' | 'orbital';
  createdAtMs: number;
}

export interface CombatAlarmEvent {
  planet: PlanetId;
  x: number;
  y: number;
  atMs: number;
}

export interface MatchStats {
  durationSec: number;
  unitsBuilt: Record<OwnerId, number>;
  unitsLost: Record<OwnerId, number>;
  buildingsDestroyed: Record<OwnerId, number>;
  feHarvested?: Record<OwnerId, number>;
  /** Ganzzahlige 2×-Punktewertung pro Spieler (Mauer +1, Einheit +2, Gebäude +4) */
  scores: Record<OwnerId, number>;
}

export interface MatchResult {
  winner: OwnerId;
  winnerTeam?: TeamId;
  endCause?: 'hq_destroyed' | 'forfeit' | 'disconnect';
  reason: string;
  stats: MatchStats;
}
