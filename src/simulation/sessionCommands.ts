import { BUILDING_DISPLAY_NAMES, type TechUpgradeId, type UnitTypeId } from '../config';
import type {
  BuildingEntity,
  BuildingExtensionId,
  OrbitalTransitMission,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  UnitEntity,
  Vec2,
  WeaponDamageMode
} from '../types/game';
import { fireBaseArtillery } from './baseArtillery';
import { cancelQueuedUnit, enqueueUnitProduction, startOrCancelSellBuilding } from './buildings';
import { purchaseBuildingExtension, startBuildingUpgrade } from './buildingUpgrades';
import {
  purchaseTechUpgrade,
  startBuildingWeaponModeSwitch,
  startUnitsWeaponModeSwitch
} from './combatSystems';
import { syncMoonHe3Stock } from './economy';
import { getBuildingCenterPx, issueManualAttackOrder } from './combat';
import { refreshMoveGroupsForUnits, removeUnitsFromMoveGroups } from './groupMovement';
import type { PlanetWorldState } from './matchState';
import { activateReactorOverclock, startTurretModeSwitch } from './reactorAndTurretMechanics';
import { toggleManualBuildingRepair } from './repairAndHealing';
import { toggleUnitsStealth } from './stealth';
import {
  launchOrbitalMission,
  loadHe3FromMoonExtractors,
  loadMetalOntoOrbitalTransporter,
  loadMoonHqKitOntoTransporter,
  startMoonHqDeployment,
  toggleAutoHe3Transport,
  unloadMetalFromOrbitalTransporter
} from './orbital';
import {
  issueBoardOrder,
  issueUnloadAtOrder,
  loadNearbyUnitsIntoTransport,
  unloadTransportNow
} from './transport';
import { issueMoveOrder } from './units';

export interface CommandHost {
  planets: Record<PlanetId, PlanetWorldState>;
  economies: Record<OwnerId, PlayerEconomy>;
  orbitalMissions: OrbitalTransitMission[];
  unloadModeTransportId: number | null;
  getActiveWorld: () => PlanetWorldState;
  getSelectedUnits: () => UnitEntity[];
  getSelectedBuilding: () => BuildingEntity | null;
  syncEconomy: (owner: OwnerId) => void;
  notify: (message: string, variant?: 'info' | 'danger') => void;
}

export function cmdSetRallyPoint(host: CommandHost, worldPos: Vec2, nowMs: number): void {
  const selected = host.getSelectedBuilding();
  const world = host.getActiveWorld();
  if (!selected || selected.status !== 'completed') return;
  const tile = world.pathfinder.worldToTile(worldPos.x, worldPos.y);

  if (
    selected.type !== 'airfield' &&
    selected.type !== 'spaceport' &&
    !world.pathfinder.isTilePassable(tile.tx, tile.ty, selected.owner)
  ) {
    world.feedbacks.push({ x: worldPos.x, y: worldPos.y, createdAt: nowMs, durationMs: 650, kind: 'blocked' });
    host.notify('Sammelpunkt blockiert (Berg / Gebäude)', 'danger');
    return;
  }

  selected.rallyPoint = { x: worldPos.x, y: worldPos.y };
  world.feedbacks.push({ x: worldPos.x, y: worldPos.y, createdAt: nowMs, durationMs: 550, kind: 'valid' });
  host.notify(`Sammelpunkt für ${BUILDING_DISPLAY_NAMES[selected.type]} gesetzt`, 'info');
}

