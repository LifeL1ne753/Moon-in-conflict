import { getUnitDefinition, type UnitTypeId } from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type { GameMapData, OwnerId, PlayerEconomy, UnitEntity, Vec2 } from '../types/game';
import { hasTechUpgrade } from './combatSystems';
import { removeUnitsFromMoveGroups } from './groupMovement';
import { findNearestPassableWorldPoint, issueMoveOrder } from './units';

export interface TransportCapacityInfo {
  isTransport: boolean;
  usedSlots: number;
  maxSlots: number;
  infantryOnly: boolean;
  vehicleTransportEnabled: boolean;
  maxVehicles: number;
  label: string;
}

export interface BoardEvaluation {
  ok: boolean;
  slotCost: number;
  reason?: string;
}

export function isInfantryUnit(type: UnitTypeId): boolean {
  return type === 'storm_infantry' || type === 'rocket_squad' || type === 'recon_scout';
}

export function isGroundVehicleUnit(type: UnitTypeId): boolean {
  return type === 'recon_buggy' || type === 'battle_tank' || type === 'flak_tank';
}

export function isTransportUnit(unit: UnitEntity): boolean {
  return (
    unit.type === 'tactical_dropship' ||
    unit.type === 'recon_buggy' ||
    unit.type === 'orbital_transporter'
  );
}

export function getPassengerSlotCost(type: UnitTypeId): number {
  if (isGroundVehicleUnit(type)) return 2;
  return getUnitDefinition(type).transportSize ?? 1;
}

export function getTransportCapacityInfo(
  unit: UnitEntity,
  economy?: PlayerEconomy
): TransportCapacityInfo {
  const def = getUnitDefinition(unit.type);
  const vehicleUpgraded = hasTechUpgrade(economy, 'vehicle_transport');

  if (unit.type === 'tactical_dropship') {
    const maxSlots = def.transportCapacityInfantry ?? def.transportCapacitySlots ?? 4;
    const maxVehicles = vehicleUpgraded ? (def.transportCapacityVehicles ?? 2) : 0;
    const usedSlots = unit.cargo.reduce((sum, u) => sum + getPassengerSlotCost(u.type), 0);
    return {
      isTransport: true,
      usedSlots,
      maxSlots,
      infantryOnly: !vehicleUpgraded,
      vehicleTransportEnabled: vehicleUpgraded,
      maxVehicles,
      label: vehicleUpgraded
        ? `${usedSlots}/${maxSlots} Pl. (bis ${maxVehicles} Fzg.)`
        : `${usedSlots}/${maxSlots} Inf.`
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
      vehicleTransportEnabled: false,
      maxVehicles: 0,
      label: `${usedSlots}/${maxSlots} Inf.`
    };
  }
  if (unit.type === 'orbital_transporter') {
    const maxSlots = def.cargoUnits ?? 8;
    const maxVehicles = vehicleUpgraded ? (def.cargoVehicles ?? 4) : 0;
    const usedSlots = unit.cargo.reduce((sum, u) => sum + getPassengerSlotCost(u.type), 0);
    return {
      isTransport: true,
      usedSlots,
      maxSlots,
      infantryOnly: !vehicleUpgraded,
      vehicleTransportEnabled: vehicleUpgraded,
      maxVehicles,
      label: vehicleUpgraded
        ? `${usedSlots}/${maxSlots} Pl. (bis ${maxVehicles} Fzg.)`
        : `${usedSlots}/${maxSlots} Inf.`
    };
  }
  return {
    isTransport: false,
    usedSlots: 0,
    maxSlots: 0,
    infantryOnly: false,
    vehicleTransportEnabled: false,
    maxVehicles: 0,
    label: ''
  };
}

export function evaluateBoardTransport(
  passenger: UnitEntity,
  transport: UnitEntity,
  economy?: PlayerEconomy,
  extraReservedSlots = 0
): BoardEvaluation {
  if (passenger.id === transport.id || passenger.owner !== transport.owner) {
    return { ok: false, slotCost: 0, reason: 'Ungültiger Transporter' };
  }
  if (passenger.planet !== transport.planet) {
    return { ok: false, slotCost: 0, reason: 'Einheit befindet sich auf einem anderen Planeten' };
  }

  const pDef = getUnitDefinition(passenger.type);
  if (!pDef.controllable || pDef.domain !== 'ground') {
    return { ok: false, slotCost: 0, reason: 'Nur steuerbare Bodeneinheiten können einsteigen' };
  }

  const info = getTransportCapacityInfo(transport, economy);
  if (!info.isTransport) {
    return { ok: false, slotCost: 0, reason: 'Ziel ist kein Transporter' };
  }

  if (transport.type === 'orbital_transporter') {
    if (
      transport.orbital?.hasMoonHqKit ||
      (transport.orbital?.he3Cargo ?? 0) > 0 ||
      (transport.orbital?.metalCargo ?? 0) > 0
    ) {
      return { ok: false, slotCost: 0, reason: 'Frachtraum des Orbital-Transporters ist belegt' };
    }
  }

  if (isGroundVehicleUnit(passenger.type)) {
    if (transport.type === 'recon_buggy') {
      return { ok: false, slotCost: 0, reason: 'Buggy kann nur Infanterie transportieren' };
    }
    if (!info.vehicleTransportEnabled) {
      return {
        ok: false,
        slotCost: 0,
        reason: 'Fahrzeugtransport-Upgrade (Flugfeld / Raumhafen Stufe 2) erforderlich'
      };
    }
    if (passenger.cargo.length > 0) {
      return {
        ok: false,
        slotCost: 0,
        reason: 'Fahrzeug muss vor dem Einladen leer sein (erst ausladen)'
      };
    }
    const slotCost = getPassengerSlotCost(passenger.type);
    if (info.usedSlots + extraReservedSlots + slotCost > info.maxSlots) {
      return { ok: false, slotCost, reason: 'Kein Platz mehr im Transporter' };
    }
    return { ok: true, slotCost };
  }

  if (isInfantryUnit(passenger.type)) {
    const slotCost = 1;
    if (info.usedSlots + extraReservedSlots + slotCost > info.maxSlots) {
      return { ok: false, slotCost, reason: 'Kein Platz mehr im Transporter' };
    }
    return { ok: true, slotCost };
  }

  return { ok: false, slotCost: 0, reason: 'Einheitentyp nicht transportierbar' };
}

