import { getUnitDefinition } from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  GameMapData,
  GridAABB,
  OreDeposit,
  TileCoord,
  UnitEntity
} from '../types/game';
import { findFreeAdjacentTile } from './buildings';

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

export function findBestDepositForRefinery(
  refinery: BuildingEntity,
  map: GameMapData
): OreDeposit | null {
  const searchRadius = getUnitDefinition('ore_harvester').autoSearchRadiusTiles ?? 35;
  const cx = (refinery.footprint.minX + refinery.footprint.maxX + 1) * 0.5;
  const cy = (refinery.footprint.minY + refinery.footprint.maxY + 1) * 0.5;

  let best: OreDeposit | null = null;
  let bestScore = Infinity;

  for (const dep of map.oreDeposits) {
    const dist = Math.hypot(dep.topLeft.tx + 1 - cx, dep.topLeft.ty + 1 - cy);
    if (dist > searchRadius) continue;
    const occupancyPenalty = dep.occupiedByHarvesterId !== null ? 6 : 0;
    const score = dist + occupancyPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = dep;
    }
  }
  return best;
}

export function findNearestDepositToUnit(unit: UnitEntity, map: GameMapData): OreDeposit | null {
  const searchRadius = getUnitDefinition('ore_harvester').autoSearchRadiusTiles ?? 35;
  const ux = unit.x / map.tileSize;
  const uy = unit.y / map.tileSize;

  let best: OreDeposit | null = null;
  let bestDist = Infinity;
  for (const dep of map.oreDeposits) {
    const dist = Math.hypot(dep.topLeft.tx + 1 - ux, dep.topLeft.ty + 1 - uy);
    if (dist <= searchRadius && dist < bestDist) {
      bestDist = dist;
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
    if (b.owner !== unit.owner || b.type !== 'metal_refinery' || b.status !== 'completed') {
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
