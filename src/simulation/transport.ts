import { getUnitDefinition } from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type { GameMapData, UnitEntity, Vec2 } from '../types/game';
import { findNearestPassableWorldPoint, issueMoveOrder } from './units';

export interface TransportCapacityInfo {
  isTransport: boolean;
  usedSlots: number;
  maxSlots: number;
  infantryOnly: boolean;
  label: string;
}

export function isTransportUnit(unit: UnitEntity): boolean {
  return (
    unit.type === 'tactical_dropship' ||
    unit.type === 'recon_buggy' ||
    unit.type === 'orbital_transporter'
  );
}

export function getTransportCapacityInfo(unit: UnitEntity): TransportCapacityInfo {
  const def = getUnitDefinition(unit.type);
  if (unit.type === 'tactical_dropship') {
    const maxSlots = def.transportCapacitySlots ?? 6;
    const usedSlots = unit.cargo.reduce((sum, u) => sum + (getUnitDefinition(u.type).transportSize ?? 1), 0);
    return {
      isTransport: true,
      usedSlots,
      maxSlots,
      infantryOnly: false,
      label: `${usedSlots}/${maxSlots} Slots`
    };
  }
  if (unit.type === 'recon_buggy') {
    const maxSlots = def.transportCapacityInfantry ?? 4;
    const usedSlots = unit.cargo.length;
    return {
      isTransport: true,
      usedSlots,
      maxSlots,
      infantryOnly: true,
      label: `${usedSlots}/${maxSlots} Inf.`
    };
  }
  if (unit.type === 'orbital_transporter') {
    const maxSlots = def.cargoUnits ?? 4;
    const usedSlots = unit.cargo.length;
    return {
      isTransport: true,
      usedSlots,
      maxSlots,
      infantryOnly: false,
      label: `${usedSlots}/${maxSlots} Truppen`
    };
  }
  return { isTransport: false, usedSlots: 0, maxSlots: 0, infantryOnly: false, label: '' };
}

export function canUnitBoardTransport(passenger: UnitEntity, transport: UnitEntity): boolean {
  if (passenger.id === transport.id || passenger.owner !== transport.owner) return false;
  if (passenger.planet !== transport.planet) return false;

  const pDef = getUnitDefinition(passenger.type);
  if (!pDef.controllable || pDef.domain !== 'ground') return false;
  if (isTransportUnit(passenger) && passenger.cargo.length > 0) return false;

  const info = getTransportCapacityInfo(transport);
  if (!info.isTransport) return false;

  if (info.infantryOnly) {
    if (passenger.type !== 'storm_infantry' && passenger.type !== 'rocket_squad') {
      return false;
    }
    return info.usedSlots + 1 <= info.maxSlots;
  }

  if (transport.type === 'orbital_transporter') {
    if (
      transport.orbital?.hasMoonHqKit ||
      (transport.orbital?.he3Cargo ?? 0) > 0 ||
      (transport.orbital?.metalCargo ?? 0) > 0
    ) {
      return false;
    }
    return info.usedSlots + 1 <= info.maxSlots;
  }

  const size = pDef.transportSize ?? 1;
  return info.usedSlots + size <= info.maxSlots;
}

/**
 * Befiehlt ausgewählten Bodeneinheiten, in einen eigenen Transporter (Dropship / Buggy / Orbital) einzusteigen.
 */
export function issueBoardOrder(
  selectedUnits: UnitEntity[],
  transport: UnitEntity,
  map: GameMapData,
  pathfinder: AStarPathfinder
): { boardingCount: number; rejectedCount: number } {
  let boardingCount = 0;
  let rejectedCount = 0;
  const toMove: UnitEntity[] = [];

  for (const u of selectedUnits) {
    if (u.id === transport.id) continue;
    if (!canUnitBoardTransport(u, transport)) {
      rejectedCount++;
      continue;
    }
    u.manualTargetUnitId = null;
    u.manualTargetBuildingId = null;
    u.aggroTargetUnitId = null;
    u.returningToAnchor = false;
    u.boardingTargetId = transport.id;
    toMove.push(u);
    boardingCount++;
  }

  if (toMove.length > 0) {
    if (transport.orbital?.autoHe3Transport) {
      transport.orbital.autoHe3Transport = false;
      transport.orbital.autoHe3WaitSec = 0;
    }
    const pickupPoint = findNearestPassableWorldPoint(
      { x: transport.x, y: transport.y },
      { x: transport.x, y: transport.y },
      pathfinder,
      map
    );
    issueMoveOrder(toMove, pickupPoint, map, pathfinder, true);
  }

  return { boardingCount, rejectedCount };
}

/**
 * Zieht nahegelegene eigene kompatible Bodeneinheiten (<= 7 Felder) automatisch in den Transporter.
 */
export function loadNearbyUnitsIntoTransport(
  transport: UnitEntity,
  units: UnitEntity[],
  map: GameMapData,
  pathfinder: AStarPathfinder
): number {
  const maxDistPx = 7 * map.tileSize;
  const candidates = units
    .filter(
      (u) =>
        u.owner === transport.owner &&
        u.id !== transport.id &&
        Math.hypot(u.x - transport.x, u.y - transport.y) <= maxDistPx &&
        canUnitBoardTransport(u, transport)
    )
    .sort(
      (a, b) =>
        Math.hypot(a.x - transport.x, a.y - transport.y) -
        Math.hypot(b.x - transport.x, b.y - transport.y)
    );

  if (candidates.length === 0) return 0;
  return issueBoardOrder(candidates, transport, map, pathfinder).boardingCount;
}

