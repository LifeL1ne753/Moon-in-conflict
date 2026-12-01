import {
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  type BuildingTypeId,
  type UnitTypeId
} from '../config';
import { createRadarOutpostZone, makeFootprintAABB } from '../map/zones';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  GameMapData,
  GridAABB,
  OwnerId,
  PlayerEconomy,
  TileCoord,
  UnitEntity,
  Vec2
} from '../types/game';
import { validateBuildingPlacement } from './buildingPlacement';
import { recalculateEconomyStats, refundMetal, spendMetal } from './economy';
import { createUnit, issueMoveOrder, rerouteUnitsBlockedByFootprint } from './units';

let nextBuildingId = 1;
let nextQueueItemId = 1;
const MAX_PRODUCTION_QUEUE = 6;

export interface BuildingUpdateCallbacks {
  onBuildingCompleted?: (building: BuildingEntity) => void;
  onBuildingSold?: (building: BuildingEntity, refundAmount: number) => void;
  onUnitSpawned?: (unit: UnitEntity, producer: BuildingEntity) => void;
}

/**
 * Erzeugt die Start-Hauptquartiere (3×3) aus map.hqs als reguläre fertige Gebäude-Entitäten.
 */
export function createInitialHqBuildings(map: GameMapData): BuildingEntity[] {
  const hqDef = getBuildingDefinition('hq');
  return map.hqs.map((hq) => ({
    id: nextBuildingId++,
    type: 'hq',
    owner: hq.owner,
    topLeft: { tx: hq.footprint.minX, ty: hq.footprint.minY },
    widthTiles: hqDef.size[0],
    heightTiles: hqDef.size[1],
    footprint: { ...hq.footprint },
    hp: hqDef.hp,
    maxHp: hqDef.hp,
    status: 'completed',
    buildProgressSec: 0,
    buildTimeSec: 0,
    zoneId: hq.buildZone.id,
    productionQueue: [],
    rallyPoint: null,
    harvesterId: null,
    autoRespawnEnabled: false,
    harvesterRespawnTimer: 0,
    harvesterRespawnActive: false,
    sellingRemainingSec: null
  }));
}

/**
 * Platziert ein neues Gebäude (nach vollständiger Validierung), bucht Metall ab und
 * startet die Bauzeit. Das A*-Navigationsraster wird beim Fertigstellen sofort aktualisiert.
 */
export function placeBuilding(
  owner: OwnerId,
  buildingType: BuildingTypeId,
  topLeft: TileCoord,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economy: PlayerEconomy
): { building: BuildingEntity | null; reason: string } {
  const validation = validateBuildingPlacement(
    owner,
    buildingType,
    topLeft,
    map,
    buildings,
    units,
    economy,
    true
  );

  if (!validation.valid) {
    return { building: null, reason: validation.reason };
  }

  const def = getBuildingDefinition(buildingType);
  const cost = def.cost ?? 0;
  if (!spendMetal(economy, cost)) {
    return { building: null, reason: `Nicht genug Metall (${cost} benötigt)` };
  }

  const [w, h] = def.size;
  const id = nextBuildingId++;
  const footprint = makeFootprintAABB(topLeft, w, h);

  let zoneId: string | undefined;
  if (validation.createsOutpostZone) {
    zoneId = `outpost_zone_${id}`;
    // Reserviert die 12×12-AABB sofort gegen Überschneidung (wird bei Fertigstellung für Raffinerien aktiv)
    map.zones.push(createRadarOutpostZone(zoneId, owner, id, topLeft, true));
  }

  const building: BuildingEntity = {
    id,
    type: buildingType,
    owner,
    topLeft: { ...topLeft },
    widthTiles: w,
    heightTiles: h,
    footprint,
    hp: def.hp,
    maxHp: def.hp,
    status: 'constructing',
    buildProgressSec: 0,
    buildTimeSec: def.buildTime ?? 10,
    zoneId,
    isOutpostRadar: validation.createsOutpostZone,
    productionQueue: [],
    rallyPoint: null,
    harvesterId: null,
    autoRespawnEnabled: def.harvesterAutoRespawnDefault ?? true,
    harvesterRespawnTimer: 0,
    harvesterRespawnActive: false,
    sellingRemainingSec: null
  };

  buildings.push(building);
  return { building, reason: 'Bau gestartet' };
}

