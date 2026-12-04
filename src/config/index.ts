import unitsRaw from './units.json';
import buildingsRaw from './buildings.json';
import mapEconomyRaw from './map_economy.json';
import type { ArmorClass, PlanetId, WeaponTypeId } from '../types/game';

export type UnitTypeId = keyof typeof unitsRaw.units;
export type BuildingTypeId = keyof typeof buildingsRaw.buildings;
export type TechUpgradeId = keyof typeof unitsRaw.techUpgrades;

export interface TechUpgradeDefinition {
  name: string;
  description: string;
  costMetal: number;
  costHe3?: number;
  requiredBuildingLevel?: number;
  buildings: BuildingTypeId[];
  affectedUnits: UnitTypeId[];
  dpsBonusRatio: number;
  recruitCostIncreaseFe: number;
}

export interface UnitDefinition {
  controllable: boolean;
  autonomous?: boolean;
  domain: 'ground' | 'air';
  producer: string;
  armor: ArmorClass;
  cost?: number;
  buildTime?: number;
  hp: number;
  shield?: number;
  dps: number;
  weapon: WeaponTypeId | null;
  range: number;
  sight: number;
  speed: number;
  transportSize?: number;
  transportCapacityInfantry?: number;
  transportCapacitySlots?: number;
  transportCapacityVehicles?: number;
  canSwitchWeaponMode?: boolean;
  canStealth?: boolean;
  stealthSpeedMult?: number;
  stealthSightBonus?: number;
  stealthDetectRange?: number;
  vtolHover?: boolean;
  orbitTransitSec?: number;
  cargoUnits?: number;
  cargoVehicles?: number;
  cargoHe3?: number;
  cargoMetal?: number;
  moonHqKitCost?: number;
  moonHqDeploySec?: number;
  consumeOnMoonHqDeploy?: boolean;
  initialFreeWithRefinery?: boolean;
  respawnCost?: number;
  respawnTimeSec?: number;
  unloadTimeSec?: number;
  autoSearchRadiusTiles?: number;
}

export interface BuildingDefinition {
  size: [number, number];
  planets: PlanetId[];
  buildableOnEarth?: boolean;
  moonKitCost?: number;
  moonDeploySec?: number;
  deployStartMetalMoon?: number;
  maxPerPlayerOnMoon?: number;
  maxPerPlayerOnEarth?: number;
  maxPerPlayer?: number;
  cost?: number;
  costHe3?: number;
  buildTime?: number;
  hp: number;
  shield?: number;
  energy: number;
  energyIdle?: number;
  firingEnergySpike?: number;
  canSwitchWeaponMode?: boolean;
  energyModeExtraMw?: number;
  sight: number;
  passiveMetalPerSec?: number;
  sellable: boolean;
  requires?: BuildingTypeId[];
  requiresHqLevel?: number;
  definesBuildZone?: boolean;
  buildZoneSquareSize?: number;
  buildZoneMargin?: number;
  canPlaceOutsideHqOnEarth?: boolean;
  canPlaceOutsideHqOnMoon?: boolean;
  outsideHqRequiresFriendlyUnitRadius?: number;
  outpostZoneSquareSize?: number;
  outpostZoneMargin?: number;
  outpostAllowedBuildings?: BuildingTypeId[];
  radarInsideHqCreatesOutpostZone?: boolean;
  allowedInOutpostZone?: boolean;
  blocksGroundLineOfFire?: boolean;
  spawnsHarvester?: UnitTypeId;
  harvesterAutoRespawnDefault?: boolean;
  dps?: number;
  weapon?: WeaponTypeId;
  range?: number;
  aaDps?: number;
  aaWeapon?: WeaponTypeId;
  aaRange?: number;
  he3PerSec?: number;
  catapultIntervalSec?: number;
  catapultPayload?: number;
  requiresDeposit?: 'he3';
  he3ConsumePerSec?: number;
  boostEnergyMult?: number;
  boostTurretFireRateMult?: number;
  boostTurretDamageReduction?: number;
  moonExpansionFeature?: boolean;
  alwaysVisibleToEnemies?: boolean;
  initialChargeSec?: number;
  fireCooldownSec?: number;
  warningThresholdSec?: number;
  flightTimeSec?: number;
  splashRadiusTiles?: number;
  baseDamage?: number;
  hqMaxHpDamageRatio?: number;
}

