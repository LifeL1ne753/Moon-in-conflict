import { getUnitDefinition } from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  GameMapData,
  OwnerId,
  PlayerEconomy,
  UnitEntity
} from '../types/game';
import { findFreeAdjacentTile } from './buildings';
import { recordOreDelivery, spendMetal } from './economy';
import {
  findBestDepositForRefinery,
  findBestDockTileForDeposit,
  findNearestDepositToUnit,
  findNearestOwnRefinery,
  requestHarvesterPath
} from './harvesterRouting';
import { createUnit, rotateToward } from './units';

export type OreDeliveredCallback = (
  refinery: BuildingEntity,
  amount: number,
  owner: OwnerId
) => void;

export const HARVESTER_STATE_LABELS: Record<string, string> = {
  SEEK_ORE: 'Sucht Erzquelle',
  MOVE_TO_ORE: 'Fährt zur Erzquelle',
  WAIT_FOR_SLOT: 'Wartet an Erzquelle',
  HARVEST: 'Baut Erz ab',
  RETURN_TO_REFINERY: 'Liefert zur Raffinerie',
  UNLOAD: 'Entlädt Metall'
};

/**
 * Erzeugt den autonomen Erzsammler einer Metall-Raffinerie auf einem freien Nachbarfeld.
 */
export function spawnHarvesterForRefinery(
  refinery: BuildingEntity,
  map: GameMapData,
  units: UnitEntity[]
): UnitEntity | null {
  const nearestDeposit = findBestDepositForRefinery(refinery, map);
  const hintWorld = nearestDeposit
    ? {
        x: (nearestDeposit.topLeft.tx + 1) * map.tileSize,
        y: (nearestDeposit.topLeft.ty + 1) * map.tileSize
      }
    : null;

  const spawnTile = findFreeAdjacentTile(refinery.footprint, map, hintWorld, false);
  if (!spawnTile) return null;

  const unit = createUnit(
    'ore_harvester',
    refinery.owner,
    'earth',
    (spawnTile.tx + 0.5) * map.tileSize,
    (spawnTile.ty + 0.5) * map.tileSize
  );

  unit.harvester = {
    homeRefineryId: refinery.id,
    state: 'SEEK_ORE',
    targetDepositId: null,
    targetRefineryId: refinery.id,
    harvestTimer: 0,
    unloadTimer: 0,
    cargoMetal: 0,
    cargoRatio: 0,
    pathPending: false,
    retryCooldown: 0
  };

  refinery.harvesterId = unit.id;
  refinery.harvesterRespawnActive = false;
  refinery.harvesterRespawnTimer = 0;
  units.push(unit);
  return unit;
}

/**
 * Aktualisiert alle autonomen Erzsammler (State Machine aus docs/07 Abschnitt 2.1)
 * sowie den automatischen Sammler-Nachbau an Metall-Raffinerien (inkl. Auto-Respawn-Toggle).
 */
export function updateHarvesters(
  dtSec: number,
  simTimeSec: number,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economies: Record<OwnerId, PlayerEconomy>,
  pathfinder: AStarPathfinder,
  onOreDelivered?: OreDeliveredCallback
): void {
  const harvDef = getUnitDefinition('ore_harvester');
  const unloadTimeSec = harvDef.unloadTimeSec ?? 1.0;
  const respawnCost = harvDef.respawnCost ?? 100;
  const respawnTimeSec = harvDef.respawnTimeSec ?? 12;

  // 1. Raffinerie Auto-Respawn prüfen (pausiert bei < 100 Metall oder deaktiviertem Toggle)
  for (const b of buildings) {
    if (b.type !== 'metal_refinery' || b.status !== 'completed') continue;

    const hasAliveHarvester = b.harvesterId !== null && units.some((u) => u.id === b.harvesterId);
    if (hasAliveHarvester) {
      b.harvesterRespawnActive = false;
      b.harvesterRespawnTimer = 0;
      continue;
    }

    b.harvesterId = null;
    if (!b.autoRespawnEnabled) {
      b.harvesterRespawnActive = false;
      continue;
    }

    const econ = economies[b.owner];
    if (econ.metal < respawnCost) {
      b.harvesterRespawnActive = false;
      continue;
    }

    b.harvesterRespawnActive = true;
    b.harvesterRespawnTimer += dtSec * econ.planets.earth.speedMultiplier;

    if (b.harvesterRespawnTimer >= respawnTimeSec && spendMetal(econ, respawnCost)) {
      const spawned = spawnHarvesterForRefinery(b, map, units);
      if (!spawned) {
        econ.metal += respawnCost;
        b.harvesterRespawnTimer = respawnTimeSec - 0.5;
      }
    }
  }

  // 2. Verwaiste Belegungen an Erzquellen aufräumen
  for (const dep of map.oreDeposits) {
    if (dep.occupiedByHarvesterId === null) continue;
    const holder = units.find((u) => u.id === dep.occupiedByHarvesterId);
    if (
      !holder?.harvester ||
      holder.harvester.state !== 'HARVEST' ||
      holder.harvester.targetDepositId !== dep.id
    ) {
      dep.occupiedByHarvesterId = null;
    }
  }

  // 3. Zustandsmaschine jedes einzelnen Erzsammlers
  for (const unit of units) {
    if (unit.type !== 'ore_harvester' || !unit.harvester) continue;
    stepHarvesterFsm(
      unit,
      dtSec,
      simTimeSec,
      unloadTimeSec,
      map,
      buildings,
      economies,
      pathfinder,
      onOreDelivered
    );
  }
}

