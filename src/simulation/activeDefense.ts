import { getDamageMultiplier, getUnitDefinition } from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  FogOfWarState,
  GameMapData,
  OwnerId,
  UnitEntity,
  WeaponTypeId
} from '../types/game';
import {
  chaseTarget,
  getBuildingCenterPx,
  type CombatTarget
} from './combatTargeting';
import { isUnitVisibleTo } from './fogOfWar';
import { canAttackerSeeStealthedTarget } from './stealth';
import { areAllies, areEnemies } from './teams';
import { findNearestPassableWorldPoint } from './units';

/** Maximaler Verfolgungs-Freiraum vom Ankerpunkt für aktive Truppen-Verteidigung */
export const DEFENSE_LEASH_TILES = 10;
const RECENT_ATTACK_WINDOW_MS = 3500;

export interface DistressedAlly {
  x: number;
  y: number;
  attackerUnitId: number | null;
}

/**
 * Sammelt einmalig pro Tick alle eigenen Einheiten und Gebäude eines Spielers,
 * die innerhalb des aktiven Verteidigungsfensters beschossen wurden.
 */
export function collectDistressedAllies(
  owner: OwnerId,
  nowMs: number,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  ts: number
): DistressedAlly[] {
  const out: DistressedAlly[] = [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (areAllies(u.owner, owner) && u.hp > 0 && nowMs - u.lastDamagedAtMs <= RECENT_ATTACK_WINDOW_MS) {
      out.push({ x: u.x, y: u.y, attackerUnitId: u.lastAttackerUnitId });
    }
  }
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (areAllies(b.owner, owner) && b.hp > 0 && nowMs - b.lastDamagedAtMs <= RECENT_ATTACK_WINDOW_MS) {
      const c = getBuildingCenterPx(b, ts);
      out.push({ x: c.x, y: c.y, attackerUnitId: b.lastAttackerUnitId });
    }
  }
  return out;
}

/**
 * Aktive Truppen-Verteidigung mit 10-Felder-Freiraum um den Ankerpunkt:
 * - Prüft bestehendes Aggro-Ziel auf Sichtbarkeit, Waffentauglichkeit und 10-Felder-Leine.
 * - Reagiert auf Beschuss der Einheit selbst oder verbündeter Einheiten/Gebäude im Sichtfeld.
 * - Verfolgt den Angreifer bis maximal 10 Felder vom Ankerpunkt und kehrt danach zurück.
 */
