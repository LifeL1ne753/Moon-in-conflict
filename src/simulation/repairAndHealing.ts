import {
  BUILDING_DISPLAY_NAMES,
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  PRODUCTION_BUILDINGS,
  UNITS_CONFIG,
  type BuildingTypeId,
  type UnitTypeId
} from '../config';
import type {
  BuildingEntity,
  BuildingLevel,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  UnitEntity
} from '../types/game';
import { computeBuildingMaxHp, getBuildingTotalInvestedFe } from './buildingUpgrades';
import { getPlanetMetal, spendMetal } from './economy';
import {
  getEffectiveUnitCost,
  hasGlobalBuildingExtension,
  hasRecruitmentRegenExtension
} from './techUpgrades';

export interface ManualBuildingRepairSpec {
  active: boolean;
  damaged: boolean;
  missingHp: number;
  repairRateHpPerSec: number;
  estimatedRemainingFe: number;
  combatCooldownSec: number;
  hasResources: boolean;
  canToggle: boolean;
  lockedReason: string | null;
}

let cachedStrongestUnitMaxHp: number | null = null;
let cachedStrongestBuildingMaxHp: number | null = null;

/**
 * Ermittelt dynamisch die höchsten Max-HP aller rekrutierbaren/steuerbaren Einheiten aus units.json.
 */
export function getStrongestUnitMaxHp(): number {
  if (cachedStrongestUnitMaxHp !== null) return cachedStrongestUnitMaxHp;
  let maxHp = 0;
  for (const id of Object.keys(UNITS_CONFIG.units) as UnitTypeId[]) {
    const def = getUnitDefinition(id);
    if (def.controllable && def.hp > maxHp) {
      maxHp = def.hp;
    }
  }
  cachedStrongestUnitMaxHp = Math.max(1, maxHp);
  return cachedStrongestUnitMaxHp;
}

/**
 * Heilrate für den 5F-Regenerierungsradius von Rekrutierungsgebäuden:
 * Max-HP_stärkste_Einheit / 20 HP/s (stärkste Einheit erhält in 20 s 100 % HP).
 */
export function getRecruitmentHealRateHpPerSec(): number {
  const sec = BUILDINGS_CONFIG.upgradeRules.recruitmentRegen.fullHealStrongestUnitSec;
  return getStrongestUnitMaxHp() / Math.max(1, sec);
}

/**
 * Ermittelt dynamisch die höchsten Max-HP aller Gebäude (inkl. max. Ausbaustufe) aus buildings.json.
 */
export function getStrongestBuildingMaxHp(): number {
  if (cachedStrongestBuildingMaxHp !== null) return cachedStrongestBuildingMaxHp;
  const maxLevel = BUILDINGS_CONFIG.upgradeRules.maxLevel as BuildingLevel;
  let maxHp = 0;
  for (const id of Object.keys(BUILDINGS_CONFIG.buildings) as BuildingTypeId[]) {
    const hp = computeBuildingMaxHp(id, maxLevel);
    if (hp > maxHp) maxHp = hp;
  }
  cachedStrongestBuildingMaxHp = Math.max(1, maxHp);
  return cachedStrongestBuildingMaxHp;
}

/**
 * Manuelle Gebäude-Reparaturrate:
 * Max-HP_stärkstes_Gebäude / 80 HP/s (stärkstes Gebäude erhält in 80 s 100 % HP – verdoppelte Reparaturzeit).
 */
export function getManualBuildingRepairRateHpPerSec(): number {
  const sec = BUILDINGS_CONFIG.buildingRules.manualRepair.fullRepairStrongestBuildingSec;
  return getStrongestBuildingMaxHp() / Math.max(1, sec);
}

/**
 * Aktueller Gebäudepreis in Fe (inkl. Ausbaustufen & gebäudespezifischer Erweiterungen;
 * für HQ/Mond-Außenposten wird der konfigurierte Basiswert verwendet).
 */
export function getBuildingCurrentPriceFe(building: BuildingEntity): number {
  const def = getBuildingDefinition(building.type);
  let price = getBuildingTotalInvestedFe(building);
  if ((def.cost ?? 0) <= 0) {
    price +=
      def.moonKitCost ?? BUILDINGS_CONFIG.buildingRules.manualRepair.hqRepairBaseCostFe;
  }
  return Math.max(1, price);
}

