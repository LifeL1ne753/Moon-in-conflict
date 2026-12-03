import {
  ALL_TECH_UPGRADE_IDS,
  BUILDING_SHORT_NAMES,
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  getTechUpgradeDefinition,
  getUnitDefinition,
  type BuildingTypeId,
  type TechUpgradeId,
  type UnitTypeId
} from '../config';
import type {
  BuildingEntity,
  BuildingExtensionId,
  PlanetId,
  PlayerEconomy,
  UnitEntity
} from '../types/game';
import { canAffordHe3, getPlanetMetal, spendHe3, spendMetal } from './economy';

export interface TechUpgradeSpec {
  id: TechUpgradeId;
  name: string;
  description: string;
  costMetal: number;
  costHe3: number;
  requiredBuildingLevel: number;
  installed: boolean;
  unlocked: boolean;
  affordable: boolean;
  canPurchase: boolean;
  lockedReason: string | null;
}

export function hasTechUpgrade(economy: PlayerEconomy | undefined, id: TechUpgradeId): boolean {
  return Boolean(economy?.techUpgrades?.includes(id));
}

export function hasEnergyShieldsUnlocked(economy: PlayerEconomy | undefined): boolean {
  return hasTechUpgrade(economy, 'energy_shields');
}

export function hasStealthUnlocked(economy: PlayerEconomy | undefined): boolean {
  return hasTechUpgrade(economy, 'stealth_mode');
}

export function hasGlobalBuildingExtension(
  economy: PlayerEconomy | undefined,
  extensionId: BuildingExtensionId
): boolean {
  if (!economy) return false;
  if (extensionId === 'reactor_ex_protection' && economy.reactorExplosionProtected) return true;
  if (extensionId === 'wall_self_repair' && economy.wallSelfRepairUnlocked) return true;
  return Boolean(economy.globalExtensions?.includes(extensionId));
}

export function grantGlobalBuildingExtension(
  economy: PlayerEconomy,
  extensionId: BuildingExtensionId
): void {
  if (!economy.globalExtensions) economy.globalExtensions = [];
  if (!economy.globalExtensions.includes(extensionId)) {
    economy.globalExtensions.push(extensionId);
  }
  if (extensionId === 'reactor_ex_protection') {
    economy.reactorExplosionProtected = true;
  } else if (extensionId === 'wall_self_repair') {
    economy.wallSelfRepairUnlocked = true;
  }
}

export function getTurretWeaponTypeExtensionId(
  buildingType: BuildingTypeId
): 'turret_ground_weapon_type' | 'turret_aa_weapon_type' | null {
  if (buildingType === 'turret_ground') return 'turret_ground_weapon_type';
  if (buildingType === 'turret_aa') return 'turret_aa_weapon_type';
  return null;
}

export function hasTurretWeaponTypeExtension(
  economy: PlayerEconomy | undefined,
  buildingType: BuildingTypeId
): boolean {
  const extId = getTurretWeaponTypeExtensionId(buildingType);
  return extId !== null && hasGlobalBuildingExtension(economy, extId);
}

export function getRecruitmentRegenExtensionId(
  buildingType: BuildingTypeId
): BuildingExtensionId | null {
  if (buildingType === 'barracks') return 'regen_radius_barracks';
  if (buildingType === 'factory') return 'regen_radius_factory';
  if (buildingType === 'airfield') return 'regen_radius_airfield';
  if (buildingType === 'spaceport') return 'regen_radius_spaceport';
  return null;
}

export function hasRecruitmentRegenExtension(
  economy: PlayerEconomy | undefined,
  buildingType: BuildingTypeId
): boolean {
  const extId = getRecruitmentRegenExtensionId(buildingType);
  return extId !== null && hasGlobalBuildingExtension(economy, extId);
}

export function getEffectiveUnitCost(unitType: UnitTypeId, economy?: PlayerEconomy): number {
  const def = getUnitDefinition(unitType);
  let cost = def.cost ?? 0;
  if (!economy?.techUpgrades?.length) return cost;
  for (const upId of economy.techUpgrades) {
    const upDef = getTechUpgradeDefinition(upId);
    if (upDef?.affectedUnits.includes(unitType)) {
      cost += upDef.recruitCostIncreaseFe;
    }
  }
  return cost;
}

export function getUnitFirepowerMultiplier(unitType: UnitTypeId, economy?: PlayerEconomy): number {
  let mult = 1.0;
  if (!economy?.techUpgrades?.length) return mult;
  for (const upId of economy.techUpgrades) {
    const upDef = getTechUpgradeDefinition(upId);
    if (upDef?.affectedUnits.includes(unitType)) {
      mult += upDef.dpsBonusRatio;
    }
  }
  return mult;
}

export function hasRequiredBuildingForTechUpgrade(
  upgradeId: TechUpgradeId,
  owner: PlayerEconomy['owner'],
  allBuildings: BuildingEntity[]
): boolean {
  const def = getTechUpgradeDefinition(upgradeId);
  if (!def) return false;
  const reqLevel = def.requiredBuildingLevel ?? 1;
  return allBuildings.some(
    (b) =>
      b.owner === owner &&
      b.status === 'completed' &&
      b.hp > 0 &&
      b.sellingRemainingSec === null &&
      def.buildings.includes(b.type) &&
      (b.level ?? 1) >= reqLevel
  );
}

