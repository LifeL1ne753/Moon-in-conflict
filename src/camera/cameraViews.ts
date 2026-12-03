import { MAP_ECONOMY_CONFIG } from '../config';
import type { ISimulationSession } from '../simulation/sessionInterface';
import { getSlotHqCenter, getTeamOfOwner } from '../simulation/teams';
import type { MatchMode, OwnerId, PlanetId, Vec2 } from '../types/game';

export interface SavedCameraView {
  x: number;
  y: number;
  zoom: number;
}

export function getStartCameraViews(
  session: ISimulationSession,
  localSlot: OwnerId
): Record<PlanetId, SavedCameraView> {
  const earthMap = session.planets.earth.map;
  const ts = earthMap.tileSize;
  const ownHq = earthMap.hqs.find((h) => h.owner === 'player');
  const fallback = getSlotHqCenter(localSlot, earthMap.cols, earthMap.rows);
  const cx = ownHq ? ownHq.centerTile.tx : fallback.tx;
  const cy = ownHq ? ownHq.centerTile.ty : fallback.ty;
  const dx = cx < earthMap.cols * 0.5 ? 6 : -6;
  const dy = cy < earthMap.rows * 0.5 ? 2 : -2;
  return {
    earth: { x: (cx + dx) * ts, y: (cy + dy) * ts, zoom: 0.85 },
    moon: { x: (cx + dx * 0.65) * ts, y: (cy + dy * 0.65) * ts, zoom: 0.78 }
  };
}

export function getOwnHqJumpTarget(session: ISimulationSession, localSlot: OwnerId): Vec2 {
  const world = session.getActiveWorld();
  const ownHq = world.buildings.find(
    (b) => b.owner === 'player' && (b.type === 'hq' || b.type === 'moon_outpost')
  );
  const fb = getSlotHqCenter(localSlot, world.map.cols, world.map.rows);
  const tx = ownHq ? (ownHq.footprint.minX + ownHq.footprint.maxX + 1) * 0.5 : fb.tx + 0.5;
  const ty = ownHq ? (ownHq.footprint.minY + ownHq.footprint.maxY + 1) * 0.5 : fb.ty + 0.5;
  return { x: tx * world.map.tileSize, y: ty * world.map.tileSize };
}

let allyJumpCycleIdx = 0;

export function getAllyHqJumpTarget(
  session: ISimulationSession
): { planet: PlanetId; pos: Vec2; found: boolean } {
  const active = session.activePlanet;
  const other: PlanetId = active === 'earth' ? 'moon' : 'earth';
  const candidates: Array<{ planet: PlanetId; pos: Vec2 }> = [];

  for (const planet of [active, other] as const) {
    const world = session.planets[planet];
    for (const b of world.buildings) {
      if (
        (b.owner === 'ally' || b.owner === 'ally2') &&
        (b.type === 'hq' || b.type === 'moon_outpost') &&
        b.hp > 0
      ) {
        const tx = (b.footprint.minX + b.footprint.maxX + 1) * 0.5;
        const ty = (b.footprint.minY + b.footprint.maxY + 1) * 0.5;
        candidates.push({
          planet,
          pos: { x: tx * world.map.tileSize, y: ty * world.map.tileSize }
        });
      }
    }
  }

  if (candidates.length > 0) {
    const pick = candidates[allyJumpCycleIdx % candidates.length];
    allyJumpCycleIdx++;
    return { ...pick, found: true };
  }

  const curMap = session.getActiveWorld().map;
  return {
    planet: active,
    pos: { x: curMap.worldWidth * 0.5, y: curMap.worldHeight * 0.5 },
    found: false
  };
}

export function getEnemyJumpTarget(
  session: ISimulationSession,
  localSlot: OwnerId,
  mode: MatchMode
): Vec2 {
  const { map } = session.getActiveWorld();
  const edge = MAP_ECONOMY_CONFIG.map.hqEdgeMargin;
  const isLeftTeam = getTeamOfOwner(localSlot) === 'teamLeft';
  const targetTx = isLeftTeam ? map.cols - 1 - edge + 0.5 : edge + 0.5;
  const targetTy =
    mode !== '1v1'
      ? map.rows * 0.5
      : isLeftTeam
        ? edge + 0.5
        : map.rows - 1 - edge + 0.5;
  return { x: targetTx * map.tileSize, y: targetTy * map.tileSize };
}
