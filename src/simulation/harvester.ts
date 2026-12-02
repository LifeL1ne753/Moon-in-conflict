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
import { recordOreDelivery } from './economy';
import { updateRefineryAutoRespawn } from './harvesterRespawn';
import {
  countAssignedHarvesters,
  findBestDepositForRefinery,
  findBestDockTileForDeposit,
  findNearestDepositToUnit,
  findNearestOwnRefinery,
  findQueueWaitTileForDeposit,
  getMaxAssignedHarvestersPerDeposit,
  requestHarvesterPath,
  syncDepositAssignments
} from './harvesterRouting';
import { rotateToward } from './units';

export { cleanupHarvesterFromDeposits } from './harvesterRouting';
export { spawnHarvesterForRefinery } from './harvesterRespawn';

export type OreDeliveredCallback = (
  refinery: BuildingEntity,
  amount: number,
  owner: OwnerId
) => void;

export const HARVESTER_STATE_LABELS: Record<string, string> = {
  SEEK_ORE: 'Sucht Erzquelle',
  MOVE_TO_ORE: 'Fährt zur Erzquelle',
  WAIT_FOR_SLOT: 'Wartet in Warteschlange',
  HARVEST: 'Baut Erz ab',
  RETURN_TO_REFINERY: 'Liefert zur Raffinerie',
  UNLOAD: 'Entlädt Metall'
};

