import {
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  getUnitDefinition,
  UNITS_CONFIG,
  type BuildingTypeId
} from '../config';
import type {
  BuildingEntity,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  UnitEntity,
  WeaponDamageMode
} from '../types/game';
import { getPlanetMetal, spendMetal } from './economy';
import {
  hasEnergyShieldsUnlocked,
  hasTechUpgrade,
  hasTurretWeaponTypeExtension
} from './techUpgrades';

export {
  describeTechUpgradesForBuilding,
  getEffectiveUnitCost,
  getUnitFirepowerMultiplier,
  hasEnergyShieldsUnlocked,
  hasGlobalBuildingExtension,
  hasRecruitmentRegenExtension,
  hasStealthUnlocked,
  hasTechUpgrade,
  hasTurretWeaponTypeExtension,
  purchaseTechUpgrade,
  type TechUpgradeSpec
} from './techUpgrades';

export interface BuildingWeaponModeSwitchSpec {
  extensionUnlocked: boolean;
  currentMode: WeaponDamageMode;
  nextMode: WeaponDamageMode;
  targetMode: WeaponDamageMode | null;
  switchRemainingSec: number;
  switchTotalSec: number;
  cooldownRemainingSec: number;
  cooldownTotalSec: number;
  switchCostFe: number;
  energyExtraMw: number;
  affordable: boolean;
  canSwitch: boolean;
  lockedReason: string | null;
}

export interface WeaponModeTimerCallbacks {
  onEconomyDirty?: (owner: OwnerId) => void;
  onBuildingWeaponModeSwitched?: (building: BuildingEntity, newMode: WeaponDamageMode) => void;
  onUnitWeaponModeSwitched?: (unit: UnitEntity, newMode: WeaponDamageMode) => void;
}

export interface DamageApplyResult {
  shieldAbsorbed: boolean;
  shieldBroken: boolean;
  shieldDamage: number;
  hpDamage: number;
}

export function computeBuildingMaxShield(type: BuildingTypeId, level: number): number {
  const base = getBuildingDefinition(type).shield ?? 0;
  if (base <= 0) return 0;
  const mult = BUILDINGS_CONFIG.upgradeRules.hpMultipliers[level - 1] ?? 1.0;
  return Math.round(base * mult);
}

export function getEffectiveWeaponMode(entity: { weaponMode?: WeaponDamageMode }): WeaponDamageMode {
  return entity.weaponMode === 'energy' ? 'energy' : 'kinetic';
}

export function canUnitSwitchWeaponMode(unit: UnitEntity): boolean {
  return Boolean(getUnitDefinition(unit.type).canSwitchWeaponMode);
}

export function canBuildingSwitchWeaponMode(building: BuildingEntity): boolean {
  return Boolean(getBuildingDefinition(building.type).canSwitchWeaponMode);
}

export function getTurretWeaponModeExtraMw(building: BuildingEntity): number {
  if (!canBuildingSwitchWeaponMode(building) || building.status !== 'completed') return 0;
  if (getEffectiveWeaponMode(building) !== 'energy') return 0;
  const def = getBuildingDefinition(building.type);
  return def.energyModeExtraMw ?? BUILDINGS_CONFIG.upgradeRules.turretWeaponModes.energyModeExtraMw;
}

/**
 * Wendet das Kinetik-/Energiewaffen-Schere-Stein-Papier gegen Energieschilde und Basis-HP an:
 * - Kinetisch: stark gegen HP/Panzerung (1.25×), schwach gegen Schilde (0.55×)
 * - Energetisch: stark gegen Energieschilde (1.75×), schwächer gegen Basis-HP (0.75×)
 */