function stepHarvesterFsm(
  unit: UnitEntity,
  dtSec: number,
  simTimeSec: number,
  unloadTimeSec: number,
  map: GameMapData,
  buildings: BuildingEntity[],
  economies: Record<OwnerId, PlayerEconomy>,
  pathfinder: AStarPathfinder,
  onOreDelivered?: OreDeliveredCallback
): void {
  const h = unit.harvester!;
  if (h.retryCooldown > 0) h.retryCooldown = Math.max(0, h.retryCooldown - dtSec);

  switch (h.state) {
    case 'SEEK_ORE': {
      if (h.retryCooldown > 0 || h.pathPending) return;
      const refBuilding =
        buildings.find(
          (b) =>
            b.id === h.homeRefineryId && b.type === 'metal_refinery' && b.status === 'completed'
        ) ?? findNearestOwnRefinery(unit, buildings, map.tileSize);

      const deposit = refBuilding
        ? findBestDepositForRefinery(refBuilding, map)
        : findNearestDepositToUnit(unit, map);

      if (!deposit) {
        h.retryCooldown = 1.5;
        return;
      }

      h.targetDepositId = deposit.id;
      const dockTile = findBestDockTileForDeposit(deposit, unit, map);
      if (!dockTile) {
        h.retryCooldown = 1.0;
        return;
      }

      h.pathPending = true;
      h.state = 'MOVE_TO_ORE';
      requestHarvesterPath(unit, dockTile, map, pathfinder);
      return;
    }

    case 'MOVE_TO_ORE': {
      if (h.pathPending) return;
      const deposit = map.oreDeposits.find((d) => d.id === h.targetDepositId);
      if (!deposit) {
        h.state = 'SEEK_ORE';
        return;
      }

      const depCenterX = (deposit.topLeft.tx + 1) * map.tileSize;
      const depCenterY = (deposit.topLeft.ty + 1) * map.tileSize;
      const distTiles = Math.hypot(unit.x - depCenterX, unit.y - depCenterY) / map.tileSize;

      if (unit.path.length === 0) {
        if (distTiles <= 2.65) {
          if (deposit.occupiedByHarvesterId === null || deposit.occupiedByHarvesterId === unit.id) {
            deposit.occupiedByHarvesterId = unit.id;
            h.harvestTimer = 0;
            h.state = 'HARVEST';
          } else {
            h.state = 'WAIT_FOR_SLOT';
          }
        } else if (h.retryCooldown <= 0) {
          const dockTile = findBestDockTileForDeposit(deposit, unit, map);
          if (dockTile) {
            h.pathPending = true;
            requestHarvesterPath(unit, dockTile, map, pathfinder);
          } else {
            h.retryCooldown = 1.0;
          }
        }
      }
      return;
    }

    case 'WAIT_FOR_SLOT': {
      const deposit = map.oreDeposits.find((d) => d.id === h.targetDepositId);
      if (!deposit) {
        h.state = 'SEEK_ORE';
        return;
      }
      const depCenterX = (deposit.topLeft.tx + 1) * map.tileSize;
      const depCenterY = (deposit.topLeft.ty + 1) * map.tileSize;
      unit.angle = rotateToward(
        unit.angle,
        Math.atan2(depCenterY - unit.y, depCenterX - unit.x),
        dtSec * 5.0
      );

      if (deposit.occupiedByHarvesterId === null) {
        deposit.occupiedByHarvesterId = unit.id;
        h.harvestTimer = 0;
        h.state = 'HARVEST';
      }
      return;
    }

    case 'HARVEST': {
      const deposit = map.oreDeposits.find((d) => d.id === h.targetDepositId);
      if (!deposit) {
        h.state = 'SEEK_ORE';
        return;
      }
      deposit.occupiedByHarvesterId = unit.id;
      const depCenterX = (deposit.topLeft.tx + 1) * map.tileSize;
      const depCenterY = (deposit.topLeft.ty + 1) * map.tileSize;
      unit.angle = rotateToward(
        unit.angle,
        Math.atan2(depCenterY - unit.y, depCenterX - unit.x),
        dtSec * 5.5
      );

      h.harvestTimer += dtSec;
      h.cargoRatio = Math.min(1, h.harvestTimer / Math.max(0.5, deposit.harvestTimeSec));

      if (h.harvestTimer >= deposit.harvestTimeSec) {
        h.cargoMetal = deposit.payloadMetal;
        h.cargoRatio = 1;
        deposit.occupiedByHarvesterId = null;
        h.state = 'RETURN_TO_REFINERY';
        h.targetRefineryId = null;
        h.retryCooldown = 0;
      }
      return;
    }

    case 'RETURN_TO_REFINERY': {
      if (h.pathPending) return;
      let targetRef = buildings.find(
        (b) =>
          b.id === h.targetRefineryId &&
          b.owner === unit.owner &&
          b.type === 'metal_refinery' &&
          b.status === 'completed'
      );

      if (!targetRef) {
        targetRef = findNearestOwnRefinery(unit, buildings, map.tileSize);
        if (!targetRef) {
          h.retryCooldown = 1.0;
          return;
        }
        h.targetRefineryId = targetRef.id;
      }

      const refCenterX = (targetRef.footprint.minX + targetRef.footprint.maxX + 1) * 0.5 * map.tileSize;
      const refCenterY = (targetRef.footprint.minY + targetRef.footprint.maxY + 1) * 0.5 * map.tileSize;
      const distTiles = Math.hypot(unit.x - refCenterX, unit.y - refCenterY) / map.tileSize;

      if (unit.path.length === 0) {
        if (distTiles <= 2.65) {
          h.unloadTimer = 0;
          h.state = 'UNLOAD';
        } else if (h.retryCooldown <= 0) {
          const dockTile = findFreeAdjacentTile(
            targetRef.footprint,
            map,
            { x: unit.x, y: unit.y },
            false
          );
          if (dockTile) {
            h.pathPending = true;
            requestHarvesterPath(unit, dockTile, map, pathfinder);
          } else {
            h.retryCooldown = 1.0;
          }
        }
      }
      return;
    }

    case 'UNLOAD': {
      const targetRef = buildings.find(
        (b) =>
          b.id === h.targetRefineryId &&
          b.owner === unit.owner &&
          b.type === 'metal_refinery' &&
          b.status === 'completed'
      );
      if (!targetRef) {
        h.state = 'RETURN_TO_REFINERY';
        h.targetRefineryId = null;
        return;
      }

      const refCenterX = (targetRef.footprint.minX + targetRef.footprint.maxX + 1) * 0.5 * map.tileSize;
      const refCenterY = (targetRef.footprint.minY + targetRef.footprint.maxY + 1) * 0.5 * map.tileSize;
      unit.angle = rotateToward(
        unit.angle,
        Math.atan2(refCenterY - unit.y, refCenterX - unit.x),
        dtSec * 6.0
      );

      h.unloadTimer += dtSec;
      h.cargoRatio = Math.max(0, 1 - h.unloadTimer / Math.max(0.2, unloadTimeSec));

      if (h.unloadTimer >= unloadTimeSec) {
        const delivered = h.cargoMetal;
        if (delivered > 0) {
          recordOreDelivery(economies[unit.owner], delivered, simTimeSec);
          onOreDelivered?.(targetRef, delivered, unit.owner);
        }
        h.cargoMetal = 0;
        h.cargoRatio = 0;
        h.targetDepositId = null;
        h.state = 'SEEK_ORE';
        h.retryCooldown = 0.15;
      }
    }
  }
}
