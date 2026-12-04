import {
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  UNIT_DISPLAY_NAMES,
  type BuildingTypeId,
  type TechUpgradeId,
  type UnitTypeId
} from '../config';
import {
  DEFAULT_EARTH_CONTINENT,
  type EarthContinentId
} from '../config/themes';
import { describeBaseArtillery } from '../simulation/baseArtillery';
import { findResponsibleZoneBuilding, isBuildZoneProvider } from '../simulation/buildingUpgrades';
import { getBuildingCenterPx } from '../simulation/combat';
import { createPlayerEconomy } from '../simulation/economy';
import type { ToastNotifier } from '../simulation/gameSession';
import { createPlanetWorld, type PlanetWorldState } from '../simulation/matchState';
import { PlacementPlanner } from '../simulation/placementPlanner';
import type { ISimulationSession } from '../simulation/sessionInterface';
import {
  ALL_OWNERS,
  createOwnerRecord,
  mapOwnerToViewerPerspective,
  unmapOwnerFromViewerPerspective
} from '../simulation/teams';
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
import type { FilteredMatchSnapshot } from './protocol';
import {
  applyPlanetSnapshotToWorld,
  stepRemotePlanetVisuals
} from './snapshotApplier';
import type { GameWsClient } from './wsClient';

/**
 * Client-seitige Session für autoritativen 1v1-WebSocket-Multiplayer:
 * - Sendet ausschließlich strukturierte Intent-Kommandos an den Server.
 * - Wendet FoW-gefilterte Server-Snapshots an (lokaler Spieler ist immer `'player'`).
 * - Interpoliert Bewegungen & Projektile flüssig zwischen Server-Snapshots (60 FPS).
 */
export class RemoteGameSession implements ISimulationSession {
  readonly planets: Record<PlanetId, PlanetWorldState>;
  readonly economies: Record<OwnerId, PlayerEconomy>;
  readonly orbitalMissions: OrbitalTransitMission[] = [];
  readonly planetAlerts: Record<PlanetId, PlanetAlert | null> = { earth: null, moon: null };
  readonly isOnline = true;
  readonly matchMode: MatchMode;
  readonly localSlot: OwnerId;

  activePlanet: PlanetId = 'earth';
  selectedBuildingId: number | null = null;
  placementSourceBuildingId: number | null = null;
  unloadModeTransportId: number | null = null;
  artilleryTargetBuildingId: number | null = null;
  matchResult: MatchResult | null = null;
  delegatedTeammateActive = false;
  private playerScore = 0;

  private readonly planner = new PlacementPlanner();
  private readonly wsClient: GameWsClient;

  get placementType(): BuildingTypeId | null { return this.planner.placementType; }
  set placementType(val: BuildingTypeId | null) { this.planner.placementType = val; }
  get placementTile(): TileCoord | null { return this.planner.placementTile; }
  set placementTile(val: TileCoord | null) { this.planner.placementTile = val; }

  private readonly notify: ToastNotifier;
  private readonly selectedUnitIds = new Set<number>();
  private readonly defeatedOwners = new Set<OwnerId>();
  private revealEnemyMoonHq = false;
  private lastKnownDamageMs: Record<PlanetId, number> = { earth: 0, moon: 0 };
  private pendingCombatAlarms: CombatAlarmEvent[] = [];

  constructor(
    localSlot: OwnerId,
    matchMode: MatchMode,
    wsClient: GameWsClient,
    notify: ToastNotifier,
    activeSlots?: OwnerId[],
    continent: EarthContinentId = DEFAULT_EARTH_CONTINENT
  ) {
    this.localSlot = localSlot;
    this.matchMode = matchMode;
    this.wsClient = wsClient;
    this.notify = notify;

    this.planets = {
      earth: createPlanetWorld('earth', continent, activeSlots),
      moon: createPlanetWorld('moon', continent, activeSlots)
    };
    this.planets.earth.buildings = [];
    this.planets.moon.buildings = [];

    for (const hq of this.planets.earth.map.hqs) {
      hq.owner = mapOwnerToViewerPerspective(hq.owner, localSlot);
      hq.buildZone.owner = hq.owner;
    }

    this.economies = createOwnerRecord((o) => createPlayerEconomy(o));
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
    this.selectedUnitIds.clear();
    for (const u of this.planets[this.activePlanet].units) u.selected = false;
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
    this.selectedUnitIds.clear();
    for (const u of this.getActiveWorld().units) u.selected = false;
    this.selectedBuildingId = null;
  }