export function applyShieldAndHpDamage(
  target: { hp: number; shield?: number },
  rawDamage: number,
  weaponMode: WeaponDamageMode
): DamageApplyResult {
  const mult = UNITS_CONFIG.weaponModeRules.multipliers[weaponMode];
  const curShield = Math.max(0, target.shield ?? 0);

  if (curShield > 0) {
    const effShieldDmg = Math.max(1, rawDamage * mult.vsShield);
    if (effShieldDmg <= curShield) {
      target.shield = Math.max(0, curShield - effShieldDmg);
      return {
        shieldAbsorbed: true,
        shieldBroken: target.shield <= 0,
        shieldDamage: effShieldDmg,
        hpDamage: 0
      };
    }

    const usedFraction = curShield / Math.max(0.001, effShieldDmg);
    const remainingFraction = Math.max(0, 1 - usedFraction);
    target.shield = 0;
    const hpDmg = Math.max(1, Math.round(rawDamage * remainingFraction * mult.vsHp));
    target.hp -= hpDmg;
    return {
      shieldAbsorbed: true,
      shieldBroken: true,
      shieldDamage: curShield,
      hpDamage: hpDmg
    };
  }

  const hpDmg = Math.max(1, Math.round(rawDamage * mult.vsHp));
  target.hp -= hpDmg;
  return {
    shieldAbsorbed: false,
    shieldBroken: false,
    shieldDamage: 0,
    hpDamage: hpDmg
  };
}

/**
 * Regeneriert Energieschilde von Einheiten und fertigen Verteidigungsanlagen nach `regenDelaySec`
 * außerhalb des Kampfes. Bei Energiemangel pausiert die Schildregeneration von Gebäuden.
 */
export function regeneratePlanetShields(
  dtSec: number,
  nowMs: number,
  planet: PlanetId,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  economies: Record<OwnerId, PlayerEconomy>
): void {
  const cfg = UNITS_CONFIG.shieldRules;
  const delayMs = cfg.regenDelaySec * 1000;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.hp <= 0) continue;
    const econ = economies[u.owner];
    if (!hasEnergyShieldsUnlocked(econ)) {
      if ((u.maxShield ?? 0) !== 0 || (u.shield ?? 0) !== 0) {
        u.maxShield = 0;
        u.shield = 0;
      }
      continue;
    }
    const baseShield = getUnitDefinition(u.type).shield ?? 0;
    if (baseShield <= 0) continue;
    if ((u.maxShield ?? 0) !== baseShield) {
      u.maxShield = baseShield;
    }
    const maxS = u.maxShield ?? 0;
    const curS = u.shield ?? 0;
    if (curS >= maxS || nowMs - u.lastDamagedAtMs < delayMs) continue;
    u.shield = Math.min(maxS, curS + maxS * cfg.regenPercentPerSec * dtSec);
  }

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.hp <= 0) continue;
    const econ = economies[b.owner];
    if (!hasEnergyShieldsUnlocked(econ)) {
      if ((b.maxShield ?? 0) !== 0 || (b.shield ?? 0) !== 0) {
        b.maxShield = 0;
        b.shield = 0;
      }
      continue;
    }
    if (b.status !== 'completed') continue;
    const expectedMax = computeBuildingMaxShield(b.type, b.level ?? 1);
    if (expectedMax <= 0) continue;
    if ((b.maxShield ?? 0) !== expectedMax) {
      b.maxShield = expectedMax;
    }
    const curS = b.shield ?? 0;
    if (curS >= expectedMax || nowMs - b.lastDamagedAtMs < delayMs) continue;
    const pEnergy = econ?.planets[planet];
    if (pEnergy?.isLowPower) continue;
    b.shield = Math.min(expectedMax, curS + expectedMax * cfg.regenPercentPerSec * dtSec);
  }
}

