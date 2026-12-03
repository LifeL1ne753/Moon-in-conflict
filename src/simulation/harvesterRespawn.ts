import { getUnitDefinition } from '../config';
import type {
  BuildingEntity,
  GameMapData,
  OwnerId,
  PlayerEconomy,
  UnitEntity
} from '../types/game';
import { findFreeAdjacentTile } from './buildings';
import { hasEnergyShieldsUnlocked } from './combatSystems';
import { spendMetal } from './economy';
import { findBestDepositForRefinery } from './harvesterRouting';
import { createUnit } from './units';

/**
 * Erzeugt den autonomen Erzsammler einer Metall-Raffinerie auf einem freien Nachbarfeld.
 */
export function spawnHarvesterForRefinery(
  refinery: BuildingEntity,
  map: GameMapData,
  units: UnitEntity[],
  economy?: PlayerEconomy
): UnitEntity | null {
  const nearestDeposit = findBestDepositForRefinery(refinery, map, units);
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
    (spawnTile.ty + 0.5) * map.tileSize,
    0,
    hasEnergyShieldsUnlocked(economy)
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
    retryCooldown: 0,
    waitingAtRefinery: false
  };

  refinery.harvesterId = unit.id;
  refinery.harvesterRespawnActive = false;
  refinery.harvesterRespawnTimer = 0;
  units.push(unit);
  return unit;
}

/**
 * Prüft und verarbeitet den automatischen Sammler-Nachbau an fertigen Metall-Raffinerien
 * (100 Metall, 12 s / 24 s bei Energiemangel, pausiert bei < 100 Metall oder deaktiviertem Toggle).
 */
export function updateRefineryAutoRespawn(
  dtSec: number,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economies: Record<OwnerId, PlayerEconomy>
): void {
  const harvDef = getUnitDefinition('ore_harvester');
  const respawnCost = harvDef.respawnCost ?? 100;
  const respawnTimeSec = harvDef.respawnTimeSec ?? 12;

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
    if (econ.metalEarth < respawnCost) {
      b.harvesterRespawnActive = false;
      continue;
    }

    b.harvesterRespawnActive = true;
    const prodMult =
      econ.planets.earth.productionMultiplier ?? econ.planets.earth.speedMultiplier;
    b.harvesterRespawnTimer += dtSec * prodMult;

    if (b.harvesterRespawnTimer >= respawnTimeSec && spendMetal(econ, respawnCost, 'earth')) {
      const spawned = spawnHarvesterForRefinery(b, map, units, econ);
      if (!spawned) {
        econ.metalEarth += respawnCost;
        b.harvesterRespawnTimer = respawnTimeSec - 0.5;
      }
    }
  }
}
