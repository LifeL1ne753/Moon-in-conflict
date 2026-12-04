import type { BuildingTypeId, TechUpgradeId, UnitTypeId } from '../config';
import type {
  BuildingEntity,
  BuildingExtensionId,
  CombatAlarmEvent,
  MatchMode,
  MatchResult,
  OrbitalTransitMission,
  OwnerId,
  PlacementPreviewState,
  PlanetAlert,
  PlanetId,
  PlayerEconomy,
  SupplyCargoKind,
  TileCoord,
  UnitEntity,
  Vec2,
  WeaponDamageMode
} from '../types/game';
import type { PlanetWorldState } from './matchState';

/**
 * Gemeinsame Client-Schnittstelle für lokale 1vComputer-Simulation (`GameSession`)
 * und autoritativen 1v1-/2v2-Online-Multiplayer (`RemoteGameSession`).
 */
export interface ISimulationSession {
  readonly planets: Record<PlanetId, PlanetWorldState>;
  readonly economies: Record<OwnerId, PlayerEconomy>;
  readonly orbitalMissions: OrbitalTransitMission[];
  readonly planetAlerts: Record<PlanetId, PlanetAlert | null>;
  readonly isOnline: boolean;
  readonly matchMode: MatchMode;

  activePlanet: PlanetId;
  selectedBuildingId: number | null;
  placementSourceBuildingId: number | null;
  placementType: BuildingTypeId | null;
  placementTile: TileCoord | null;
  unloadModeTransportId: number | null;
  artilleryTargetBuildingId: number | null;
  matchResult: MatchResult | null;

  getActiveWorld(): PlanetWorldState;
  switchPlanet(planet: PlanetId): void;
  getSelectedUnits(): UnitEntity[];
  getSelectedBuilding(): BuildingEntity | null;
  isProductionBuildingSelected(): boolean;
  cancelPlacement(): void;
  deselectAll(): void;
  selectSingleUnit(target: UnitEntity): void;
  selectUnits(targets: UnitEntity[]): void;
  selectBuilding(building: BuildingEntity): void;
  selectAllVisibleOfType(type: UnitTypeId, isVisible: (wx: number, wy: number) => boolean): void;
  startPlacement(type: BuildingTypeId, cameraWorldCenter: Vec2): void;
  setPlacementFromWorldTap(worldPos: Vec2): void;
  toggleWallBendMode(): void;
  resetWallStart(): void;
  confirmPlacement(): void;
  getPlacementPreview(): PlacementPreviewState | null;

  setRallyPoint(worldPos: Vec2, nowMs: number): void;
  issueMove(worldPos: Vec2, nowMs: number): void;
  issueAttackEnemyUnit(enemy: UnitEntity, nowMs: number): void;
  issueAttackEnemyBuilding(enemy: BuildingEntity, nowMs: number): void;
  issueBoardFriendlyTransport(t: UnitEntity, nowMs: number): boolean;
  loadNearbyForTransport(id: number): void;
  unloadTransport(id: number): void;
  loadMoonHqKit(id: number): void;
  loadMetalIntoOrbital(id: number): void;
  unloadMetalFromOrbital(id: number): void;
  loadHe3IntoOrbital(id: number): void;
  launchOrbital(id: number): void;
  toggleAutoHe3Transport(id: number): void;
  deployMoonHq(id: number): void;
  enqueueUnit(buildingId: number, unitType: UnitTypeId): void;
  cancelQueue(buildingId: number, queueIndex: number): void;
  toggleHarvesterRespawn(buildingId: number): void;
  toggleSellBuilding(buildingId: number): void;
  toggleRepairBuilding(buildingId: number, nowMs: number): void;
  upgradeBuilding(buildingId: number): void;
  buyBuildingExtension(buildingId: number, extensionId: BuildingExtensionId): void;
  activateReactorOverclock(buildingId: number): void;
  switchTurretMode(buildingId: number): void;
  switchBuildingWeaponMode(buildingId: number): void;
  switchSelectedUnitsWeaponMode(targetMode?: WeaponDamageMode): void;
  toggleSelectedUnitsStealth(enabled?: boolean): void;
  buyTechUpgrade(upgradeId: TechUpgradeId, buildingId?: number): void;
  sendTeamSupply?(targetPlayerId: OwnerId, cargoKind: SupplyCargoKind, amount: number): void;
  toggleArtilleryTargetMode(buildingId: number): void;
  fireBaseArtilleryAt(worldPos: Vec2, nowMs: number): void;
  getPlayerScore(): number;

  consumeCombatAlarmEvents(): CombatAlarmEvent[];
  isEnemyMoonHqRevealedToPlayer(): boolean;
  isLocalPlayerDefeated(): boolean;
  step(dtSec: number, nowMs: number): void;
}