export function describeBuildingWeaponModeSwitch(
  building: BuildingEntity,
  economy: PlayerEconomy
): BuildingWeaponModeSwitchSpec | null {
  if (!canBuildingSwitchWeaponMode(building)) return null;
  const cfg = BUILDINGS_CONFIG.upgradeRules.turretWeaponModes;
  const def = getBuildingDefinition(building.type);
  const extensionUnlocked = hasTurretWeaponTypeExtension(economy, building.type);
  const currentMode = getEffectiveWeaponMode(building);
  const nextMode: WeaponDamageMode = currentMode === 'kinetic' ? 'energy' : 'kinetic';
  const switchRemainingSec = Math.max(0, building.weaponSwitchRemainingSec ?? 0);
  const cooldownRemainingSec = Math.max(0, building.weaponSwitchCooldownSec ?? 0);
  const targetMode = switchRemainingSec > 0 ? (building.weaponTargetMode ?? nextMode) : null;
  const affordable = getPlanetMetal(economy, building.planet) >= cfg.switchCostFe;

  let lockedReason: string | null = null;
  if (building.status !== 'completed') lockedReason = 'Turm noch im Bau';
  else if (building.sellingRemainingSec !== null) lockedReason = 'Abriss aktiv';
  else if (!extensionUnlocked) lockedReason = 'Benötigt Erweiterung: Waffentyp (³He)';
  else if (switchRemainingSec > 0) lockedReason = `Umrüstung läuft (${switchRemainingSec.toFixed(1)}s)`;
  else if (cooldownRemainingSec > 0) lockedReason = `Waffen-Cooldown (${Math.ceil(cooldownRemainingSec)}s)`;

  return {
    extensionUnlocked,
    currentMode,
    nextMode,
    targetMode,
    switchRemainingSec,
    switchTotalSec: cfg.switchTimeSec,
    cooldownRemainingSec,
    cooldownTotalSec: cfg.switchCooldownSec,
    switchCostFe: cfg.switchCostFe,
    energyExtraMw: def.energyModeExtraMw ?? cfg.energyModeExtraMw,
    affordable,
    canSwitch: extensionUnlocked && lockedReason === null && affordable,
    lockedReason
  };
}

export function startBuildingWeaponModeSwitch(
  building: BuildingEntity,
  economy: PlayerEconomy
): { ok: boolean; reason: string; targetMode?: WeaponDamageMode } {
  const spec = describeBuildingWeaponModeSwitch(building, economy);
  if (!spec) return { ok: false, reason: 'Waffenwechsel für dieses Gebäude nicht verfügbar' };
  if (spec.lockedReason) return { ok: false, reason: spec.lockedReason };
  if (!spendMetal(economy, spec.switchCostFe, building.planet)) {
    const feLabel = building.planet === 'moon' ? 'Mond-Fe' : 'Fe';
    return { ok: false, reason: `Nicht genug ${feLabel} (${spec.switchCostFe} Fe benötigt)` };
  }

  building.weaponTargetMode = spec.nextMode;
  building.weaponSwitchRemainingSec = spec.switchTotalSec;
  building.weaponSwitchCooldownSec = 0;

  const label =
    spec.nextMode === 'energy'
      ? `Energiewaffe (+${spec.energyExtraMw} MW dauerhaft)`
      : 'Kinetikwaffe';
  return {
    ok: true,
    targetMode: spec.nextMode,
    reason: `Turm-Umrüstung gestartet → ${label} (${spec.switchTotalSec}s · -${spec.switchCostFe} Fe)`
  };
}

