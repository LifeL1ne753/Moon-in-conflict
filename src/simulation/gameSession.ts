import {
  BUILDING_DISPLAY_NAMES,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  UNIT_DISPLAY_NAMES,
  type BuildingTypeId,
  type UnitTypeId
} from '../config';
import type {
  BuildingEntity,
  CombatAlarmEvent,
  MatchResult,
  MatchStats,
  OrbitalTransitMission,
  OwnerId,
  PlacementPreviewState,
  PlanetAlert,
  PlanetId,
  PlayerEconomy,
  TileCoord,
  UnitEntity,
  Vec2
} from '../types/game';
import { SkirmishBotAI } from './botAi';
import { placeBuilding, resetBuildingIdCounters } from './buildings';
import { createPlayerEconomy, recalculateEconomyStats } from './economy';
import { syncFogOfWarIfDirty } from './fogOfWar';
import {
  createInitialMatchStats,
  createPlanetWorld,
  hasNoEarthHq,
  type PlanetWorldState
} from './matchState';
import { PlacementPlanner } from './placementPlanner';
import {
  cmdAttackEnemyBuilding,
  cmdAttackEnemyUnit,
  cmdBoardTransport,
  cmdCancelQueue,
  cmdDeployMoonHq,
  cmdEnqueueUnit,
  cmdIssueMove,
  cmdLaunchOrbital,
  cmdLoadHe3Orbital,
  cmdLoadMetalOrbital,
  cmdLoadMoonHqKit,
  cmdLoadNearby,
  cmdSetRallyPoint,
  cmdToggleAutoHe3Orbital,
  cmdToggleHarvesterRespawn,
  cmdToggleSellBuilding,
  cmdUnloadTransport
} from './sessionCommands';
import { runSessionStep } from './sessionStep';
import type { ISimulationSession } from './sessionInterface';
import { createOwnerRecord } from './teams';
import { rerouteUnitsForRevealedObstacles, resetUnitIdCounter } from './units';
import { placeWallChain } from './wallChainPlacement';

export type ToastNotifier = (message: string, variant?: 'info' | 'danger') => void;

const FOG_UPDATE_INTERVAL_SEC = 0.18;

/**
 * Zentrale Simulations-Session für lokalen 1vComputer-Modus:
 * Verwaltet beide Planeten (Erde & Mond), Auswahl, Platzierung und Fog of War.
 */
export class GameSession implements ISimulationSession {
  readonly planets: Record<PlanetId, PlanetWorldState>;
  readonly economies: Record<OwnerId, PlayerEconomy>;
  readonly orbitalMissions: OrbitalTransitMission[] = [];
  readonly planetAlerts: Record<PlanetId, PlanetAlert | null> = { earth: null, moon: null };
  readonly stats: MatchStats;
  readonly notify: ToastNotifier;
  readonly isOnline = false;
  readonly matchMode = '1v1' as const;

  private readonly botAi = new SkirmishBotAI();
  private readonly planner = new PlacementPlanner();

  activePlanet: PlanetId = 'earth';
  selectedBuildingId: number | null = null;
  unloadModeTransportId: number | null = null;
  matchResult: MatchResult | null = null;

  get placementType(): BuildingTypeId | null {
    return this.planner.placementType;
  }

  set placementType(val: BuildingTypeId | null) {
    this.planner.placementType = val;
  }

  get placementTile(): TileCoord | null {
    return this.planner.placementTile;
  }

  set placementTile(val: TileCoord | null) {
    this.planner.placementTile = val;
  }

  private simTimeSec = 0;
  private fogAccumulatorSec = FOG_UPDATE_INTERVAL_SEC;
  private pendingCombatAlarms: CombatAlarmEvent[] = [];

  constructor(notify: ToastNotifier) {
    this.notify = notify;
    resetBuildingIdCounters();
    resetUnitIdCounter();

    this.planets = {
      earth: createPlanetWorld('earth'),
      moon: createPlanetWorld('moon')
    };
    this.economies = createOwnerRecord((o) => createPlayerEconomy(o));
    this.stats = createInitialMatchStats();
    this.syncEconomy('player');
    this.syncEconomy('opponent');
    this.refreshAllFog();
  }

  getActiveWorld(): PlanetWorldState {
    return this.planets[this.activePlanet];
  }

  switchPlanet(planet: PlanetId): void {
    if (this.activePlanet === planet) return;
    this.cancelPlacement();
    this.unloadModeTransportId = null;
    this.selectedBuildingId = null;
    this.clearUnitSelection(this.planets[this.activePlanet].units);
    this.activePlanet = planet;
    this.planetAlerts[planet] = null;
  }

