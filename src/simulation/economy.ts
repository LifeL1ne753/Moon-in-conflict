import { getBuildingDefinition, MAP_ECONOMY_CONFIG } from '../config';
import type {
  BuildingEntity,
  OwnerId,
  PlanetEnergyState,
  PlanetId,
  PlayerEconomy
} from '../types/game';

interface OreDeliveryRecord {
  timeSec: number;
  amount: number;
}

const oreDeliveryLogs = new WeakMap<PlayerEconomy, OreDeliveryRecord[]>();

function getOreLog(economy: PlayerEconomy): OreDeliveryRecord[] {
  let log = oreDeliveryLogs.get(economy);
  if (!log) {
    log = [];
    oreDeliveryLogs.set(economy, log);
  }
  return log;
}

const INCOME_WINDOW_SEC = 25;

function createEmptyPlanetEnergy(): PlanetEnergyState {
  return {
    energyProduced: 0,
    energyConsumed: 0,
    energyBalance: 0,
    turretSpikeEnergy: 0,
    isLowPower: false,
    speedMultiplier: 1.0,
    turretFireRateMultiplier: 1.0
  };
}

export function createPlayerEconomy(owner: OwnerId): PlayerEconomy {
  const economy: PlayerEconomy = {
    owner,
    metal: MAP_ECONOMY_CONFIG.economy.startMetal,
    he3: MAP_ECONOMY_CONFIG.economy.startHe3,
    he3TotalHarvested: 0,
    he3BoostActive: false,
    passiveMetalPerSec: 0,
    recentOreMetalPerSec: 0,
    planets: {
      earth: createEmptyPlanetEnergy(),
      moon: createEmptyPlanetEnergy()
    }
  };
  oreDeliveryLogs.set(economy, []);
  return economy;
}

export function getPlanetEnergy(economy: PlayerEconomy, planet: PlanetId): PlanetEnergyState {
  return economy.planets[planet];
}

/**
 * Berechnet globale passive Metallrate (+5/s je HQ auf Erde & Mond),
 * getrennte Planeten-Stromnetze (Erde vs. Mond) sowie den ³He-Fusionsboost auf der Erde
 * exakt gemäß src/config/buildings.json und src/config/map_economy.json.
 */
export function recalculateEconomyStats(
  economy: PlayerEconomy,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[]
): void {
  const he3Cfg = MAP_ECONOMY_CONFIG.economy.he3Boost;
  const lowPowerMult = MAP_ECONOMY_CONFIG.economy.lowPowerPenaltyMult;
  const lowPowerTurretMult = MAP_ECONOMY_CONFIG.economy.lowPowerTurretFireRateMult ?? 0.25;

  const hasActiveFusion =
    economy.he3 > 0 &&
    earthBuildings.some(
      (b) => b.owner === economy.owner && b.type === 'fusion_reactor' && b.status === 'completed'
    );
  economy.he3BoostActive = hasActiveFusion;

  let passiveMetal = 0;

  const calcPlanet = (planet: PlanetId, buildings: BuildingEntity[]): PlanetEnergyState => {
    let produced = 0;
    let consumed = 0;
    let turretSpike = 0;

    for (const b of buildings) {
      if (b.owner !== economy.owner || b.status !== 'completed') continue;
      const def = getBuildingDefinition(b.type);

      if (def.passiveMetalPerSec) {
        passiveMetal += def.passiveMetalPerSec;
      }

      let effectiveEnergy = def.energy;
      if (b.type === 'fusion_reactor') {
        effectiveEnergy = hasActiveFusion ? def.energy : (def.energyIdle ?? 20);
      } else if (planet === 'earth' && b.type === 'reactor' && hasActiveFusion) {
        effectiveEnergy = def.energy * (def.boostEnergyMult ?? he3Cfg.reactorEnergyMult);
      }

      if (effectiveEnergy >= 0) {
        produced += effectiveEnergy;
      } else {
        consumed += Math.abs(effectiveEnergy);
      }

      // Feuerspitze (+5 Energie) solange ein Verteidigungsturm aktiv auf ein Ziel feuert
      if (b.isFiring && def.firingEnergySpike) {
        consumed += def.firingEnergySpike;
        turretSpike += def.firingEnergySpike;
      }
    }

    const producedRounded = Math.round(produced * 10) / 10;
    const balance = Math.round((producedRounded - consumed) * 10) / 10;
    const isLowPower = balance < 0;
    return {
      energyProduced: producedRounded,
      energyConsumed: consumed,
      energyBalance: balance,
      turretSpikeEnergy: turretSpike,
      isLowPower,
      speedMultiplier: isLowPower ? lowPowerMult : 1.0,
      turretFireRateMultiplier: isLowPower ? lowPowerTurretMult : 1.0
    };
  };

  economy.planets.earth = calcPlanet('earth', earthBuildings);
  economy.planets.moon = calcPlanet('moon', moonBuildings);
  economy.passiveMetalPerSec = passiveMetal;
}