export function evaluateActiveDefense(
  unit: UnitEntity,
  weapon: WeaponTypeId,
  rangePx: number,
  sightPx: number,
  isAir: boolean,
  attackerOwner: OwnerId,
  distressedAllies: DistressedAlly[],
  units: UnitEntity[],
  unitById: Map<number, UnitEntity>,
  ts: number,
  ownerFog: FogOfWarState,
  map: GameMapData,
  pathfinder: AStarPathfinder
): CombatTarget | null {
  const leashPx = DEFENSE_LEASH_TILES * ts;
  const maxTargetFromAnchorPx = leashPx + rangePx + ts * 0.25;
  const distFromAnchor = Math.hypot(unit.x - unit.anchorPos.x, unit.y - unit.anchorPos.y);

  let target: CombatTarget | null = null;

  // 1. Bestehende Verteidigungs-Verfolgung prüfen
  if (unit.aggroTargetUnitId !== null) {
    const existing = unitById.get(unit.aggroTargetUnitId);
    const valid =
      existing !== undefined &&
      existing.hp > 0 &&
      areEnemies(attackerOwner, existing.owner) &&
      isUnitVisibleTo(existing, ownerFog, map) &&
      canAttackerSeeStealthedTarget(unit.x, unit.y, attackerOwner, existing, units, ts) &&
      getDamageMultiplier(weapon, getUnitDefinition(existing.type).armor) > 0;

    if (valid && existing) {
      const distToTarget = Math.hypot(existing.x - unit.x, existing.y - unit.y);
      const targetAnchorDist = Math.hypot(
        existing.x - unit.anchorPos.x,
        existing.y - unit.anchorPos.y
      );
      const inRange = distToTarget <= rangePx + ts * 0.25;
      const withinLeash =
        targetAnchorDist <= maxTargetFromAnchorPx && (inRange || distFromAnchor <= leashPx);

      if (withinLeash) {
        target = {
          kind: 'unit',
          unit: existing,
          x: existing.x,
          y: existing.y,
          distPx: distToTarget,
          priority: 1
        };
      }
    }

    if (!target) {
      unit.aggroTargetUnitId = null;
      returnUnitToAnchor(unit, isAir, map, pathfinder);
    }
  }

  // 2. Neues Aggro-Ziel suchen, wenn Einheit selbst oder Verbündeter/Gebäude im Sichtfeld beschossen wird
  if (!target && distressedAllies.length > 0) {
    const sightSq = sightPx * sightPx;
    let bestEnemy: UnitEntity | null = null;
    let bestDist = Infinity;

    for (let i = 0; i < distressedAllies.length; i++) {
      const ally = distressedAllies[i];
      const adx = ally.x - unit.x;
      const ady = ally.y - unit.y;
      if (adx * adx + ady * ady > sightSq) continue;

      let candidate: UnitEntity | null = null;
      if (ally.attackerUnitId !== null) {
        const recorded = unitById.get(ally.attackerUnitId);
        if (
          recorded &&
          recorded.hp > 0 &&
          areEnemies(attackerOwner, recorded.owner) &&
          isUnitVisibleTo(recorded, ownerFog, map) &&
          canAttackerSeeStealthedTarget(unit.x, unit.y, attackerOwner, recorded, units, ts) &&
          getDamageMultiplier(weapon, getUnitDefinition(recorded.type).armor) > 0
        ) {
          candidate = recorded;
        }
      }

      if (!candidate) {
        let nearDist = sightPx;
        for (let j = 0; j < units.length; j++) {
          const e = units[j];
          if (!areEnemies(attackerOwner, e.owner) || e.hp <= 0) continue;
          const eDef = getUnitDefinition(e.type);
          if (eDef.dps <= 0 || getDamageMultiplier(weapon, eDef.armor) <= 0) continue;
          const dAlly = Math.hypot(e.x - ally.x, e.y - ally.y);
          if (
            dAlly <= nearDist &&
            isUnitVisibleTo(e, ownerFog, map) &&
            canAttackerSeeStealthedTarget(unit.x, unit.y, attackerOwner, e, units, ts)
          ) {
            nearDist = dAlly;
            candidate = e;
          }
        }
      }

      if (!candidate) continue;
      const targetAnchorDist = Math.hypot(
        candidate.x - unit.anchorPos.x,
        candidate.y - unit.anchorPos.y
      );
      if (targetAnchorDist > maxTargetFromAnchorPx) continue;

      const dUnit = Math.hypot(candidate.x - unit.x, candidate.y - unit.y);
      if (dUnit < bestDist) {
        bestDist = dUnit;
        bestEnemy = candidate;
      }
    }

    if (bestEnemy) {
      unit.aggroTargetUnitId = bestEnemy.id;
      unit.returningToAnchor = false;
      target = {
        kind: 'unit',
        unit: bestEnemy,
        x: bestEnemy.x,
        y: bestEnemy.y,
        distPx: bestDist,
        priority: 1
      };
    }
  }

  if (!target) return null;

  // 3. Verfolgen bis maximal 10 Felder vom Ankerpunkt oder sofort feuern
  if (target.distPx > rangePx + ts * 0.25) {
    if (distFromAnchor < leashPx) {
      chaseTarget(unit, target.x, target.y, isAir, map, pathfinder, leashPx);
    } else {
      unit.aggroTargetUnitId = null;
      returnUnitToAnchor(unit, isAir, map, pathfinder);
    }
    return null;
  }

  if (unit.path.length > 0) unit.path = [];
  return target;
}

export function returnUnitToAnchor(
  unit: UnitEntity,
  isAir: boolean,
  map: GameMapData,
  pathfinder: AStarPathfinder
): void {
  const dist = Math.hypot(unit.x - unit.anchorPos.x, unit.y - unit.anchorPos.y);
  if (dist <= map.tileSize * 0.75) {
    unit.returningToAnchor = false;
    return;
  }

  unit.returningToAnchor = true;
  if (isAir) {
    unit.path = [{ x: unit.anchorPos.x, y: unit.anchorPos.y }];
    return;
  }

  const safeAnchor = findNearestPassableWorldPoint(
    unit.anchorPos,
    { x: unit.x, y: unit.y },
    pathfinder,
    map,
    unit.owner
  );
  pathfinder.enqueueRequest({
    unitId: unit.id,
    owner: unit.owner,
    startWorld: { x: unit.x, y: unit.y },
    goalWorld: safeAnchor,
    onComplete: (_id, path) => {
      if (path && path.length > 0) {
        unit.path = path;
      } else {
        unit.returningToAnchor = false;
      }
    }
  });
}
