import { getUnitDefinition, type UnitTypeId } from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type { GameMapData, OwnerId, UnitEntity, Vec2 } from '../types/game';

let nextUnitId = 1;

export interface MoveCommandResult {
  movedCount: number;
  blockedGroundCount: number;
}

/**
 * Erzeugt die Test-Einheiten (4 Einheiten-Typen: Infanterie, Buggy, Kampfpanzer, Kampfdrohne;
 * je 2 Exemplare, damit Doppeltipp-Gruppenauswahl und Formations-Spreizung direkt testbar sind).
 */
export function createInitialTestUnits(map: GameMapData): UnitEntity[] {
  const playerHq = map.hqs.find((h) => h.owner === 'player')!;
  const ts = map.tileSize;
  const cx = playerHq.centerTile.tx;
  const cy = playerHq.centerTile.ty;

  const specs: Array<{ type: UnitTypeId; offsetX: number; offsetY: number }> = [
    // Infanterie (2×)
    { type: 'storm_infantry', offsetX: 5.5, offsetY: -3.5 },
    { type: 'storm_infantry', offsetX: 7.0, offsetY: -2.5 },
    // Aufklärungs-Buggy (2×)
    { type: 'recon_buggy', offsetX: 6.5, offsetY: 1.0 },
    { type: 'recon_buggy', offsetX: 8.5, offsetY: 2.0 },
    // Kampfpanzer (2×)
    { type: 'battle_tank', offsetX: 5.5, offsetY: 5.0 },
    { type: 'battle_tank', offsetX: 8.0, offsetY: 5.5 },
    // Kampfdrohne / Gunship (2×)
    { type: 'gunship', offsetX: 2.5, offsetY: -6.5 },
    { type: 'gunship', offsetX: 5.5, offsetY: -6.5 }
  ];

  return specs.map((spec, idx) =>
    createUnit(
      spec.type,
      'player',
      (cx + spec.offsetX) * ts,
      (cy + spec.offsetY) * ts,
      -Math.PI / 4 + idx * 0.12
    )
  );
}

export function createUnit(
  type: UnitTypeId,
  owner: OwnerId,
  x: number,
  y: number,
  angle = 0
): UnitEntity {
  const def = getUnitDefinition(type);
  return {
    id: nextUnitId++,
    type,
    owner,
    x,
    y,
    angle,
    turretAngle: angle,
    hp: def.hp,
    maxHp: def.hp,
    selected: false,
    path: [],
    hoverPhase: Math.random() * Math.PI * 2
  };
}

/**
 * Erteilt allen ausgewählten Einheiten einen Bewegungsbefehl inklusive Formations-Spreizung:
 * - Bodeneinheiten nutzen Min-Heap A* (Frame-budgetiert) um Berge/Gebäude herum.
 * - Lufteinheiten (VTOL) fliegen auf direkter Luftlinie über Berge hinweg.
 */
export function issueMoveOrder(
  selectedUnits: UnitEntity[],
  targetWorld: Vec2,
  map: GameMapData,
  pathfinder: AStarPathfinder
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
    if (def.domain === 'air') {
      airUnits.push(unit);
    } else {
      groundUnits.push(unit);
    }
  }

  let movedCount = 0;
  let blockedGroundCount = 0;

  // Lufteinheiten: direkte Luftlinie + Formations-Spreizung
  const airOffsets = computeFormationOffsets(airUnits.length, map.tileSize * 1.15);
  airUnits.forEach((unit, idx) => {
    const off = airOffsets[idx];
    const dest: Vec2 = {
      x: clamp(clampedTarget.x + off.x, map.tileSize * 0.5, map.worldWidth - map.tileSize * 0.5),
      y: clamp(clampedTarget.y + off.y, map.tileSize * 0.5, map.worldHeight - map.tileSize * 0.5)
    };
    unit.path = [dest];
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
 * Aktualisiert Position, Ausrichtung und VTOL-Schwebephase aller Einheiten.
 */
export function updateUnits(units: UnitEntity[], dtSec: number, tileSize: number): void {
  for (const unit of units) {
    const def = getUnitDefinition(unit.type);
    if (def.vtolHover) {
      unit.hoverPhase += dtSec * 3.2;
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
        unit.turretAngle = rotateToward(unit.turretAngle, targetAngle, dtSec * 6.0);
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

function findNearestPassableWorldPoint(
  desired: Vec2,
  fallback: Vec2,
  pathfinder: AStarPathfinder,
  map: GameMapData
): Vec2 {
  const tile = pathfinder.worldToTile(desired.x, desired.y);
  if (pathfinder.isTilePassable(tile.tx, tile.ty)) {
    return desired;
  }

  for (let radius = 1; radius <= 3; radius++) {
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

function rotateToward(current: number, target: number, maxStep: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
