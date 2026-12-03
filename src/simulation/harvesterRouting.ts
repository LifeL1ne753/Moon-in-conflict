import { getUnitDefinition, MAP_ECONOMY_CONFIG } from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  GameMapData,
  GridAABB,
  OreDeposit,
  PlacementValidationResult,
  TileCoord,
  UnitEntity
} from '../types/game';
import { findFreeAdjacentTile } from './buildings';

export function getMaxAssignedHarvestersPerDeposit(): number {
  return MAP_ECONOMY_CONFIG.economy.oreDepositsEarth.maxAssignedHarvestersPerDeposit ?? 3;
}

export function countAssignedHarvesters(
  depositId: string,
  units: UnitEntity[],
  excludeUnitId?: number
): number {
  let count = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.type !== 'ore_harvester' || !u.harvester || u.hp <= 0) continue;
    if (excludeUnitId !== undefined && u.id === excludeUnitId) continue;
    if (u.harvester.targetDepositId === depositId) {
      count++;
    }
  }
  return count;
}

/**
 * Bereinigt verwaiste Abbau-Belegungen und Warteschlangen an allen Erzquellen
 * und aktualisiert `assignedHarvesterCount` (0..3).
 */
export function syncDepositAssignments(map: GameMapData, units: UnitEntity[]): void {
  const ts = map.tileSize;
  for (const dep of map.oreDeposits) {
    if (dep.occupiedByHarvesterId !== null) {
      const holder = units.find((u) => u.id === dep.occupiedByHarvesterId && u.hp > 0);
      const depCx = (dep.topLeft.tx + 1) * ts;
      const depCy = (dep.topLeft.ty + 1) * ts;
      const validHolder =
        holder?.harvester &&
        holder.harvester.targetDepositId === dep.id &&
        (holder.harvester.state === 'HARVEST' ||
          (holder.harvester.state === 'MOVE_TO_ORE' &&
            Math.hypot(holder.x - depCx, holder.y - depCy) / ts <= 6.0));
      if (!validHolder) {
        dep.occupiedByHarvesterId = null;
      }
    }

    const seen = new Set<number>();
    const cleanedQueue: number[] = [];
    for (const id of dep.queuedHarvesterIds) {
      if (id === dep.occupiedByHarvesterId || seen.has(id)) continue;
      const u = units.find((item) => item.id === id && item.hp > 0);
      if (
        u?.harvester &&
        u.harvester.targetDepositId === dep.id &&
        u.harvester.state === 'WAIT_FOR_SLOT'
      ) {
        seen.add(id);
        cleanedQueue.push(id);
      }
    }
    dep.queuedHarvesterIds = cleanedQueue;
    dep.assignedHarvesterCount = countAssignedHarvesters(dep.id, units);
  }
}

export function cleanupHarvesterFromDeposits(harvesterId: number, map: GameMapData): void {
  for (const dep of map.oreDeposits) {
    if (dep.occupiedByHarvesterId === harvesterId) {
      dep.occupiedByHarvesterId = null;
    }
    const qIdx = dep.queuedHarvesterIds.indexOf(harvesterId);
    if (qIdx >= 0) {
      dep.queuedHarvesterIds.splice(qIdx, 1);
    }
  }
}

export function requestHarvesterPath(
  unit: UnitEntity,
  goalTile: TileCoord,
  map: GameMapData,
  pathfinder: AStarPathfinder
): void {
  const goalWorld = {
    x: (goalTile.tx + 0.5) * map.tileSize,
    y: (goalTile.ty + 0.5) * map.tileSize
  };
  pathfinder.enqueueRequest({
    unitId: unit.id,
    owner: unit.owner,
    startWorld: { x: unit.x, y: unit.y },
    goalWorld,
    onComplete: (_id, path) => {
      if (!unit.harvester) return;
      unit.harvester.pathPending = false;
      if (path && path.length > 0) {
        unit.path = path;
      } else {
        unit.path = [];
        unit.harvester.retryCooldown = 1.2;
      }
    }
  });
}

/**
 * Findet die nächstgelegene gültige Erzquelle im Suchradius mit weniger als 3 zugewiesenen Sammlern.
 * Ein 4. Sammler wird automatisch auf eine andere freie Quelle umgeleitet (oder liefert `null`, wenn alle voll sind).
 */