/**
 * Aktualisiert Baufortschritt, Navigationsraster bei Fertigstellung, Einheiten-Warteschlangen
 * und Verkaufs-Countdowns aller Gebäude.
 */
export function updateBuildings(
  dtSec: number,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economies: Record<OwnerId, PlayerEconomy>,
  pathfinder: AStarPathfinder,
  callbacks: BuildingUpdateCallbacks = {}
): void {
  for (let i = buildings.length - 1; i >= 0; i--) {
    const b = buildings[i];
    const econ = economies[b.owner];

    // 1. Verkaufs-Countdown (3 s Bestätigung -> 50 % Metall-Rückerstattung)
    if (b.sellingRemainingSec !== null) {
      b.sellingRemainingSec -= dtSec;
      if (b.sellingRemainingSec <= 0) {
        completeSellBuilding(b, i, map, buildings, units, econ, callbacks);
        continue;
      }
    }

    // 2. Baufortschritt (verlangsamt um -50 % bei Energiemangel)
    if (b.status === 'constructing') {
      b.buildProgressSec += dtSec * econ.speedMultiplier;
      if (b.buildProgressSec >= b.buildTimeSec) {
        b.buildProgressSec = b.buildTimeSec;
        b.status = 'completed';

        // Sofortige Aktualisierung des A*-Navigationsrasters!
        setFootprintBlocked(map, b.footprint, 2);
        rerouteUnitsBlockedByFootprint(units, b.footprint, map, pathfinder);

        // Radar-Außenposten-Zone für Raffinerien freischalten
        if (b.isOutpostRadar && b.zoneId) {
          const zone = map.zones.find((z) => z.id === b.zoneId);
          if (zone) zone.pending = false;
        }

        // Standard-Sammelpunkt für Produktionsgebäude (südlich/östlich)
        if (getProducibleUnitsForBuilding(b.type).length > 0 && !b.rallyPoint) {
          const defaultTile = findFreeAdjacentTile(b.footprint, map, null, false);
          if (defaultTile) {
            b.rallyPoint = {
              x: (defaultTile.tx + 0.5) * map.tileSize,
              y: (defaultTile.ty + 0.5) * map.tileSize
            };
          }
        }

        recalculateEconomyStats(econ, buildings);
        callbacks.onBuildingCompleted?.(b);
      }
      continue;
    }

    // 3. Einheitenproduktion (Warteschlange mit Low-Power-Multiplikator)
    if (b.productionQueue.length > 0) {
      const current = b.productionQueue[0];
      current.elapsedSec += dtSec * econ.speedMultiplier;

      if (current.elapsedSec >= current.totalTimeSec) {
        const unitDef = getUnitDefinition(current.unitType);
        const isAir = unitDef.domain === 'air';
        const spawnTile = findFreeAdjacentTile(b.footprint, map, b.rallyPoint, isAir);

        if (spawnTile) {
          b.productionQueue.shift();
          const spawnX = (spawnTile.tx + 0.5) * map.tileSize;
          const spawnY = (spawnTile.ty + 0.5) * map.tileSize;
          const unit = createUnit(current.unitType, b.owner, spawnX, spawnY);
          units.push(unit);

          if (b.rallyPoint) {
            const distToRally = Math.hypot(b.rallyPoint.x - spawnX, b.rallyPoint.y - spawnY);
            if (distToRally > map.tileSize * 0.65) {
              issueMoveOrder([unit], b.rallyPoint, map, pathfinder);
            }
          }

          callbacks.onUnitSpawned?.(unit, b);
        }
      }
    }
  }
}