export function describeManualBuildingRepair(
  building: BuildingEntity,
  economy: PlayerEconomy,
  nowMs: number
): ManualBuildingRepairSpec | null {
  if (building.hp <= 0 || building.hp >= building.maxHp || building.sellingRemainingSec !== null) {
    return null;
  }

  const cfg = BUILDINGS_CONFIG.buildingRules.manualRepair;
  const missingHp = Math.max(0, building.maxHp - building.hp);
  const fullRepairCostFe =
    getBuildingCurrentPriceFe(building) * cfg.repairCostBuildingPriceRatio;
  const estimatedRemainingFe = Math.max(
    1,
    Math.ceil((missingHp / Math.max(1, building.maxHp)) * fullRepairCostFe)
  );
  const elapsedSinceHitMs = nowMs - building.lastDamagedAtMs;
  const combatCooldownSec = Math.max(0, (cfg.combatDelaySec * 1000 - elapsedSinceHitMs) / 1000);
  const active = Boolean(building.repairActive);
  const hasResources = getPlanetMetal(economy, building.planet) >= 0.5;

  let lockedReason: string | null = null;
  if (!active) {
    if (combatCooldownSec > 0) {
      lockedReason = `Beschuss (${Math.ceil(combatCooldownSec)}s)`;
    } else if (!hasResources) {
      lockedReason = 'Nicht genug Fe';
    }
  }

  return {
    active,
    damaged: missingHp > 0,
    missingHp,
    repairRateHpPerSec: getManualBuildingRepairRateHpPerSec(),
    estimatedRemainingFe,
    combatCooldownSec,
    hasResources,
    canToggle: active || lockedReason === null,
    lockedReason
  };
}

export function toggleManualBuildingRepair(
  building: BuildingEntity,
  economy: PlayerEconomy,
  nowMs: number
): { ok: boolean; active: boolean; reason: string } {
  if (building.sellingRemainingSec !== null) {
    return { ok: false, active: false, reason: 'Abriss aktiv – Reparatur nicht möglich' };
  }
  if (building.hp <= 0 || building.hp >= building.maxHp) {
    building.repairActive = false;
    return { ok: false, active: false, reason: 'Gebäude hat bereits volle HP' };
  }

  if (building.repairActive) {
    building.repairActive = false;
    return {
      ok: true,
      active: false,
      reason: `Reparatur pausiert: ${BUILDING_DISPLAY_NAMES[building.type]}`
    };
  }

  const spec = describeManualBuildingRepair(building, economy, nowMs);
  if (!spec) {
    return { ok: false, active: false, reason: 'Reparatur derzeit nicht verfügbar' };
  }
  if (spec.combatCooldownSec > 0) {
    return {
      ok: false,
      active: false,
      reason: `Unter Beschuss – Reparatur in ${Math.ceil(spec.combatCooldownSec)}s möglich`
    };
  }
  if (!spec.hasResources) {
    const feLabel = building.planet === 'moon' ? 'Mond-Fe' : 'Fe';
    return { ok: false, active: false, reason: `Nicht genug ${feLabel} für Reparatur` };
  }

  building.repairActive = true;
  return {
    ok: true,
    active: true,
    reason: `Reparatur gestartet: ${BUILDING_DISPLAY_NAMES[building.type]} (~${spec.estimatedRemainingFe} Fe)`
  };
}

/**
 * Globale Mauer-Selbstreparatur (1 Upgrade ab Mauer Stufe 3 für alle eigenen Mauern):
 * Langsame Selbstheilung, pausiert bei Beschuss (startet 4 s nach Beschusspause neu),
 * Energiemangel oder unzureichenden Fe-Ressourcen.
 */
export function updateSelfHealingWalls(
  dtSec: number,
  nowMs: number,
  planet: PlanetId,
  buildings: BuildingEntity[],
  economies: Record<OwnerId, PlayerEconomy>
): void {
  const cfg = BUILDINGS_CONFIG.upgradeRules.wall.selfRepairExtension;
  const delayMs = cfg.combatDelaySec * 1000;
  const costRatio = cfg.repairCostWallPriceRatio ?? 0.5;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (
      b.type !== 'wall' ||
      b.status !== 'completed' ||
      b.hp <= 0 ||
      b.hp >= b.maxHp ||
      b.sellingRemainingSec !== null ||
      b.repairActive
    ) {
      continue;
    }
    const econ = economies[b.owner];
    if (!hasGlobalBuildingExtension(econ, 'wall_self_repair')) continue;
    if (nowMs - b.lastDamagedAtMs < delayMs) continue;

    const pEnergy = econ.planets[planet];
    if (cfg.requiresPositiveEnergy && (!pEnergy || pEnergy.isLowPower || pEnergy.energyBalance < 0)) {
      continue;
    }

    const healHp = Math.min(b.maxHp - b.hp, b.maxHp * cfg.healPercentMaxHpPerSec * dtSec);
    if (healHp <= 0) continue;

    const fullCostFe = getBuildingCurrentPriceFe(b) * costRatio;
    const costFe = (healHp / Math.max(1, b.maxHp)) * fullCostFe;
    if (costFe > 0 && getPlanetMetal(econ, planet) < costFe) {
      continue;
    }
    if (costFe > 0) spendMetal(econ, costFe, planet);
    b.hp = Math.min(b.maxHp, b.hp + healHp);
  }
}