export function startUnitsWeaponModeSwitch(
  units: UnitEntity[],
  economy: PlayerEconomy,
  planet: PlanetId,
  explicitTargetMode?: WeaponDamageMode
): { ok: boolean; switchedCount: number; reason: string } {
  if (!hasTechUpgrade(economy, 'energy_weapons')) {
    return {
      ok: false,
      switchedCount: 0,
      reason: 'Benötigt Forschung im Labor: Energiewaffen (Einheiten)'
    };
  }

  const rules = UNITS_CONFIG.weaponModeRules;
  const eligible = units.filter(
    (u) =>
      u.hp > 0 &&
      canUnitSwitchWeaponMode(u) &&
      (u.weaponSwitchRemainingSec ?? 0) <= 0 &&
      (u.weaponSwitchCooldownSec ?? 0) <= 0
  );
  if (eligible.length === 0) {
    return {
      ok: false,
      switchedCount: 0,
      reason: 'Einheiten rüsten bereits um oder befinden sich im Cooldown'
    };
  }

  const desiredMode: WeaponDamageMode =
    explicitTargetMode ??
    (eligible.some((u) => getEffectiveWeaponMode(u) === 'kinetic') ? 'energy' : 'kinetic');

  const toSwitch = eligible.filter((u) => getEffectiveWeaponMode(u) !== desiredMode);
  if (toSwitch.length === 0) {
    return {
      ok: false,
      switchedCount: 0,
      reason: `Ausgewählte Einheiten nutzen bereits ${desiredMode === 'energy' ? 'Energiewaffen' : 'Kinetikwaffen'}`
    };
  }

  let switchedCount = 0;
  for (const u of toSwitch) {
    if (!spendMetal(economy, rules.unitSwitchCostFe, planet)) break;
    u.weaponTargetMode = desiredMode;
    u.weaponSwitchRemainingSec = rules.switchTimeSec;
    u.weaponSwitchCooldownSec = 0;
    switchedCount++;
  }

  if (switchedCount === 0) {
    const feLabel = planet === 'moon' ? 'Mond-Fe' : 'Fe';
    return {
      ok: false,
      switchedCount: 0,
      reason: `Nicht genug ${feLabel} (${rules.unitSwitchCostFe} Fe pro Einheit benötigt)`
    };
  }

  const label = desiredMode === 'energy' ? 'Energiewaffen' : 'Kinetikwaffen';
  const totalCost = switchedCount * rules.unitSwitchCostFe;
  return {
    ok: true,
    switchedCount,
    reason: `${switchedCount} Einheit(en) rüsten auf ${label} um (${rules.switchTimeSec}s · -${totalCost} Fe)`
  };
}

export function updateWeaponSwitchTimers(
  dtSec: number,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  callbacks: WeaponModeTimerCallbacks
): void {
  const unitRules = UNITS_CONFIG.weaponModeRules;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    const rem = u.weaponSwitchRemainingSec ?? 0;
    if (rem > 0) {
      const next = Math.max(0, rem - dtSec);
      u.weaponSwitchRemainingSec = next;
      if (next <= 0) {
        const nextMode = u.weaponTargetMode ?? (getEffectiveWeaponMode(u) === 'kinetic' ? 'energy' : 'kinetic');
        u.weaponMode = nextMode;
        u.weaponTargetMode = null;
        u.weaponSwitchRemainingSec = 0;
        u.weaponSwitchCooldownSec = unitRules.switchCooldownSec;
        callbacks.onUnitWeaponModeSwitched?.(u, nextMode);
      }
    } else if ((u.weaponSwitchCooldownSec ?? 0) > 0) {
      u.weaponSwitchCooldownSec = Math.max(0, (u.weaponSwitchCooldownSec ?? 0) - dtSec);
    }
  }

  const turretRules = BUILDINGS_CONFIG.upgradeRules.turretWeaponModes;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!canBuildingSwitchWeaponMode(b)) continue;
    const rem = b.weaponSwitchRemainingSec ?? 0;
    if (rem > 0) {
      const next = Math.max(0, rem - dtSec);
      b.weaponSwitchRemainingSec = next;
      if (next <= 0) {
        const nextMode = b.weaponTargetMode ?? (getEffectiveWeaponMode(b) === 'kinetic' ? 'energy' : 'kinetic');
        b.weaponMode = nextMode;
        b.weaponTargetMode = null;
        b.weaponSwitchRemainingSec = 0;
        b.weaponSwitchCooldownSec = turretRules.switchCooldownSec;
        callbacks.onEconomyDirty?.(b.owner);
        callbacks.onBuildingWeaponModeSwitched?.(b, nextMode);
      }
    } else if ((b.weaponSwitchCooldownSec ?? 0) > 0) {
      b.weaponSwitchCooldownSec = Math.max(0, (b.weaponSwitchCooldownSec ?? 0) - dtSec);
    }
  }
}
