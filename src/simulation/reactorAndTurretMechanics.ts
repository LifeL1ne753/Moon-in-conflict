import {
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  type BuildingTypeId
} from '../config';
import type {
  BuildingEntity,
  PlayerEconomy,
  TurretCombatMode,
  WeaponTypeId
} from '../types/game';
import type { BuildingExtensionSpec } from './buildingUpgrades';
import {
  computeReactorEffectiveEnergy,
  getPlanetMetal,
  getReactorEfficiencyBonusRatio,
  spendMetal
} from './economy';

export { computeReactorEffectiveEnergy, getReactorEfficiencyBonusRatio };

export interface ReactorOverclockSpec {
  costMetal: number;
  bonusPercent: number;
  durationSec: number;
  cooldownSec: number;
  activeRemainingSec: number;
  cooldownRemainingSec: number;
  unlocked: boolean;
  affordable: boolean;
  canActivate: boolean;
  lockedReason: string | null;
}

export interface TurretModeWeaponSpec {
  weapon: WeaponTypeId;
  dps: number;
  range: number;
}

export interface TurretModeSwitchSpec {
  currentMode: TurretCombatMode;
  nextMode: TurretCombatMode;
  targetMode: TurretCombatMode | null;
  reconfigureRemainingSec: number;
  reconfigureTotalSec: number;
  cooldownRemainingSec: number;
  cooldownTotalSec: number;
  canSwitch: boolean;
  lockedReason: string | null;
}

export interface ReactorTurretTimerCallbacks {
  onEconomyDirty?: (owner: BuildingEntity['owner']) => void;
  onReactorOverclockEnded?: (building: BuildingEntity) => void;
  onTurretModeSwitched?: (building: BuildingEntity, newMode: TurretCombatMode) => void;
}

