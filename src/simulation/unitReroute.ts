import { getUnitDefinition } from '../config';
import { isTileInAABB } from '../map/zones';
import type { AStarPathfinder } from '../pathfinding/astar';
import type { GameMapData, GridAABB, OwnerId, UnitEntity, Vec2 } from '../types/game';

/**
 * Findet die nächstgelegene für `owner` begehbare Weltposition innerhalb eines 6-Felder-Radius.
 */
export function findNearestPassableWorldPoint(
  desired: Vec2,
  fallback: Vec2,
  pathfinder: AStarPathfinder,
  map: GameMapData,
  owner?: OwnerId
): Vec2 {
  const tile = pathfinder.worldToTile(desired.x, desired.y);
  if (pathfinder.isTilePassable(tile.tx, tile.ty, owner)) {
    return desired;
  }

  for (let radius = 1; radius <= 6; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = tile.tx + dx;
        const ny = tile.ty + dy;
        if (pathfinder.isTilePassable(nx, ny, owner)) {
          return {
            x: (nx + 0.5) * map.tileSize,
            y: (ny + 0.5) * map.tileSize
          };
        }
      }
    }
  }

  return fallback;
}

/**
 * Wenn ein Gebäude fertiggestellt wird und das A*-Raster aktualisiert wird,
 * werden Bodeneinheiten auf betroffenen, dem jeweiligen Spieler bekannten Routen neu geroutet.
 */
export function rerouteUnitsBlockedByFootprint(
  units: UnitEntity[],
  footprint: GridAABB,
  map: GameMapData,
  pathfinder: AStarPathfinder,
  buildingOwner?: OwnerId
): void {
  const expanded: GridAABB = {
    minX: footprint.minX - 1,
    maxX: footprint.maxX + 1,
    minY: footprint.minY - 1,
    maxY: footprint.maxY + 1
  };

  for (const unit of units) {
    if (getUnitDefinition(unit.type).domain === 'air') continue;

    const curTile = pathfinder.worldToTile(unit.x, unit.y);
    if (isTileInAABB(curTile.tx, curTile.ty, footprint)) {
      const safe = findNearestPassableWorldPoint(
        { x: unit.x, y: unit.y },
        { x: unit.x, y: unit.y },
        pathfinder,
        map
      );
      unit.x = safe.x;
      unit.y = safe.y;
    }

    if (unit.path.length === 0) continue;

    // Keine unerkundeten Feindgebäude an den Gegner verraten
    const isKnownObstacle =
      !buildingOwner ||
      unit.owner === buildingOwner ||
      !isRemainingPathClearForOwner(unit, pathfinder);
    if (!isKnownObstacle) continue;

    const touchesNewBuilding = unit.path.some((wp) => {
      const t = pathfinder.worldToTile(wp.x, wp.y);
      return isTileInAABB(t.tx, t.ty, expanded);
    });

    if (
      touchesNewBuilding ||
      !pathfinder.isTilePassable(curTile.tx, curTile.ty, unit.owner) ||
      !isRemainingPathClearForOwner(unit, pathfinder)
    ) {
      repathUnitToCurrentGoal(unit, map, pathfinder);
    }
  }
}

/**
 * Sobald ein Spieler im Fog of War eine bisher unerkundete feindliche Mauer/Struktur aufdeckt
 * (`fogState >= 1`), werden alle betroffenen laufenden Bodenpfade dieses Spielers automatisch neu berechnet.
 */
export function rerouteUnitsForRevealedObstacles(
  units: UnitEntity[],
  owner: OwnerId,
  map: GameMapData,
  pathfinder: AStarPathfinder
): void {
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (unit.owner !== owner || unit.hp <= 0 || unit.path.length === 0) continue;
    if (getUnitDefinition(unit.type).domain === 'air') continue;
    if (!isRemainingPathClearForOwner(unit, pathfinder)) {
      repathUnitToCurrentGoal(unit, map, pathfinder);
    }
  }
}

function isRemainingPathClearForOwner(unit: UnitEntity, pathfinder: AStarPathfinder): boolean {
  let prev: Vec2 = { x: unit.x, y: unit.y };
  for (let i = 0; i < unit.path.length; i++) {
    const wp = unit.path[i];
    if (!pathfinder.hasLineOfSightWorld(prev, wp, unit.owner)) {
      return false;
    }
    prev = wp;
  }
  return true;
}

function repathUnitToCurrentGoal(
  unit: UnitEntity,
  map: GameMapData,
  pathfinder: AStarPathfinder
): void {
  if (unit.path.length === 0) return;
  const finalGoal = unit.path[unit.path.length - 1];
  const safeGoal = findNearestPassableWorldPoint(
    finalGoal,
    { x: unit.x, y: unit.y },
    pathfinder,
    map,
    unit.owner
  );
  pathfinder.enqueueRequest({
    unitId: unit.id,
    owner: unit.owner,
    startWorld: { x: unit.x, y: unit.y },
    goalWorld: safeGoal,
    onComplete: (_id, path) => {
      unit.path = path && path.length > 0 ? path : [];
    }
  });
}
