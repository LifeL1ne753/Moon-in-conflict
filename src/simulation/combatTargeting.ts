import {
  getBuildingDefinition,
  getDamageMultiplier,
  getUnitDefinition
} from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  FogOfWarState,
  GameMapData,
  OwnerId,
  UnitEntity,
  WeaponTypeId
} from '../types/game';
import { isBuildingVisibleTo, isUnitVisibleTo } from './fogOfWar';
import { findNearestPassableWorldPoint } from './units';

export interface CombatTarget {
  kind: 'unit' | 'building';
  unit?: UnitEntity;
  building?: BuildingEntity;
  x: number;
  y: number;
  distPx: number;
  priority: number;
}

export function getBuildingCenterPx(
  building: BuildingEntity,
  tileSize: number
): { x: number; y: number } {
  return {
    x: (building.footprint.minX + building.footprint.maxX + 1) * 0.5 * tileSize,
    y: (building.footprint.minY + building.footprint.maxY + 1) * 0.5 * tileSize
  };
}

export function resolveManualTarget(
  unit: UnitEntity,
  weapon: WeaponTypeId,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  ts: number,
  ownerFog: FogOfWarState,
  map: GameMapData
): CombatTarget | null {
  if (unit.manualTargetUnitId !== null) {
    const target = units.find((u) => u.id === unit.manualTargetUnitId && u.hp > 0);
    if (!target || !isUnitVisibleTo(target, ownerFog, map)) {
      unit.manualTargetUnitId = null;
      return null;
    }
    const mult = getDamageMultiplier(weapon, getUnitDefinition(target.type).armor);
    if (mult <= 0) {
      unit.manualTargetUnitId = null;
      return null;
    }
    return {
      kind: 'unit',
      unit: target,
      x: target.x,
      y: target.y,
      distPx: Math.hypot(target.x - unit.x, target.y - unit.y),
      priority: 0
    };
  }

  if (unit.manualTargetBuildingId !== null) {
    const target = buildings.find((b) => b.id === unit.manualTargetBuildingId && b.hp > 0);
    if (!target || !isBuildingVisibleTo(target, ownerFog, map, false)) {
      unit.manualTargetBuildingId = null;
      return null;
    }
    const mult = getDamageMultiplier(weapon, 'structure');
    if (mult <= 0) {
      unit.manualTargetBuildingId = null;
      return null;
    }
    const c = getBuildingCenterPx(target, ts);
    return {
      kind: 'building',
      building: target,
      x: c.x,
      y: c.y,
      distPx: Math.hypot(c.x - unit.x, c.y - unit.y),
      priority: 0
    };
  }

  return null;
}

/**
 * Automatische Zielpriorität exakt nach units.json:
 * 1. Bewaffnete Einheiten & Türme (priority 1)
 * 2. Unbewaffnete Einheiten (priority 2)
 * 3. Unbewaffnete Gebäude (priority 3)
 */
export function findBestAutoTarget(
  fromX: number,
  fromY: number,
  rangePx: number,
  weapon: WeaponTypeId,
  enemyOwner: OwnerId,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  ts: number,
  ownerFog: FogOfWarState,
  map: GameMapData
): CombatTarget | null {
  let best: CombatTarget | null = null;

  for (const u of units) {
    if (u.owner !== enemyOwner || u.hp <= 0) continue;
    const def = getUnitDefinition(u.type);
    if (getDamageMultiplier(weapon, def.armor) <= 0) continue;

    const dist = Math.hypot(u.x - fromX, u.y - fromY);
    if (dist > rangePx + ts * 0.25) continue;
    if (!isUnitVisibleTo(u, ownerFog, map)) continue;

    const priority = def.dps > 0 ? 1 : 2;
    if (!best || priority < best.priority || (priority === best.priority && dist < best.distPx)) {
      best = { kind: 'unit', unit: u, x: u.x, y: u.y, distPx: dist, priority };
    }
  }

  if (getDamageMultiplier(weapon, 'structure') > 0) {
    for (const b of buildings) {
      if (b.owner !== enemyOwner || b.hp <= 0) continue;
      const bDef = getBuildingDefinition(b.type);
      const center = getBuildingCenterPx(b, ts);
      const radiusPad = Math.max(b.widthTiles, b.heightTiles) * ts * 0.45;
      const dist = Math.hypot(center.x - fromX, center.y - fromY);
      if (dist > rangePx + radiusPad) continue;
      if (!isBuildingVisibleTo(b, ownerFog, map, false)) continue;

      const isArmedTurret = b.status === 'completed' && (bDef.dps ?? 0) > 0;
      const priority = isArmedTurret ? 1 : 3;
      if (!best || priority < best.priority || (priority === best.priority && dist < best.distPx)) {
        best = { kind: 'building', building: b, x: center.x, y: center.y, distPx: dist, priority };
      }
    }
  }

  return best;
}

export function chaseTarget(
  unit: UnitEntity,
  tx: number,
  ty: number,
  isAir: boolean,
  map: GameMapData,
  pathfinder: AStarPathfinder
): void {
  if (isAir) {
    unit.path = [{ x: tx, y: ty }];
    return;
  }
  if (unit.chaseRepathCooldown > 0) return;
  unit.chaseRepathCooldown = 0.75;
  const safeGoal = findNearestPassableWorldPoint(
    { x: tx, y: ty },
    { x: unit.x, y: unit.y },
    pathfinder,
    map
  );
  pathfinder.enqueueRequest({
    unitId: unit.id,
    startWorld: { x: unit.x, y: unit.y },
    goalWorld: safeGoal,
    onComplete: (_id, path) => {
      if (path && path.length > 0) unit.path = path;
    }
  });
}

export function repairAirUnitsNearAirfields(
  dtSec: number,
  ts: number,
  units: UnitEntity[],
  buildings: BuildingEntity[]
): void {
  for (const b of buildings) {
    if (b.type !== 'airfield' || b.status !== 'completed') continue;
    const c = getBuildingCenterPx(b, ts);
    const repairRangePx = ts * 4.5;
    for (const u of units) {
      if (u.owner !== b.owner || u.hp <= 0 || u.hp >= u.maxHp) continue;
      if (getUnitDefinition(u.type).domain !== 'air') continue;
      if (Math.hypot(u.x - c.x, u.y - c.y) <= repairRangePx) {
        u.hp = Math.min(u.maxHp, u.hp + 18 * dtSec);
      }
    }
  }
}
