import { getUnitDefinition, type UnitTypeId } from '../config';
import { isTileInAABB } from '../map/zones';
import type { AStarPathfinder } from '../pathfinding/astar';
import type { GameMapData, GridAABB, OwnerId, PlanetId, UnitEntity, Vec2 } from '../types/game';

let nextUnitId = 1;

export interface MoveCommandResult {
  movedCount: number;
  blockedGroundCount: number;
}

export function resetUnitIdCounter(): void {
  nextUnitId = 1;
}

export function createUnit(
  type: UnitTypeId,
  owner: OwnerId,
  planet: PlanetId,
  x: number,
  y: number,
  angle = 0
): UnitEntity {
  const def = getUnitDefinition(type);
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
    selected: false,
    path: [],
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
            deployingHqSec: null,
            deployTargetTopLeft: null
          }
        : undefined
  };
}

/**
 * Erteilt allen ausgewählten steuerbaren Einheiten einen Bewegungsbefehl inklusive Formations-Spreizung:
 * - Bodeneinheiten nutzen Min-Heap A* (Frame-budgetiert) um Berge/Gebäude herum.
 * - Lufteinheiten (VTOL) fliegen auf direkter Luftlinie über Berge hinweg.
 */
export function issueMoveOrder(
  selectedUnits: UnitEntity[],
  targetWorld: Vec2,
  map: GameMapData,
  pathfinder: AStarPathfinder,
  preserveCombatTargets = false
): MoveCommandResult {
  const clampedTarget: Vec2 = {
    x: Math.max(map.tileSize * 0.5, Math.min(map.worldWidth - map.tileSize * 0.5, targetWorld.x)),
    y: Math.max(map.tileSize * 0.5, Math.min(map.worldHeight - map.tileSize * 0.5, targetWorld.y))
  };

  const targetTile = pathfinder.worldToTile(clampedTarget.x, clampedTarget.y);
  const targetPassableForGround = pathfinder.isTilePassable(targetTile.tx, targetTile.ty);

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
    }
    if (def.domain === 'air') {
      airUnits.push(unit);
    } else {
      groundUnits.push(unit);
    }
  }

  let movedCount = 0;
  let blockedGroundCount = 0;

  // Lufteinheiten: strikt O(1) direkte Vektorbewegung mit Ziel-Spreizung (ohne A* & ohne LOS-Glättung)
  const airOffsets = computeFormationOffsets(airUnits.length, map.tileSize * 1.2);
  airUnits.forEach((unit, idx) => {
    const off = airOffsets[idx];
    const dest: Vec2 = {
      x: clamp(clampedTarget.x + off.x, map.tileSize * 0.5, map.worldWidth - map.tileSize * 0.5),
      y: clamp(clampedTarget.y + off.y, map.tileSize * 0.5, map.worldHeight - map.tileSize * 0.5)
    };
    unit.path = [dest];
    if (!preserveCombatTargets) {
      unit.anchorPos = { x: dest.x, y: dest.y };
    }
    movedCount++;
  });

  // Bodeneinheiten: Bei direkt angetipptem Berg/Gebäude -> rotes Sperr-Feedback, kein Befehl!
  if (groundUnits.length > 0) {
    if (!targetPassableForGround) {
      blockedGroundCount = groundUnits.length;
    } else {
      const groundOffsets = computeFormationOffsets(groundUnits.length, map.tileSize * 1.15);
      groundUnits.forEach((unit, idx) => {
        const off = groundOffsets[idx];
        const desired: Vec2 = {
          x: clamp(
            clampedTarget.x + off.x,
            map.tileSize * 0.5,
            map.worldWidth - map.tileSize * 0.5
          ),
          y: clamp(
            clampedTarget.y + off.y,
            map.tileSize * 0.5,
            map.worldHeight - map.tileSize * 0.5
          )
        };
        const resolvedGoal = findNearestPassableWorldPoint(desired, clampedTarget, pathfinder, map);
        if (!preserveCombatTargets) {
          unit.anchorPos = { x: resolvedGoal.x, y: resolvedGoal.y };
        }
        movedCount++;

        pathfinder.enqueueRequest({
          unitId: unit.id,
          startWorld: { x: unit.x, y: unit.y },
          goalWorld: resolvedGoal,
          onComplete: (_id, path) => {
            if (path && path.length > 0) {
              unit.path = path;
            }
          }
        });
      });
    }
  }

  return { movedCount, blockedGroundCount };
}

/**
 * Wenn ein Gebäude fertiggestellt wird und das A*-Raster aktualisiert wird,
 * werden Bodeneinheiten und Erzsammler auf betroffenen Routen sofort neu geroutet.
 */
export function rerouteUnitsBlockedByFootprint(
  units: UnitEntity[],
  footprint: GridAABB,
  map: GameMapData,
  pathfinder: AStarPathfinder
): void {
  const expanded: GridAABB = {
    minX: footprint.minX - 1,
    maxX: footprint.maxX + 1,
    minY: footprint.minY - 1,
    maxY: footprint.maxY + 1
  };

  for (const unit of units) {
    const def = getUnitDefinition(unit.type);
    if (def.domain === 'air') continue;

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

    const touchesNewBuilding = unit.path.some((wp) => {
      const t = pathfinder.worldToTile(wp.x, wp.y);
      return isTileInAABB(t.tx, t.ty, expanded);
    });

    const finalGoal = unit.path[unit.path.length - 1];
    if (touchesNewBuilding || !pathfinder.isTilePassable(curTile.tx, curTile.ty)) {
      const safeGoal = findNearestPassableWorldPoint(finalGoal, finalGoal, pathfinder, map);
      pathfinder.enqueueRequest({
        unitId: unit.id,
        startWorld: { x: unit.x, y: unit.y },
        goalWorld: safeGoal,
        onComplete: (_id, path) => {
          unit.path = path && path.length > 0 ? path : [];
        }
      });
    }
  }
}

/**
 * Aktualisiert Position, Ausrichtung und VTOL-Schwebephase aller Einheiten.
 */
export function updateUnits(units: UnitEntity[], dtSec: number, tileSize: number): void {
  for (const unit of units) {
    const def = getUnitDefinition(unit.type);
    if (def.vtolHover) {
      unit.hoverPhase += dtSec * 3.2;
    }

    // Während ein Orbital-Transporter ein Mond-HQ entfaltet, schwebt er ruhig an Ort und Stelle
    if (unit.orbital?.deployingHqSec !== null && unit.orbital?.deployingHqSec !== undefined) {
      continue;
    }

    if (unit.path.length === 0) continue;

    let remainingMove = def.speed * tileSize * dtSec;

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

      if (dist <= remainingMove) {
        unit.x = waypoint.x;
        unit.y = waypoint.y;
        unit.path.shift();
        remainingMove -= dist;
      } else {
        unit.x += (dx / dist) * remainingMove;
        unit.y += (dy / dist) * remainingMove;
        remainingMove = 0;
      }
    }

    if (unit.returningToAnchor && unit.path.length === 0) {
      unit.returningToAnchor = false;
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

export function findNearestPassableWorldPoint(
  desired: Vec2,
  fallback: Vec2,
  pathfinder: AStarPathfinder,
  map: GameMapData
): Vec2 {
  const tile = pathfinder.worldToTile(desired.x, desired.y);
  if (pathfinder.isTilePassable(tile.tx, tile.ty)) {
    return desired;
  }

  for (let radius = 1; radius <= 6; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = tile.tx + dx;
        const ny = tile.ty + dy;
        if (pathfinder.isTilePassable(nx, ny)) {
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