/**
 * Entlädt alle geladenen Einheiten auf begehbare Felder rund um den Transporter.
 * Gibt false zurück, wenn unter dem Transporter ein Berg/Gebäude liegt.
 */
export function unloadTransportNow(
  transport: UnitEntity,
  units: UnitEntity[],
  map: GameMapData,
  pathfinder: AStarPathfinder
): { unloadedCount: number; blockedTerrain: boolean } {
  if (transport.cargo.length === 0) {
    return { unloadedCount: 0, blockedTerrain: false };
  }

  const centerTile = pathfinder.worldToTile(transport.x, transport.y);
  const dropTiles = collectNearbyPassableTiles(centerTile.tx, centerTile.ty, transport.cargo.length, pathfinder);
  if (dropTiles.length === 0) {
    return { unloadedCount: 0, blockedTerrain: true };
  }

  let unloadedCount = 0;
  let idx = 0;
  while (transport.cargo.length > 0) {
    const passenger = transport.cargo.shift()!;
    const tile = dropTiles[idx % dropTiles.length];
    idx++;
    passenger.planet = transport.planet;
    passenger.x = (tile.tx + 0.5) * map.tileSize + (idx % 3 - 1) * 4;
    passenger.y = (tile.ty + 0.5) * map.tileSize + (Math.floor(idx / 3) % 3 - 1) * 4;
    passenger.anchorPos = { x: passenger.x, y: passenger.y };
    passenger.path = [];
    passenger.selected = false;
    passenger.boardingTargetId = null;
    passenger.manualTargetUnitId = null;
    passenger.manualTargetBuildingId = null;
    passenger.aggroTargetUnitId = null;
    passenger.returningToAnchor = false;
    units.push(passenger);
    unloadedCount++;
  }

  transport.unloadDestination = null;
  if (transport.orbital?.autoHe3Transport) {
    transport.orbital.autoHe3Transport = false;
    transport.orbital.autoHe3WaitSec = 0;
  }
  return { unloadedCount, blockedTerrain: false };
}

/**
 * Lässt einen Transporter (z. B. Dropship über Bergen) zu einem begehbaren Zielpunkt fliegen und dort ausladen.
 */
export function issueUnloadAtOrder(
  transport: UnitEntity,
  targetWorld: Vec2,
  map: GameMapData,
  pathfinder: AStarPathfinder
): boolean {
  const tile = pathfinder.worldToTile(targetWorld.x, targetWorld.y);
  if (!pathfinder.isTilePassable(tile.tx, tile.ty)) {
    return false;
  }
  if (transport.orbital?.autoHe3Transport) {
    transport.orbital.autoHe3Transport = false;
    transport.orbital.autoHe3WaitSec = 0;
  }
  transport.unloadDestination = { x: targetWorld.x, y: targetWorld.y };
  issueMoveOrder([transport], targetWorld, map, pathfinder, true);
  return true;
}

/**
 * Aktualisiert einsteigende Einheiten und automatisches Ausladen am Zielpunkt.
 */
export function updateTransports(
  units: UnitEntity[],
  map: GameMapData,
  pathfinder: AStarPathfinder
): void {
  const boardDistPx = map.tileSize * 1.9;

  // 1. Einsteigen prüfen
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i];
    if (u.boardingTargetId === null) continue;
    const transport = units.find((t) => t.id === u.boardingTargetId);
    if (!transport || !canUnitBoardTransport(u, transport)) {
      u.boardingTargetId = null;
      continue;
    }

    const dist = Math.hypot(transport.x - u.x, transport.y - u.y);
    if (dist <= boardDistPx) {
      u.boardingTargetId = null;
      u.selected = false;
      u.path = [];
      units.splice(i, 1);
      transport.cargo.push(u);
    } else if (u.path.length === 0) {
      // Nachrücken, falls Transporter sich leicht bewegt hat
      const pickup = findNearestPassableWorldPoint(
        { x: transport.x, y: transport.y },
        { x: u.x, y: u.y },
        pathfinder,
        map
      );
      issueMoveOrder([u], pickup, map, pathfinder, true);
    }
  }

  // 2. Automatisches Ausladen, sobald Transporter seinen Entladepunkt erreicht hat
  for (const unit of units) {
    if (!unit.unloadDestination || unit.cargo.length === 0) continue;
    const dist = Math.hypot(unit.unloadDestination.x - unit.x, unit.unloadDestination.y - unit.y);
    if (dist <= map.tileSize * 1.1 || unit.path.length === 0) {
      const res = unloadTransportNow(unit, units, map, pathfinder);
      if (res.blockedTerrain) {
        unit.unloadDestination = null;
      }
    }
  }
}

function collectNearbyPassableTiles(
  cx: number,
  cy: number,
  needed: number,
  pathfinder: AStarPathfinder
): Array<{ tx: number; ty: number }> {
  const out: Array<{ tx: number; ty: number }> = [];
  if (pathfinder.isTilePassable(cx, cy)) {
    out.push({ tx: cx, ty: cy });
  }
  for (let r = 1; r <= 3 && out.length < Math.max(needed, 4); r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        if (pathfinder.isTilePassable(cx + dx, cy + dy)) {
          out.push({ tx: cx + dx, ty: cy + dy });
        }
      }
    }
  }
  return out;
}
