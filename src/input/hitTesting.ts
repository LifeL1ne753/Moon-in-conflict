import type { UnitTypeId } from '../config';
import { isBuildingVisibleTo } from '../simulation/fogOfWar';
import { isUnitVisibleAndDetectedTo } from '../simulation/stealth';
import { isEnemyTeamOwner } from '../simulation/teams';
import type {
  BuildingEntity,
  FogOfWarState,
  GameMapData,
  OwnerId,
  UnitEntity,
  Vec2
} from '../types/game';

const TOUCH_HITBOX_BONUS_PX = 16;

export function getUnitVisualRadius(type: UnitTypeId): number {
  switch (type) {
    case 'orbital_transporter':
      return 25;
    case 'battle_tank':
      return 22;
    case 'gunship':
    case 'tactical_dropship':
      return 21;
    case 'team_supply_transporter':
      return 20;
    case 'flak_tank':
    case 'interceptor':
    case 'ore_harvester':
      return 19;
    case 'recon_buggy':
      return 18;
    case 'recon_scout':
      return 15;
    case 'storm_infantry':
    case 'rocket_squad':
      return 16;
    default:
      return 18;
  }
}

export function findHitUnit(
  worldPos: Vec2,
  owner: OwnerId,
  units: UnitEntity[],
  map: GameMapData,
  fog: FogOfWarState,
  zoom: number
): UnitEntity | null {
  const bonusWorld = TOUCH_HITBOX_BONUS_PX / zoom;
  const searchEnemies = isEnemyTeamOwner(owner);
  let closest: UnitEntity | null = null;
  let closestDist = Infinity;

  for (const unit of units) {
    if (searchEnemies) {
      if (!isEnemyTeamOwner(unit.owner)) continue;
      if (!isUnitVisibleAndDetectedTo(unit, fog, map)) continue;
    } else if (unit.owner !== owner) {
      continue;
    }
    const hitRadius = getUnitVisualRadius(unit.type) + bonusWorld;
    const dist = Math.hypot(unit.x - worldPos.x, unit.y - worldPos.y);
    if (dist <= hitRadius && dist < closestDist) {
      closest = unit;
      closestDist = dist;
    }
  }

  return closest;
}

export function findHitBuilding(
  worldPos: Vec2,
  owner: OwnerId,
  buildings: BuildingEntity[],
  map: GameMapData,
  fog: FogOfWarState,
  zoom: number,
  revealEnemyMoonHq: boolean
): BuildingEntity | null {
  const ts = map.tileSize;
  const pad = 6 / zoom;
  const searchEnemies = isEnemyTeamOwner(owner);

  for (const b of buildings) {
    if (searchEnemies) {
      if (!isEnemyTeamOwner(b.owner)) continue;
      if (!isBuildingVisibleTo(b, fog, map, revealEnemyMoonHq)) continue;
    } else if (b.owner !== owner) {
      continue;
    }
    const x0 = b.footprint.minX * ts - pad;
    const y0 = b.footprint.minY * ts - pad;
    const x1 = (b.footprint.maxX + 1) * ts + pad;
    const y1 = (b.footprint.maxY + 1) * ts + pad;
    if (worldPos.x >= x0 && worldPos.x <= x1 && worldPos.y >= y0 && worldPos.y <= y1) {
      return b;
    }
  }
  return null;
}
