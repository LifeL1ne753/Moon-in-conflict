import unitsRaw from './units.json';
import buildingsRaw from './buildings.json';
import mapEconomyRaw from './map_economy.json';

export type UnitTypeId = keyof typeof unitsRaw.units;
export type BuildingTypeId = keyof typeof buildingsRaw.buildings;

export interface UnitDefinition {
  controllable: boolean;
  autonomous?: boolean;
  domain: 'ground' | 'air';
  producer: string;
  armor: string;
  cost?: number;
  buildTime?: number;
  hp: number;
  dps: number;
  weapon: string | null;
  range: number;
  sight: number;
  speed: number;
  transportSize?: number;
  transportCapacityInfantry?: number;
  transportCapacitySlots?: number;
  vtolHover?: boolean;
}

export const UNITS_CONFIG = unitsRaw;
export const BUILDINGS_CONFIG = buildingsRaw;
export const MAP_ECONOMY_CONFIG = mapEconomyRaw;

export const UNIT_DISPLAY_NAMES: Record<UnitTypeId, string> = {
  storm_infantry: 'Sturminfanterie',
  rocket_squad: 'Raketentrupp',
  recon_buggy: 'Aufklärungs-Buggy',
  battle_tank: 'Kampfpanzer',
  flak_tank: 'Flak-Panzer',
  gunship: 'Kampfdrohne (Gunship)',
  interceptor: 'Abfangjäger',
  tactical_dropship: 'Taktischer Transporter',
  orbital_transporter: 'Orbital-Transporter',
  ore_harvester: 'Erzsammler'
};

export const UNIT_COUNTER_HINTS: Record<UnitTypeId, string> = {
  storm_infantry: 'Stark vs. Infanterie · Schwach vs. Buggy / Gunship',
  rocket_squad: 'Stark vs. Panzer & Luft · Schwach vs. Sturminfanterie',
  recon_buggy: 'Schneller Aufklärer · Stark vs. Infanterie · 4 Inf.-Plätze',
  battle_tank: 'Schwerer Frontbrecher · Stark vs. Boden · Kein Luftangriff',
  flak_tank: 'Mobile Luftabwehr · Stark vs. Lufteinheiten',
  gunship: 'VTOL-Schwebe · Überfliegt Berge · Panzer- & Gebäudekiller',
  interceptor: 'VTOL-Schwebe · Reiner Luftüberlegenheitsjäger',
  tactical_dropship: 'VTOL-Transporter · Überfliegt Berge (6 Slots)',
  orbital_transporter: 'Interplanetarer Transporter (Erde ↔ Mond)',
  ore_harvester: 'Autonomer Sammler (nicht manuell steuerbar)'
};

export function getUnitDefinition(type: UnitTypeId): UnitDefinition {
  return UNITS_CONFIG.units[type] as UnitDefinition;
}
