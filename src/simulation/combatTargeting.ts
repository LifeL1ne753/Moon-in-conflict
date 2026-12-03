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
  Vec2,
  WeaponTypeId
} from '../types/game';
import { isBuildingVisibleTo, isUnitVisibleTo } from './fogOfWar';
import { canAttackerSeeStealthedTarget } from './stealth';
import { areEnemies } from './teams';
import { findNearestPassableWorldPoint } from './units';

export {
  collectDistressedAllies,
  DEFENSE_LEASH_TILES,
  evaluateActiveDefense,
  returnUnitToAnchor,
  type DistressedAlly
} from './activeDefense';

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
): Vec2 {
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
    const target = units.find(
      (u) => u.id === unit.manualTargetUnitId && u.hp > 0 && areEnemies(unit.owner, u.owner)
    );
    if (
      !target ||
      !isUnitVisibleTo(target, ownerFog, map) ||
      !canAttackerSeeStealthedTarget(unit.x, unit.y, unit.owner, target, units, ts)
    ) {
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
    const target = buildings.find(
      (b) => b.id === unit.manualTargetBuildingId && b.hp > 0 && areEnemies(unit.owner, b.owner)
    );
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
  attackerOwner: OwnerId,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  ts: number,
  ownerFog: FogOfWarState,
  map: GameMapData,
  airOnly = false
): CombatTarget | null {
  let best: CombatTarget | null = null;

  for (const u of units) {
    if (!areEnemies(attackerOwner, u.owner) || u.hp <= 0) continue;
    const def = getUnitDefinition(u.type);
    if (airOnly && def.domain !== 'air') continue;
    if (getDamageMultiplier(weapon, def.armor) <= 0) continue;

    const dist = Math.hypot(u.x - fromX, u.y - fromY);
    if (dist > rangePx + ts * 0.25) continue;
    if (!isUnitVisibleTo(u, ownerFog, map)) continue;
    if (!canAttackerSeeStealthedTarget(fromX, fromY, attackerOwner, u, units, ts)) continue;

    const priority = def.dps > 0 ? 1 : 2;
    if (!best || priority < best.priority || (priority === best.priority && dist < best.distPx)) {
      best = { kind: 'unit', unit: u, x: u.x, y: u.y, distPx: dist, priority };
    }
  }

  if (!airOnly && getDamageMultiplier(weapon, 'structure') > 0) {
    for (const b of buildings) {
      if (!areEnemies(attackerOwner, b.owner) || b.hp <= 0) continue;
      const bDef = getBuildingDefinition(b.type);
      const center = getBuildingCenterPx(b, ts);
      const radiusPad = Math.max(b.widthTiles, b.heightTiles) * ts * 0.45;
      const dist = Math.hypot(center.x - fromX, center.y - fromY);
      if (dist > rangePx + radiusPad) continue;
      if (!isBuildingVisibleTo(b, ownerFog, map, false)) continue;

      const isArmedTurret =
        b.status === 'completed' && ((bDef.dps ?? 0) > 0 || (bDef.aaDps ?? 0) > 0);
      const priority = isArmedTurret ? 1 : 3;
      if (!best || priority < best.priority || (priority === best.priority && dist < best.distPx)) {
        best = { kind: 'building', building: b, x: center.x, y: center.y, distPx: dist, priority };
      }
    }
  }

  return best;
}

/**
 * Prüft per exaktem Slab-Schnitt (Linie gegen AABB), ob die Boden-Schusslinie von
 * `(fromX, fromY)` zu `(target.x, target.y)` ein gegnerisches, fertiges Mauersegment kreuzt.
 * Falls ja, wird das dem Angreifer nächste Mauersegment zurückgegeben (Schussumleitung).
 * Luftziele und Luftangreifer werden nicht von Mauern blockiert.
 */
export function findBlockingEnemyWallOnLine(
  fromX: number,
  fromY: number,
  target: CombatTarget,
  attackerOwner: OwnerId,
  buildings: BuildingEntity[],
  ts: number
): CombatTarget | null {
  if (target.kind === 'unit' && target.unit) {
    if (getUnitDefinition(target.unit.type).domain === 'air') return null;
  }

  const dx = target.x - fromX;
  const dy = target.y - fromY;
  if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) return null;

  const excludeId = target.kind === 'building' ? target.building?.id : undefined;
  let closestWall: BuildingEntity | null = null;
  let closestT = 1;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (
      !areEnemies(attackerOwner, b.owner) ||
      b.type !== 'wall' ||
      b.status !== 'completed' ||
      b.hp <= 0 ||
      b.id === excludeId
    ) {
      continue;
    }

    const minX = b.footprint.minX * ts;
    const maxX = (b.footprint.maxX + 1) * ts;
    const minY = b.footprint.minY * ts;
    const maxY = (b.footprint.maxY + 1) * ts;

    const tHit = segmentIntersectsRect(fromX, fromY, dx, dy, minX, minY, maxX, maxY);
    if (tHit !== null && tHit < closestT) {
      closestT = tHit;
      closestWall = b;
    }
  }

  if (!closestWall) return null;
  const c = getBuildingCenterPx(closestWall, ts);
  return {
    kind: 'building',
    building: closestWall,
    x: c.x,
    y: c.y,
    distPx: Math.hypot(c.x - fromX, c.y - fromY),
    priority: target.priority
  };
}