  selectSingleUnit(target: UnitEntity): void {
    this.placementSourceBuildingId = null;
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
    this.artilleryTargetBuildingId = null;
    this.selectedUnitIds.clear();
    this.selectedUnitIds.add(target.id);
    for (const u of this.getActiveWorld().units) u.selected = u.id === target.id;
  }

  selectUnits(targets: UnitEntity[]): void {
    this.placementSourceBuildingId = null;
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
    this.artilleryTargetBuildingId = null;
    this.selectedUnitIds.clear();
    const idSet = new Set(targets.map((u) => u.id));
    let count = 0;
    for (const u of this.getActiveWorld().units) {
      const match = u.owner === 'player' && idSet.has(u.id);
      u.selected = match;
      if (match) {
        this.selectedUnitIds.add(u.id);
        count++;
      }
    }
    if (count > 1) {
      this.notify(`${count} Einheiten ausgewählt`, 'info');
    }
  }

  selectBuilding(building: BuildingEntity): void {
    this.placementSourceBuildingId = null;
    this.selectedUnitIds.clear();
    for (const u of this.getActiveWorld().units) u.selected = false;
    this.unloadModeTransportId = null;
    this.artilleryTargetBuildingId = null;
    this.selectedBuildingId = building.id;
  }

  selectAllVisibleOfType(type: UnitTypeId, isVisible: (wx: number, wy: number) => boolean): void {
    this.placementSourceBuildingId = null;
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
    this.artilleryTargetBuildingId = null;
    this.selectedUnitIds.clear();
    let count = 0;
    for (const u of this.getActiveWorld().units) {
      const def = getUnitDefinition(u.type);
      const match =
        u.owner === 'player' && def.controllable && u.type === type && isVisible(u.x, u.y);
      u.selected = match;
      if (match) {
        this.selectedUnitIds.add(u.id);
        count++;
      }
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
      this.selectedUnitIds.clear();
      for (const u of world.units) u.selected = false;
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
    const preview = this.getPlacementPreview();
    if (preview && !preview.validation.valid) {
      this.notify(preview.validation.reason, 'danger');
      return;
    }

    const refFootprint =
      this.planner.placementType === 'wall'
        ? (preview?.wallChain?.segments.find((s) => s.valid)?.footprint ?? preview?.validation.footprint)
        : preview?.validation.footprint;
    const zoneBuilding = refFootprint
      ? findResponsibleZoneBuilding(
          refFootprint,
          world.planet,
          world.map,
          world.buildings,
          'player',
          sourceId
        )
      : null;

    if (this.planner.placementType === 'wall') {
      const cmd = this.planner.getWallChainCommand();
      if (!cmd) return;
      this.wsClient.sendIntent(this.activePlanet, {
        type: 'BUILD_WALL_CHAIN',
        start: cmd.start,
        end: cmd.end,
        bendMode: cmd.bendMode
      });
      this.planner.cancel();
      this.placementSourceBuildingId = null;
      if (zoneBuilding) this.selectBuilding(zoneBuilding);
      return;
    }
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'BUILD',
      buildingType: this.planner.placementType,
      topLeft: { ...this.planner.placementTile }
    });
    this.planner.cancel();
    this.placementSourceBuildingId = null;
    if (zoneBuilding) this.selectBuilding(zoneBuilding);
  }

  getPlacementPreview(): PlacementPreviewState | null {
    const allBuildings = [...this.planets.earth.buildings, ...this.planets.moon.buildings];
    return this.planner.getPreview(this.getActiveWorld(), this.economies.player, allBuildings);
  }

  setRallyPoint(worldPos: Vec2, nowMs: number): void {
    const selected = this.getSelectedBuilding();
    if (!selected) return;
    this.pushFeedback(worldPos.x, worldPos.y, nowMs, 550, 'valid');
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'SET_RALLY_POINT',
      buildingId: selected.id,
      target: { x: worldPos.x, y: worldPos.y }
    });
  }

  issueMove(worldPos: Vec2, nowMs: number): void {
    if (this.unloadModeTransportId !== null) {
      const transportId = this.unloadModeTransportId;
      this.unloadModeTransportId = null;
      this.pushFeedback(worldPos.x, worldPos.y, nowMs, 550, 'valid');
      this.wsClient.sendIntent(this.activePlanet, {
        type: 'UNLOAD_TRANSPORT',
        transportId,
        destination: { x: worldPos.x, y: worldPos.y }
      });
      return;
    }

    const selected = this.getSelectedUnits().filter((u) => getUnitDefinition(u.type).controllable);
    if (selected.length === 0) return;

    this.pushFeedback(worldPos.x, worldPos.y, nowMs, 550, 'valid');
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'MOVE',
      unitIds: selected.map((u) => u.id),
      target: { x: worldPos.x, y: worldPos.y }
    });
  }

  issueAttackEnemyUnit(enemy: UnitEntity, nowMs: number): void {
    const selected = this.getSelectedUnits().filter((u) => getUnitDefinition(u.type).controllable);
    if (selected.length === 0) return;
    this.pushFeedback(enemy.x, enemy.y, nowMs, 650, 'attack');
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'ATTACK',
      unitIds: selected.map((u) => u.id),
      targetUnitId: enemy.id
    });
  }

  issueAttackEnemyBuilding(enemy: BuildingEntity, nowMs: number): void {
    const selected = this.getSelectedUnits().filter((u) => getUnitDefinition(u.type).controllable);
    if (selected.length === 0) return;
    const c = getBuildingCenterPx(enemy, this.getActiveWorld().map.tileSize);
    this.pushFeedback(c.x, c.y, nowMs, 650, 'attack');
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'ATTACK',
      unitIds: selected.map((u) => u.id),
      targetBuildingId: enemy.id
    });
  }

  issueBoardFriendlyTransport(transport: UnitEntity, nowMs: number): boolean {
    const selected = this.getSelectedUnits().filter(
      (u) => u.id !== transport.id && getUnitDefinition(u.type).domain === 'ground'
    );
    if (selected.length === 0) return false;
    this.pushFeedback(transport.x, transport.y, nowMs, 550, 'valid');
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'BOARD_TRANSPORT',
      unitIds: selected.map((u) => u.id),
      transportId: transport.id
    });
    return true;
  }

  loadNearbyForTransport(id: number): void {
    this.wsClient.sendIntent(this.activePlanet, { type: 'LOAD_TRANSPORT', transportId: id });
  }

  unloadTransport(id: number): void {
    const world = this.getActiveWorld();
    const t = world.units.find((u) => u.id === id && u.owner === 'player');
    if (!t || t.cargo.length === 0) return;
    const tile = world.pathfinder.worldToTile(t.x, t.y);
    if (!world.pathfinder.isTilePassable(tile.tx, tile.ty)) {
      this.unloadModeTransportId = t.id;
      this.notify('Über Gebirge – Tippe ein begehbares Feld zum Ausladen', 'info');
      return;
    }
    this.wsClient.sendIntent(this.activePlanet, { type: 'UNLOAD_TRANSPORT', transportId: id });
  }

  loadMoonHqKit(id: number): void { this.wsClient.sendIntent('earth', { type: 'LOAD_MOON_HQ_KIT', transportId: id }); }
  loadMetalIntoOrbital(id: number): void { this.wsClient.sendIntent('earth', { type: 'LOAD_METAL_ORBITAL', transportId: id }); }
  unloadMetalFromOrbital(id: number): void { this.wsClient.sendIntent('earth', { type: 'UNLOAD_METAL_ORBITAL', transportId: id }); }
  loadHe3IntoOrbital(id: number): void { this.wsClient.sendIntent('moon', { type: 'SEND_HE3', transportId: id }); }
  launchOrbital(id: number): void { this.wsClient.sendIntent(this.activePlanet, { type: 'LAUNCH_ORBITAL', transportId: id }); }
  toggleAutoHe3Transport(id: number): void { this.wsClient.sendIntent(this.activePlanet, { type: 'TOGGLE_AUTO_HE3', transportId: id }); }
  deployMoonHq(id: number): void { this.wsClient.sendIntent('moon', { type: 'DEPLOY_MOON_HQ', transportId: id }); }
  enqueueUnit(buildingId: number, unitType: UnitTypeId): void { this.wsClient.sendIntent(this.activePlanet, { type: 'PRODUCE', buildingId, unitType }); }
  cancelQueue(buildingId: number, queueIndex: number): void { this.wsClient.sendIntent(this.activePlanet, { type: 'CANCEL_PRODUCTION', buildingId, queueIndex }); }
  toggleHarvesterRespawn(buildingId: number): void { this.wsClient.sendIntent(this.activePlanet, { type: 'TOGGLE_RESPAWN', buildingId }); }
  toggleSellBuilding(buildingId: number): void { this.wsClient.sendIntent(this.activePlanet, { type: 'SELL_BUILDING', buildingId }); }
  toggleRepairBuilding(buildingId: number, _nowMs: number): void { this.wsClient.sendIntent(this.activePlanet, { type: 'TOGGLE_REPAIR_BUILDING', buildingId }); }
  upgradeBuilding(buildingId: number): void { this.wsClient.sendIntent(this.activePlanet, { type: 'UPGRADE_BUILDING', buildingId }); }
  buyBuildingExtension(buildingId: number, extensionId: BuildingExtensionId): void {
    this.wsClient.sendIntent(this.activePlanet, { type: 'BUY_BUILDING_EXTENSION', buildingId, extensionId });
  }
  activateReactorOverclock(buildingId: number): void {
    this.wsClient.sendIntent(this.activePlanet, { type: 'ACTIVATE_REACTOR_OVERCLOCK', buildingId });
  }
  switchTurretMode(buildingId: number): void {
    this.wsClient.sendIntent(this.activePlanet, { type: 'SWITCH_TURRET_MODE', buildingId });
  }
  switchBuildingWeaponMode(buildingId: number): void {
    this.wsClient.sendIntent(this.activePlanet, { type: 'SWITCH_BUILDING_WEAPON_MODE', buildingId });
  }
  switchSelectedUnitsWeaponMode(targetMode?: WeaponDamageMode): void {
    const ids = this.getSelectedUnits().map((u) => u.id);
    if (ids.length === 0) return;
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'SWITCH_UNIT_WEAPON_MODE',
      unitIds: ids,
      targetMode
    });
  }
  toggleSelectedUnitsStealth(enabled?: boolean): void {
    const ids = this.getSelectedUnits().map((u) => u.id);
    if (ids.length === 0) return;
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'TOGGLE_STEALTH',
      unitIds: ids,
      enabled
    });
  }
  buyTechUpgrade(upgradeId: TechUpgradeId, buildingId?: number): void {
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'BUY_TECH_UPGRADE',
      upgradeId,
      buildingId
    });
  }
  sendTeamSupply(targetPlayerId: OwnerId, cargoKind: SupplyCargoKind, amount: number): void {
    const canonicalTarget = unmapOwnerFromViewerPerspective(targetPlayerId, this.localSlot);
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'SEND_TEAM_SUPPLY',
      targetPlayerId: canonicalTarget,
      cargoKind,
      amount
    });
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
    const buildingId = this.artilleryTargetBuildingId;
    this.artilleryTargetBuildingId = null;
    this.pushFeedback(worldPos.x, worldPos.y, nowMs, 750, 'attack');
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'FIRE_BASE_ARTILLERY',
      buildingId,
      target: { x: worldPos.x, y: worldPos.y }
    });
  }

  getPlayerScore(): number {
    return this.playerScore;
  }

  consumeCombatAlarmEvents(): CombatAlarmEvent[] {
    if (this.pendingCombatAlarms.length === 0) return [];
    const out = this.pendingCombatAlarms;
    this.pendingCombatAlarms = [];
    return out;
  }
  isEnemyMoonHqRevealedToPlayer(): boolean { return this.revealEnemyMoonHq; }
  isLocalPlayerDefeated(): boolean { return this.defeatedOwners.has('player'); }

  applySnapshot(snapshot: FilteredMatchSnapshot, clientNowMs: number): void {
    const timeDeltaMs = clientNowMs - snapshot.serverNowMs;
    this.economies.player = snapshot.playerEconomy;
    this.playerScore = Math.floor(snapshot.playerScore ?? 0);
    if (snapshot.ownerLowPower) {
      for (const p of ['earth', 'moon'] as const) {
        for (const o of ALL_OWNERS) {
          if (o === 'player') continue;
          this.economies[o].planets[p].isLowPower = Boolean(snapshot.ownerLowPower[p][o]);
        }
      }
    } else {
      this.economies.opponent.planets.earth.isLowPower = snapshot.opponentLowPower.earth;
      this.economies.opponent.planets.moon.isLowPower = snapshot.opponentLowPower.moon;
    }
    this.revealEnemyMoonHq = snapshot.revealEnemyMoonHq;
    this.delegatedTeammateActive = Boolean(snapshot.delegatedTeammateActive);
    this.defeatedOwners.clear();
    if (snapshot.defeatedOwners) {
      for (const owner of snapshot.defeatedOwners) this.defeatedOwners.add(owner);
    }
    if (this.defeatedOwners.has('player')) {
      this.planner.cancel();
      this.placementSourceBuildingId = null;
      this.artilleryTargetBuildingId = null;
    }
    this.matchResult = snapshot.matchResult;

    this.orbitalMissions.length = 0;
    for (const m of snapshot.orbitalMissions) this.orbitalMissions.push(m);

    const state = {
      activePlanet: this.activePlanet,
      selectedUnitIds: this.selectedUnitIds,
      selectedBuildingId: this.selectedBuildingId,
      unloadModeTransportId: this.unloadModeTransportId,
      lastKnownDamageMs: this.lastKnownDamageMs,
      planetAlerts: this.planetAlerts,
      combatAlarms: this.pendingCombatAlarms
    };
    applyPlanetSnapshotToWorld(this.planets.earth, snapshot.planets.earth, timeDeltaMs, clientNowMs, state);
    applyPlanetSnapshotToWorld(this.planets.moon, snapshot.planets.moon, timeDeltaMs, clientNowMs, state);
    this.selectedBuildingId = state.selectedBuildingId;
    this.unloadModeTransportId = state.unloadModeTransportId;
    if (
      this.artilleryTargetBuildingId !== null &&
      !this.getActiveWorld().buildings.some(
        (b) =>
          b.id === this.artilleryTargetBuildingId &&
          b.owner === 'player' &&
          b.type === 'base_artillery' &&
          b.hp > 0 &&
          b.artilleryPhase === 'ready'
      )
    ) {
      this.artilleryTargetBuildingId = null;
    }
  }

  step(dtSec: number, nowMs: number): void {
    if (this.matchResult) return;
    stepRemotePlanetVisuals([this.planets.earth, this.planets.moon], dtSec, nowMs);
  }

  private pushFeedback(
    x: number,
    y: number,
    createdAt: number,
    durationMs: number,
    kind: 'valid' | 'blocked' | 'attack'
  ): void {
    this.getActiveWorld().feedbacks.push({ x, y, createdAt, durationMs, kind });
  }
}
