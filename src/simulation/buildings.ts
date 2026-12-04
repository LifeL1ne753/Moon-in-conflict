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
  OwnerId,
  PlayerEconomy,
  TileCoord,
  TurretCombatMode,
  UnitEntity
} from '../types/game';
import {
  getBaseArtilleryConfig,
  initializeBaseArtilleryOnComplete,
  updateBaseArtilleryTimers
} from './baseArtillery';
import {
  allocateBuildingId,
  cleanupDestroyedBuilding,
  findFreeAdjacentTile,
  resetBuildingIdCounter,
  setFootprintBlocked
} from './buildingLifecycle';
import { validateBuildingPlacement } from './buildingPlacement';
import {
  completeBuildingUpgrade,
  getBuildingTotalInvestedFe
} from './buildingUpgrades';
import {
  canBuildingSwitchWeaponMode,
  computeBuildingMaxShield,
  getEffectiveUnitCost,
  hasEnergyShieldsUnlocked
} from './combatSystems';
import { canAfford, canAffordHe3, refundMetal, spendHe3, spendMetal } from './economy';
import { cleanupHarvesterFromDeposits } from './harvesterRouting';
import { isSwitchableTurret, updateReactorAndTurretTimers } from './reactorAndTurretMechanics';
import { createUnit, issueMoveOrder, rerouteUnitsBlockedByFootprint } from './units';

export {
  cleanupDestroyedBuilding,
  createDeployedMoonOutpost,
  createInitialHqBuildings,
  findFreeAdjacentTile,
  setFootprintBlocked
} from './buildingLifecycle';

let nextQueueItemId = 1;
const MAX_PRODUCTION_QUEUE = 6;

export function resetBuildingIdCounters(): void {
  resetBuildingIdCounter();
  nextQueueItemId = 1;
}

export interface BuildingUpdateCallbacks {
  onBuildingCompleted?: (building: BuildingEntity) => void;
  onBuildingUpgraded?: (building: BuildingEntity, newLevel: 1 | 2 | 3) => void;
  onBuildingSold?: (building: BuildingEntity, refundAmount: number) => void;
  onUnitSpawned?: (unit: UnitEntity, producer: BuildingEntity) => void;
  onEconomyDirty?: (owner: OwnerId) => void;
  onReactorOverclockEnded?: (building: BuildingEntity) => void;
  onTurretModeSwitched?: (building: BuildingEntity, newMode: TurretCombatMode) => void;
  onBaseArtilleryReady?: (building: BuildingEntity) => void;
}

/**
 * Platziert ein neues Gebäude (nach vollständiger Validierung), bucht Fe (und ggf. ³He) ab und startet die Bauzeit.
 */