export function cmdIssueMove(host: CommandHost, worldPos: Vec2, nowMs: number): void {
  const world = host.getActiveWorld();
  if (host.unloadModeTransportId !== null) {
    const transport = world.units.find((u) => u.id === host.unloadModeTransportId);
    if (transport && issueUnloadAtOrder(transport, worldPos, world.map, world.pathfinder)) {
      world.feedbacks.push({ x: worldPos.x, y: worldPos.y, createdAt: nowMs, durationMs: 600, kind: 'valid' });
      host.notify('Transporter fliegt zum Landefeld und lädt aus', 'info');
      host.unloadModeTransportId = null;
      return;
    }
    world.feedbacks.push({ x: worldPos.x, y: worldPos.y, createdAt: nowMs, durationMs: 650, kind: 'blocked' });
    host.notify('Landefeld blockiert – wähle begehbares Gelände zum Ausladen', 'danger');
    return;
  }

  const selected = host.getSelectedUnits();
  if (selected.length === 0) return;
  const result = issueMoveOrder(selected, worldPos, world.map, world.pathfinder, false, world.units);

  if (result.blockedGroundCount > 0 && result.movedCount === 0) {
    world.feedbacks.push({ x: worldPos.x, y: worldPos.y, createdAt: nowMs, durationMs: 650, kind: 'blocked' });
    host.notify('Blockiertes Feld (Berg / Gebäude) – Bodentruppen bleiben stehen', 'danger');
    return;
  }
  if (result.movedCount > 0) {
    world.feedbacks.push({ x: worldPos.x, y: worldPos.y, createdAt: nowMs, durationMs: 550, kind: 'valid' });
  }
  if (result.blockedGroundCount > 0) {
    host.notify('Lufteinheiten fliegen zum Ziel – Bodentruppen können Feld nicht betreten', 'danger');
  }
}

export function cmdAttackEnemyUnit(host: CommandHost, enemy: UnitEntity, nowMs: number): void {
  const selected = host.getSelectedUnits();
  if (selected.length === 0) return;
  const world = host.getActiveWorld();
  const res = issueManualAttackOrder(selected, { kind: 'unit', unit: enemy }, world.units);
  if (res.acceptedCount > 0) {
    world.feedbacks.push({ x: enemy.x, y: enemy.y, createdAt: nowMs, durationMs: 650, kind: 'attack' });
  } else {
    host.notify('Ausgewählte Einheiten können dieses Ziel nicht bekämpfen', 'danger');
  }
}

export function cmdAttackEnemyBuilding(host: CommandHost, enemy: BuildingEntity, nowMs: number): void {
  const selected = host.getSelectedUnits();
  if (selected.length === 0) return;
  const world = host.getActiveWorld();
  const res = issueManualAttackOrder(selected, { kind: 'building', building: enemy }, world.units);
  const c = getBuildingCenterPx(enemy, world.map.tileSize);
  if (res.acceptedCount > 0) {
    world.feedbacks.push({ x: c.x, y: c.y, createdAt: nowMs, durationMs: 650, kind: 'attack' });
  } else {
    host.notify('Ausgewählte Einheiten können keine Gebäude angreifen', 'danger');
  }
}

export function cmdBoardTransport(host: CommandHost, transport: UnitEntity, nowMs: number): boolean {
  const world = host.getActiveWorld();
  const selected = host.getSelectedUnits().filter((u) => u.id !== transport.id);
  if (selected.length === 0) return false;
  const res = issueBoardOrder(selected, transport, world.map, world.pathfinder, host.economies.player);
  if (res.boardingCount > 0) {
    removeUnitsFromMoveGroups(selected, world.units);
    world.feedbacks.push({ x: transport.x, y: transport.y, createdAt: nowMs, durationMs: 550, kind: 'valid' });
    host.notify(`${res.boardingCount} Einheit(en) steigen ein`, 'info');
    if (res.rejectedCount > 0 && res.rejectionReason) {
      host.notify(res.rejectionReason, 'danger');
    }
    return true;
  }
  if (res.rejectionReason) {
    host.notify(res.rejectionReason, 'danger');
    return true;
  }
  return false;
}

export function cmdLoadNearby(host: CommandHost, transportId: number): void {
  const world = host.getActiveWorld();
  const t = world.units.find((u) => u.id === transportId && u.owner === 'player');
  if (!t) return;
  const res = loadNearbyUnitsIntoTransport(
    t,
    world.units,
    world.map,
    world.pathfinder,
    host.economies.player
  );
  host.notify(
    res.boardingCount > 0
      ? `${res.boardingCount} nahe Einheit(en) steigen ein`
      : (res.blockedReason ?? 'Keine passenden Bodentruppen in Nähe (≤ 7 F)'),
    res.boardingCount > 0 ? 'info' : 'danger'
  );
}

export function cmdUnloadTransport(host: CommandHost, transportId: number): void {
  const world = host.getActiveWorld();
  const t = world.units.find((u) => u.id === transportId && u.owner === 'player');
  if (!t || t.cargo.length === 0) return;
  const res = unloadTransportNow(t, world.units, world.map, world.pathfinder);
  if (res.unloadedCount > 0) {
    host.unloadModeTransportId = null;
    host.notify(`${res.unloadedCount} Einheit(en) ausgeladen`, 'info');
  } else if (res.blockedTerrain) {
    host.unloadModeTransportId = t.id;
    host.notify('Über Gebirge – Tippe ein begehbares Feld zum Ausladen', 'info');
  }
}

