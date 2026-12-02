import {
  getBuildingDefinition,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  UNIT_DISPLAY_NAMES,
  type BuildingTypeId,
  type UnitTypeId
} from '../config';
import { validateBuildingPlacement } from '../simulation/buildingPlacement';
import { getBuildingCenterPx } from '../simulation/combat';
import { createPlayerEconomy } from '../simulation/economy';
import type { ToastNotifier } from '../simulation/gameSession';
import { createPlanetWorld, type PlanetWorldState } from '../simulation/matchState';
import type { ISimulationSession } from '../simulation/sessionInterface';
import { updateUnits } from '../simulation/units';
import type {
  BuildingEntity,
  MatchResult,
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
import type { FilteredMatchSnapshot } from './protocol';
import { applyPlanetSnapshotToWorld } from './snapshotApplier';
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
  readonly localSlot: OwnerId;

  activePlanet: PlanetId = 'earth';
  selectedBuildingId: number | null = null;
  placementType: BuildingTypeId | null = null;
  placementTile: TileCoord | null = null;
  unloadModeTransportId: number | null = null;
  matchResult: MatchResult | null = null;

  private readonly wsClient: GameWsClient;
  private readonly notify: ToastNotifier;
  private readonly selectedUnitIds = new Set<number>();
  private revealEnemyMoonHq = false;
  private lastKnownDamageMs: Record<PlanetId, number> = { earth: 0, moon: 0 };

  constructor(localSlot: OwnerId, wsClient: GameWsClient, notify: ToastNotifier) {
    this.localSlot = localSlot;
    this.wsClient = wsClient;
    this.notify = notify;

    this.planets = {
      earth: createPlanetWorld('earth'),
      moon: createPlanetWorld('moon')
    };
    this.planets.earth.buildings = [];
    this.planets.moon.buildings = [];

    if (localSlot === 'opponent') {
      for (const hq of this.planets.earth.map.hqs) {
        hq.owner = hq.owner === 'player' ? 'opponent' : 'player';
        hq.buildZone.owner = hq.owner;
      }
    }

    this.economies = {
      player: createPlayerEconomy('player'),
      opponent: createPlayerEconomy('opponent')
    };
  }

  getActiveWorld(): PlanetWorldState {
    return this.planets[this.activePlanet];
  }

  switchPlanet(planet: PlanetId): void {
    if (this.activePlanet === planet) return;
    this.cancelPlacement();
    this.unloadModeTransportId = null;
    this.selectedBuildingId = null;
    this.selectedUnitIds.clear();
    for (const u of this.planets[this.activePlanet].units) u.selected = false;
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

  cancelPlacement(): void {
    this.placementType = null;
    this.placementTile = null;
  }

  deselectAll(): void {
    if (this.placementType !== null) {
      this.cancelPlacement();
      return;
    }
    this.unloadModeTransportId = null;
    this.selectedUnitIds.clear();
    for (const u of this.getActiveWorld().units) u.selected = false;
    this.selectedBuildingId = null;
  }

  selectSingleUnit(target: UnitEntity): void {
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
    this.selectedUnitIds.clear();
    this.selectedUnitIds.add(target.id);
    for (const u of this.getActiveWorld().units) u.selected = u.id === target.id;
  }

  selectUnits(targets: UnitEntity[]): void {
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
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
    this.selectedUnitIds.clear();
    for (const u of this.getActiveWorld().units) u.selected = false;
    this.unloadModeTransportId = null;
    this.selectedBuildingId = building.id;
  }

  selectAllVisibleOfType(type: UnitTypeId, isVisible: (wx: number, wy: number) => boolean): void {
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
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
    if (this.placementType === type) {
      this.cancelPlacement();
      return;
    }
    this.selectedUnitIds.clear();
    for (const u of this.getActiveWorld().units) u.selected = false;
    this.selectedBuildingId = null;
    this.unloadModeTransportId = null;
    this.placementType = type;
    this.placementTile = this.snapWorldToPlacementTile(cameraWorldCenter, type);
  }

  setPlacementFromWorldTap(worldPos: Vec2): void {
    if (!this.placementType) return;
    this.placementTile = this.snapWorldToPlacementTile(worldPos, this.placementType);
  }

  confirmPlacement(): void {
    if (!this.placementType || !this.placementTile) return;
    const preview = this.getPlacementPreview();
    if (preview && !preview.validation.valid) {
      this.notify(preview.validation.reason, 'danger');
      return;
    }
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'BUILD',
      buildingType: this.placementType,
      topLeft: { ...this.placementTile }
    });
    this.cancelPlacement();
  }

  getPlacementPreview(): PlacementPreviewState | null {
    if (!this.placementType || !this.placementTile) return null;
    const world = this.getActiveWorld();
    return {
      planet: world.planet,
      buildingType: this.placementType,
      topLeft: this.placementTile,
      validation: validateBuildingPlacement(
        'player',
        this.placementType,
        this.placementTile,
        world.map,
        world.buildings,
        world.units,
        this.economies.player,
        true
      )
    };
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

  loadMoonHqKit(id: number): void {
    this.wsClient.sendIntent('earth', { type: 'LOAD_MOON_HQ_KIT', transportId: id });
  }

  loadHe3IntoOrbital(id: number): void {
    this.wsClient.sendIntent('moon', { type: 'SEND_HE3', transportId: id });
  }

  launchOrbital(id: number): void {
    this.wsClient.sendIntent(this.activePlanet, { type: 'LAUNCH_ORBITAL', transportId: id });
  }

  deployMoonHq(id: number): void {
    this.wsClient.sendIntent('moon', { type: 'DEPLOY_MOON_HQ', transportId: id });
  }

  enqueueUnit(buildingId: number, unitType: UnitTypeId): void {
    this.wsClient.sendIntent(this.activePlanet, { type: 'PRODUCE', buildingId, unitType });
  }

  cancelQueue(buildingId: number, queueIndex: number): void {
    this.wsClient.sendIntent(this.activePlanet, {
      type: 'CANCEL_PRODUCTION',
      buildingId,
      queueIndex
    });
  }

  toggleHarvesterRespawn(buildingId: number): void {
    this.wsClient.sendIntent(this.activePlanet, { type: 'TOGGLE_RESPAWN', buildingId });
  }

  toggleSellBuilding(buildingId: number): void {
    this.wsClient.sendIntent(this.activePlanet, { type: 'SELL_BUILDING', buildingId });
  }

  isEnemyMoonHqRevealedToPlayer(): boolean {
    return this.revealEnemyMoonHq;
  }

  applySnapshot(snapshot: FilteredMatchSnapshot, clientNowMs: number): void {
    const timeDeltaMs = clientNowMs - snapshot.serverNowMs;
    this.economies.player = snapshot.playerEconomy;
    this.economies.opponent.planets.earth.isLowPower = snapshot.opponentLowPower.earth;
    this.economies.opponent.planets.moon.isLowPower = snapshot.opponentLowPower.moon;
    this.revealEnemyMoonHq = snapshot.revealEnemyMoonHq;
    this.matchResult = snapshot.matchResult;

    this.orbitalMissions.length = 0;
    for (const m of snapshot.orbitalMissions) this.orbitalMissions.push(m);

    const state = {
      activePlanet: this.activePlanet,
      selectedUnitIds: this.selectedUnitIds,
      selectedBuildingId: this.selectedBuildingId,
      unloadModeTransportId: this.unloadModeTransportId,
      lastKnownDamageMs: this.lastKnownDamageMs,
      planetAlerts: this.planetAlerts
    };
    applyPlanetSnapshotToWorld(this.planets.earth, snapshot.planets.earth, timeDeltaMs, clientNowMs, state);
    applyPlanetSnapshotToWorld(this.planets.moon, snapshot.planets.moon, timeDeltaMs, clientNowMs, state);
    this.selectedBuildingId = state.selectedBuildingId;
    this.unloadModeTransportId = state.unloadModeTransportId;
  }

  step(dtSec: number, nowMs: number): void {
    if (this.matchResult) return;

    for (const world of [this.planets.earth, this.planets.moon]) {
      updateUnits(world.units, dtSec, world.map.tileSize);

      for (let i = world.projectiles.length - 1; i >= 0; i--) {
        const p = world.projectiles[i];
        p.lifeSec += dtSec;
        const ratio = Math.min(1, p.lifeSec / Math.max(0.02, p.maxLifeSec));
        p.x = p.startX + (p.targetX - p.startX) * ratio;
        p.y = p.startY + (p.targetY - p.startY) * ratio;
        if (p.lifeSec >= p.maxLifeSec) world.projectiles.splice(i, 1);
      }

      pruneByAge(world.feedbacks, nowMs);
      pruneByAge(world.explosions, nowMs);
      pruneByAge(world.floatingTexts, nowMs);
    }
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

  private snapWorldToPlacementTile(worldPos: Vec2, type: BuildingTypeId): TileCoord {
    const { map } = this.getActiveWorld();
    const [w, h] = getBuildingDefinition(type).size;
    const rawX = Math.floor(worldPos.x / map.tileSize - (w - 1) * 0.5);
    const rawY = Math.floor(worldPos.y / map.tileSize - (h - 1) * 0.5);
    return {
      tx: Math.max(0, Math.min(map.cols - w, rawX)),
      ty: Math.max(0, Math.min(map.rows - h, rawY))
    };
  }
}

function pruneByAge(list: Array<{ createdAt: number; durationMs: number }>, nowMs: number): void {
  for (let i = list.length - 1; i >= 0; i--) {
    if (nowMs - list[i].createdAt > list[i].durationMs) list.splice(i, 1);
  }
}