  getSelectedUnits(): UnitEntity[] {
    return this.getActiveWorld().units.filter((u) => u.selected);
  }

  getSelectedBuilding(): BuildingEntity | null {
    if (this.selectedBuildingId === null) return null;
    return (
      this.getActiveWorld().buildings.find(
        (b) => b.id === this.selectedBuildingId && b.owner === 'player'
      ) ?? null
    );
  }

  isProductionBuildingSelected(): boolean {
    const b = this.getSelectedBuilding();
    return b !== null && b.status === 'completed' && getProducibleUnitsForBuilding(b.type).length > 0;
  }

  clearUnitSelection(units = this.getActiveWorld().units): void {
    for (const u of units) u.selected = false;
  }

  cancelPlacement(): void {
    this.planner.cancel();
  }

  deselectAll(): void {
    if (this.placementType !== null) {
      this.cancelPlacement();
      return;
    }
    this.unloadModeTransportId = null;
    this.clearUnitSelection();
    this.selectedBuildingId = null;
  }

  selectSingleUnit(target: UnitEntity): void {
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
    for (const u of this.getActiveWorld().units) u.selected = u.id === target.id;
  }

  selectUnits(targets: UnitEntity[]): void {
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
    const idSet = new Set(targets.map((u) => u.id));
    let count = 0;
    for (const u of this.getActiveWorld().units) {
      const match = u.owner === 'player' && idSet.has(u.id);
      u.selected = match;
      if (match) count++;
    }
    if (count > 1) {
      this.notify(`${count} Einheiten ausgewählt`, 'info');
    }
  }

  selectBuilding(building: BuildingEntity): void {
    this.clearUnitSelection();
    this.unloadModeTransportId = null;
    this.selectedBuildingId = building.id;
  }

  selectAllVisibleOfType(type: UnitTypeId, isVisible: (wx: number, wy: number) => boolean): void {
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
    let count = 0;
    for (const u of this.getActiveWorld().units) {
      const def = getUnitDefinition(u.type);
      const match = u.owner === 'player' && def.controllable && u.type === type && isVisible(u.x, u.y);
      u.selected = match;
      if (match) count++;
    }
    if (count > 0) {
      this.notify(`${count}× ${UNIT_DISPLAY_NAMES[type]} im Sichtfeld ausgewählt`, 'info');
    }
  }

  startPlacement(type: BuildingTypeId, cameraWorldCenter: Vec2): void {
    if (this.planner.start(type, cameraWorldCenter, this.getActiveWorld())) {
      this.clearUnitSelection();
      this.selectedBuildingId = null;
      this.unloadModeTransportId = null;
    }
  }

  setPlacementFromWorldTap(worldPos: Vec2): void {
    this.planner.setFromWorldTap(worldPos, this.getActiveWorld());
  }

  toggleWallBendMode(): void {
    this.planner.toggleWallBendMode();
  }

  resetWallStart(): void {
    this.planner.resetWallStart();
  }

  confirmPlacement(): void {
    if (!this.planner.placementType || !this.planner.placementTile) return;
    const world = this.getActiveWorld();

    if (this.planner.placementType === 'wall') {
      const cmd = this.planner.getWallChainCommand();
      if (!cmd) return;
      const res = placeWallChain(
        'player',
        cmd.start,
        cmd.end,
        cmd.bendMode,
        world.map,
        world.buildings,
        world.units,
        this.economies.player
      );
      if (res.placed.length === 0) {
        this.notify(res.reason, 'danger');
        return;
      }
      this.notify(res.reason, 'info');
      this.cancelPlacement();
      this.selectBuilding(res.placed[res.placed.length - 1]);
      return;
    }

    const type = this.planner.placementType;
    const result = placeBuilding(
      'player',
      type,
      this.planner.placementTile,
      world.map,
      world.buildings,
      world.units,
      this.economies.player
    );
    if (!result.building) {
      this.notify(result.reason, 'danger');
      return;
    }
    this.notify(`Bau gestartet: ${BUILDING_DISPLAY_NAMES[type]}`, 'info');
    this.cancelPlacement();
    this.selectBuilding(result.building);
  }

  getPlacementPreview(): PlacementPreviewState | null {
    return this.planner.getPreview(this.getActiveWorld(), this.economies.player);
  }

