import {
  ALL_TECH_UPGRADE_IDS,
  getTechUpgradeDefinition,
  getUnitDefinition,
  type TechUpgradeId,
  type UnitTypeId
} from '../config';
import type { BuildingEntity, PlanetId, PlayerEconomy } from '../types/game';
import { getPlanetMetal, spendMetal } from './economy';

export interface TechUpgradeSpec {
  id: TechUpgradeId;
  name: string;
  description: string;
  costMetal: number;
  installed: boolean;
  unlocked: boolean;
  affordable: boolean;
  canPurchase: boolean;
  lockedReason: string | null;
}

export function hasTechUpgrade(economy: PlayerEconomy | undefined, id: TechUpgradeId): boolean {
  return Boolean(economy?.techUpgrades?.includes(id));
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

export function describeTechUpgradesForBuilding(
  building: BuildingEntity,
  economy: PlayerEconomy
): TechUpgradeSpec[] {
  const planetMetal = getPlanetMetal(economy, building.planet);
  const out: TechUpgradeSpec[] = [];

  for (const id of ALL_TECH_UPGRADE_IDS) {
    const def = getTechUpgradeDefinition(id);
    if (!def.buildings.includes(building.type)) continue;
    const installed = hasTechUpgrade(economy, id);
    const affordable = planetMetal >= def.costMetal;
    let unlocked = building.status === 'completed' && building.sellingRemainingSec === null;
    let lockedReason: string | null = null;
    if (building.status !== 'completed') {
      unlocked = false;
      lockedReason = 'Gebäude noch im Bau';
    } else if (building.sellingRemainingSec !== null) {
      unlocked = false;
      lockedReason = 'Abriss aktiv';
    }

    out.push({
      id,
      name: def.name,
      description: def.description,
      costMetal: def.costMetal,
      installed,
      unlocked,
      affordable,
      canPurchase: !installed && unlocked && affordable,
      lockedReason
    });
  }
  return out;
}

export function purchaseTechUpgrade(
  upgradeId: TechUpgradeId,
  economy: PlayerEconomy,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  planet: PlanetId,
  buildingId?: number
): { ok: boolean; reason: string } {
  const def = getTechUpgradeDefinition(upgradeId);
  if (!def) return { ok: false, reason: 'Unbekanntes Upgrade' };
  if (hasTechUpgrade(economy, upgradeId)) {
    return { ok: false, reason: `${def.name} ist bereits freigeschaltet` };
  }

  const allOwnCompleted = [...earthBuildings, ...moonBuildings].filter(
    (b) =>
      b.owner === economy.owner &&
      b.status === 'completed' &&
      b.hp > 0 &&
      b.sellingRemainingSec === null
  );
  const matchingBuilding =
    buildingId !== undefined
      ? allOwnCompleted.find((b) => b.id === buildingId && def.buildings.includes(b.type))
      : allOwnCompleted.find((b) => def.buildings.includes(b.type));

  if (!matchingBuilding) {
    return { ok: false, reason: 'Benötigtes Gebäude (fertiggestellt) nicht vorhanden' };
  }

  const payPlanet = matchingBuilding.planet ?? planet;
  if (!spendMetal(economy, def.costMetal, payPlanet)) {
    const feLabel = payPlanet === 'moon' ? 'Mond-Fe' : 'Fe';
    return { ok: false, reason: `Nicht genug ${feLabel} (${def.costMetal} Fe benötigt)` };
  }

  if (!economy.techUpgrades) economy.techUpgrades = [];
  economy.techUpgrades.push(upgradeId);
  return { ok: true, reason: `Upgrade freigeschaltet: ${def.name}` };
}