/**
 * Aktualisiert alle autonomen Erzsammler (max. 1 aktiv + max. 2 in Warteschlange pro Quelle,
 * automatische Umleitung ab dem 4. Sammler) sowie den Auto-Respawn an Raffinerien.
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
  const unloadTimeSec = getUnitDefinition('ore_harvester').unloadTimeSec ?? 1.0;

  updateRefineryAutoRespawn(dtSec, map, buildings, units, economies);
  syncDepositAssignments(map, units);

  for (const unit of units) {
    if (unit.type !== 'ore_harvester' || !unit.harvester) continue;
    stepHarvesterFsm(
      unit,
      dtSec,
      simTimeSec,
      unloadTimeSec,
      map,
      buildings,
      units,
      economies,
      pathfinder,
      onOreDelivered
    );
  }

  syncDepositAssignments(map, units);
}

function stepHarvesterFsm(
  unit: UnitEntity,
  dtSec: number,
  simTimeSec: number,
  unloadTimeSec: number,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economies: Record<OwnerId, PlayerEconomy>,
  pathfinder: AStarPathfinder,
  onOreDelivered?: OreDeliveredCallback
): void {
  const h = unit.harvester!;
  if (h.retryCooldown > 0) h.retryCooldown = Math.max(0, h.retryCooldown - dtSec);

  const maxAssigned = getMaxAssignedHarvestersPerDeposit();
  const homeRef =
    buildings.find(
      (b) => b.id === h.homeRefineryId && b.type === 'metal_refinery' && b.status === 'completed'
    ) ?? findNearestOwnRefinery(unit, buildings, map.tileSize);

  switch (h.state) {
    case 'SEEK_ORE': {
      if (h.retryCooldown > 0 || h.pathPending) return;

      const deposit = homeRef
        ? findBestDepositForRefinery(homeRef, map, units, unit.id)
        : findNearestDepositToUnit(unit, map, units);

      if (!deposit) {
        // Alle erreichbaren Erzquellen sind voll (3/3): an der Raffinerie warten
        h.targetDepositId = null;
        h.waitingAtRefinery = true;
        h.retryCooldown = 1.2;
        if (homeRef && unit.path.length === 0) {
          const refCx = (homeRef.footprint.minX + homeRef.footprint.maxX + 1) * 0.5 * map.tileSize;
          const refCy = (homeRef.footprint.minY + homeRef.footprint.maxY + 1) * 0.5 * map.tileSize;
          if (Math.hypot(unit.x - refCx, unit.y - refCy) / map.tileSize > 3.2) {
            const parkTile = findFreeAdjacentTile(homeRef.footprint, map, { x: unit.x, y: unit.y }, false);
            if (parkTile) {
              h.pathPending = true;
              requestHarvesterPath(unit, parkTile, map, pathfinder);
            }
          }
        }
        return;
      }

      h.waitingAtRefinery = false;
      h.targetDepositId = deposit.id;
      const dockTile = findBestDockTileForDeposit(deposit, unit, map);
      if (!dockTile) {
        h.targetDepositId = null;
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
        h.targetDepositId = null;
        h.state = 'SEEK_ORE';
        return;
      }

      // Sicherheits-Check: Falls Quelle inzwischen überbelegt ist (> 3), sofort umleiten
      if (
        deposit.occupiedByHarvesterId !== unit.id &&
        countAssignedHarvesters(deposit.id, units, unit.id) >= maxAssigned
      ) {
        h.targetDepositId = null;
        unit.path = [];
        h.state = 'SEEK_ORE';
        h.retryCooldown = 0.2;
        return;
      }

      const depCx = (deposit.topLeft.tx + 1) * map.tileSize;
      const depCy = (deposit.topLeft.ty + 1) * map.tileSize;
      const distTiles = Math.hypot(unit.x - depCx, unit.y - depCy) / map.tileSize;

      // Frühzeitig in die Warteschlange einreihen, sobald die Quelle besetzt und nahe ist
      const canTakeActiveSlot =
        deposit.occupiedByHarvesterId === unit.id ||
        (deposit.occupiedByHarvesterId === null &&
          (deposit.queuedHarvesterIds.length === 0 || deposit.queuedHarvesterIds[0] === unit.id));

      if (!canTakeActiveSlot && distTiles <= 4.2) {
        if (!deposit.queuedHarvesterIds.includes(unit.id)) {
          deposit.queuedHarvesterIds.push(unit.id);
        }
        unit.path = [];
        h.state = 'WAIT_FOR_SLOT';
        return;
      }

      if (unit.path.length === 0) {
        if (distTiles <= 2.65) {
          if (canTakeActiveSlot) {
            deposit.occupiedByHarvesterId = unit.id;
            const qIdx = deposit.queuedHarvesterIds.indexOf(unit.id);
            if (qIdx >= 0) deposit.queuedHarvesterIds.splice(qIdx, 1);
            h.harvestTimer = 0;
            h.state = 'HARVEST';
          } else {
            if (!deposit.queuedHarvesterIds.includes(unit.id)) {
              deposit.queuedHarvesterIds.push(unit.id);
            }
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
        h.targetDepositId = null;
        h.state = 'SEEK_ORE';
        return;
      }

      if (!deposit.queuedHarvesterIds.includes(unit.id)) {
        if (deposit.queuedHarvesterIds.length >= maxAssigned - 1) {
          h.targetDepositId = null;
          unit.path = [];
          h.state = 'SEEK_ORE';
          h.retryCooldown = 0.25;
          return;
        }
        deposit.queuedHarvesterIds.push(unit.id);
      }

      const queueIndex = deposit.queuedHarvesterIds.indexOf(unit.id);
      const depCx = (deposit.topLeft.tx + 1) * map.tileSize;
      const depCy = (deposit.topLeft.ty + 1) * map.tileSize;

      // Erster in der Warteschlange rückt sofort nach, sobald die Quelle frei wird
      if (deposit.occupiedByHarvesterId === null && queueIndex === 0) {
        deposit.queuedHarvesterIds.shift();
        deposit.occupiedByHarvesterId = unit.id;
        const distTiles = Math.hypot(unit.x - depCx, unit.y - depCy) / map.tileSize;
        if (distTiles <= 2.65) {
          unit.path = [];
          h.harvestTimer = 0;
          h.state = 'HARVEST';
        } else {
          const dockTile = findBestDockTileForDeposit(deposit, unit, map);
          h.state = 'MOVE_TO_ORE';
          if (dockTile) {
            h.pathPending = true;
            requestHarvesterPath(unit, dockTile, map, pathfinder);
          }
        }
        return;
      }

      // Ordentlich auf dem zugewiesenen Warteschlangen-Slot vor der Quelle einreihen
      if (!h.pathPending && unit.path.length === 0 && h.retryCooldown <= 0) {
        const waitTile = findQueueWaitTileForDeposit(deposit, queueIndex, unit, map, homeRef);
        if (waitTile) {
          const wx = (waitTile.tx + 0.5) * map.tileSize;
          const wy = (waitTile.ty + 0.5) * map.tileSize;
          if (Math.hypot(unit.x - wx, unit.y - wy) > map.tileSize * 0.65) {
            h.pathPending = true;
            h.retryCooldown = 0.5;
            requestHarvesterPath(unit, waitTile, map, pathfinder);
            return;
          }
        }
      }

      if (unit.path.length === 0) {
        unit.angle = rotateToward(
          unit.angle,
          Math.atan2(depCy - unit.y, depCx - unit.x),
          dtSec * 5.0
        );
      }
      return;
    }

    case 'HARVEST': {
      const deposit = map.oreDeposits.find((d) => d.id === h.targetDepositId);
      if (!deposit) {
        h.targetDepositId = null;
        h.state = 'SEEK_ORE';
        return;
      }
      deposit.occupiedByHarvesterId = unit.id;
      const depCx = (deposit.topLeft.tx + 1) * map.tileSize;
      const depCy = (deposit.topLeft.ty + 1) * map.tileSize;
      unit.angle = rotateToward(
        unit.angle,
        Math.atan2(depCy - unit.y, depCx - unit.x),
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

      const refCx = (targetRef.footprint.minX + targetRef.footprint.maxX + 1) * 0.5 * map.tileSize;
      const refCy = (targetRef.footprint.minY + targetRef.footprint.maxY + 1) * 0.5 * map.tileSize;
      const distTiles = Math.hypot(unit.x - refCx, unit.y - refCy) / map.tileSize;

      if (unit.path.length === 0) {
        if (distTiles <= 2.65) {
          h.unloadTimer = 0;
          h.state = 'UNLOAD';
        } else if (h.retryCooldown <= 0) {
          const dockTile = findFreeAdjacentTile(targetRef.footprint, map, { x: unit.x, y: unit.y }, false);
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

      const refCx = (targetRef.footprint.minX + targetRef.footprint.maxX + 1) * 0.5 * map.tileSize;
      const refCy = (targetRef.footprint.minY + targetRef.footprint.maxY + 1) * 0.5 * map.tileSize;
      unit.angle = rotateToward(
        unit.angle,
        Math.atan2(refCy - unit.y, refCx - unit.x),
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
