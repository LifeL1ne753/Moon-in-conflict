import {
  BUILDING_DISPLAY_NAMES,
  BUILDING_SHORT_NAMES,
  BUILDINGS_CONFIG
} from '../config';
import type {
  BuildingEntity,
  BuildingExtensionId,
  PlayerEconomy
} from '../types/game';
import { canAffordHe3, getPlanetMetal, spendHe3, spendMetal } from './economy';
import { describeReactorExtensions } from './reactorAndTurretMechanics';
import {
  getRecruitmentRegenExtensionId,
  grantGlobalBuildingExtension,
  hasGlobalBuildingExtension
} from './techUpgrades';

export interface BuildingExtensionSpec {
  id: BuildingExtensionId;
  name: string;
  description: string;
  costMetal: number;
  costHe3: number;
  installed: boolean;
  unlocked: boolean;
  affordable: boolean;
  canPurchase: boolean;
  lockedReason: string | null;
}

export const ALL_BUILDING_EXTENSION_IDS: readonly BuildingExtensionId[] = [
  'wall_self_repair',
  'reactor_efficiency',
  'reactor_ex_protection',
  'turret_ground_weapon_type',
  'turret_aa_weapon_type',
  'regen_radius_barracks',
  'regen_radius_factory',
  'regen_radius_airfield',
  'regen_radius_spaceport'
];

export function describeBuildingExtensions(
  building: BuildingEntity,
  economy: PlayerEconomy
): BuildingExtensionSpec[] {
  if (building.type === 'reactor') {
    return describeReactorExtensions(building, economy);
  }

  const level = building.level ?? 1;
  const planetMetal = getPlanetMetal(economy, building.planet);

  const checkBaseUnlock = (reqLevel: number): { unlocked: boolean; lockedReason: string | null } => {
    if (building.status !== 'completed') {
      return { unlocked: false, lockedReason: 'Gebäude noch im Bau' };
    }
    if (building.sellingRemainingSec !== null) {
      return { unlocked: false, lockedReason: 'Abriss aktiv' };
    }
    if (level < reqLevel) {
      return {
        unlocked: false,
        lockedReason: `Benötigt: ${BUILDING_SHORT_NAMES[building.type]} Stufe ${reqLevel}`
      };
    }
    return { unlocked: true, lockedReason: null };
  };

  if (building.type === 'wall') {
    const cfg = BUILDINGS_CONFIG.upgradeRules.wall.selfRepairExtension;
    const installed = hasGlobalBuildingExtension(economy, 'wall_self_repair');
    const ul = checkBaseUnlock(cfg.requiredLevel);
    const affordable = planetMetal >= cfg.costMetal;
    return [
      {
        id: 'wall_self_repair',
        name: 'Selbstreparatur (Alle Mauern)',
        description: installed
          ? `Aktiv für alle eigenen Mauern · langsame Selbstheilung (${cfg.combatDelaySec} s nach Beschuss · pausiert bei Ressourcenmangel)`
          : `Einmaliges Upgrade für alle eigenen Mauern · langsame Selbstheilung (${cfg.combatDelaySec} s nach Beschuss · pausiert bei Ressourcenmangel)`,
        costMetal: cfg.costMetal,
        costHe3: 0,
        installed,
        unlocked: ul.unlocked,
        affordable,
        canPurchase: !installed && ul.unlocked && affordable,
        lockedReason: ul.lockedReason
      }
    ];
  }

  if (building.type === 'turret_ground' || building.type === 'turret_aa') {
    const extCfg = BUILDINGS_CONFIG.upgradeRules.turretWeaponModes.extensions[building.type];
    const extId = extCfg.id as BuildingExtensionId;
    const installed = hasGlobalBuildingExtension(economy, extId);
    const ul = checkBaseUnlock(1);
    const affordable = canAffordHe3(economy, extCfg.costHe3, building.planet);
    const turretLabel =
      building.type === 'turret_ground' ? 'Boden-Geschütztürme' : 'Luft-Geschütztürme';
    const extraMw = BUILDINGS_CONFIG.upgradeRules.turretWeaponModes.energyModeExtraMw;
    return [
      {
        id: extId,
        name: extCfg.name,
        description: installed
          ? `Alle eigenen ${turretLabel} können zwischen Kinetik & Energie (+${extraMw} MW) umrüsten`
          : `Schaltet Waffentyp (Kinetik/Energie · +${extraMw} MW) für alle eigenen ${turretLabel} frei`,
        costMetal: 0,
        costHe3: extCfg.costHe3,
        installed,
        unlocked: ul.unlocked,
        affordable,
        canPurchase: !installed && ul.unlocked && affordable,
        lockedReason: ul.lockedReason
      }
    ];
  }

  const regenExtId = getRecruitmentRegenExtensionId(building.type);
  if (regenExtId) {
    const cfg = BUILDINGS_CONFIG.upgradeRules.recruitmentRegen;
    const costMetal =
      cfg.costsMetal[building.type as keyof typeof cfg.costsMetal] ?? 300;
    const installed = hasGlobalBuildingExtension(economy, regenExtId);
    const ul = checkBaseUnlock(cfg.requiredLevel);
    const affordable = planetMetal >= costMetal;
    return [
      {
        id: regenExtId,
        name: `HP-Regenerierungsradius (${cfg.radiusTiles}F)`,
        description: installed
          ? `Aktiv für alle eigenen ${BUILDING_DISPLAY_NAMES[building.type]} · heilt eigene passende Einheiten im ${cfg.radiusTiles}F-Radius (50 % Fe · ${cfg.combatDelaySec} s nach Beschuss)`
          : `Permanent für alle Gebäude dieser Art: ${cfg.radiusTiles}F Heilradius für eigene rekrutierbare Einheiten (50 % Preis · ${cfg.combatDelaySec} s nach Beschuss)`,
        costMetal,
        costHe3: 0,
        installed,
        unlocked: ul.unlocked,
        affordable,
        canPurchase: !installed && ul.unlocked && affordable,
        lockedReason: ul.lockedReason
      }
    ];
  }

  return [];
}

