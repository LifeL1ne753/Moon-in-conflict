import {
  BUILDING_DISPLAY_NAMES,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  UNIT_DISPLAY_NAMES,
  type BuildingTypeId,
  type TechUpgradeId,
  type UnitTypeId
} from '../config';
import {
  DEFAULT_EARTH_CONTINENT,
  getContinentInfo,
  type EarthContinentId
} from '../config/themes';
import type {
  BuildingEntity,
  BuildingExtensionId,
  CombatAlarmEvent,
  MatchMode,
  MatchResult,
  MatchSlotSetup,
  MatchStats,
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
import {
  describeBaseArtillery,
  resetArtilleryStrikeIdCounter
} from './baseArtillery';
import { SkirmishBotAI } from './botAi';
import { placeBuilding, resetBuildingIdCounters } from './buildings';
import { findResponsibleZoneBuilding, isBuildZoneProvider } from './buildingUpgrades';
import { createPlayerEconomy, recalculateEconomyStats } from './economy';
import { syncFogOfWarIfDirty } from './fogOfWar';
import {
  createInitialMatchStats,
  createPlanetWorld,
  getRevealedEnemyMoonOwners,
  type PlanetWorldState
} from './matchState';
import { PlacementPlanner } from './placementPlanner';
import {
  cmdActivateReactorOverclock,
  cmdAttackEnemyBuilding,
  cmdAttackEnemyUnit,
  cmdBoardTransport,
  cmdBuyBuildingExtension,
  cmdBuyTechUpgrade,
  cmdCancelQueue,
  cmdDeployMoonHq,
  cmdEnqueueUnit,
  cmdFireBaseArtillery,
  cmdIssueMove,
  cmdLaunchOrbital,
  cmdLoadHe3Orbital,
  cmdLoadMetalOrbital,
  cmdLoadMoonHqKit,
  cmdLoadNearby,
  cmdSetRallyPoint,
  cmdSwitchBuildingWeaponMode,
  cmdSwitchSelectedUnitsWeaponMode,
  cmdSwitchTurretMode,
  cmdToggleAutoHe3Orbital,
  cmdToggleHarvesterRespawn,
  cmdToggleRepairBuilding,
  cmdToggleSelectedUnitsStealth,
  cmdToggleSellBuilding,
  cmdUnloadMetalOrbital,
  cmdUnloadTransport,
  cmdUpgradeBuilding
} from './sessionCommands';
import { runSessionStep } from './sessionStep';
import type { ISimulationSession } from './sessionInterface';
import {
  createOwnerRecord,
  deriveMatchModeFromSlots,
  getTeamOfOwner
} from './teams';
import { dispatchTeamSupply } from './teamSupply';
import { rerouteUnitsForRevealedObstacles, resetUnitIdCounter } from './units';
import { placeWallChain } from './wallChainPlacement';

export type ToastNotifier = (message: string, variant?: 'info' | 'danger') => void;

const FOG_UPDATE_INTERVAL_SEC = 0.18;

const DEFAULT_LOCAL_SLOTS: MatchSlotSetup[] = [
  { slot: 'player', kind: 'human', name: 'Du', color: 'cyan' },
  { slot: 'opponent', kind: 'bot', name: 'Bot (Mittel)', color: 'crimson', botDifficulty: 'medium' }
];

/**
 * Zentrale Simulations-Session für lokale Gefechte (1vBot, 1v2-Bots, 2v1, 2v2 mit bis zu 3 Bots):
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
  readonly matchMode: MatchMode;
  readonly activeSlots: OwnerId[];
  readonly defeatedOwners = new Set<OwnerId>();

  private readonly bots: SkirmishBotAI[];
  private readonly planner = new PlacementPlanner();

  activePlanet: PlanetId = 'earth';
  selectedBuildingId: number | null = null;
  placementSourceBuildingId: number | null = null;
  unloadModeTransportId: number | null = null;
  artilleryTargetBuildingId: number | null = null;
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

  constructor(
    notify: ToastNotifier,
    slotSetups: MatchSlotSetup[] = DEFAULT_LOCAL_SLOTS,
    continent: EarthContinentId = DEFAULT_EARTH_CONTINENT
  ) {
    this.notify = notify;
    resetBuildingIdCounters();
    resetUnitIdCounter();
    resetArtilleryStrikeIdCounter();

    const contInfo = getContinentInfo(continent);
    const effectiveSetups = slotSetups.length >= 2 ? slotSetups : DEFAULT_LOCAL_SLOTS;
    this.activeSlots = effectiveSetups.map((s) => s.slot);
    this.matchMode = deriveMatchModeFromSlots(this.activeSlots);
    this.bots = effectiveSetups
      .filter((s) => s.kind === 'bot')
      .map((s) => new SkirmishBotAI(s.slot, s.botDifficulty ?? 'medium', contInfo.cols, contInfo.rows));

    this.planets = {
      earth: createPlanetWorld('earth', continent, this.activeSlots),
      moon: createPlanetWorld('moon', continent, this.activeSlots)
    };
    this.economies = createOwnerRecord((o) => createPlayerEconomy(o));
    this.stats = createInitialMatchStats();
    for (const owner of this.activeSlots) {
      this.syncEconomy(owner);
    }
    this.refreshAllFog();
  }

  getActiveWorld(): PlanetWorldState {
    return this.planets[this.activePlanet];
  }

  switchPlanet(planet: PlanetId): void {
    if (this.activePlanet === planet) return;
    this.placementSourceBuildingId = null;
    this.planner.cancel();
    this.unloadModeTransportId = null;
    this.artilleryTargetBuildingId = null;
    this.selectedBuildingId = null;
    this.clearUnitSelection(this.planets[this.activePlanet].units);
    this.activePlanet = planet;
    this.planetAlerts[planet] = null;
  }

  getSelectedUnits(): UnitEntity[] {
    return this.getActiveWorld().units.filter((u) => u.selected && u.hp > 0);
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
    const restoreId = this.placementSourceBuildingId;
    this.planner.cancel();
    this.placementSourceBuildingId = null;
    if (restoreId !== null && this.selectedBuildingId === null) {
      const world = this.getActiveWorld();
      const b = world.buildings.find((item) => item.id === restoreId && item.owner === 'player' && item.hp > 0);
      if (b) this.selectedBuildingId = b.id;
    }
  }

  deselectAll(): void {
    if (this.artilleryTargetBuildingId !== null) {
      this.artilleryTargetBuildingId = null;
      return;
    }
    if (this.placementType !== null) {
      this.cancelPlacement();
      return;
    }
    this.placementSourceBuildingId = null;
    this.unloadModeTransportId = null;
    this.clearUnitSelection();
    this.selectedBuildingId = null;
  }

  selectSingleUnit(target: UnitEntity): void {
    this.placementSourceBuildingId = null;
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
    this.artilleryTargetBuildingId = null;
    for (const u of this.getActiveWorld().units) u.selected = u.id === target.id;
  }

  selectUnits(targets: UnitEntity[]): void {
    this.placementSourceBuildingId = null;
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
    this.artilleryTargetBuildingId = null;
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
    this.placementSourceBuildingId = null;
    this.clearUnitSelection();
    this.unloadModeTransportId = null;
    this.artilleryTargetBuildingId = null;
    this.selectedBuildingId = building.id;
  }

  selectAllVisibleOfType(type: UnitTypeId, isVisible: (wx: number, wy: number) => boolean): void {
    this.placementSourceBuildingId = null;
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
    this.artilleryTargetBuildingId = null;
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
    const world = this.getActiveWorld();
    const currentSelected = this.getSelectedBuilding();
    const sourceId =
      currentSelected && isBuildZoneProvider(currentSelected, world.map)
        ? currentSelected.id
        : this.placementSourceBuildingId;

    if (this.planner.start(type, cameraWorldCenter, world)) {
      this.placementSourceBuildingId = sourceId;
      this.clearUnitSelection();
      this.selectedBuildingId = null;
      this.unloadModeTransportId = null;
    } else if (sourceId !== null) {
      this.placementSourceBuildingId = null;
      const b = world.buildings.find((item) => item.id === sourceId && item.owner === 'player' && item.hp > 0);
      if (b) this.selectedBuildingId = b.id;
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
    const sourceId = this.placementSourceBuildingId;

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
      const zoneBuilding = findResponsibleZoneBuilding(
        res.placed[0].footprint,
        world.planet,
        world.map,
        world.buildings,
        'player',
        sourceId
      );
      this.planner.cancel();
      this.placementSourceBuildingId = null;
      if (zoneBuilding) this.selectBuilding(zoneBuilding);
      else this.selectBuilding(res.placed[res.placed.length - 1]);
      return;
    }

    const type = this.planner.placementType;
    const otherWorld = world.planet === 'earth' ? this.planets.moon : this.planets.earth;
    const result = placeBuilding(
      'player',
      type,
      this.planner.placementTile,
      world.map,
      world.buildings,
      world.units,
      this.economies.player,
      otherWorld.buildings
    );
    if (!result.building) {
      this.notify(result.reason, 'danger');
      return;
    }
    this.notify(`Bau gestartet: ${BUILDING_DISPLAY_NAMES[type]}`, 'info');
    if (type === 'base_artillery') this.refreshAllFog();
    const zoneBuilding = findResponsibleZoneBuilding(
      result.building.footprint,
      world.planet,
      world.map,
      world.buildings,
      'player',
      sourceId
    );
    this.planner.cancel();
    this.placementSourceBuildingId = null;
    if (zoneBuilding) this.selectBuilding(zoneBuilding);
    else this.selectBuilding(result.building);
  }

  getPlacementPreview(): PlacementPreviewState | null {
    const allBuildings = [...this.planets.earth.buildings, ...this.planets.moon.buildings];
    return this.planner.getPreview(this.getActiveWorld(), this.economies.player, allBuildings);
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
  unloadMetalFromOrbital(id: number): void { cmdUnloadMetalOrbital(this, id); }
  loadHe3IntoOrbital(id: number): void { cmdLoadHe3Orbital(this, id); }
  launchOrbital(id: number): void { cmdLaunchOrbital(this, id); }
  toggleAutoHe3Transport(id: number): void { cmdToggleAutoHe3Orbital(this, id); }
  deployMoonHq(id: number): void { cmdDeployMoonHq(this, id); }
  enqueueUnit(buildingId: number, unitType: UnitTypeId): void { cmdEnqueueUnit(this, buildingId, unitType); }
  cancelQueue(buildingId: number, queueIndex: number): void { cmdCancelQueue(this, buildingId, queueIndex); }
  toggleHarvesterRespawn(buildingId: number): void { cmdToggleHarvesterRespawn(this, buildingId); }
  toggleSellBuilding(buildingId: number): void { cmdToggleSellBuilding(this, buildingId); }
  toggleRepairBuilding(buildingId: number, nowMs: number): void { cmdToggleRepairBuilding(this, buildingId, nowMs); }
  upgradeBuilding(buildingId: number): void { cmdUpgradeBuilding(this, buildingId); }
  buyBuildingExtension(buildingId: number, extensionId: BuildingExtensionId): void {
    cmdBuyBuildingExtension(this, buildingId, extensionId);
  }
  activateReactorOverclock(buildingId: number): void { cmdActivateReactorOverclock(this, buildingId); }
  switchTurretMode(buildingId: number): void { cmdSwitchTurretMode(this, buildingId); }
  switchBuildingWeaponMode(buildingId: number): void { cmdSwitchBuildingWeaponMode(this, buildingId); }
  switchSelectedUnitsWeaponMode(targetMode?: WeaponDamageMode): void {
    cmdSwitchSelectedUnitsWeaponMode(this, targetMode);
  }
  toggleSelectedUnitsStealth(enabled?: boolean): void {
    cmdToggleSelectedUnitsStealth(this, enabled);
  }
  buyTechUpgrade(upgradeId: TechUpgradeId, buildingId?: number): void {
    cmdBuyTechUpgrade(this, upgradeId, buildingId);
  }
  sendTeamSupply(targetPlayerId: OwnerId, cargoKind: SupplyCargoKind, amount: number): void {
    const res = dispatchTeamSupply(
      'player',
      targetPlayerId,
      this.activePlanet,
      cargoKind,
      amount,
      this.matchMode,
      this.planets.earth,
      this.planets.moon,
      this.economies,
      this.activeSlots
    );
    this.notify(res.reason, res.ok ? 'info' : 'danger');
  }

  toggleArtilleryTargetMode(buildingId: number): void {
    if (this.artilleryTargetBuildingId === buildingId) {
      this.artilleryTargetBuildingId = null;
      this.notify('Zielmodus der Superwaffe abgebrochen', 'info');
      return;
    }
    const world = this.getActiveWorld();
    const b = world.buildings.find(
      (item) => item.id === buildingId && item.owner === 'player' && item.type === 'base_artillery'
    );
    if (!b) return;
    const spec = describeBaseArtillery(b);
    if (!spec?.canFire) {
      this.notify(spec?.lockedReason ?? 'Superwaffe ist noch nicht feuerbereit', 'danger');
      return;
    }
    this.planner.cancel();
    this.unloadModeTransportId = null;
    this.artilleryTargetBuildingId = b.id;
    this.notify('Zielmodus aktiv: Tippe/Klicke Zielposition auf der Karte (Ziehen verschiebt Karte)', 'info');
  }

  fireBaseArtilleryAt(worldPos: Vec2, nowMs: number): void {
    if (this.artilleryTargetBuildingId === null) return;
    const id = this.artilleryTargetBuildingId;
    this.artilleryTargetBuildingId = null;
    cmdFireBaseArtillery(this, id, worldPos, nowMs);
  }

  getPlayerScore(): number {
    return this.stats.scores.player ?? 0;
  }

  consumeCombatAlarmEvents(): CombatAlarmEvent[] {
    if (this.pendingCombatAlarms.length === 0) return [];
    const copy = this.pendingCombatAlarms;
    this.pendingCombatAlarms = [];
    return copy;
  }

  isEnemyMoonHqRevealedToPlayer(): boolean {
    return (
      getRevealedEnemyMoonOwners('teamLeft', this.matchMode, this.planets.earth.buildings, this.activeSlots)
        .size > 0
    );
  }

  isLocalPlayerDefeated(): boolean {
    return this.defeatedOwners.has('player');
  }

  step(dtSec: number, nowMs: number): void {
    if (this.matchResult) return;
    this.simTimeSec += dtSec;
    this.stats.durationSec = this.simTimeSec;

    this.matchResult = runSessionStep(
      {
        matchMode: this.matchMode,
        activeSlots: this.activeSlots,
        planets: this.planets,
        economies: this.economies,
        orbitalMissions: this.orbitalMissions,
        planetAlerts: this.planetAlerts,
        stats: this.stats,
        bots: this.bots,
        activePlanet: this.activePlanet,
        selectedBuildingId: this.selectedBuildingId,
        unloadModeTransportId: this.unloadModeTransportId,
        artilleryTargetBuildingId: this.artilleryTargetBuildingId,
        defeatedOwners: this.defeatedOwners,
        clearSelectedBuilding: () => {
          this.selectedBuildingId = null;
        },
        clearUnloadMode: () => {
          this.unloadModeTransportId = null;
        },
        clearArtilleryTargetMode: () => {
          this.artilleryTargetBuildingId = null;
        },
        syncEconomy: (owner) => this.syncEconomy(owner),
        notify: this.notify,
        onOwnerDefeated: (owner) => {
          if (owner === 'player') {
            this.planner.cancel();
            this.placementSourceBuildingId = null;
            this.selectedBuildingId = null;
            this.unloadModeTransportId = null;
            this.artilleryTargetBuildingId = null;
            this.clearUnitSelection(this.planets.earth.units);
            this.clearUnitSelection(this.planets.moon.units);
          }
          this.refreshAllFog();
        },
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

  syncEconomy(owner: OwnerId): void {
    recalculateEconomyStats(
      this.economies[owner],
      this.planets.earth.buildings,
      this.planets.moon.buildings
    );
  }

  private refreshAllFog(): void {
    const revealToLeft = getRevealedEnemyMoonOwners(
      'teamLeft',
      this.matchMode,
      this.planets.earth.buildings,
      this.activeSlots
    );
    const revealToRight = getRevealedEnemyMoonOwners(
      'teamRight',
      this.matchMode,
      this.planets.earth.buildings,
      this.activeSlots
    );

    for (const world of [this.planets.earth, this.planets.moon]) {
      const lowPowerMap = createOwnerRecord(
        (o) => this.economies[o].planets[world.planet].isLowPower
      );
      syncFogOfWarIfDirty(
        world.fog.player,
        'player',
        world.map,
        world.buildings,
        world.units,
        lowPowerMap,
        revealToLeft,
        () => {
          for (const member of this.activeSlots.filter((o) => getTeamOfOwner(o) === 'teamLeft')) {
            rerouteUnitsForRevealedObstacles(world.units, member, world.map, world.pathfinder);
          }
        }
      );
      syncFogOfWarIfDirty(
        world.fog.opponent,
        'opponent',
        world.map,
        world.buildings,
        world.units,
        lowPowerMap,
        revealToRight,
        () => {
          for (const member of this.activeSlots.filter((o) => getTeamOfOwner(o) === 'teamRight')) {
            rerouteUnitsForRevealedObstacles(world.units, member, world.map, world.pathfinder);
          }
        }
      );
    }
  }
}
