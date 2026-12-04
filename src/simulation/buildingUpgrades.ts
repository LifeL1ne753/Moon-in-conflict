import {
  BUILDING_DISPLAY_NAMES,
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  PRODUCTION_BUILDINGS,
  type BuildingTypeId
} from '../config';
import type {
  BuildingEntity,
  BuildingLevel,
  OwnerId,
  PlayerEconomy
} from '../types/game';
import { computeBuildingMaxShield } from './combatSystems';
import { canAffordHe3, getPlanetMetal, spendHe3, spendMetal } from './economy';
import { hasEnergyShieldsUnlocked } from './techUpgrades';

export { findResponsibleZoneBuilding, isBuildZoneProvider } from '../map/zones';
export {
  ALL_BUILDING_EXTENSION_IDS,
  describeBuildingExtensions,
  purchaseBuildingExtension,
  type BuildingExtensionSpec
} from './buildingExtensions';

export interface BuildingUpgradeSpec {
  currentLevel: BuildingLevel;
  maxLevel: BuildingLevel;
  nextLevel: BuildingLevel | null;
  upgradingToLevel: BuildingLevel | null;
  upgradeProgressRatio: number;
  costMetal: number;
  costHe3: number;
  upgradeTimeSec: number;
  nextMaxHp: number | null;
  unlocked: boolean;
  affordable: boolean;
  canStart: boolean;
  lockedReason: string | null;
  effectText: string;
}

export function isCommandBaseType(type: BuildingTypeId): boolean {
  return type === 'hq' || type === 'moon_outpost';
}

export function getEffectiveHqTechLevel(
  owner: OwnerId,
  economy: PlayerEconomy,
  buildings: BuildingEntity[]
): BuildingLevel {
  let maxLevel: number = economy.hqTechLevel ?? 1;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (
      b.owner === owner &&
      b.status === 'completed' &&
      b.hp > 0 &&
      isCommandBaseType(b.type) &&
      (b.level ?? 1) > maxLevel
    ) {
      maxLevel = b.level;
    }
  }
  if (maxLevel >= 3) return 3;
  if (maxLevel === 2) return 2;
  return 1;
}

export function computeBuildingMaxHp(type: BuildingTypeId, level: BuildingLevel): number {
  const rules = BUILDINGS_CONFIG.upgradeRules;
  if (type === 'wall') {
    return rules.wall.hpByLevel[level - 1] ?? getBuildingDefinition('wall').hp;
  }
  const mult = rules.hpMultipliers[level - 1] ?? 1.0;
  return Math.round(getBuildingDefinition(type).hp * mult);
}

export function getBuildingUpgradeCosts(
  type: BuildingTypeId,
  targetLevel: 2 | 3
): { costMetal: number; costHe3: number; upgradeTimeSec: number } {
  const rules = BUILDINGS_CONFIG.upgradeRules;
  const key = String(targetLevel) as '2' | '3';

  if (isCommandBaseType(type)) {
    const cfg = rules.hqUpgrades[key];
    return {
      costMetal: cfg.costMetal,
      costHe3: cfg.costHe3,
      upgradeTimeSec: cfg.upgradeTimeSec
    };
  }

  if (type === 'wall') {
    return {
      costMetal: rules.wall.upgradeCostsFe[key],
      costHe3: 0,
      upgradeTimeSec: rules.wall.upgradeTimeSec[key]
    };
  }

  const baseCost = getBuildingDefinition(type).cost ?? 200;
  const ratio = rules.buildingUpgradeFeCostRatios[key];
  const minCost = targetLevel === 2 ? 50 : 90;
  const costMetal = Math.max(minCost, Math.round((baseCost * ratio) / 5) * 5);
  return {
    costMetal,
    costHe3: 0,
    upgradeTimeSec: rules.buildingUpgradeTimeSec[key]
  };
}

