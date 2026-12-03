import { BUILDINGS_CONFIG, getBuildingDefinition, MAP_ECONOMY_CONFIG } from '../config';
import type {
  BuildingEntity,
  OwnerId,
  PlanetEnergyState,
  PlanetId,
  PlayerEconomy
} from '../types/game';
import { getTurretWeaponModeExtraMw } from './combatSystems';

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
    capacitorBoostEnergy: 0,
    capacitorBoostRemainingSec: 0,
    isLowPower: false,
    speedMultiplier: 1.0,
    harvestMultiplier: 1.0,
    productionMultiplier: 1.0,
    buildSpeedMultiplier: 1.0,
    turretFireRateMultiplier: 1.0
  };
}

export function createPlayerEconomy(owner: OwnerId): PlayerEconomy {
  const economy: PlayerEconomy = {
    owner,
    metalEarth: MAP_ECONOMY_CONFIG.economy.startMetal,
    metalMoon: MAP_ECONOMY_CONFIG.economy.startMetalMoon ?? 0,
    he3Earth: MAP_ECONOMY_CONFIG.economy.startHe3,
    he3Moon: 0,
    he3TotalHarvested: 0,
    he3BoostActive: false,
    passiveMetalEarthPerSec: 0,
    passiveMetalMoonPerSec: 0,
    recentOreMetalPerSec: 0,
    hqTechLevel: 1,
    reactorExplosionProtected: false,
    wallSelfRepairUnlocked: false,
    globalExtensions: [],
    techUpgrades: [],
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

export function getPlanetMetal(economy: PlayerEconomy, planet: PlanetId): number {
  return planet === 'earth' ? economy.metalEarth : economy.metalMoon;
}

export function getPlanetHe3(economy: PlayerEconomy, planet: PlanetId): number {
  return planet === 'earth' ? economy.he3Earth : economy.he3Moon;
}

export function getPlanetPassiveMetalPerSec(economy: PlayerEconomy, planet: PlanetId): number {
  return planet === 'earth' ? economy.passiveMetalEarthPerSec : economy.passiveMetalMoonPerSec;
}

export function getPlanetMetalIncomeRate(economy: PlayerEconomy, planet: PlanetId): number {
  return planet === 'earth'
    ? economy.passiveMetalEarthPerSec + economy.recentOreMetalPerSec
    : economy.passiveMetalMoonPerSec;
}

export function getReactorEfficiencyBonusRatio(building: BuildingEntity): number {
  if (building.type !== 'reactor') return 0;
  if (!building.extensions?.includes('reactor_efficiency')) return 0;
  const cfg = BUILDINGS_CONFIG.upgradeRules.reactor.efficiencyExtension;
  const level = building.level ?? 1;
  if (level >= 3) return cfg.level3BonusRatio;
  if (level >= 2) return cfg.level2BonusRatio;
  return 0;
}

export function computeReactorEffectiveEnergy(
  building: BuildingEntity,
  economy: PlayerEconomy,
  planet: PlanetId
): number {
  const def = getBuildingDefinition('reactor');
  const ocCfg = BUILDINGS_CONFIG.upgradeRules.reactor.overclock;
  const he3Cfg = MAP_ECONOMY_CONFIG.economy.he3Boost;
  const effMult = 1 + getReactorEfficiencyBonusRatio(building);
  const ocMult =
    (building.overclockRemainingSec ?? 0) > 0 ? 1 + ocCfg.energyBonusRatio : 1.0;
  const he3Mult =
    planet === 'earth' && economy.he3BoostActive
      ? (def.boostEnergyMult ?? he3Cfg.reactorEnergyMult)
      : 1.0;
  return Math.round(def.energy * effMult * ocMult * he3Mult * 10) / 10;
}

export function syncMoonHe3Stock(economy: PlayerEconomy, moonBuildings: BuildingEntity[]): void {
  let stored = 0;
  for (let i = 0; i < moonBuildings.length; i++) {
    const b = moonBuildings[i];
    if (
      b.owner === economy.owner &&
      (b.type === 'he3_extractor' || b.type === 'moon_outpost') &&
      b.status === 'completed' &&
      b.hp > 0
    ) {
      stored += b.storedHe3;
    }
  }
  economy.he3Moon = stored;
}

/**
 * Berechnet getrennte passive Metallraten (Erde: HQ +5/s · Mond: Mond-Außenposten +5/s & Erzschürfer +10/s),
 * getrennte Planeten-Stromnetze (Erde vs. Mond) sowie den ³He-Fusionsboost auf der Erde
 * exakt gemäß src/config/buildings.json und src/config/map_economy.json.
 */
export function recalculateEconomyStats(
  economy: PlayerEconomy,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[]
): void {
  const lowPowerMult = MAP_ECONOMY_CONFIG.economy.lowPowerPenaltyMult ?? 0.5;
  const lowPowerHarvestMult = MAP_ECONOMY_CONFIG.economy.lowPowerHarvestMult ?? 0.5;
  const lowPowerProdMult = MAP_ECONOMY_CONFIG.economy.lowPowerProductionMult ?? 0.5;
  const lowPowerBuildMult = MAP_ECONOMY_CONFIG.economy.lowPowerBuildMult ?? 0.75;
  const lowPowerTurretMult = MAP_ECONOMY_CONFIG.economy.lowPowerTurretFireRateMult ?? 0.5;

  const hasActiveFusion =
    economy.he3Earth > 0 &&
    earthBuildings.some(
      (b) => b.owner === economy.owner && b.type === 'fusion_reactor' && b.status === 'completed'
    );
  economy.he3BoostActive = hasActiveFusion;

  let passiveMetalEarthBase = 0;
  let passiveMetalMoonBase = 0;
  let passiveMetalMoonMiner = 0;

  const calcPlanet = (planet: PlanetId, buildings: BuildingEntity[]): PlanetEnergyState => {
    const prevEnergy = economy.planets[planet];
    const capRemaining = prevEnergy?.capacitorBoostRemainingSec ?? 0;
    const capBoost = capRemaining > 0 ? (prevEnergy?.capacitorBoostEnergy ?? 0) : 0;
    let produced = capBoost;
    let consumed = 0;
    let turretSpike = 0;

    for (const b of buildings) {
      if (b.owner !== economy.owner || b.status !== 'completed') continue;
      const def = getBuildingDefinition(b.type);

      if (def.passiveMetalPerSec) {
        if (planet === 'earth') passiveMetalEarthBase += def.passiveMetalPerSec;
        else if (b.type === 'moon_miner') passiveMetalMoonMiner += def.passiveMetalPerSec;
        else passiveMetalMoonBase += def.passiveMetalPerSec;
      }

      let effectiveEnergy = def.energy;
      if (b.type === 'fusion_reactor') {
        effectiveEnergy = hasActiveFusion ? def.energy : (def.energyIdle ?? 20);
      } else if (b.type === 'reactor') {
        effectiveEnergy = computeReactorEffectiveEnergy(b, economy, planet);
      }

      if (effectiveEnergy >= 0) {
        produced += effectiveEnergy;
      } else {
        consumed += Math.abs(effectiveEnergy);
      }

      // Dauerhaft höherer Energiebedarf stationärer Energiewaffen (+MW im Planeten-Stromnetz)
      const energyWeaponExtra = getTurretWeaponModeExtraMw(b);
      if (energyWeaponExtra > 0) {
        consumed += energyWeaponExtra;
      }

      // Feuerspitze (+5 MW) solange ein Verteidigungsturm aktiv auf ein Ziel feuert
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
      capacitorBoostEnergy: capBoost,
      capacitorBoostRemainingSec: capRemaining,
      isLowPower,
      speedMultiplier: isLowPower ? lowPowerMult : 1.0,
      harvestMultiplier: isLowPower ? lowPowerHarvestMult : 1.0,
      productionMultiplier: isLowPower ? lowPowerProdMult : 1.0,
      buildSpeedMultiplier: isLowPower ? lowPowerBuildMult : 1.0,
      turretFireRateMultiplier: isLowPower ? lowPowerTurretMult : 1.0
    };
  };

  economy.planets.earth = calcPlanet('earth', earthBuildings);
  economy.planets.moon = calcPlanet('moon', moonBuildings);
  const moonHarvestMult = economy.planets.moon.harvestMultiplier ?? 1.0;
  economy.passiveMetalEarthPerSec = passiveMetalEarthBase;
  economy.passiveMetalMoonPerSec = passiveMetalMoonBase + passiveMetalMoonMiner * moonHarvestMult;
  let highestHqLevel: number = economy.hqTechLevel ?? 1;
  for (const b of earthBuildings) {
    if (b.owner === economy.owner && b.type === 'hq' && b.status === 'completed' && (b.level ?? 1) > highestHqLevel) {
      highestHqLevel = b.level;
    }
  }
  for (const b of moonBuildings) {
    if (
      b.owner === economy.owner &&
      b.type === 'moon_outpost' &&
      b.status === 'completed' &&
      (b.level ?? 1) > highestHqLevel
    ) {
      highestHqLevel = b.level;
    }
  }
  economy.hqTechLevel = highestHqLevel >= 3 ? 3 : highestHqLevel === 2 ? 2 : 1;
  syncMoonHe3Stock(economy, moonBuildings);
}

/**
 * Aktualisiert getrennte passive Metall-Einkommen (Erde & Mond), ³He-Fusionsreaktor-Verbrauch
 * auf der Erde, Mond-³He-Bestand sowie die gleitende Erd-Erz-Einkommensrate.
 */
export function updateEconomy(
  economy: PlayerEconomy,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  dtSec: number,
  simTimeSec: number
): void {
  if (economy.passiveMetalEarthPerSec > 0) {
    economy.metalEarth += economy.passiveMetalEarthPerSec * dtSec;
  }
  if (economy.passiveMetalMoonPerSec > 0) {
    economy.metalMoon += economy.passiveMetalMoonPerSec * dtSec;
  }

  // ³He-Verbrauch aktiver Fusionsreaktoren auf der Erde (1.5 ³He/s pro Reaktor)
  const fusionCount = earthBuildings.filter(
    (b) => b.owner === economy.owner && b.type === 'fusion_reactor' && b.status === 'completed'
  ).length;

  const wasBoostActive = economy.he3BoostActive;
  if (fusionCount > 0 && economy.he3Earth > 0) {
    const consumePerSec = MAP_ECONOMY_CONFIG.economy.he3Boost.consumePerSec;
    economy.he3Earth = Math.max(0, economy.he3Earth - fusionCount * consumePerSec * dtSec);
    if (economy.he3Earth <= 0) {
      economy.he3BoostActive = false;
    }
  } else {
    economy.he3BoostActive = false;
  }

  let capacitorExpired = false;
  for (const p of ['earth', 'moon'] as const) {
    const pState = economy.planets[p];
    if ((pState.capacitorBoostRemainingSec ?? 0) > 0) {
      pState.capacitorBoostRemainingSec = Math.max(0, (pState.capacitorBoostRemainingSec ?? 0) - dtSec);
      if (pState.capacitorBoostRemainingSec <= 0) {
        pState.capacitorBoostEnergy = 0;
        capacitorExpired = true;
      }
    }
  }

  if (wasBoostActive !== (fusionCount > 0 && economy.he3Earth > 0) || capacitorExpired) {
    recalculateEconomyStats(economy, earthBuildings, moonBuildings);
  } else {
    syncMoonHe3Stock(economy, moonBuildings);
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
  economy.metalEarth += amount;
  getOreLog(economy).push({ timeSec: simTimeSec, amount });
}

export function deliverHe3ToEarth(
  economy: PlayerEconomy,
  amount: number,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[]
): void {
  if (amount <= 0) return;
  const wasZero = economy.he3Earth <= 0;
  economy.he3Earth += amount;
  economy.he3TotalHarvested += amount;
  syncMoonHe3Stock(economy, moonBuildings);
  if (wasZero) {
    recalculateEconomyStats(economy, earthBuildings, moonBuildings);
  }
}

export function canAfford(
  economy: PlayerEconomy,
  cost: number,
  planet: PlanetId = 'earth'
): boolean {
  return getPlanetMetal(economy, planet) >= cost;
}

export function spendMetal(
  economy: PlayerEconomy,
  cost: number,
  planet: PlanetId = 'earth'
): boolean {
  if (planet === 'earth') {
    if (economy.metalEarth < cost) return false;
    economy.metalEarth -= cost;
    return true;
  }
  if (economy.metalMoon < cost) return false;
  economy.metalMoon -= cost;
  return true;
}

export function refundMetal(
  economy: PlayerEconomy,
  amount: number,
  planet: PlanetId = 'earth'
): void {
  if (planet === 'earth') economy.metalEarth += amount;
  else economy.metalMoon += amount;
}

export function canAffordHe3(
  economy: PlayerEconomy,
  costHe3: number,
  planet: PlanetId = 'earth'
): boolean {
  if (costHe3 <= 0) return true;
  if (planet === 'earth') return economy.he3Earth >= costHe3;
  return economy.he3Moon >= costHe3 || economy.he3Earth >= costHe3;
}

export function spendHe3(
  economy: PlayerEconomy,
  costHe3: number,
  planet: PlanetId,
  moonBuildings: BuildingEntity[]
): boolean {
  if (costHe3 <= 0) return true;
  if (planet === 'moon' && economy.he3Moon >= costHe3) {
    let remaining = costHe3;
    for (const b of moonBuildings) {
      if (
        b.owner === economy.owner &&
        (b.type === 'he3_extractor' || b.type === 'moon_outpost') &&
        b.status === 'completed' &&
        b.hp > 0 &&
        b.storedHe3 > 0
      ) {
        const take = Math.min(b.storedHe3, remaining);
        b.storedHe3 -= take;
        remaining -= take;
        if (remaining <= 0.001) break;
      }
    }
    syncMoonHe3Stock(economy, moonBuildings);
    return true;
  }
  if (economy.he3Earth >= costHe3) {
    economy.he3Earth = Math.max(0, economy.he3Earth - costHe3);
    return true;
  }
  return false;
}

export function addMetal(
  economy: PlayerEconomy,
  amount: number,
  planet: PlanetId
): void {
  if (amount <= 0) return;
  if (planet === 'earth') economy.metalEarth += amount;
  else economy.metalMoon += amount;
}

/**
 * Aktiviert oder verlängert einen temporären Energie-Kondensator-Schub (2v2 Team-Versorgung)
 * auf dem Ziel-Planeten und aktualisiert sofort das lokale Stromnetz.
 */
export function applyEnergyCapacitorBoost(
  economy: PlayerEconomy,
  planet: PlanetId,
  bonusEnergy: number,
  durationSec: number,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[]
): void {
  const pState = economy.planets[planet];
  pState.capacitorBoostEnergy = Math.max(pState.capacitorBoostEnergy ?? 0, bonusEnergy);
  pState.capacitorBoostRemainingSec = Math.min(
    90,
    (pState.capacitorBoostRemainingSec ?? 0) + durationSec
  );
  recalculateEconomyStats(economy, earthBuildings, moonBuildings);
}