  setRallyPoint(worldPos: Vec2, nowMs: number): void { cmdSetRallyPoint(this, worldPos, nowMs); }
  issueMove(worldPos: Vec2, nowMs: number): void { cmdIssueMove(this, worldPos, nowMs); }
  issueAttackEnemyUnit(enemy: UnitEntity, nowMs: number): void { cmdAttackEnemyUnit(this, enemy, nowMs); }
  issueAttackEnemyBuilding(enemy: BuildingEntity, nowMs: number): void { cmdAttackEnemyBuilding(this, enemy, nowMs); }
  issueBoardFriendlyTransport(t: UnitEntity, nowMs: number): boolean { return cmdBoardTransport(this, t, nowMs); }
  loadNearbyForTransport(id: number): void { cmdLoadNearby(this, id); }
  unloadTransport(id: number): void { cmdUnloadTransport(this, id); }
  loadMoonHqKit(id: number): void { cmdLoadMoonHqKit(this, id); }
  loadMetalIntoOrbital(id: number): void { cmdLoadMetalOrbital(this, id); }
  loadHe3IntoOrbital(id: number): void { cmdLoadHe3Orbital(this, id); }
  launchOrbital(id: number): void { cmdLaunchOrbital(this, id); }
  toggleAutoHe3Transport(id: number): void { cmdToggleAutoHe3Orbital(this, id); }
  deployMoonHq(id: number): void { cmdDeployMoonHq(this, id); }
  enqueueUnit(buildingId: number, unitType: UnitTypeId): void { cmdEnqueueUnit(this, buildingId, unitType); }
  cancelQueue(buildingId: number, queueIndex: number): void { cmdCancelQueue(this, buildingId, queueIndex); }
  toggleHarvesterRespawn(buildingId: number): void { cmdToggleHarvesterRespawn(this, buildingId); }
  toggleSellBuilding(buildingId: number): void { cmdToggleSellBuilding(this, buildingId); }

  consumeCombatAlarmEvents(): CombatAlarmEvent[] {
    if (this.pendingCombatAlarms.length === 0) return [];
    const copy = this.pendingCombatAlarms;
    this.pendingCombatAlarms = [];
    return copy;
  }

  isEnemyMoonHqRevealedToPlayer(): boolean {
    return hasNoEarthHq('opponent', this.planets.earth.buildings);
  }

  step(dtSec: number, nowMs: number): void {
    if (this.matchResult) return;
    this.simTimeSec += dtSec;
    this.stats.durationSec = this.simTimeSec;

    this.matchResult = runSessionStep(
      {
        planets: this.planets,
        economies: this.economies,
        orbitalMissions: this.orbitalMissions,
        planetAlerts: this.planetAlerts,
        stats: this.stats,
        botAi: this.botAi,
        activePlanet: this.activePlanet,
        selectedBuildingId: this.selectedBuildingId,
        unloadModeTransportId: this.unloadModeTransportId,
        clearSelectedBuilding: () => {
          this.selectedBuildingId = null;
        },
        clearUnloadMode: () => {
          this.unloadModeTransportId = null;
        },
        syncEconomy: (owner) => this.syncEconomy(owner),
        notify: this.notify,
        onCombatAlarm: (ev) => {
          if (this.pendingCombatAlarms.length < 32) this.pendingCombatAlarms.push(ev);
        }
      },
      dtSec,
      this.simTimeSec,
      nowMs
    );

    this.fogAccumulatorSec += dtSec;
    if (this.fogAccumulatorSec >= FOG_UPDATE_INTERVAL_SEC) {
      this.fogAccumulatorSec = 0;
      this.refreshAllFog();
    }
  }

  private syncEconomy(owner: OwnerId): void {
    recalculateEconomyStats(
      this.economies[owner],
      this.planets.earth.buildings,
      this.planets.moon.buildings
    );
  }

  private refreshAllFog(): void {
    const revealEnemyMoonToPlayer = hasNoEarthHq('opponent', this.planets.earth.buildings);
    const revealPlayerMoonToEnemy = hasNoEarthHq('player', this.planets.earth.buildings);

    for (const world of [this.planets.earth, this.planets.moon]) {
      syncFogOfWarIfDirty(
        world.fog.player,
        'player',
        world.map,
        world.buildings,
        world.units,
        this.economies.player.planets[world.planet].isLowPower,
        revealEnemyMoonToPlayer,
        () => rerouteUnitsForRevealedObstacles(world.units, 'player', world.map, world.pathfinder)
      );
      syncFogOfWarIfDirty(
        world.fog.opponent,
        'opponent',
        world.map,
        world.buildings,
        world.units,
        this.economies.opponent.planets[world.planet].isLowPower,
        revealPlayerMoonToEnemy,
        () => rerouteUnitsForRevealedObstacles(world.units, 'opponent', world.map, world.pathfinder)
      );
    }
  }
}