/**
 * Aktualisiert passives Metall-Einkommen, ³He-Fusionsreaktor-Verbrauch auf der Erde
 * und die gleitende Erz-Einkommensrate.
 */
export function updateEconomy(
  economy: PlayerEconomy,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  dtSec: number,
  simTimeSec: number
): void {
  if (economy.passiveMetalPerSec > 0) {
    economy.metal += economy.passiveMetalPerSec * dtSec;
  }

  // ³He-Verbrauch aktiver Fusionsreaktoren auf der Erde (1.5 ³He/s pro Reaktor)
  const fusionCount = earthBuildings.filter(
    (b) => b.owner === economy.owner && b.type === 'fusion_reactor' && b.status === 'completed'
  ).length;

  const wasBoostActive = economy.he3BoostActive;
  if (fusionCount > 0 && economy.he3 > 0) {
    const consumePerSec = MAP_ECONOMY_CONFIG.economy.he3Boost.consumePerSec;
    economy.he3 = Math.max(0, economy.he3 - fusionCount * consumePerSec * dtSec);
    if (economy.he3 <= 0) {
      economy.he3BoostActive = false;
    }
  } else {
    economy.he3BoostActive = false;
  }

  if (wasBoostActive !== (fusionCount > 0 && economy.he3 > 0)) {
    recalculateEconomyStats(economy, earthBuildings, moonBuildings);
  }

  const log = getOreLog(economy);
  const cutoff = simTimeSec - INCOME_WINDOW_SEC;
  while (log.length > 0 && log[0].timeSec < cutoff) {
    log.shift();
  }

  let delivered = 0;
  for (let i = 0; i < log.length; i++) {
    delivered += log[i].amount;
  }
  const windowDuration = Math.max(1, Math.min(INCOME_WINDOW_SEC, simTimeSec));
  economy.recentOreMetalPerSec = delivered / windowDuration;
}

export function recordOreDelivery(
  economy: PlayerEconomy,
  amount: number,
  simTimeSec: number
): void {
  economy.metal += amount;
  getOreLog(economy).push({ timeSec: simTimeSec, amount });
}

export function deliverHe3ToEarth(
  economy: PlayerEconomy,
  amount: number,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[]
): void {
  if (amount <= 0) return;
  const wasZero = economy.he3 <= 0;
  economy.he3 += amount;
  economy.he3TotalHarvested += amount;
  if (wasZero) {
    recalculateEconomyStats(economy, earthBuildings, moonBuildings);
  }
}

export function canAfford(economy: PlayerEconomy, cost: number): boolean {
  return economy.metal >= cost;
}

export function spendMetal(economy: PlayerEconomy, cost: number): boolean {
  if (economy.metal < cost) return false;
  economy.metal -= cost;
  return true;
}

export function refundMetal(economy: PlayerEconomy, amount: number): void {
  economy.metal += amount;
}