export function placeBuilding(
  owner: OwnerId,
  buildingType: BuildingTypeId,
  topLeft: TileCoord,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economy: PlayerEconomy,
  otherPlanetBuildings: BuildingEntity[] = []
): { building: BuildingEntity | null; reason: string } {
  const allBuildings =
    otherPlanetBuildings.length > 0 ? [...buildings, ...otherPlanetBuildings] : buildings;
  const validation = validateBuildingPlacement(
    owner,
    buildingType,
    topLeft,
    map,
    buildings,
    units,
    economy,
    true,
    false,
    allBuildings
  );

  if (!validation.valid) {
    return { building: null, reason: validation.reason };
  }

  const def = getBuildingDefinition(buildingType);
  const cost = def.cost ?? 0;
  const costHe3 = def.costHe3 ?? 0;
  if (!canAfford(economy, cost, map.planet)) {
    const feLabel = map.planet === 'moon' ? 'Mond-Fe' : 'Fe';
    return { building: null, reason: `Nicht genug ${feLabel} (${cost} Fe benötigt)` };
  }
  if (costHe3 > 0 && !canAffordHe3(economy, costHe3, map.planet)) {
    return { building: null, reason: `Nicht genug ³He (${costHe3} ³He benötigt)` };
  }

  const moonBuildings = map.planet === 'moon' ? buildings : otherPlanetBuildings;
  if (cost > 0 && !spendMetal(economy, cost, map.planet)) {
    const feLabel = map.planet === 'moon' ? 'Mond-Fe' : 'Fe';
    return { building: null, reason: `Nicht genug ${feLabel} (${cost} Fe benötigt)` };
  }
  if (costHe3 > 0 && !spendHe3(economy, costHe3, map.planet, moonBuildings)) {
    if (cost > 0) refundMetal(economy, cost, map.planet);
    return { building: null, reason: `Nicht genug ³He (${costHe3} ³He benötigt)` };
  }

  const [w, h] = def.size;
  const id = allocateBuildingId();
  const footprint = makeFootprintAABB(topLeft, w, h);

  let zoneId: string | undefined;
  if (validation.createsOutpostZone) {
    zoneId = `outpost_zone_${id}`;
    map.zones.push(createRadarOutpostZone(zoneId, owner, id, topLeft, true, map.planet));
  }

  const building: BuildingEntity = {
    id,
    type: buildingType,
    owner,
    planet: map.planet,
    topLeft: { ...topLeft },
    widthTiles: w,
    heightTiles: h,
    footprint,
    hp: def.hp,
    maxHp: def.hp,
    shield: 0,
    maxShield: 0,
    status: 'constructing',
    level: 1,
    upgradingToLevel: null,
    upgradeProgressSec: 0,
    upgradeTimeSec: 0,
    extensions: [],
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
    sellingRemainingSec: null,
    attackCooldownSec: 0,
    turretAngle: -Math.PI * 0.25,
    isFiring: false,
    turretMode: isSwitchableTurret(buildingType)
      ? buildingType === 'turret_aa'
        ? 'air'
        : 'ground'
      : undefined,
    turretTargetMode: null,
    turretSwitchRemainingSec: 0,
    turretSwitchCooldownSec: 0,
    weaponMode: canBuildingSwitchWeaponMode({ type: buildingType } as BuildingEntity) ? 'kinetic' : undefined,
    weaponTargetMode: null,
    weaponSwitchRemainingSec: 0,
    weaponSwitchCooldownSec: 0,
    overclockRemainingSec: 0,
    overclockCooldownSec: 0,
    lastDamagedAtMs: -10000,
    lastAttackerUnitId: null,
    catapultTimerSec: 0,
    storedHe3: 0,
    artilleryPhase: buildingType === 'base_artillery' ? 'charging' : undefined,
    artilleryTimerSec:
      buildingType === 'base_artillery' ? getBaseArtilleryConfig().initialChargeSec : undefined,
    artilleryTotalSec:
      buildingType === 'base_artillery' ? getBaseArtilleryConfig().initialChargeSec : undefined
  };

  buildings.push(building);
  return { building, reason: 'Bau gestartet' };
}

