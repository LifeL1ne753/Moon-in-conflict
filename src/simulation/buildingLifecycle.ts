import { getBuildingDefinition } from '../config';
import { createHqBuildZone, makeFootprintAABB } from '../map/zones';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  GameMapData,
  GridAABB,
  OwnerId,
  TileCoord,
  UnitEntity,
  Vec2
} from '../types/game';
import { rerouteUnitsBlockedByFootprint } from './units';
import { getTeamCode } from './teams';

let nextBuildingId = 1;

export function allocateBuildingId(): number {
  return nextBuildingId++;
}

export function resetBuildingIdCounter(): void {
  nextBuildingId = 1;
}

/**
 * Erzeugt die Start-Hauptquartiere (3×3) aus map.hqs als reguläre fertige Gebäude-Entitäten.
 */
export function createInitialHqBuildings(map: GameMapData): BuildingEntity[] {
  const hqDef = getBuildingDefinition('hq');
  return map.hqs.map((hq) => ({
    id: allocateBuildingId(),
    type: 'hq',
    owner: hq.owner,
    planet: map.planet,
    topLeft: { tx: hq.footprint.minX, ty: hq.footprint.minY },
    widthTiles: hqDef.size[0],
    heightTiles: hqDef.size[1],
    footprint: { ...hq.footprint },
    hp: hqDef.hp,
    maxHp: hqDef.hp,
    shield: 0,
    maxShield: 0,
    status: 'completed',
    level: 1,
    upgradingToLevel: null,
    upgradeProgressSec: 0,
    upgradeTimeSec: 0,
    extensions: [],
    buildProgressSec: 0,
    buildTimeSec: 0,
    zoneId: hq.buildZone.id,
    productionQueue: [],
    rallyPoint: null,
    harvesterId: null,
    autoRespawnEnabled: false,
    harvesterRespawnTimer: 0,
    harvesterRespawnActive: false,
    sellingRemainingSec: null,
    attackCooldownSec: 0,
    turretAngle: -Math.PI * 0.25,
    isFiring: false,
    lastDamagedAtMs: -10000,
    lastAttackerUnitId: null,
    catapultTimerSec: 0,
    storedHe3: 0
  }));
}

/**
 * Erstellt einen entfalteten Mond-Außenposten (3×3) inklusive 41×41 Mond-Bauzone auf der Mond-Karte.
 */
export function createDeployedMoonOutpost(
  owner: OwnerId,
  topLeft: TileCoord,
  moonMap: GameMapData,
  moonBuildings: BuildingEntity[],
  moonUnits: UnitEntity[],
  pathfinder: AStarPathfinder,
  shieldsUnlocked = false
): BuildingEntity {
  const outpostDef = getBuildingDefinition('moon_outpost');
  const maxShield = shieldsUnlocked ? (outpostDef.shield ?? 0) : 0;
  const id = allocateBuildingId();
  const footprint = makeFootprintAABB(topLeft, outpostDef.size[0], outpostDef.size[1]);
  const centerTx = topLeft.tx + 1;
  const centerTy = topLeft.ty + 1;
  const zoneId = `moon_outpost_zone_${owner}_${id}`;
  const buildZone = createHqBuildZone(zoneId, owner, centerTx, centerTy);

  moonMap.zones.push(buildZone);
  moonMap.hqs.push({
    id: `moon_outpost_${owner}_${id}`,
    owner,
    centerTile: { tx: centerTx, ty: centerTy },
    footprint,
    buildZone
  });

  setFootprintBlocked(moonMap, footprint, 2, owner);
  rerouteUnitsBlockedByFootprint(moonUnits, footprint, moonMap, pathfinder, owner);

  const outpost: BuildingEntity = {
    id,
    type: 'moon_outpost',
    owner,
    planet: 'moon',
    topLeft: { ...topLeft },
    widthTiles: outpostDef.size[0],
    heightTiles: outpostDef.size[1],
    footprint,
    hp: outpostDef.hp,
    maxHp: outpostDef.hp,
    shield: maxShield,
    maxShield,
    status: 'completed',
    level: 1,
    upgradingToLevel: null,
    upgradeProgressSec: 0,
    upgradeTimeSec: 0,
    extensions: [],
    buildProgressSec: 0,
    buildTimeSec: 0,
    zoneId,
    productionQueue: [],
    rallyPoint: null,
    harvesterId: null,
    autoRespawnEnabled: false,
    harvesterRespawnTimer: 0,
    harvesterRespawnActive: false,
    sellingRemainingSec: null,
    attackCooldownSec: 0,
    turretAngle: -Math.PI * 0.25,
    isFiring: false,
    lastDamagedAtMs: -10000,
    lastAttackerUnitId: null,
    catapultTimerSec: 0,
    storedHe3: 0
  };
  moonBuildings.push(outpost);
  return outpost;
}