export function getBuildingTotalInvestedFe(building: BuildingEntity): number {
  const def = getBuildingDefinition(building.type);
  let total = def.cost ?? 0;
  const level = building.level ?? 1;
  if (level >= 2) total += getBuildingUpgradeCosts(building.type, 2).costMetal;
  if (level >= 3) total += getBuildingUpgradeCosts(building.type, 3).costMetal;
  if (building.extensions?.includes('reactor_efficiency')) {
    total += BUILDINGS_CONFIG.upgradeRules.reactor.efficiencyExtension.costMetal;
  }
  return total;
}

export function describeBuildingUpgrade(
  building: BuildingEntity,
  economy: PlayerEconomy,
  allBuildings: BuildingEntity[]
): BuildingUpgradeSpec {
  const currentLevel: BuildingLevel = building.level ?? 1;
  const maxLevel: BuildingLevel = 3;
  const upgradingToLevel = building.upgradingToLevel ?? null;
  const upgradeProgressRatio =
    upgradingToLevel !== null && building.upgradeTimeSec > 0
      ? Math.max(0, Math.min(1, building.upgradeProgressSec / building.upgradeTimeSec))
      : 0;

  if (currentLevel >= maxLevel) {
    return {
      currentLevel,
      maxLevel,
      nextLevel: null,
      upgradingToLevel,
      upgradeProgressRatio,
      costMetal: 0,
      costHe3: 0,
      upgradeTimeSec: 0,
      nextMaxHp: null,
      unlocked: false,
      affordable: false,
      canStart: false,
      lockedReason: null,
      effectText: 'Maximale Ausbaustufe erreicht'
    };
  }

  const nextLevel = (currentLevel + 1) as 2 | 3;
  const costs = getBuildingUpgradeCosts(building.type, nextLevel);
  const nextMaxHp = computeBuildingMaxHp(building.type, nextLevel);
  const effectiveHqLevel = getEffectiveHqTechLevel(building.owner, economy, allBuildings);

  let unlocked = building.status === 'completed';
  let lockedReason: string | null = unlocked ? null : 'Gebäude noch im Bau';

  if (unlocked && building.sellingRemainingSec !== null) {
    unlocked = false;
    lockedReason = 'Abriss aktiv';
  } else if (unlocked && upgradingToLevel !== null) {
    unlocked = false;
    lockedReason = `Ausbau läuft (${Math.round(upgradeProgressRatio * 100)}%)`;
  } else if (unlocked) {
    if (isCommandBaseType(building.type)) {
      if (nextLevel === 2) {
        const hasAirfield = allBuildings.some(
          (b) => b.owner === building.owner && b.type === 'airfield' && b.status === 'completed'
        );
        if (!hasAirfield) {
          unlocked = false;
          lockedReason = 'Benötigt: Flugfeld';
        }
      }
    } else if (effectiveHqLevel < nextLevel) {
      unlocked = false;
      lockedReason = `Benötigt: HQ Stufe ${nextLevel}`;
    }
  }

  const hasMetal = getPlanetMetal(economy, building.planet) >= costs.costMetal;
  const hasHe3 = canAffordHe3(economy, costs.costHe3, building.planet);
  const affordable = hasMetal && hasHe3;

  let effectText = `HP ${building.maxHp} → ${nextMaxHp}`;
  if (isCommandBaseType(building.type)) {
    effectText =
      nextLevel === 2
        ? `HP ${building.maxHp} → ${nextMaxHp} · Raumhafen & Gebäude St. 2`
        : `HP ${building.maxHp} → ${nextMaxHp} · Superwaffe & Gebäude St. 3`;
  } else if (building.type === 'wall' && nextLevel === 3) {
    effectText = `HP ${building.maxHp} → ${nextMaxHp} · Schaltet globale Selbstreparatur frei`;
  } else if (building.type === 'reactor') {
    if (nextLevel === 2) {
      effectText = `HP ${building.maxHp} → ${nextMaxHp} · Schaltet Effizienz & Ex-Schutz frei`;
    } else {
      const hasEff = building.extensions?.includes('reactor_efficiency') ?? false;
      effectText = hasEff
        ? `HP ${building.maxHp} → ${nextMaxHp} · +25 % MW (Eff.) · Schaltet Overclocking frei`
        : `HP ${building.maxHp} → ${nextMaxHp} · Schaltet Overclocking frei`;
    }
  } else if (PRODUCTION_BUILDINGS.includes(building.type) && nextLevel === 2) {
    effectText = `HP ${building.maxHp} → ${nextMaxHp} · Schaltet 5F HP-Regen & Einheiten-Upgrades frei`;
  }

  return {
    currentLevel,
    maxLevel,
    nextLevel,
    upgradingToLevel,
    upgradeProgressRatio,
    costMetal: costs.costMetal,
    costHe3: costs.costHe3,
    upgradeTimeSec: costs.upgradeTimeSec,
    nextMaxHp,
    unlocked,
    affordable,
    canStart: unlocked && affordable,
    lockedReason,
    effectText
  };
}