/**
 * Aktualisiert Baufortschritt, Navigationsraster, Einheiten-Warteschlangen und Abriss-Countdowns
 * auf einem Planeten (unter Berücksichtigung des lokalen Planeten-Stromnetzes).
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
    const pEnergy = econ.planets[map.planet];
    const buildSpeedMult = pEnergy.buildSpeedMultiplier ?? (pEnergy.isLowPower ? 0.75 : 1.0);
    const prodSpeedMult = pEnergy.productionMultiplier ?? pEnergy.speedMultiplier;

    if (b.sellingRemainingSec !== null) {
      b.sellingRemainingSec -= dtSec;
      if (b.sellingRemainingSec <= 0) {
        completeSellBuilding(b, i, map, buildings, units, econ, callbacks);
        continue;
      }
    }

    if (b.status === 'constructing') {
      b.buildProgressSec += dtSec * buildSpeedMult;
      if (b.buildProgressSec >= b.buildTimeSec) {
        b.buildProgressSec = b.buildTimeSec;
        b.status = 'completed';
        if (hasEnergyShieldsUnlocked(econ)) {
          const ms = computeBuildingMaxShield(b.type, b.level ?? 1);
          b.maxShield = ms;
          b.shield = pEnergy.isLowPower ? 0 : ms;
        } else {
          b.maxShield = 0;
          b.shield = 0;
        }

        setFootprintBlocked(map, b.footprint, 2, b.owner);
        rerouteUnitsBlockedByFootprint(units, b.footprint, map, pathfinder, b.owner);

        if (b.isOutpostRadar && b.zoneId) {
          const zone = map.zones.find((z) => z.id === b.zoneId);
          if (zone) zone.pending = false;
        }

        if (getProducibleUnitsForBuilding(b.type).length > 0 && !b.rallyPoint) {
          const defaultTile = findFreeAdjacentTile(
            b.footprint,
            map,
            null,
            b.type === 'airfield' || b.type === 'spaceport'
          );
          if (defaultTile) {
            b.rallyPoint = {
              x: (defaultTile.tx + 0.5) * map.tileSize,
              y: (defaultTile.ty + 0.5) * map.tileSize
            };
          }
        }

        if (b.type === 'base_artillery') {
          initializeBaseArtilleryOnComplete(b);
        }

        callbacks.onEconomyDirty?.(b.owner);
        callbacks.onBuildingCompleted?.(b);
      }
      continue;
    }

    if (b.upgradingToLevel !== null) {
      b.upgradeProgressSec += dtSec * buildSpeedMult;
      if (b.upgradeProgressSec >= b.upgradeTimeSec) {
        const newLevel = completeBuildingUpgrade(b, econ);
        if (newLevel !== null) {
          callbacks.onEconomyDirty?.(b.owner);
          callbacks.onBuildingUpgraded?.(b, newLevel);
        }
      }
    }

    updateReactorAndTurretTimers(b, dtSec, callbacks);

    if (b.type === 'base_artillery') {
      updateBaseArtilleryTimers(dtSec, [b], callbacks.onBaseArtilleryReady);
    }

    if (b.productionQueue.length > 0) {
      const current = b.productionQueue[0];
      current.elapsedSec += dtSec * prodSpeedMult;

      if (current.elapsedSec >= current.totalTimeSec) {
        const unitDef = getUnitDefinition(current.unitType);
        const isAir = unitDef.domain === 'air';
        const spawnTile = findFreeAdjacentTile(b.footprint, map, b.rallyPoint, isAir);

        if (spawnTile) {
          b.productionQueue.shift();
          const spawnX = (spawnTile.tx + 0.5) * map.tileSize;
          const spawnY = (spawnTile.ty + 0.5) * map.tileSize;
          const unit = createUnit(
            current.unitType,
            b.owner,
            map.planet,
            spawnX,
            spawnY,
            0,
            hasEnergyShieldsUnlocked(econ)
          );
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
  const cost = getEffectiveUnitCost(unitType, economy);
  if (!spendMetal(economy, cost, building.planet)) {
    const feLabel = building.planet === 'moon' ? 'Mond-Fe' : 'Fe';
    return { ok: false, reason: `Nicht genug ${feLabel} (${cost} Fe benötigt)` };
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
  refundMetal(economy, removed.cost, building.planet);
  return true;
}

export function startOrCancelSellBuilding(
  building: BuildingEntity
): 'started' | 'cancelled' | 'blocked' {
  const def = getBuildingDefinition(building.type);
  if (!def.sellable) return 'blocked';

  if (building.sellingRemainingSec !== null) {
    building.sellingRemainingSec = null;
    return 'cancelled';
  }
  building.repairActive = false;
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
  const refund = Math.round(
    getBuildingTotalInvestedFe(building) * BUILDINGS_CONFIG.buildingRules.sellRefundRatio
  );
  refundMetal(economy, refund, building.planet);

  for (const item of building.productionQueue) {
    refundMetal(economy, item.cost, building.planet);
  }
  building.productionQueue = [];

  cleanupDestroyedBuilding(building, map);

  if (building.type === 'metal_refinery' && building.harvesterId !== null) {
    const hIdx = units.findIndex((u) => u.id === building.harvesterId);
    if (hIdx >= 0) {
      cleanupHarvesterFromDeposits(units[hIdx].id, map);
      units.splice(hIdx, 1);
    }
  }

  buildings.splice(indexInArray, 1);
  callbacks.onEconomyDirty?.(building.owner);
  callbacks.onBuildingSold?.(building, refund);
}