export const UNITS_CONFIG = unitsRaw;
export const BUILDINGS_CONFIG = buildingsRaw;
export const MAP_ECONOMY_CONFIG = mapEconomyRaw;

export const UNIT_DISPLAY_NAMES: Record<UnitTypeId, string> = {
  storm_infantry: 'Sturminfanterie',
  rocket_squad: 'Raketentrupp',
  recon_scout: 'Aufklärer',
  recon_buggy: 'Aufklärungs-Buggy',
  battle_tank: 'Kampfpanzer',
  flak_tank: 'Flak-Panzer',
  gunship: 'Kampfdrohne (Gunship)',
  interceptor: 'Abfangjäger',
  tactical_dropship: 'Taktischer Transporter',
  orbital_transporter: 'Orbital-Transporter',
  ore_harvester: 'Erzsammler',
  team_supply_transporter: 'Team-Versorgungstransporter'
};

export const UNIT_SHORT_NAMES: Record<UnitTypeId, string> = {
  storm_infantry: 'Sturminf.',
  rocket_squad: 'Raketentrupp',
  recon_scout: 'Aufklärer',
  recon_buggy: 'Buggy',
  battle_tank: 'Kampfpanzer',
  flak_tank: 'Flak-Panzer',
  gunship: 'Gunship',
  interceptor: 'Abfangjäger',
  tactical_dropship: 'Dropship',
  orbital_transporter: 'Orbital-Tr.',
  ore_harvester: 'Erzsammler',
  team_supply_transporter: 'Versorger'
};

export const UNIT_COUNTER_HINTS: Record<UnitTypeId, string> = {
  storm_infantry: 'Stark vs. Infanterie · Schwach vs. Buggy / Gunship',
  rocket_squad: 'Stark vs. Panzer & Luft · Schwach vs. Sturminfanterie',
  recon_scout: 'Schneller Fernaufklärer · Tarnmodus (+Sicht, enttarnt Feinde auf 6 F)',
  recon_buggy: 'Schneller Aufklärer · Tarnmodus · Stark vs. Infanterie · 4 Inf.-Plätze',
  battle_tank: 'Schwerer Frontbrecher · Stark vs. Boden · Kein Luftangriff',
  flak_tank: 'Mobile Luftabwehr · Stark vs. Lufteinheiten',
  gunship: 'VTOL-Schwebe · Überfliegt Berge · Panzer- & Gebäudekiller',
  interceptor: 'VTOL-Schwebe · Reiner Luftüberlegenheitsjäger',
  tactical_dropship: 'VTOL-Transporter · 4 Inf. (mit Upgrade: 2 leere Fahrzeuge)',
  orbital_transporter: 'Interplanetarer Transporter · 8 Inf. (mit Upgrade: 4 leere Fahrzeuge)',
  ore_harvester: 'Autonomer Sammler (nicht manuell steuerbar)',
  team_supply_transporter: 'Autonomer 2v2 HQ-zu-HQ-Kurier (von Luftabwehr angreifbar)'
};

export const BUILDING_DISPLAY_NAMES: Record<BuildingTypeId, string> = {
  hq: 'Hauptquartier (HQ)',
  moon_outpost: 'Mond-Außenposten',
  moon_miner: 'Mond-Erzschürfer',
  reactor: 'Reaktor / Kraftwerk',
  metal_refinery: 'Fe-Raffinerie',
  barracks: 'Kaserne',
  factory: 'Fahrzeugfabrik',
  airfield: 'Luftwaffenstützpunkt',
  wall: 'Schutzmauer',
  turret_ground: 'Geschützturm (Boden)',
  turret_aa: 'Geschützturm (Anti-Luft)',
  radar: 'Radar-Station',
  spaceport: 'Raumhafen',
  he3_extractor: '³He-Extraktor',
  fusion_reactor: 'Labor',
  base_artillery: 'Basis-Artillerie'
};