export function startBuildingUpgrade(
  building: BuildingEntity,
  economy: PlayerEconomy,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[]
): { ok: boolean; reason: string } {
  const allBuildings = [...earthBuildings, ...moonBuildings];
  const spec = describeBuildingUpgrade(building, economy, allBuildings);

  if (spec.nextLevel === null) {
    return { ok: false, reason: 'Gebäude hat bereits die maximale Stufe 3 erreicht' };
  }
  if (!spec.unlocked) {
    return { ok: false, reason: spec.lockedReason ?? 'Ausbau derzeit nicht möglich' };
  }
  if (spec.costMetal > 0 && getPlanetMetal(economy, building.planet) < spec.costMetal) {
    const feLabel = building.planet === 'moon' ? 'Mond-Fe' : 'Fe';
    return { ok: false, reason: `Nicht genug ${feLabel} (${spec.costMetal} Fe benötigt)` };
  }
  if (spec.costHe3 > 0 && !canAffordHe3(economy, spec.costHe3, building.planet)) {
    return { ok: false, reason: `Nicht genug ³He (${spec.costHe3} ³He benötigt)` };
  }
  if (spec.costMetal > 0) spendMetal(economy, spec.costMetal, building.planet);
  if (spec.costHe3 > 0) spendHe3(economy, spec.costHe3, building.planet, moonBuildings);

  building.upgradingToLevel = spec.nextLevel;
  building.upgradeProgressSec = 0;
  building.upgradeTimeSec = spec.upgradeTimeSec;

  return {
    ok: true,
    reason: `Ausbau gestartet: ${BUILDING_DISPLAY_NAMES[building.type]} → Stufe ${spec.nextLevel}`
  };
}

export function completeBuildingUpgrade(
  building: BuildingEntity,
  economy: PlayerEconomy
): BuildingLevel | null {
  if (building.upgradingToLevel === null) return null;
  const newLevel = building.upgradingToLevel;
  const oldMaxHp = building.maxHp;
  const newMaxHp = computeBuildingMaxHp(building.type, newLevel);
  const hpGain = Math.max(0, newMaxHp - oldMaxHp);

  building.level = newLevel;
  building.maxHp = newMaxHp;
  building.hp = Math.min(newMaxHp, building.hp + hpGain);

  if (hasEnergyShieldsUnlocked(economy)) {
    const oldMaxShield = building.maxShield ?? 0;
    const newMaxShield = computeBuildingMaxShield(building.type, newLevel);
    const shieldGain = Math.max(0, newMaxShield - oldMaxShield);
    if (newMaxShield > 0) {
      building.maxShield = newMaxShield;
      building.shield = Math.min(newMaxShield, (building.shield ?? 0) + shieldGain);
    }
  } else {
    building.maxShield = 0;
    building.shield = 0;
  }

  building.upgradingToLevel = null;
  building.upgradeProgressSec = 0;
  building.upgradeTimeSec = 0;

  if (isCommandBaseType(building.type) && newLevel > (economy.hqTechLevel ?? 1)) {
    economy.hqTechLevel = newLevel;
  }

  return newLevel;
}