export function findBestDepositForRefinery(
  refinery: BuildingEntity,
  map: GameMapData,
  units: UnitEntity[],
  excludeUnitId?: number
): OreDeposit | null {
  const searchRadius = getUnitDefinition('ore_harvester').autoSearchRadiusTiles ?? 35;
  const maxAssigned = getMaxAssignedHarvestersPerDeposit();
  const cx = (refinery.footprint.minX + refinery.footprint.maxX + 1) * 0.5;
  const cy = (refinery.footprint.minY + refinery.footprint.maxY + 1) * 0.5;

  let best: OreDeposit | null = null;
  let bestScore = Infinity;

  for (const dep of map.oreDeposits) {
    const dist = Math.hypot(dep.topLeft.tx + 1 - cx, dep.topLeft.ty + 1 - cy);
    if (dist > searchRadius) continue;

    const assigned = countAssignedHarvesters(dep.id, units, excludeUnitId);
    if (assigned >= maxAssigned) continue;

    const score = dist + assigned * 1.5;
    if (score < bestScore) {
      bestScore = score;
      best = dep;
    }
  }
  return best;
}

export function findNearestDepositToUnit(
  unit: UnitEntity,
  map: GameMapData,
  units: UnitEntity[]
): OreDeposit | null {
  const searchRadius = getUnitDefinition('ore_harvester').autoSearchRadiusTiles ?? 35;
  const maxAssigned = getMaxAssignedHarvestersPerDeposit();
  const ux = unit.x / map.tileSize;
  const uy = unit.y / map.tileSize;

  let best: OreDeposit | null = null;
  let bestScore = Infinity;
  for (const dep of map.oreDeposits) {
    const dist = Math.hypot(dep.topLeft.tx + 1 - ux, dep.topLeft.ty + 1 - uy);
    if (dist > searchRadius) continue;
    const assigned = countAssignedHarvesters(dep.id, units, unit.id);
    if (assigned >= maxAssigned) continue;

    const score = dist + assigned * 1.5;
    if (score < bestScore) {
      bestScore = score;
      best = dep;
    }
  }
  return best;
}

export function findNearestOwnRefinery(
  unit: UnitEntity,
  buildings: BuildingEntity[],
  tileSize: number
): BuildingEntity | undefined {
  let best: BuildingEntity | undefined;
  let bestDist = Infinity;

  for (const b of buildings) {
    if (b.owner !== unit.owner || b.type !== 'metal_refinery' || b.status !== 'completed' || b.hp <= 0) {
      continue;
    }
    const cx = (b.footprint.minX + b.footprint.maxX + 1) * 0.5;
    const cy = (b.footprint.minY + b.footprint.maxY + 1) * 0.5;
    const dist = Math.hypot(cx - unit.x / tileSize, cy - unit.y / tileSize);
    if (dist < bestDist) {
      bestDist = dist;
      best = b;
    }
  }
  return best;
}

/**
 * Liefert bevorzugt die zugewiesene Heimat-Raffinerie (`homeRefineryId`) eines Erzsammlers
 * und fällt automatisch auf die nächste eigene fertige Raffinerie zurück, falls diese zerstört/abgerissen wurde.
 */
export function findPreferredReturnRefinery(
  unit: UnitEntity,
  buildings: BuildingEntity[],
  tileSize: number
): BuildingEntity | undefined {
  const homeId = unit.harvester?.homeRefineryId;
  if (homeId !== undefined) {
    const homeRef = buildings.find(
      (b) =>
        b.id === homeId &&
        b.owner === unit.owner &&
        b.type === 'metal_refinery' &&
        b.status === 'completed' &&
        b.hp > 0
    );
    if (homeRef) return homeRef;
  }
  return findNearestOwnRefinery(unit, buildings, tileSize);
}

export function findBestDockTileForDeposit(
  deposit: OreDeposit,
  unit: UnitEntity,
  map: GameMapData
): TileCoord | null {
  const depAABB: GridAABB = {
    minX: deposit.topLeft.tx,
    maxX: deposit.topLeft.tx + 1,
    minY: deposit.topLeft.ty,
    maxY: deposit.topLeft.ty + 1
  };
  return findFreeAdjacentTile(depAABB, map, { x: unit.x, y: unit.y }, false);
}

/**
 * Berechnet einen geordneten Wartepunkt vor der Erzquelle (Slot 0 näher, Slot 1 dahinter)
 * entlang der Anfahrtsrichtung von der Heimat-Raffinerie, damit Sammler sich sauber einreihen.
 */