export function enqueueUnitProduction(
  building: BuildingEntity,
  unitType: UnitTypeId,
  economy: PlayerEconomy
): { ok: boolean; reason: string } {
  if (building.status !== 'completed') {
    return { ok: false, reason: 'Gebäude befindet sich noch im Bau' };
  }
  const allowed = getProducibleUnitsForBuilding(building.type);
  if (!allowed.includes(unitType)) {
    return { ok: false, reason: 'Einheit wird von diesem Gebäude nicht produziert' };
  }
  if (building.productionQueue.length >= MAX_PRODUCTION_QUEUE) {
    return { ok: false, reason: `Warteschlange voll (max. ${MAX_PRODUCTION_QUEUE})` };
  }
  const def = getUnitDefinition(unitType);
  const cost = def.cost ?? 0;
  if (!spendMetal(economy, cost)) {
    return { ok: false, reason: `Nicht genug Metall (${cost} benötigt)` };
  }

  building.productionQueue.push({
    id: nextQueueItemId++,
    unitType,
    totalTimeSec: def.buildTime ?? 10,
    elapsedSec: 0,
    cost
  });

  return { ok: true, reason: 'In Warteschlange eingereiht' };
}

export function cancelQueuedUnit(
  building: BuildingEntity,
  queueIndex: number,
  economy: PlayerEconomy
): boolean {
  if (queueIndex < 0 || queueIndex >= building.productionQueue.length) return false;
  const [removed] = building.productionQueue.splice(queueIndex, 1);
  refundMetal(economy, removed.cost);
  return true;
}

export function startOrCancelSellBuilding(building: BuildingEntity): 'started' | 'cancelled' | 'blocked' {
  const def = getBuildingDefinition(building.type);
  if (!def.sellable) return 'blocked';

  if (building.sellingRemainingSec !== null) {
    building.sellingRemainingSec = null;
    return 'cancelled';
  }
  building.sellingRemainingSec = BUILDINGS_CONFIG.buildingRules.sellConfirmSec;
  return 'started';
}

function completeSellBuilding(
  building: BuildingEntity,
  indexInArray: number,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economy: PlayerEconomy,
  callbacks: BuildingUpdateCallbacks
): void {
  const def = getBuildingDefinition(building.type);
  const refund = Math.round((def.cost ?? 0) * BUILDINGS_CONFIG.buildingRules.sellRefundRatio);
  refundMetal(economy, refund);

  // Offene Produktions-Warteschlange voll erstatten
  for (const item of building.productionQueue) {
    refundMetal(economy, item.cost);
  }
  building.productionQueue = [];

  // Navigationsraster wieder freigeben
  if (building.status === 'completed') {
    setFootprintBlocked(map, building.footprint, 0);
  }

  // Radar-Außenposten-Zone entfernen (Raffinerien bleiben gemäß docs/03 stehen!)
  if (building.zoneId && building.isOutpostRadar) {
    const zIdx = map.zones.findIndex((z) => z.id === building.zoneId);
    if (zIdx >= 0) map.zones.splice(zIdx, 1);
  }

  // Bei Abriss einer Metall-Raffinerie zugehörigen Erzsammler entfernen (docs/03 Abschnitt 0.4)
  if (building.type === 'metal_refinery' && building.harvesterId !== null) {
    const hIdx = units.findIndex((u) => u.id === building.harvesterId);
    if (hIdx >= 0) {
      const harv = units[hIdx];
      for (const dep of map.oreDeposits) {
        if (dep.occupiedByHarvesterId === harv.id) {
          dep.occupiedByHarvesterId = null;
        }
      }
      units.splice(hIdx, 1);
    }
  }

  buildings.splice(indexInArray, 1);
  recalculateEconomyStats(economy, buildings);
  callbacks.onBuildingSold?.(building, refund);
}

export function setFootprintBlocked(map: GameMapData, footprint: GridAABB, value: 0 | 2): void {
  for (let ty = footprint.minY; ty <= footprint.maxY; ty++) {
    for (let tx = footprint.minX; tx <= footprint.maxX; tx++) {
      if (tx >= 0 && tx < map.cols && ty >= 0 && ty < map.rows) {
        map.blocked[ty * map.cols + tx] = value;
      }
    }
  }
}

/**
 * Sucht ein freies Nachbarfeld rund um eine Gebäude-Grundfläche (bevorzugt Richtung Zielpunkt).
 */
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
  const refY = targetWorld
    ? targetWorld.y / map.tileSize
    : footprint.maxY + 1.5;

  candidates.sort((a, b) => {
    const da = Math.hypot(a.tx + 0.5 - refX, a.ty + 0.5 - refY);
    const db = Math.hypot(b.tx + 0.5 - refX, b.ty + 0.5 - refY);
    return da - db;
  });

  return candidates[0];
}