export function cmdLoadMoonHqKit(host: CommandHost, transportId: number): void {
  const t = host.planets.earth.units.find((u) => u.id === transportId && u.owner === 'player');
  if (!t) return;
  const res = loadMoonHqKitOntoTransporter(
    t,
    host.economies.player,
    host.planets.earth.buildings,
    host.planets.moon.buildings,
    host.planets.moon.units
  );
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdLoadMetalOrbital(host: CommandHost, transportId: number): void {
  const t = host.planets.earth.units.find((u) => u.id === transportId && u.owner === 'player');
  if (!t) return;
  const res = loadMetalOntoOrbitalTransporter(t, host.economies.player);
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdUnloadMetalOrbital(host: CommandHost, transportId: number): void {
  const t = host.planets.earth.units.find((u) => u.id === transportId && u.owner === 'player');
  if (!t) return;
  const res = unloadMetalFromOrbitalTransporter(t, host.economies.player);
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdLoadHe3Orbital(host: CommandHost, transportId: number): void {
  const t = host.planets.moon.units.find((u) => u.id === transportId && u.owner === 'player');
  if (!t) return;
  const res = loadHe3FromMoonExtractors(t, host.planets.moon.buildings);
  if (res.ok) syncMoonHe3Stock(host.economies.player, host.planets.moon.buildings);
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdLaunchOrbital(host: CommandHost, transportId: number): void {
  const world = host.getActiveWorld();
  const t = world.units.find((u) => u.id === transportId && u.owner === 'player');
  if (!t) return;
  const res = launchOrbitalMission(t, world.units, host.orbitalMissions);
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdToggleAutoHe3Orbital(host: CommandHost, transportId: number): void {
  const world = host.getActiveWorld();
  const t = world.units.find((u) => u.id === transportId && u.owner === 'player');
  if (!t) return;
  const res = toggleAutoHe3Transport(t);
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdDeployMoonHq(host: CommandHost, transportId: number): void {
  const t = host.planets.moon.units.find((u) => u.id === transportId && u.owner === 'player');
  if (!t) return;
  const res = startMoonHqDeployment(
    t,
    host.planets.moon.map,
    host.planets.moon.buildings,
    host.planets.moon.units
  );
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdEnqueueUnit(host: CommandHost, buildingId: number, unitType: UnitTypeId): void {
  const b = host.getActiveWorld().buildings.find((item) => item.id === buildingId && item.owner === 'player');
  if (!b) return;
  const res = enqueueUnitProduction(b, unitType, host.economies.player);
  if (!res.ok) host.notify(res.reason, 'danger');
}

export function cmdCancelQueue(host: CommandHost, buildingId: number, queueIndex: number): void {
  const b = host.getActiveWorld().buildings.find((item) => item.id === buildingId && item.owner === 'player');
  if (b && cancelQueuedUnit(b, queueIndex, host.economies.player)) {
    host.notify('Produktion abgebrochen (100 % Fe erstattet)', 'info');
  }
}

export function cmdToggleHarvesterRespawn(host: CommandHost, buildingId: number): void {
  const b = host.getActiveWorld().buildings.find((item) => item.id === buildingId && item.owner === 'player');
  if (!b || b.type !== 'metal_refinery') return;
  b.autoRespawnEnabled = !b.autoRespawnEnabled;
  host.notify(
    b.autoRespawnEnabled ? 'Sammler Auto-Respawn aktiviert (100 Fe)' : 'Sammler Auto-Respawn pausiert',
    'info'
  );
}

export function cmdToggleSellBuilding(host: CommandHost, buildingId: number): void {
  const b = host.getActiveWorld().buildings.find((item) => item.id === buildingId && item.owner === 'player');
  if (!b) return;
  const state = startOrCancelSellBuilding(b);
  if (state === 'started') host.notify('Abriss gestartet (3 s zum Abbrechen · +50 % Fe)', 'info');
  else if (state === 'cancelled') host.notify('Gebäude-Abriss abgebrochen', 'info');
}

export function cmdToggleRepairBuilding(
  host: CommandHost,
  buildingId: number,
  nowMs: number
): void {
  const b = host.getActiveWorld().buildings.find((item) => item.id === buildingId && item.owner === 'player');
  if (!b) return;
  const res = toggleManualBuildingRepair(b, host.economies.player, nowMs);
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdUpgradeBuilding(host: CommandHost, buildingId: number): void {
  const b = host.getActiveWorld().buildings.find((item) => item.id === buildingId && item.owner === 'player');
  if (!b) return;
  const res = startBuildingUpgrade(
    b,
    host.economies.player,
    host.planets.earth.buildings,
    host.planets.moon.buildings
  );
  if (res.ok) host.syncEconomy('player');
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdBuyBuildingExtension(
  host: CommandHost,
  buildingId: number,
  extensionId: BuildingExtensionId
): void {
  const b = host.getActiveWorld().buildings.find((item) => item.id === buildingId && item.owner === 'player');
  if (!b) return;
  const res = purchaseBuildingExtension(
    b,
    extensionId,
    host.economies.player,
    host.planets.moon.buildings
  );
  if (res.ok) {
    host.syncEconomy('player');
  }
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdActivateReactorOverclock(host: CommandHost, buildingId: number): void {
  const b = host.getActiveWorld().buildings.find((item) => item.id === buildingId && item.owner === 'player');
  if (!b) return;
  const res = activateReactorOverclock(b, host.economies.player);
  if (res.ok) host.syncEconomy('player');
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdSwitchTurretMode(host: CommandHost, buildingId: number): void {
  const b = host.getActiveWorld().buildings.find((item) => item.id === buildingId && item.owner === 'player');
  if (!b) return;
  const res = startTurretModeSwitch(b);
  if (res.ok && b.isFiring) {
    b.isFiring = false;
    host.syncEconomy('player');
  }
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdSwitchBuildingWeaponMode(host: CommandHost, buildingId: number): void {
  const b = host.getActiveWorld().buildings.find((item) => item.id === buildingId && item.owner === 'player');
  if (!b) return;
  const res = startBuildingWeaponModeSwitch(b, host.economies.player);
  if (res.ok && b.isFiring) {
    b.isFiring = false;
    host.syncEconomy('player');
  }
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdSwitchSelectedUnitsWeaponMode(
  host: CommandHost,
  targetMode?: WeaponDamageMode
): void {
  const world = host.getActiveWorld();
  const selected = host.getSelectedUnits();
  if (selected.length === 0) return;
  const res = startUnitsWeaponModeSwitch(selected, host.economies.player, world.planet, targetMode);
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdToggleSelectedUnitsStealth(host: CommandHost, enabled?: boolean): void {
  const world = host.getActiveWorld();
  const selected = host.getSelectedUnits();
  if (selected.length === 0) return;
  const res = toggleUnitsStealth(selected, host.economies.player, enabled);
  if (res.ok) {
    refreshMoveGroupsForUnits(selected, world.units);
    world.fog.player.dirty = true;
  }
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}

export function cmdFireBaseArtillery(
  host: CommandHost,
  buildingId: number,
  targetWorld: Vec2,
  nowMs: number
): boolean {
  const world = host.getActiveWorld();
  const building = world.buildings.find(
    (b) => b.id === buildingId && b.owner === 'player' && b.type === 'base_artillery'
  );
  if (!building) {
    host.notify('Basis-Artillerie nicht mehr verfügbar', 'danger');
    return false;
  }
  const res = fireBaseArtillery(building, targetWorld, world.map, world.artilleryStrikes);
  world.feedbacks.push({
    x: targetWorld.x,
    y: targetWorld.y,
    createdAt: nowMs,
    durationMs: 750,
    kind: res.ok ? 'attack' : 'blocked'
  });
  host.notify(res.reason, res.ok ? 'info' : 'danger');
  return res.ok;
}

export function cmdBuyTechUpgrade(
  host: CommandHost,
  upgradeId: TechUpgradeId,
  buildingId?: number
): void {
  const res = purchaseTechUpgrade(
    upgradeId,
    host.economies.player,
    host.planets.earth.buildings,
    host.planets.moon.buildings,
    host.getActiveWorld().planet,
    buildingId,
    host.planets.earth.units,
    host.planets.moon.units
  );
  if (res.ok) host.syncEconomy('player');
  host.notify(res.reason, res.ok ? 'info' : 'danger');
}
