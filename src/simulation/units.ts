import { getUnitDefinition, type UnitTypeId } from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type { GameMapData, OwnerId, PlanetId, UnitEntity, Vec2 } from '../types/game';
import {
  assignMoveGroup,
  removeUnitsFromMoveGroups,
  resetMoveGroupIdCounter
} from './groupMovement';
import { getUnitEffectiveSpeed } from './stealth';
import { findNearestPassableWorldPoint } from './unitReroute';

export {
  findNearestPassableWorldPoint,
  rerouteUnitsBlockedByFootprint,
  rerouteUnitsForRevealedObstacles
} from './unitReroute';

let nextUnitId = 1;

export interface MoveCommandResult {
  movedCount: number;
  blockedGroundCount: number;
}

export function resetUnitIdCounter(): void {
  nextUnitId = 1;
  resetMoveGroupIdCounter();
}

export function createUnit(
  type: UnitTypeId,
  owner: OwnerId,
  planet: PlanetId,
  x: number,
  y: number,
  angle = 0,
  shieldsUnlocked = false
): UnitEntity {
  const def = getUnitDefinition(type);
  const maxShield = shieldsUnlocked ? (def.shield ?? 0) : 0;
  return {
    id: nextUnitId++,
    type,
    owner,
    planet,
    x,
    y,
    angle,
    turretAngle: angle,
    hp: def.hp,
    maxHp: def.hp,
    shield: maxShield,
    maxShield,
    weaponMode: def.canSwitchWeaponMode ? 'kinetic' : undefined,
    weaponTargetMode: null,
    weaponSwitchRemainingSec: 0,
    weaponSwitchCooldownSec: 0,
    stealthed: false,
    stealthRevealedSec: 0,
    detectedByEnemy: false,
    detectedByProximity: false,
    detectedByScout: false,
    selected: false,
    path: [],
    moveGroupId: null,
    groupMoveSpeed: null,
    hoverPhase: Math.random() * Math.PI * 2,
    attackCooldownSec: 0,
    manualTargetUnitId: null,
    manualTargetBuildingId: null,
    chaseRepathCooldown: 0,
    lastDamagedAtMs: -10000,
    lastAttackerUnitId: null,
    anchorPos: { x, y },
    aggroTargetUnitId: null,
    returningToAnchor: false,
    boardingTargetId: null,
    unloadDestination: null,
    cargo: [],
    orbital:
      type === 'orbital_transporter'
        ? {
            hasMoonHqKit: false,
            he3Cargo: 0,
            metalCargo: 0,
            deployingHqSec: null,
            deployTargetTopLeft: null,
            autoHe3Transport: false,
            autoHe3WaitSec: 0
          }
        : undefined
  };
}

/**
 * Erteilt allen ausgewählten steuerbaren Einheiten einen Bewegungsbefehl inklusive Formations-Spreizung:
 * - Bodeneinheiten nutzen FoW-aware Min-Heap A* (Frame-budgetiert) um bekannte Hindernisse herum.
 * - Lufteinheiten (VTOL) fliegen auf direkter Luftlinie über Berge hinweg.
 */
export function issueMoveOrder(
  selectedUnits: UnitEntity[],
  targetWorld: Vec2,
  map: GameMapData,
  pathfinder: AStarPathfinder,
  preserveCombatTargets = false,
  allUnits?: UnitEntity[]
): MoveCommandResult {
  const clampedTarget: Vec2 = {
    x: Math.max(map.tileSize * 0.5, Math.min(map.worldWidth - map.tileSize * 0.5, targetWorld.x)),
    y: Math.max(map.tileSize * 0.5, Math.min(map.worldHeight - map.tileSize * 0.5, targetWorld.y))
  };

  const targetTile = pathfinder.worldToTile(clampedTarget.x, clampedTarget.y);
  const groundUnits: UnitEntity[] = [];
  const airUnits: UnitEntity[] = [];

  for (const unit of selectedUnits) {
    const def = getUnitDefinition(unit.type);
    if (!def.controllable) continue;
    if (!preserveCombatTargets) {
      unit.manualTargetUnitId = null;
      unit.manualTargetBuildingId = null;
      unit.aggroTargetUnitId = null;
      unit.returningToAnchor = false;
      unit.boardingTargetId = null;
      unit.unloadDestination = null;
      if (unit.orbital?.autoHe3Transport) {
        unit.orbital.autoHe3Transport = false;
        unit.orbital.autoHe3WaitSec = 0;
      }
    }
    if (def.domain === 'air') airUnits.push(unit);
    else groundUnits.push(unit);
  }

  let movedCount = 0;
  let blockedGroundCount = 0;
  const movingFormationUnits: UnitEntity[] = [];

  const airOffsets = computeFormationOffsets(airUnits.length, map.tileSize * 1.2);
  airUnits.forEach((unit, idx) => {
    const off = airOffsets[idx];
    const dest: Vec2 = {
      x: clamp(clampedTarget.x + off.x, map.tileSize * 0.5, map.worldWidth - map.tileSize * 0.5),
      y: clamp(clampedTarget.y + off.y, map.tileSize * 0.5, map.worldHeight - map.tileSize * 0.5)
    };
    unit.path = [dest];
    if (!preserveCombatTargets) unit.anchorPos = { x: dest.x, y: dest.y };
    movingFormationUnits.push(unit);
    movedCount++;
  });

  if (groundUnits.length > 0) {
    const groupOwner = groundUnits[0].owner;
    const targetPassableForGround = pathfinder.isTilePassable(targetTile.tx, targetTile.ty, groupOwner);
    if (!targetPassableForGround) {
      blockedGroundCount = groundUnits.length;
    } else {
      const groundOffsets = computeFormationOffsets(groundUnits.length, map.tileSize * 1.15);
      groundUnits.forEach((unit, idx) => {
        const off = groundOffsets[idx];
        const desired: Vec2 = {
          x: clamp(clampedTarget.x + off.x, map.tileSize * 0.5, map.worldWidth - map.tileSize * 0.5),
          y: clamp(clampedTarget.y + off.y, map.tileSize * 0.5, map.worldHeight - map.tileSize * 0.5)
        };
        const resolvedGoal = findNearestPassableWorldPoint(
          desired,
          clampedTarget,
          pathfinder,
          map,
          unit.owner
        );
        if (!preserveCombatTargets) unit.anchorPos = { x: resolvedGoal.x, y: resolvedGoal.y };
        movingFormationUnits.push(unit);
        movedCount++;

        pathfinder.enqueueRequest({
          unitId: unit.id,
          owner: unit.owner,
          startWorld: { x: unit.x, y: unit.y },
          goalWorld: resolvedGoal,
          onComplete: (_id, path) => {
            if (path && path.length > 0) unit.path = path;
          }
        });
      });
    }
  }

  if (movingFormationUnits.length > 0) {
    if (!preserveCombatTargets) {
      assignMoveGroup(movingFormationUnits, allUnits);
    } else {
      removeUnitsFromMoveGroups(movingFormationUnits, allUnits);
    }
  }

  return { movedCount, blockedGroundCount };
}