export function findQueueWaitTileForDeposit(
  deposit: OreDeposit,
  queueIndex: number,
  unit: UnitEntity,
  map: GameMapData,
  homeRefinery?: BuildingEntity
): TileCoord | null {
  const depCx = deposit.topLeft.tx + 1;
  const depCy = deposit.topLeft.ty + 1;
  const refX = homeRefinery
    ? (homeRefinery.footprint.minX + homeRefinery.footprint.maxX + 1) * 0.5
    : unit.x / map.tileSize;
  const refY = homeRefinery
    ? (homeRefinery.footprint.minY + homeRefinery.footprint.maxY + 1) * 0.5
    : unit.y / map.tileSize;

  let dx = refX - depCx;
  let dy = refY - depCy;
  const len = Math.hypot(dx, dy);
  if (len > 0.01) {
    dx /= len;
    dy /= len;
  } else {
    dx = -1;
    dy = 0;
  }

  const slotDist = 2.6 + queueIndex * 1.45;
  const perpX = -dy;
  const perpY = dx;
  const lateralOffset = queueIndex === 0 ? 0.55 : -0.55;
  const idealX = depCx + dx * slotDist + perpX * lateralOffset;
  const idealY = depCy + dy * slotDist + perpY * lateralOffset;

  const baseTx = Math.round(idealX - 0.5);
  const baseTy = Math.round(idealY - 0.5);
  const depMinX = deposit.topLeft.tx;
  const depMaxX = deposit.topLeft.tx + 1;
  const depMinY = deposit.topLeft.ty;
  const depMaxY = deposit.topLeft.ty + 1;

  for (let r = 0; r <= 3; r++) {
    let best: TileCoord | null = null;
    let bestScore = Infinity;
    for (let oy = -r; oy <= r; oy++) {
      for (let ox = -r; ox <= r; ox++) {
        const tx = baseTx + ox;
        const ty = baseTy + oy;
        if (tx < 0 || tx >= map.cols || ty < 0 || ty >= map.rows) continue;
        if (tx >= depMinX && tx <= depMaxX && ty >= depMinY && ty <= depMaxY) continue;
        const idx = ty * map.cols + tx;
        if (map.blocked[idx] !== 0 || map.mountainLevel[idx] > 0) continue;
        const score = Math.hypot(tx + 0.5 - idealX, ty + 0.5 - idealY);
        if (score < bestScore) {
          bestScore = score;
          best = { tx, ty };
        }
      }
    }
    if (best) return best;
  }
  return findBestDockTileForDeposit(deposit, unit, map);
}

/**
 * Findet die nächste gültige Erzquelle innerhalb des Sammler-Suchradius (35 Felder) ab Raffinerie-Mitte
 * unter Berücksichtigung der 3er-Obergrenze und automatischer Umleitung ab dem 4. Sammler.
 */
export function findNearestOreInRefineryRadius(
  footprint: GridAABB,
  map: GameMapData
): PlacementValidationResult['nearestOreInRadius'] {
  if (map.planet !== 'earth') return null;
  const searchRadius = getUnitDefinition('ore_harvester').autoSearchRadiusTiles ?? 35;
  const maxAssigned = getMaxAssignedHarvestersPerDeposit();
  const cx = (footprint.minX + footprint.maxX + 1) * 0.5;
  const cy = (footprint.minY + footprint.maxY + 1) * 0.5;

  let nearestAny: { deposit: OreDeposit; dist: number; assigned: number } | null = null;
  let bestAvailable: { deposit: OreDeposit; dist: number; assigned: number; score: number } | null = null;

  for (const dep of map.oreDeposits) {
    const dist = Math.hypot(dep.topLeft.tx + 1 - cx, dep.topLeft.ty + 1 - cy);
    if (dist > searchRadius) continue;

    const assigned = dep.assignedHarvesterCount ?? (dep.occupiedByHarvesterId !== null ? 1 : 0);
    if (!nearestAny || dist < nearestAny.dist) nearestAny = { deposit: dep, dist, assigned };
    if (assigned < maxAssigned) {
      const score = dist + assigned * 1.5;
      if (!bestAvailable || score < bestAvailable.score) {
        bestAvailable = { deposit: dep, dist, assigned, score };
      }
    }
  }

  if (bestAvailable) {
    const redirectedFromFull =
      nearestAny !== null &&
      nearestAny.deposit.id !== bestAvailable.deposit.id &&
      nearestAny.assigned >= maxAssigned;
    return {
      deposit: bestAvailable.deposit,
      distanceTiles: bestAvailable.dist,
      occupied: bestAvailable.assigned > 0,
      assignedCount: bestAvailable.assigned,
      maxAssigned,
      redirectedFromFull
    };
  }
  if (nearestAny) {
    return {
      deposit: nearestAny.deposit,
      distanceTiles: nearestAny.dist,
      occupied: true,
      assignedCount: Math.min(maxAssigned, nearestAny.assigned),
      maxAssigned,
      redirectedFromFull: false
    };
  }
  return null;
}