export const BUILDING_SHORT_NAMES: Record<BuildingTypeId, string> = {
  hq: 'HQ',
  moon_outpost: 'Mond-Außenp.',
  moon_miner: 'Erzschürfer',
  reactor: 'Reaktor',
  metal_refinery: 'Raffinerie',
  barracks: 'Kaserne',
  factory: 'Fabrik',
  airfield: 'Flugfeld',
  wall: 'Mauer',
  turret_ground: 'Boden-Turm',
  turret_aa: 'Flak-Turm',
  radar: 'Radar',
  spaceport: 'Raumhafen',
  he3_extractor: '³He-Extr.',
  fusion_reactor: 'Labor',
  base_artillery: 'Basis-Art.'
};

/** Reihenfolge aller auf der Erde baubaren Gebäude aus src/config/buildings.json */
export const EARTH_BUILDABLE_BUILDINGS: BuildingTypeId[] = [
  'reactor',
  'metal_refinery',
  'barracks',
  'wall',
  'turret_ground',
  'turret_aa',
  'radar',
  'factory',
  'airfield',
  'spaceport',
  'fusion_reactor',
  'base_artillery'
];

/** Reihenfolge aller auf dem Mond baubaren Gebäude aus src/config/buildings.json */
export const MOON_BUILDABLE_BUILDINGS: BuildingTypeId[] = [
  'reactor',
  'moon_miner',
  'he3_extractor',
  'barracks',
  'wall',
  'turret_ground',
  'turret_aa',
  'radar',
  'factory',
  'airfield',
  'base_artillery'
];

export const PRODUCTION_BUILDINGS: BuildingTypeId[] = [
  'barracks',
  'factory',
  'airfield',
  'spaceport'
];

export function getBuildableBuildingsForPlanet(planet: PlanetId): BuildingTypeId[] {
  return planet === 'earth' ? EARTH_BUILDABLE_BUILDINGS : MOON_BUILDABLE_BUILDINGS;
}

export function getUnitDefinition(type: UnitTypeId): UnitDefinition {
  return UNITS_CONFIG.units[type] as UnitDefinition;
}

export function getBuildingDefinition(type: BuildingTypeId): BuildingDefinition {
  return BUILDINGS_CONFIG.buildings[type] as BuildingDefinition;
}

export function getTechUpgradeDefinition(id: TechUpgradeId): TechUpgradeDefinition {
  return UNITS_CONFIG.techUpgrades[id] as TechUpgradeDefinition;
}

export const ALL_TECH_UPGRADE_IDS: TechUpgradeId[] = Object.keys(
  UNITS_CONFIG.techUpgrades
) as TechUpgradeId[];

export function getDamageMultiplier(weapon: WeaponTypeId, armor: ArmorClass): number {
  const table = UNITS_CONFIG.damageMultipliers[weapon] as Record<ArmorClass, number> | undefined;
  return table?.[armor] ?? 0;
}

/**
 * Gibt alle Einheiten zurück, die ein Produktionsgebäude herstellen kann.
 */
export function getProducibleUnitsForBuilding(buildingType: BuildingTypeId): UnitTypeId[] {
  if (!PRODUCTION_BUILDINGS.includes(buildingType)) {
    return [];
  }
  const allUnits = Object.keys(UNITS_CONFIG.units) as UnitTypeId[];
  return allUnits.filter((unitId) => {
    const def = getUnitDefinition(unitId);
    return def.controllable && def.producer === buildingType;
  });
}