function segmentIntersectsRect(
  x0: number,
  y0: number,
  dx: number,
  dy: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): number | null {
  let tMin = 0.001;
  let tMax = 0.999;

  if (Math.abs(dx) < 1e-6) {
    if (x0 < minX || x0 > maxX) return null;
  } else {
    const invDx = 1 / dx;
    let t1 = (minX - x0) * invDx;
    let t2 = (maxX - x0) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-6) {
    if (y0 < minY || y0 > maxY) return null;
  } else {
    const invDy = 1 / dy;
    let t1 = (minY - y0) * invDy;
    let t2 = (maxY - y0) * invDy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  return tMin;
}

/**
 * Verfolgt ein Ziel:
 * - Lufteinheiten: strikt O(1) direkte Vektorbewegung mit Ziel-Spreizung (ohne A*).
 * - Bodeneinheiten: Frame-budgetiertes A* mit Repath-Cooldown.
 */
export function chaseTarget(
  unit: UnitEntity,
  tx: number,
  ty: number,
  isAir: boolean,
  map: GameMapData,
  pathfinder: AStarPathfinder,
  clampToAnchorLeashPx?: number
): void {
  let goalX = tx;
  let goalY = ty;

  if (clampToAnchorLeashPx !== undefined) {
    const adx = goalX - unit.anchorPos.x;
    const ady = goalY - unit.anchorPos.y;
    const adist = Math.hypot(adx, ady);
    if (adist > clampToAnchorLeashPx && adist > 0.001) {
      const scale = clampToAnchorLeashPx / adist;
      goalX = unit.anchorPos.x + adx * scale;
      goalY = unit.anchorPos.y + ady * scale;
    }
  }

  if (isAir) {
    const spreadAngle = ((unit.id * 137.508) * Math.PI) / 180;
    const spreadRad = map.tileSize * 0.65;
    const destX = clamp(
      goalX + Math.cos(spreadAngle) * spreadRad,
      map.tileSize * 0.5,
      map.worldWidth - map.tileSize * 0.5
    );
    const destY = clamp(
      goalY + Math.sin(spreadAngle) * spreadRad,
      map.tileSize * 0.5,
      map.worldHeight - map.tileSize * 0.5
    );
    unit.path = [{ x: destX, y: destY }];
    return;
  }

  if (unit.chaseRepathCooldown > 0) return;
  unit.chaseRepathCooldown = 0.75;
  const safeGoal = findNearestPassableWorldPoint(
    { x: goalX, y: goalY },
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

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