export function describeTechUpgradesForBuilding(
  building: BuildingEntity,
  economy: PlayerEconomy
): TechUpgradeSpec[] {
  const planetMetal = getPlanetMetal(economy, building.planet);
  const level = building.level ?? 1;
  const out: TechUpgradeSpec[] = [];

  for (const id of ALL_TECH_UPGRADE_IDS) {
    const def = getTechUpgradeDefinition(id);
    if (!def.buildings.includes(building.type)) continue;
    const costMetal = def.costMetal ?? 0;
    const costHe3 = def.costHe3 ?? 0;
    const reqLevel = def.requiredBuildingLevel ?? 1;
    const installed = hasTechUpgrade(economy, id);
    const hasMetal = planetMetal >= costMetal;
    const hasHe3 = canAffordHe3(economy, costHe3, building.planet);
    const affordable = hasMetal && hasHe3;

    let unlocked = building.status === 'completed' && building.sellingRemainingSec === null;
    let lockedReason: string | null = null;
    if (building.status !== 'completed') {
      unlocked = false;
      lockedReason = 'Gebäude noch im Bau';
    } else if (building.sellingRemainingSec !== null) {
      unlocked = false;
      lockedReason = 'Abriss aktiv';
    } else if (level < reqLevel) {
      unlocked = false;
      lockedReason = `Benötigt: ${BUILDING_SHORT_NAMES[building.type]} Stufe ${reqLevel}`;
    }

    out.push({
      id,
      name: def.name,
      description: def.description,
      costMetal,
      costHe3,
      requiredBuildingLevel: reqLevel,
      installed,
      unlocked,
      affordable,
      canPurchase: !installed && unlocked && affordable,
      lockedReason
    });
  }
  return out;
}

/**
 * Initialisiert die maximalen Schildwerte für alle bestehenden eigenen Einheiten & Gebäude,
 * sobald die Forschung `energy_shields` abgeschlossen wurde (Schilde laden sich ab 0 auf).
 */
export function activateEnergyShieldsForOwner(
  owner: PlayerEconomy['owner'],
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  earthUnits: UnitEntity[],
  moonUnits: UnitEntity[]
): void {
  const hpMults = BUILDINGS_CONFIG.upgradeRules.hpMultipliers;
  const applyBuilding = (b: BuildingEntity) => {
    if (b.owner !== owner || b.hp <= 0) return;
    const base = getBuildingDefinition(b.type).shield ?? 0;
    if (base <= 0) return;
    const mult = hpMults[(b.level ?? 1) - 1] ?? 1.0;
    b.maxShield = Math.round(base * mult);
    b.shield = Math.min(b.maxShield, b.shield ?? 0);
  };
  const applyUnit = (u: UnitEntity) => {
    if (u.owner !== owner || u.hp <= 0) return;
    const base = getUnitDefinition(u.type).shield ?? 0;
    if (base > 0) {
      u.maxShield = base;
      u.shield = Math.min(u.maxShield, u.shield ?? 0);
    }
    for (const c of u.cargo) applyUnit(c);
  };

  for (const b of earthBuildings) applyBuilding(b);
  for (const b of moonBuildings) applyBuilding(b);
  for (const u of earthUnits) applyUnit(u);
  for (const u of moonUnits) applyUnit(u);
}

export function purchaseTechUpgrade(
  upgradeId: TechUpgradeId,
  economy: PlayerEconomy,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  planet: PlanetId,
  buildingId?: number,
  earthUnits?: UnitEntity[],
  moonUnits?: UnitEntity[]
): { ok: boolean; reason: string } {
  const def = getTechUpgradeDefinition(upgradeId);
  if (!def) return { ok: false, reason: 'Unbekanntes Upgrade' };
  if (hasTechUpgrade(economy, upgradeId)) {
    return { ok: false, reason: `${def.name} ist bereits freigeschaltet` };
  }

  const reqLevel = def.requiredBuildingLevel ?? 1;
  const allOwnCompleted = [...earthBuildings, ...moonBuildings].filter(
    (b) =>
      b.owner === economy.owner &&
      b.status === 'completed' &&
      b.hp > 0 &&
      b.sellingRemainingSec === null
  );

  const matchingBuilding =
    buildingId !== undefined
      ? allOwnCompleted.find(
          (b) => b.id === buildingId && def.buildings.includes(b.type) && (b.level ?? 1) >= reqLevel
        )
      : allOwnCompleted.find((b) => def.buildings.includes(b.type) && (b.level ?? 1) >= reqLevel);

  if (!matchingBuilding) {
    const reqNames = def.buildings.map((t) => BUILDING_SHORT_NAMES[t]).join(' / ');
    return {
      ok: false,
      reason:
        reqLevel > 1
          ? `Benötigt: ${reqNames} auf Stufe ${reqLevel}`
          : `Benötigtes Gebäude (${reqNames}) nicht vorhanden`
    };
  }

  const costMetal = def.costMetal ?? 0;
  const costHe3 = def.costHe3 ?? 0;
  const payPlanet = matchingBuilding.planet ?? planet;

  if (costMetal > 0 && getPlanetMetal(economy, payPlanet) < costMetal) {
    const feLabel = payPlanet === 'moon' ? 'Mond-Fe' : 'Fe';
    return { ok: false, reason: `Nicht genug ${feLabel} (${costMetal} Fe benötigt)` };
  }
  if (costHe3 > 0 && !canAffordHe3(economy, costHe3, payPlanet)) {
    return { ok: false, reason: `Nicht genug ³He (${costHe3} ³He benötigt)` };
  }

  if (costMetal > 0) spendMetal(economy, costMetal, payPlanet);
  if (costHe3 > 0) spendHe3(economy, costHe3, payPlanet, moonBuildings);

  if (!economy.techUpgrades) economy.techUpgrades = [];
  economy.techUpgrades.push(upgradeId);

  if (upgradeId === 'energy_shields' && earthUnits && moonUnits) {
    activateEnergyShieldsForOwner(
      economy.owner,
      earthBuildings,
      moonBuildings,
      earthUnits,
      moonUnits
    );
  }

  return { ok: true, reason: `Forschung / Upgrade freigeschaltet: ${def.name}` };
}