export function formatTimerMMSS(sec: number): string {
  const clamped = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(clamped / 60);
  const rem = clamped % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

export function describeReactorExtensions(
  building: BuildingEntity,
  economy: PlayerEconomy
): BuildingExtensionSpec[] {
  if (building.type !== 'reactor') return [];

  const reactorRules = BUILDINGS_CONFIG.upgradeRules.reactor;
  const effCfg = reactorRules.efficiencyExtension;
  const exCfg = reactorRules.explosionProtection;
  const level = building.level ?? 1;
  const planetMetal = getPlanetMetal(economy, building.planet);

  const checkUnlock = (reqLevel: number): { unlocked: boolean; lockedReason: string | null } => {
    if (building.status !== 'completed') {
      return { unlocked: false, lockedReason: 'Gebäude noch im Bau' };
    }
    if (building.sellingRemainingSec !== null) {
      return { unlocked: false, lockedReason: 'Abriss aktiv' };
    }
    if (level < reqLevel) {
      return { unlocked: false, lockedReason: `Benötigt: Reaktor Stufe ${reqLevel}` };
    }
    return { unlocked: true, lockedReason: null };
  };

  const effInstalled = building.extensions?.includes('reactor_efficiency') ?? false;
  const effUnlock = checkUnlock(effCfg.requiredLevel);
  const effAffordable = planetMetal >= effCfg.costMetal;
  const pct2 = Math.round(effCfg.level2BonusRatio * 100);
  const pct3 = Math.round(effCfg.level3BonusRatio * 100);

  const exInstalled = Boolean(economy.reactorExplosionProtected);
  const exUnlock = checkUnlock(exCfg.requiredLevel);
  const exAffordable = planetMetal >= exCfg.costMetal;
  const blastRadius = reactorRules.explosion.radiusTiles;
  const blastDmg = Math.round(
    getBuildingDefinition('reactor').hp * reactorRules.explosion.damageBaseHpRatio
  );

  return [
    {
      id: 'reactor_efficiency',
      name: 'Effizienzerweiterung',
      description: effInstalled
        ? level >= 3
          ? `+${pct3} % Basis-MW aktiv (Stufe 3 · dauerhaft)`
          : `+${pct2} % Basis-MW aktiv · +${pct3} % bei Ausbau auf St. 3`
        : `+${pct2} % MW auf St. 2, insgesamt +${pct3} % MW ab St. 3 (dauerhaft)`,
      costMetal: effCfg.costMetal,
      costHe3: 0,
      installed: effInstalled,
      unlocked: effUnlock.unlocked,
      affordable: effAffordable,
      canPurchase: !effInstalled && effUnlock.unlocked && effAffordable,
      lockedReason: effUnlock.lockedReason
    },
    {
      id: 'reactor_ex_protection',
      name: 'Ex-Schutz-Upgrade (Global)',
      description: exInstalled
        ? 'Alle bestehenden & künftigen Reaktoren sind explosionssicher'
        : `Deaktiviert Reaktor-Explosion (${blastRadius}F · ${blastDmg} DMG) dauerhaft für alle Reaktoren`,
      costMetal: exCfg.costMetal,
      costHe3: 0,
      installed: exInstalled,
      unlocked: exUnlock.unlocked,
      affordable: exAffordable,
      canPurchase: !exInstalled && exUnlock.unlocked && exAffordable,
      lockedReason: exUnlock.lockedReason
    }
  ];
}

export function describeReactorOverclock(
  building: BuildingEntity,
  economy: PlayerEconomy
): ReactorOverclockSpec | null {
  if (building.type !== 'reactor') return null;

  const cfg = BUILDINGS_CONFIG.upgradeRules.reactor.overclock;
  const level = building.level ?? 1;
  const activeRemainingSec = Math.max(0, building.overclockRemainingSec ?? 0);
  const cooldownRemainingSec = Math.max(0, building.overclockCooldownSec ?? 0);
  const affordable = getPlanetMetal(economy, building.planet) >= cfg.costMetal;

  let unlocked = building.status === 'completed' && level >= cfg.requiredLevel;
  let lockedReason: string | null = null;
  if (building.status !== 'completed') {
    unlocked = false;
    lockedReason = 'Gebäude noch im Bau';
  } else if (building.sellingRemainingSec !== null) {
    unlocked = false;
    lockedReason = 'Abriss aktiv';
  } else if (level < cfg.requiredLevel) {
    unlocked = false;
    lockedReason = `Benötigt: Reaktor Stufe ${cfg.requiredLevel}`;
  } else if (activeRemainingSec > 0) {
    lockedReason = `Läuft (${formatTimerMMSS(activeRemainingSec)})`;
  } else if (cooldownRemainingSec > 0) {
    lockedReason = `Cooldown (${formatTimerMMSS(cooldownRemainingSec)})`;
  }

  return {
    costMetal: cfg.costMetal,
    bonusPercent: Math.round(cfg.energyBonusRatio * 100),
    durationSec: cfg.durationSec,
    cooldownSec: cfg.cooldownSec,
    activeRemainingSec,
    cooldownRemainingSec,
    unlocked,
    affordable,
    canActivate:
      unlocked && affordable && activeRemainingSec <= 0 && cooldownRemainingSec <= 0,
    lockedReason
  };
}

export function activateReactorOverclock(
  building: BuildingEntity,
  economy: PlayerEconomy
): { ok: boolean; reason: string } {
  const spec = describeReactorOverclock(building, economy);
  if (!spec) {
    return { ok: false, reason: 'Overclocking ist nur für Reaktoren verfügbar' };
  }
  if (spec.activeRemainingSec > 0) {
    return {
      ok: false,
      reason: `Overclocking läuft bereits (${formatTimerMMSS(spec.activeRemainingSec)})`
    };
  }
  if (spec.cooldownRemainingSec > 0) {
    return {
      ok: false,
      reason: `Overclocking im Cooldown (${formatTimerMMSS(spec.cooldownRemainingSec)})`
    };
  }
  if (!spec.unlocked) {
    return { ok: false, reason: spec.lockedReason ?? 'Voraussetzung nicht erfüllt' };
  }
  if (!spendMetal(economy, spec.costMetal, building.planet)) {
    const feLabel = building.planet === 'moon' ? 'Mond-Fe' : 'Fe';
    return { ok: false, reason: `Nicht genug ${feLabel} (${spec.costMetal} Fe benötigt)` };
  }

  building.overclockRemainingSec = spec.durationSec;
  building.overclockCooldownSec = 0;

  return {
    ok: true,
    reason: `Reaktor-Overclocking aktiviert (+${spec.bonusPercent} % MW für ${formatTimerMMSS(spec.durationSec)})`
  };
}

export function isSwitchableTurret(type: BuildingTypeId): boolean {
  return type === 'turret_ground' || type === 'turret_aa';
}

export function getEffectiveTurretMode(building: BuildingEntity): TurretCombatMode {
  if (building.turretMode === 'ground' || building.turretMode === 'air') {
    return building.turretMode;
  }
  return building.type === 'turret_aa' ? 'air' : 'ground';
}

export function getTurretModeWeaponSpec(mode: TurretCombatMode): TurretModeWeaponSpec {
  const cfg = BUILDINGS_CONFIG.upgradeRules.turretModes.modes[mode];
  return {
    weapon: cfg.weapon as WeaponTypeId,
    dps: cfg.dps,
    range: cfg.range
  };
}

export function describeTurretModeSwitch(building: BuildingEntity): TurretModeSwitchSpec | null {
  if (!isSwitchableTurret(building.type)) return null;

  const cfg = BUILDINGS_CONFIG.upgradeRules.turretModes;
  const currentMode = getEffectiveTurretMode(building);
  const nextMode: TurretCombatMode = currentMode === 'ground' ? 'air' : 'ground';
  const reconfigureRemainingSec = Math.max(0, building.turretSwitchRemainingSec ?? 0);
  const cooldownRemainingSec = Math.max(0, building.turretSwitchCooldownSec ?? 0);
  const targetMode =
    reconfigureRemainingSec > 0 ? (building.turretTargetMode ?? nextMode) : null;

  let lockedReason: string | null = null;
  if (building.status !== 'completed') {
    lockedReason = 'Turm noch im Bau';
  } else if (building.sellingRemainingSec !== null) {
    lockedReason = 'Abriss aktiv';
  } else if (reconfigureRemainingSec > 0) {
    lockedReason = `Umbau läuft (${reconfigureRemainingSec.toFixed(1)}s)`;
  } else if (cooldownRemainingSec > 0) {
    lockedReason = `Umschalt-Cooldown (${Math.ceil(cooldownRemainingSec)}s)`;
  }

  return {
    currentMode,
    nextMode,
    targetMode,
    reconfigureRemainingSec,
    reconfigureTotalSec: cfg.reconfigureTimeSec,
    cooldownRemainingSec,
    cooldownTotalSec: cfg.switchCooldownSec,
    canSwitch: lockedReason === null,
    lockedReason
  };
}

export function startTurretModeSwitch(
  building: BuildingEntity
): { ok: boolean; reason: string; targetMode?: TurretCombatMode } {
  const spec = describeTurretModeSwitch(building);
  if (!spec) {
    return { ok: false, reason: 'Modus-Umschaltung ist nur für Verteidigungstürme verfügbar' };
  }
  if (!spec.canSwitch) {
    return { ok: false, reason: spec.lockedReason ?? 'Umschaltung derzeit nicht möglich' };
  }

  building.turretTargetMode = spec.nextMode;
  building.turretSwitchRemainingSec = spec.reconfigureTotalSec;
  building.turretSwitchCooldownSec = 0;

  const targetLabel = spec.nextMode === 'air' ? 'Luft (Flak)' : 'Boden (Kanone)';
  return {
    ok: true,
    targetMode: spec.nextMode,
    reason: `Turm-Umbau gestartet → ${targetLabel} (${spec.reconfigureTotalSec}s)`
  };
}

/**
 * Aktualisiert Reaktor-Overclocking-Timer sowie Turm-Umbau- und Cooldown-Timer pro Tick.
 */
export function updateReactorAndTurretTimers(
  building: BuildingEntity,
  dtSec: number,
  callbacks: ReactorTurretTimerCallbacks
): void {
  if (building.type === 'reactor') {
    const ocRem = building.overclockRemainingSec ?? 0;
    if (ocRem > 0) {
      const next = Math.max(0, ocRem - dtSec);
      building.overclockRemainingSec = next;
      if (next <= 0) {
        building.overclockRemainingSec = 0;
        building.overclockCooldownSec = BUILDINGS_CONFIG.upgradeRules.reactor.overclock.cooldownSec;
        callbacks.onEconomyDirty?.(building.owner);
        callbacks.onReactorOverclockEnded?.(building);
      }
    } else if ((building.overclockCooldownSec ?? 0) > 0) {
      building.overclockCooldownSec = Math.max(0, (building.overclockCooldownSec ?? 0) - dtSec);
    }
    return;
  }

  if (isSwitchableTurret(building.type)) {
    const switchRem = building.turretSwitchRemainingSec ?? 0;
    if (switchRem > 0) {
      const next = Math.max(0, switchRem - dtSec);
      building.turretSwitchRemainingSec = next;
      if (next <= 0) {
        const nextMode =
          building.turretTargetMode ??
          (getEffectiveTurretMode(building) === 'ground' ? 'air' : 'ground');
        building.turretMode = nextMode;
        building.turretTargetMode = null;
        building.turretSwitchRemainingSec = 0;
        building.turretSwitchCooldownSec =
          BUILDINGS_CONFIG.upgradeRules.turretModes.switchCooldownSec;
        callbacks.onTurretModeSwitched?.(building, nextMode);
      }
    } else if ((building.turretSwitchCooldownSec ?? 0) > 0) {
      building.turretSwitchCooldownSec = Math.max(
        0,
        (building.turretSwitchCooldownSec ?? 0) - dtSec
      );
    }
  }
}