/**
 * Bereinigt Navigationsraster und Bauzonen nach Zerstörung oder Abriss eines Gebäudes.
 */
export function cleanupDestroyedBuilding(building: BuildingEntity, map: GameMapData): void {
  if (building.status === 'completed') {
    setFootprintBlocked(map, building.footprint, 0);
  }
  const isCommandBase = building.type === 'hq' || building.type === 'moon_outpost';
  if (building.zoneId && (building.isOutpostRadar || isCommandBase)) {
    const zIdx = map.zones.findIndex((z) => z.id === building.zoneId);
    if (zIdx >= 0) map.zones.splice(zIdx, 1);
  }
  if (isCommandBase) {
    const hIdx = map.hqs.findIndex(
      (h) =>
        h.owner === building.owner &&
        h.footprint.minX === building.footprint.minX &&
        h.footprint.minY === building.footprint.minY
    );
    if (hIdx >= 0) map.hqs.splice(hIdx, 1);
  }
}

export function setFootprintBlocked(
  map: GameMapData,
  footprint: GridAABB,
  value: 0 | 2,
  owner?: OwnerId
): void {
  const ownerCode = value === 0 || !owner ? 0 : getTeamCode(owner);
  for (let ty = footprint.minY; ty <= footprint.maxY; ty++) {
    for (let tx = footprint.minX; tx <= footprint.maxX; tx++) {
      if (tx >= 0 && tx < map.cols && ty >= 0 && ty < map.rows) {
        const idx = ty * map.cols + tx;
        map.blocked[idx] = value;
        map.buildingOwner[idx] = ownerCode;
      }
    }
  }
}

export function findFreeAdjacentTile(
  footprint: GridAABB,
  map: GameMapData,
  targetWorld: Vec2 | null,
  allowBlockedForAir: boolean
): TileCoord | null {
  const candidates: TileCoord[] = [];
  const minX = footprint.minX - 1;
  const maxX = footprint.maxX + 1;
  const minY = footprint.minY - 1;
  const maxY = footprint.maxY + 1;

  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const onRing = tx === minX || tx === maxX || ty === minY || ty === maxY;
      if (!onRing) continue;
      if (tx < 0 || tx >= map.cols || ty < 0 || ty >= map.rows) continue;
      if (!allowBlockedForAir && map.blocked[ty * map.cols + tx] !== 0) continue;
      candidates.push({ tx, ty });
    }
  }

  if (candidates.length === 0) return null;

  const refX = targetWorld
    ? targetWorld.x / map.tileSize
    : (footprint.minX + footprint.maxX + 1) * 0.5 + 1.5;
  const refY = targetWorld ? targetWorld.y / map.tileSize : footprint.maxY + 1.5;

  candidates.sort((a, b) => {
    const da = Math.hypot(a.tx + 0.5 - refX, a.ty + 0.5 - refY);
    const db = Math.hypot(b.tx + 0.5 - refX, b.ty + 0.5 - refY);
    return da - db;
  });

  return candidates[0];
}