/**
 * Aktualisiert Position, Ausrichtung und VTOL-Schwebephase aller Einheiten.
 * Verhindert für Bodeneinheiten physisches Durchfahren blockierter Kacheln und löst ggf. Repath aus.
 */
export function updateUnits(
  units: UnitEntity[],
  dtSec: number,
  tileSize: number,
  map?: GameMapData,
  onBlockedGroundStep?: (unit: UnitEntity) => void
): void {
  for (const unit of units) {
    const def = getUnitDefinition(unit.type);
    if (def.vtolHover) {
      unit.hoverPhase += dtSec * 3.2;
    }

    if (unit.orbital?.deployingHqSec !== null && unit.orbital?.deployingHqSec !== undefined) {
      continue;
    }

    if (unit.path.length === 0) continue;

    const checkPhysicalBlock = Boolean(map && def.domain === 'ground');
    let remainingMove = getUnitEffectiveSpeed(unit) * tileSize * dtSec;

    while (remainingMove > 0 && unit.path.length > 0) {
      const waypoint = unit.path[0];
      const dx = waypoint.x - unit.x;
      const dy = waypoint.y - unit.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 0.001) {
        const targetAngle = Math.atan2(dy, dx);
        unit.angle = rotateToward(unit.angle, targetAngle, dtSec * 8.5);
        if (unit.manualTargetUnitId === null && unit.manualTargetBuildingId === null) {
          unit.turretAngle = rotateToward(unit.turretAngle, targetAngle, dtSec * 6.0);
        }
      }

      const stepDist = Math.min(dist, remainingMove);
      const nextX = dist <= remainingMove ? waypoint.x : unit.x + (dx / dist) * stepDist;
      const nextY = dist <= remainingMove ? waypoint.y : unit.y + (dy / dist) * stepDist;

      if (checkPhysicalBlock && map) {
        const curTx = Math.floor(unit.x / tileSize);
        const curTy = Math.floor(unit.y / tileSize);
        const nextTx = Math.floor(nextX / tileSize);
        const nextTy = Math.floor(nextY / tileSize);
        if (
          (nextTx !== curTx || nextTy !== curTy) &&
          nextTx >= 0 &&
          nextTx < map.cols &&
          nextTy >= 0 &&
          nextTy < map.rows &&
          map.blocked[nextTy * map.cols + nextTx] !== 0
        ) {
          onBlockedGroundStep?.(unit);
          break;
        }
      }

      unit.x = nextX;
      unit.y = nextY;
      if (dist <= remainingMove) {
        unit.path.shift();
        remainingMove -= dist;
      } else {
        remainingMove = 0;
      }
    }

    if (unit.path.length === 0) {
      if (unit.returningToAnchor) unit.returningToAnchor = false;
      if (typeof unit.moveGroupId === 'number' && unit.moveGroupId > 0) {
        removeUnitsFromMoveGroups([unit], units);
      }
    }
  }
}

function computeFormationOffsets(count: number, spacingPx: number): Vec2[] {
  if (count <= 1) return [{ x: 0, y: 0 }];
  const offsets: Vec2[] = [];
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);

  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    offsets.push({
      x: (col - (cols - 1) * 0.5) * spacingPx,
      y: (row - (rows - 1) * 0.5) * spacingPx
    });
  }
  return offsets;
}

export function rotateToward(current: number, target: number, maxStep: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