/**
 * HP-Regenerierungsradius (5 Felder) für Rekrutierungsgebäude nach freigeschaltetem St.-2-Upgrade:
 * - Gilt permanent für alle eigenen Gebäude derselben Art.
 * - Heilt nur eigene Einheiten, die genau dieses Gebäude rekrutieren kann.
 * - Heilrate: Max-HP_stärkste_Einheit / 20 HP/s.
 * - Kosten: 50 % des aktuellen Einheitenpreises für 100 % Heilung (kontinuierlich).
 * - Pausiert bei Beschuss (4 s nach Beschusspause Neustart) oder mangelnden Fe-Ressourcen.
 */
export function updateRecruitmentBuildingHealing(
  dtSec: number,
  nowMs: number,
  planet: PlanetId,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  economies: Record<OwnerId, PlayerEconomy>,
  ts: number
): void {
  const cfg = BUILDINGS_CONFIG.upgradeRules.recruitmentRegen;
  const radiusPx = cfg.radiusTiles * ts;
  const delayMs = cfg.combatDelaySec * 1000;
  const healRate = getRecruitmentHealRateHpPerSec();
  const healedUnitIds = new Set<number>();

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (
      b.status !== 'completed' ||
      b.hp <= 0 ||
      b.sellingRemainingSec !== null ||
      !PRODUCTION_BUILDINGS.includes(b.type)
    ) {
      continue;
    }
    const econ = economies[b.owner];
    if (!hasRecruitmentRegenExtension(econ, b.type)) continue;

    const producible = getProducibleUnitsForBuilding(b.type);
    if (producible.length === 0) continue;

    for (let j = 0; j < units.length; j++) {
      const u = units[j];
      if (
        u.owner !== b.owner ||
        u.hp <= 0 ||
        u.hp >= u.maxHp ||
        healedUnitIds.has(u.id) ||
        !producible.includes(u.type)
      ) {
        continue;
      }
      if (nowMs - u.lastDamagedAtMs < delayMs) continue;
      if (distancePointToBuildingRectPx(u.x, u.y, b, ts) > radiusPx) continue;

      const healHp = Math.min(u.maxHp - u.hp, healRate * dtSec);
      if (healHp <= 0) continue;

      const unitPrice = getEffectiveUnitCost(u.type, econ);
      const costFe = (healHp / Math.max(1, u.maxHp)) * unitPrice * cfg.healCostUnitPriceRatio;
      if (costFe > 0 && getPlanetMetal(econ, planet) < costFe) {
        continue;
      }
      if (costFe > 0) spendMetal(econ, costFe, planet);
      u.hp = Math.min(u.maxHp, u.hp + healHp);
      healedUnitIds.add(u.id);
    }
  }
}

/**
 * Manuelle Gebäudereparatur:
 * - Reparaturrate: Max-HP_stärkstes_Gebäude / 80 HP/s (verdoppelte Reparaturzeit).
 * - Kosten: kontinuierlich 75 % des aktuellen Gebäudepreises für 100 % Reparatur.
 * - Stoppt automatisch bei Beschuss (4 s Sperre), Fe-Mangel, Abriss oder voller HP.
 */
export function updateManualBuildingRepairs(
  dtSec: number,
  nowMs: number,
  planet: PlanetId,
  buildings: BuildingEntity[],
  economies: Record<OwnerId, PlayerEconomy>
): void {
  const cfg = BUILDINGS_CONFIG.buildingRules.manualRepair;
  const delayMs = cfg.combatDelaySec * 1000;
  const repairRate = getManualBuildingRepairRateHpPerSec();

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b.repairActive) continue;
    if (b.hp <= 0 || b.hp >= b.maxHp || b.sellingRemainingSec !== null) {
      b.repairActive = false;
      continue;
    }
    if (nowMs - b.lastDamagedAtMs < delayMs) {
      b.repairActive = false;
      continue;
    }

    const econ = economies[b.owner];
    const healHp = Math.min(b.maxHp - b.hp, repairRate * dtSec);
    if (healHp <= 0) {
      b.repairActive = false;
      continue;
    }

    const fullCostFe = getBuildingCurrentPriceFe(b) * cfg.repairCostBuildingPriceRatio;
    const costFe = (healHp / Math.max(1, b.maxHp)) * fullCostFe;
    if (costFe > 0 && getPlanetMetal(econ, planet) < costFe) {
      b.repairActive = false;
      continue;
    }

    if (costFe > 0) spendMetal(econ, costFe, planet);
    b.hp = Math.min(b.maxHp, b.hp + healHp);
    if (b.hp >= b.maxHp) {
      b.hp = b.maxHp;
      b.repairActive = false;
    }
  }
}

function distancePointToBuildingRectPx(
  px: number,
  py: number,
  building: BuildingEntity,
  ts: number
): number {
  const minX = building.footprint.minX * ts;
  const maxX = (building.footprint.maxX + 1) * ts;
  const minY = building.footprint.minY * ts;
  const maxY = (building.footprint.maxY + 1) * ts;
  const cx = Math.max(minX, Math.min(maxX, px));
  const cy = Math.max(minY, Math.min(maxY, py));
  return Math.hypot(px - cx, py - cy);
}
