import { getUnitDefinition } from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  GameMapData,
  OwnerId,
  TileCoord,
  UnitEntity
} from '../types/game';
import type { BotDifficultyProfile } from './botMoonAndCounters';
import { getBuildingCenterPx, issueManualAttackOrder } from './combat';
import { areAllies, areEnemies } from './teams';
import { issueMoveOrder } from './units';

/**
 * Aktive Basis- und Verbündeten-Verteidigung für Bot-Slots (Leicht / Mittel / Schwer).
 */
export function runBotDefenseReaction(
  owner: OwnerId,
  profile: BotDifficultyProfile,
  nowMs: number,
  ownBuildings: BuildingEntity[],
  allBuildings: BuildingEntity[],
  units: UnitEntity[],
  map: GameMapData,
  pathfinder: AStarPathfinder
): boolean {
  const ts = map.tileSize;
  const recentWindowMs = profile.difficulty === 'hard' ? 7500 : 6000;

  let distressPos: { x: number; y: number } | null = null;
  for (const b of ownBuildings) {
    if (nowMs - b.lastDamagedAtMs <= recentWindowMs) {
      distressPos = getBuildingCenterPx(b, ts);
      break;
    }
  }
  if (!distressPos) {
    const damagedHarv = units.find(
      (u) =>
        u.owner === owner &&
        u.type === 'ore_harvester' &&
        nowMs - u.lastDamagedAtMs <= recentWindowMs
    );
    if (damagedHarv) distressPos = { x: damagedHarv.x, y: damagedHarv.y };
  }
  if (!distressPos && profile.difficulty === 'hard') {
    const alliedHq = allBuildings.find(
      (b) =>
        b.owner !== owner &&
        areAllies(b.owner, owner) &&
        b.type === 'hq' &&
        nowMs - b.lastDamagedAtMs <= recentWindowMs
    );
    if (alliedHq) distressPos = getBuildingCenterPx(alliedHq, ts);
  }
  if (!distressPos) return false;

  const nearbyEnemy = units
    .filter(
      (u) =>
        areEnemies(owner, u.owner) &&
        u.hp > 0 &&
        Math.hypot(u.x - distressPos!.x, u.y - distressPos!.y) <= 20 * ts
    )
    .sort(
      (a, b) =>
        Math.hypot(a.x - distressPos!.x, a.y - distressPos!.y) -
        Math.hypot(b.x - distressPos!.x, b.y - distressPos!.y)
    )[0];

  const defenders = units.filter((u) => {
    if (u.owner !== owner) return false;
    const def = getUnitDefinition(u.type);
    if (!def.controllable || def.dps <= 0) return false;
    return Math.hypot(u.x - distressPos!.x, u.y - distressPos!.y) <= profile.defenseRadiusTiles * ts;
  });
  if (defenders.length === 0) return false;

  if (nearbyEnemy) {
    issueManualAttackOrder(defenders, { kind: 'unit', unit: nearbyEnemy });
  } else {
    const enemyBuilding = allBuildings.find(
      (b) =>
        areEnemies(owner, b.owner) &&
        b.hp > 0 &&
        Math.hypot(
          getBuildingCenterPx(b, ts).x - distressPos!.x,
          getBuildingCenterPx(b, ts).y - distressPos!.y
        ) <= 22 * ts
    );
    if (enemyBuilding) {
      issueManualAttackOrder(defenders, { kind: 'building', building: enemyBuilding });
    } else {
      issueMoveOrder(defenders, distressPos, map, pathfinder);
    }
  }
  return true;
}

/**
 * Verwaltet Sammelpunkte und koordinierte Angriffswellen gemäß Schwierigkeitsgrad:
 * Leicht: 3–4 · Mittel: 5–7 · Schwer: 8–10 Einheiten.
 */
export function runBotStagingAndWaves(
  owner: OwnerId,
  profile: BotDifficultyProfile,
  hqCenter: TileCoord,
  stagingTile: TileCoord,
  waveCounter: number,
  ownBuildings: BuildingEntity[],
  allBuildings: BuildingEntity[],
  units: UnitEntity[],
  map: GameMapData,
  pathfinder: AStarPathfinder
): number {
  const ts = map.tileSize;
  const stagingWorld = { x: stagingTile.tx * ts, y: stagingTile.ty * ts };

  for (const b of ownBuildings) {
    if (b.status !== 'completed') continue;
    if (b.type === 'barracks' || b.type === 'factory' || b.type === 'airfield') {
      b.rallyPoint = stagingWorld;
    }
  }

  const idleStaged = units.filter((u) => {
    if (u.owner !== owner) return false;
    const def = getUnitDefinition(u.type);
    if (!def.controllable || def.dps <= 0) return false;
    if (u.path.length > 0 || u.manualTargetUnitId !== null || u.manualTargetBuildingId !== null) {
      return false;
    }
    return Math.hypot(u.x - stagingWorld.x, u.y - stagingWorld.y) / ts <= 18;
  });

  const targetWaveSize =
    profile.waveMin + (waveCounter % (profile.waveMax - profile.waveMin + 1));
  if (idleStaged.length < targetWaveSize) return waveCounter;

  const mapCenter = { x: map.worldWidth * 0.5, y: map.worldHeight * 0.5 };
  const wave = idleStaged.slice(0, targetWaveSize);
  if (waveCounter === 0 && profile.useOutpost) {
    const ownMid = map.oreDeposits
      .filter((d) => d.tier === 'tier2_mid')
      .sort(
        (a, b) =>
          Math.hypot(a.topLeft.tx - hqCenter.tx, a.topLeft.ty - hqCenter.ty) -
          Math.hypot(b.topLeft.tx - hqCenter.tx, b.topLeft.ty - hqCenter.ty)
      )[0];
    const dest = ownMid
      ? { x: (ownMid.topLeft.tx + 1) * ts, y: (ownMid.topLeft.ty + 1) * ts }
      : mapCenter;
    issueMoveOrder(wave, dest, map, pathfinder);
  } else if (waveCounter === 1) {
    issueMoveOrder(wave, mapCenter, map, pathfinder);
  } else {
    const enemyBuildings = allBuildings.filter((b) => areEnemies(owner, b.owner) && b.hp > 0);
    const enemyTarget =
      enemyBuildings.find((b) => b.type === 'metal_refinery') ??
      enemyBuildings.find((b) => b.type === 'hq') ??
      enemyBuildings[0];
    issueMoveOrder(
      wave,
      enemyTarget ? getBuildingCenterPx(enemyTarget, ts) : mapCenter,
      map,
      pathfinder
    );
  }

  return waveCounter + 1;
}
