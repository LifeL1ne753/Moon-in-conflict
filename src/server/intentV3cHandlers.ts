import { ALL_TECH_UPGRADE_IDS, getUnitDefinition, type TechUpgradeId } from '../config';
import type { PlayerIntent } from '../network/protocol';
import { fireBaseArtillery } from '../simulation/baseArtillery';
import {
  purchaseTechUpgrade,
  startBuildingWeaponModeSwitch,
  startUnitsWeaponModeSwitch
} from '../simulation/combatSystems';
import { refreshMoveGroupsForUnits } from '../simulation/groupMovement';
import { toggleManualBuildingRepair } from '../simulation/repairAndHealing';
import { toggleUnitsStealth } from '../simulation/stealth';
import { areEnemies } from '../simulation/teams';
import type { OwnerId, PlanetId, PlayerEconomy, WeaponDamageMode } from '../types/game';
import type { IntentExecutionHost, IntentValidationOutcome } from './intentHandlers';

const MAX_UNIT_IDS = 120;

export function handleSwitchBuildingWeaponModeIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'SWITCH_BUILDING_WEAPON_MODE' }>
): IntentValidationOutcome {
  if (!Number.isInteger(intent.buildingId)) {
    return { ok: false, reason: 'Ungültige Gebäude-ID' };
  }
  const world = host.planets[planet];
  const building = world.buildings.find((b) => b.id === intent.buildingId && b.owner === owner);
  if (!building) return { ok: false, reason: 'Geschützturm nicht gefunden' };

  const res = startBuildingWeaponModeSwitch(building, economy);
  if (!res.ok) return { ok: false, reason: res.reason };
  if (building.isFiring) {
    building.isFiring = false;
    host.syncEconomy(owner);
  }
  host.notifyOwner(owner, res.reason, 'info');
  return { ok: true };
}

export function handleSwitchUnitWeaponModeIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'SWITCH_UNIT_WEAPON_MODE' }>
): IntentValidationOutcome {
  if (!Array.isArray(intent.unitIds) || intent.unitIds.length === 0) {
    return { ok: false, reason: 'Keine eigenen Einheiten gewählt' };
  }
  let targetMode: WeaponDamageMode | undefined;
  if (intent.targetMode !== undefined) {
    if (intent.targetMode !== 'kinetic' && intent.targetMode !== 'energy') {
      return { ok: false, reason: 'Ungültiger Waffenmodus' };
    }
    targetMode = intent.targetMode;
  }

  const world = host.planets[planet];
  const idSet = new Set(intent.unitIds.slice(0, MAX_UNIT_IDS));
  const owned = world.units.filter(
    (u) => u.owner === owner && u.hp > 0 && idSet.has(u.id) && getUnitDefinition(u.type).controllable
  );
  if (owned.length === 0) return { ok: false, reason: 'Keine eigenen Einheiten gewählt' };

  const res = startUnitsWeaponModeSwitch(owned, economy, planet, targetMode);
  if (!res.ok) return { ok: false, reason: res.reason };
  host.notifyOwner(owner, res.reason, 'info');
  return { ok: true };
}

export function handleToggleStealthIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'TOGGLE_STEALTH' }>
): IntentValidationOutcome {
  if (!Array.isArray(intent.unitIds) || intent.unitIds.length === 0) {
    return { ok: false, reason: 'Keine eigenen Einheiten gewählt' };
  }
  if (intent.enabled !== undefined && typeof intent.enabled !== 'boolean') {
    return { ok: false, reason: 'Ungültiger Tarnmodus-Wert' };
  }

  const world = host.planets[planet];
  const idSet = new Set(intent.unitIds.slice(0, MAX_UNIT_IDS));
  const owned = world.units.filter(
    (u) => u.owner === owner && u.hp > 0 && idSet.has(u.id) && getUnitDefinition(u.type).controllable
  );
  if (owned.length === 0) return { ok: false, reason: 'Keine eigenen Einheiten gewählt' };

  const res = toggleUnitsStealth(owned, economy, intent.enabled);
  if (!res.ok) return { ok: false, reason: res.reason };
  refreshMoveGroupsForUnits(owned, world.units);
  world.fog[owner].dirty = true;
  host.refreshAllFog();
  host.notifyOwner(owner, res.reason, 'info');
  return { ok: true };
}

export function handleBuyTechUpgradeIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'BUY_TECH_UPGRADE' }>
): IntentValidationOutcome {
  if (!ALL_TECH_UPGRADE_IDS.includes(intent.upgradeId as TechUpgradeId)) {
    return { ok: false, reason: 'Unbekanntes Technologie-Upgrade' };
  }
  if (intent.buildingId !== undefined && !Number.isInteger(intent.buildingId)) {
    return { ok: false, reason: 'Ungültige Gebäude-ID' };
  }

  const res = purchaseTechUpgrade(
    intent.upgradeId,
    economy,
    host.planets.earth.buildings,
    host.planets.moon.buildings,
    planet,
    intent.buildingId,
    host.planets.earth.units,
    host.planets.moon.units
  );
  if (!res.ok) return { ok: false, reason: res.reason };
  host.syncEconomy(owner);
  host.notifyOwner(owner, res.reason, 'info');
  return { ok: true };
}

export function handleToggleRepairBuildingIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'TOGGLE_REPAIR_BUILDING' }>,
  nowMs: number
): IntentValidationOutcome {
  if (!Number.isInteger(intent.buildingId)) {
    return { ok: false, reason: 'Ungültige Gebäude-ID' };
  }
  const world = host.planets[planet];
  const building = world.buildings.find((b) => b.id === intent.buildingId && b.owner === owner);
  if (!building) return { ok: false, reason: 'Gebäude nicht gefunden' };

  const res = toggleManualBuildingRepair(building, economy, nowMs);
  if (!res.ok) return { ok: false, reason: res.reason };
  host.notifyOwner(owner, res.reason, 'info');
  return { ok: true };
}

export function handleFireBaseArtilleryIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  intent: Extract<PlayerIntent, { type: 'FIRE_BASE_ARTILLERY' }>
): IntentValidationOutcome {
  if (!Number.isInteger(intent.buildingId)) {
    return { ok: false, reason: 'Ungültige Gebäude-ID' };
  }
  if (!intent.target || !Number.isFinite(intent.target.x) || !Number.isFinite(intent.target.y)) {
    return { ok: false, reason: 'Ungültige Zielkoordinaten' };
  }

  const world = host.planets[planet];
  const building = world.buildings.find(
    (b) => b.id === intent.buildingId && b.owner === owner && b.type === 'base_artillery'
  );
  if (!building) {
    return { ok: false, reason: 'Basis-Artillerie nicht gefunden' };
  }

  const res = fireBaseArtillery(building, intent.target, world.map, world.artilleryStrikes);
  if (!res.ok) return { ok: false, reason: res.reason };

  host.notifyOwner(owner, res.reason, 'info');
  const pTag = planet === 'earth' ? 'Erde' : 'Mond';
  for (const slot of host.activeSlots) {
    if (areEnemies(slot, owner)) {
      host.notifyOwner(
        slot,
        `ALARM: Feindliche Basis-Artillerie (${pTag}) abgefeuert! Einschlag steht bevor!`,
        'danger'
      );
    }
  }
  return { ok: true };
}