export function purchaseBuildingExtension(
  building: BuildingEntity,
  extensionId: BuildingExtensionId,
  economy: PlayerEconomy,
  moonBuildings: BuildingEntity[] = []
): { ok: boolean; reason: string } {
  const specs = describeBuildingExtensions(building, economy);
  const spec = specs.find((s) => s.id === extensionId);
  if (!spec) {
    return { ok: false, reason: 'Erweiterung für dieses Gebäude nicht verfügbar' };
  }
  if (spec.installed) {
    return { ok: false, reason: `${spec.name} ist bereits installiert` };
  }
  if (!spec.unlocked) {
    return { ok: false, reason: spec.lockedReason ?? 'Voraussetzung nicht erfüllt' };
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

  if (extensionId === 'reactor_efficiency') {
    if (!building.extensions) building.extensions = [];
    building.extensions.push(extensionId);
    return {
      ok: true,
      reason: `${spec.name} für ${BUILDING_DISPLAY_NAMES[building.type]} aktiviert`
    };
  }

  grantGlobalBuildingExtension(economy, extensionId);
  if (extensionId === 'reactor_ex_protection') {
    return {
      ok: true,
      reason: 'Ex-Schutz-Upgrade aktiv – alle Reaktoren sind dauerhaft explosionssicher'
    };
  }
  if (extensionId === 'wall_self_repair') {
    return {
      ok: true,
      reason: 'Mauer-Selbstreparatur aktiv – gilt dauerhaft für alle eigenen Mauern'
    };
  }
  return {
    ok: true,
    reason: `${spec.name} dauerhaft für alle Gebäude dieser Art aktiviert`
  };
}