export function canUnitBoardTransport(
  passenger: UnitEntity,
  transport: UnitEntity,
  economy?: PlayerEconomy
): boolean {
  return evaluateBoardTransport(passenger, transport, economy).ok;
}

/**
 * Befiehlt ausgewählten Bodeneinheiten, in einen eigenen Transporter (Dropship / Buggy / Orbital) einzusteigen.
 */
export function issueBoardOrder(
  selectedUnits: UnitEntity[],
  transport: UnitEntity,
  map: GameMapData,
  pathfinder: AStarPathfinder,
  economy?: PlayerEconomy
): { boardingCount: number; rejectedCount: number; rejectionReason?: string } {
  let boardingCount = 0;
  let rejectedCount = 0;
  let reservedSlots = 0;
  let rejectionReason: string | undefined;
  const toMove: UnitEntity[] = [];

  for (const u of selectedUnits) {
    if (u.id === transport.id) continue;
    const check = evaluateBoardTransport(u, transport, economy, reservedSlots);
    if (!check.ok) {
      rejectedCount++;
      // Priorisiere die wichtigste Rückmeldung (besetztes Fahrzeug > fehlendes Upgrade > Rest)
      if (
        !rejectionReason ||
        check.reason?.includes('leer sein') ||
        (check.reason?.includes('Upgrade') && !rejectionReason.includes('leer sein'))
      ) {
        rejectionReason = check.reason;
      }
      continue;
    }
    u.manualTargetUnitId = null;
    u.manualTargetBuildingId = null;
    u.aggroTargetUnitId = null;
    u.returningToAnchor = false;
    u.boardingTargetId = transport.id;
    reservedSlots += check.slotCost;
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

  return { boardingCount, rejectedCount, rejectionReason };
}

/**
 * Zieht nahegelegene eigene kompatible Bodeneinheiten (<= 7 Felder) automatisch in den Transporter.
 */
export function loadNearbyUnitsIntoTransport(
  transport: UnitEntity,
  units: UnitEntity[],
  map: GameMapData,
  pathfinder: AStarPathfinder,
  economy?: PlayerEconomy
): { boardingCount: number; blockedReason?: string } {
  const maxDistPx = 7 * map.tileSize;
  const nearbyGround = units
    .filter(
      (u) =>
        u.owner === transport.owner &&
        u.id !== transport.id &&
        getUnitDefinition(u.type).controllable &&
        getUnitDefinition(u.type).domain === 'ground' &&
        Math.hypot(u.x - transport.x, u.y - transport.y) <= maxDistPx
    )
    .sort(
      (a, b) =>
        Math.hypot(a.x - transport.x, a.y - transport.y) -
        Math.hypot(b.x - transport.x, b.y - transport.y)
    );

  if (nearbyGround.length === 0) return { boardingCount: 0 };

  const res = issueBoardOrder(nearbyGround, transport, map, pathfinder, economy);
  return {
    boardingCount: res.boardingCount,
    blockedReason: res.boardingCount === 0 ? res.rejectionReason : undefined
  };
}

/**
 * Entlädt alle geladenen Einheiten auf begehbare Felder rund um den Transporter.
 * Gibt blockedTerrain=true zurück, wenn unter dem Transporter ein Berg/Gebäude liegt.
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
  pathfinder: AStarPathfinder,
  economies?: Record<OwnerId, PlayerEconomy>
): void {
  const boardDistPx = map.tileSize * 1.9;

  // 1. Einsteigen prüfen (inkl. erneuter Prüfung auf leeres Fahrzeug & Fahrzeugtransport-Upgrade)
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i];
    if (u.boardingTargetId === null) continue;
    const transport = units.find((t) => t.id === u.boardingTargetId);
    const econ = transport ? economies?.[transport.owner] : undefined;
    if (!transport || !canUnitBoardTransport(u, transport, econ)) {
      u.boardingTargetId = null;
      continue;
    }

    const dist = Math.hypot(transport.x - u.x, transport.y - u.y);
    if (dist <= boardDistPx) {
      u.boardingTargetId = null;
      u.selected = false;
      u.path = [];
      units.splice(i, 1);
      removeUnitsFromMoveGroups([u], units);
      transport.cargo.push(u);
    } else if (u.path.length === 0) {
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
